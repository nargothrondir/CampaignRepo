import { beforeEach, expect, it, vi } from "vitest";
import { getDb, removeCampaign } from "@/lib/db";
import { GET } from "@/app/api/campaigns/[id]/investigation/route";
import { playerRoute } from "@/lib/permissions";

const state = vi.hoisted(() => ({
  viewer: 1, published: new Map<string, string>(), beforeReturn: () => {}
}));
vi.mock("@/lib/auth", () => ({ currentUser: async () => ({id: state.viewer}) }));
vi.mock("@/lib/player-pages", () => ({
  loadPlayerPages: async () => {
    state.beforeReturn();
    return Array.from(state.published, ([source, slug]) => ({ source, slug, content: "", frontmatter: { name: slug, category: "npc", tags: [] } }));
  },
  playerBoardKey: (p: {source: string}) => p.source
}));

const db = getDb();
const base = {
  source: "entity1", target: "entity2", kind: "theory", text: "Полночь", tags: ["наблюдение"],
  audience: "selected", recipients: [2]
};

beforeEach(() => {
  state.published = new Map([["SecretName", "entity1"], ["SecretClub", "entity2"]]);
  state.beforeReturn = () => {};
  db.exec(`
    DELETE FROM investigation_events; DELETE FROM campaign_memberships; DELETE FROM campaigns; DELETE FROM users;
    INSERT INTO users(id, name, email, passwordHash) VALUES
      (1,'Alice','a@test','x'),(2,'b@test','b@test','x'),(3,'Carl','c@test','x'),
      (4,'GM','gm@test','x'),(5,'Owner','owner@test','x'),(6,'Other','other@test','x');
    INSERT INTO campaigns(id,userId,name,owner,repo,gameType) VALUES (1,5,'A','X','A','Custom'),(2,6,'B','X','B','Custom');
    INSERT INTO campaign_memberships(campaignId,userId,role) VALUES
      (1,1,'player'),(1,2,'player'),(1,3,'player'),(1,4,'gm'),(1,5,'owner'),(2,6,'owner'),(2,1,'player');
  `);
});

async function call(viewer: number, method = "GET", body?: unknown, status = 200, campaignId = 1, expected = viewer) {
  state.viewer = viewer;
  const response = await GET(new Request("http://localhost", {
    method, body: JSON.stringify(body), headers: {"X-Board-Viewer": String(expected)}
  }), {params:Promise.resolve({id: String(campaignId)})});
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  return response.json();
}

it("allows only board mutations and checks campaign, actor, published endpoints and audience", async () => {
  for (const verb of ["POST","DELETE","PUT"]) {
    expect(playerRoute("investigation",verb,true)).toBe(true);
    expect(playerRoute("investigation/other",verb,true)).toBe(false);
    expect(playerRoute("graph",verb,true)).toBe(false);
    expect(playerRoute("investigation",verb,false)).toBe(false);
  }
  await call(6,"GET",undefined,404);
  await call(1,"POST",base,409,1,2);
  for (const override of [
    {source:"SecretName"},{target:"unknown"},{source:"entity2"},{recipients:[6]},
    {recipients:[1]}, {recipients:[]},{audience:"author"}, {tags:["a".repeat(33)]},
    {authorId:3},{text:"a".repeat(2001)},{target:undefined,text:"",tags:[]}
  ]) await call(1,"POST",{...base,...override},400);
  await call(5,"POST",{...base,source:"SecretName"},400);
  await call(1,"POST",base);
  const owner = await call(5);
  expect(owner.manager).toBe(true);
  expect(owner.entries[0]).toMatchObject({...base,author:"Alice",authorId:1});
  expect(owner.members.map((m:{id:number})=>m.id).sort()).toEqual([1,2,3]);
  expect(JSON.stringify(owner)).not.toMatch(/Secret|@test/);
  const guest = await call(2);
  expect(guest.entries[0].recipients).toEqual([]);
  expect(guest.history[0].entry.recipients).toEqual([]);
  expect(JSON.stringify(await call(3))).not.toMatch(/Полночь|наблюдение/);
  const {id,revision} = owner.entries[0];
  for (const viewer of [2,3]) await call(viewer,"PUT",{id,revision,...base},404);
  await call(1,"DELETE",{id,revision},404,2);
  expect((await call(1,"GET",undefined,200,2)).entries).toEqual([]);
});

it("filters history by current and historical audience and preserves action authorship", async () => {
  await call(1,"POST",{...base,audience:"author",recipients:[]});
  const {id,revision} = (await call(4)).entries[0];
  const change = {...base,text:"Shared",audience:"all",recipients:[],id,revision};
  await call(4,"PUT",change);
  await call(1,"PUT",change,409);
  await call(1,"DELETE",{id,revision},409);
  const shared = await call(3);
  expect(shared.history).toHaveLength(1);
  expect(shared.history[0]).toMatchObject({actor:"GM",action:"update",entry:{author:"Alice",updatedBy:"GM",text:"Shared"}});
  expect(Date.parse(shared.history[0].at)).toBeGreaterThan(0);
  expect(JSON.stringify(shared)).not.toContain("Полночь");
  await call(1,"PUT",{...base,id,revision:shared.entries[0].revision});
  expect(await call(3)).toMatchObject({entries:[],history:[]});
  const selected = await call(2);
  expect(selected.history).toHaveLength(2);
  await call(5,"DELETE",{id,revision:selected.entries[0].revision});
  expect(await call(2)).toMatchObject({entries:[],history:[]});
  const final = await call(1);
  expect(final.entries).toHaveLength(0);
  expect(final.history.map((item:{action:string})=>item.action)).toEqual(["delete","update","update","create"]);
});

it("rechecks membership and visibility and preserves links through a masked identity change", async () => {
  await call(1,"POST",base);
  state.published.set("SecretName","masked");
  const result = await call(2);
  expect(result.entries[0].source).toBe("masked");
  expect(result.history[0].entry.source).toBe("masked");
  expect(JSON.stringify(result)).not.toMatch(/Secret|entity1/);
  state.published.delete("SecretClub");
  expect(await call(1)).toMatchObject({entries:[],history:[]});
  expect(await call(4)).toMatchObject({entries:[],history:[]});
  state.beforeReturn = () => { db.exec("DELETE FROM campaign_memberships WHERE userId=1 AND campaignId=1"); };
  await call(1,"POST",{...base,target:undefined,source:"masked"},404);
  removeCampaign(5,1);
  expect(db.prepare("SELECT campaignId,originalCampaignId FROM investigation_events").all())
    .toEqual([{campaignId:null,originalCampaignId:1}]);
});

it("honors a live demotion during page loading and preserves the journal across a write failure", async () => {
  await call(1,"POST",{...base,audience:"author",recipients:[]});
  const {id,revision} = (await call(4)).entries[0];
  state.beforeReturn = () => { db.exec("UPDATE campaign_memberships SET role='player' WHERE userId=4"); };
  await call(4,"PUT",{id,revision,...base},404);
  expect(await call(4)).toMatchObject({manager:false,entries:[],history:[]});
  state.beforeReturn = () => {};
  db.exec("CREATE TEMP TRIGGER fail BEFORE INSERT ON investigation_events BEGIN SELECT RAISE(ABORT,'interrupted'); END");
  try {
    await call(1,"PUT",{id,revision,...base},503);
    const after = await call(1);
    expect(after.entries[0]).toMatchObject({revision,audience:"author"});
    expect(after.history).toHaveLength(1);
  } finally { db.exec("DROP TRIGGER fail"); }
});

it("allows standalone tags and relationships and filters before limiting the activity feed", async () => {
  await call(1,"POST",{...base,target:undefined,text:""});
  await call(1,"POST",{...base,tags:[],text:""});
  for (let n=0;n<101;n++) {
    await call(1,"POST",{...base,text:"private",audience:"author",recipients:[]});
  }
  expect((await call(1)).history).toHaveLength(100);
  const selected = await call(2);
  expect(selected.history).toHaveLength(2);
  expect(selected.history[0]).toMatchObject({actorId:1,actor:"Alice"});
  expect(JSON.stringify(selected)).not.toContain("private");
  expect(db.prepare("SELECT count(*) AS n FROM investigation_events").get()).toEqual({n:103});
});

const move = { action: "move", source: "entity1", x: -350, y: 210, revision: 0 };

it("persists one shared location per campaign and card and orders moves alongside accessible evidence", async () => {
  await call(1,"POST",move);
  const first = await call(2);
  expect(first.entries).toEqual([]);
  const revision = first.positions[0].revision;
  expect(revision).toBeGreaterThan(0);
  expect(first.positions).toEqual([{source:"entity1",x:-350,y:210,revision}]);
  expect(first.history[0]).toMatchObject({
    action:"move",actor:"Alice",actorId:1,id:revision,entry:{source:"entity1",x:-350,y:210}
  });
  expect(Date.parse(first.history[0].at)).toBeGreaterThan(0);
  expect(JSON.stringify(first)).not.toMatch(/Secret|layout:/);
  expect(await call(1,"GET",undefined,200,2)).toMatchObject({positions:[],history:[]});
  await call(1,"POST",{...move,revision},409,2);
  await call(1,"POST",{...move,source:"entity2",revision},409);

  // A second player may move the same pin using its current revision.
  await call(1,"POST",base);
  await call(2,"POST",{...move,x:10,revision});
  await call(3,"POST",{...move,x:5,revision},409);
  await call(4,"POST",move,409);
  const after = await call(5);
  expect(after.positions).toHaveLength(1);
  expect(after.positions[0]).toMatchObject({source:"entity1",x:10,y:210});
  expect(after.positions[0].revision).not.toBe(revision);
  expect(after.history.map((row:{action:string})=>row.action)).toEqual(["move","create","move"]);
  expect(after.history[0].actor).toBe("#2");
  expect((await call(3)).history.map((row:{action:string})=>row.action)).toEqual(["move","move"]);
});

it("validates coordinates and current access, projects renames and suppresses hidden locations including history", async () => {
  for (const override of [
    {source:"SecretName"}, {x:100001}, {y:-100001}, {x:0.5}, {x:"0"}, {revision:-1},
    {revision:undefined}, {actor:"GM"}, {target:"entity2"}, {action:"delete"}
  ]) await call(1,"POST",{...move,...override},400);
  await call(1,"POST",move,409,1,3);
  await call(1,"PUT",move,400);
  await call(6,"POST",move,404);
  expect((await call(4)).history).toEqual([]);
  await call(4,"POST",move);
  state.published.set("SecretName","masked");
  const projected = await call(3);
  expect(projected.positions[0].source).toBe("masked");
  expect(projected.history[0].entry.source).toBe("masked");
  expect(JSON.stringify(projected)).not.toMatch(/Secret|entity1|layout:/);
  await call(3,"POST",move,400);
  state.published.delete("SecretName");
  for (const viewer of [1,4,5]) {
    expect(await call(viewer)).toMatchObject({positions:[],history:[]});
  }
  state.beforeReturn = () => { db.exec("DELETE FROM campaign_memberships WHERE userId=3 AND campaignId=1"); };
  await call(3,"POST",{...move,source:"entity2"},404);
});

it("keeps the previous layout and history on an interrupted write", async () => {
  await call(5,"POST",move);
  const before = await call(1);
  db.exec("CREATE TEMP TRIGGER interrupt_move BEFORE INSERT ON investigation_events BEGIN SELECT RAISE(ABORT,'interrupted'); END");
  try {
    await call(1,"POST",{...move,x:99,revision:before.positions[0].revision},503);
    expect(await call(1)).toEqual(before);
  } finally { db.exec("DROP TRIGGER interrupt_move"); }
});

it("shares normalized tags and thread colors only with authorized readers", async () => {
  for (const override of [
    {target:undefined,color:"red"}, {color:"invisible"}, {tags:["# "]}, {tags:["a,b"]},
    {tags:["Алиби","#алиби"]}, {tags:["Ночь   в городе","#Ночь в городе"]}, {tags:["Й","И\u0306"]}
  ]) await call(1,"POST",{...base,...override},400);
  await call(1,"POST",{...base,color:"violet",tags:[" # Ночь   в  городе ","#Алиби"]});
  const selected = await call(2);
  const {id,revision} = selected.entries[0];
  expect(selected.entries[0]).toMatchObject({color:"violet",tags:["Ночь в городе","Алиби"]});
  await call(1,"PUT",{...base,id,revision,color:"green"});
  expect((await call(2)).history.map((row:{entry:{color:string}})=>row.entry.color)).toEqual(["green","violet"]);
  expect(JSON.stringify(await call(3))).not.toMatch(/green|violet|Алиби|Ночь/);
});
