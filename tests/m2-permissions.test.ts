import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { middleware } from "@/middleware";
import { createApiToken, getDb, getUserByApiToken } from "@/lib/db";
import { GET as list } from "@/app/api/campaigns/route";
import { GET as board } from "@/app/api/campaigns/[id]/investigation/route";

// Real session lookup and role checks. Only Next's request context and the
// already-projected page source are substituted. All tests run in memory.
const fixture = vi.hoisted(() => ({ session: "", hidden: false }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) =>
    name === "campaignrepo_session" ? { value: fixture.session } : undefined })
}));
vi.mock("@/lib/player-pages", () => ({
  playerBoardKey: (page: { key: string }) => page.key,
  loadPlayerPages: async () => (fixture.hidden ? ["alias"] : ["alias", "place"]).map(slug => ({
    key: "private-key-" + slug, slug, content: "", frontmatter: { name: slug, category: "npc", tags: [] }
  }))
}));

const db = getDb();
const origin = "http://localhost";
const a = "/api/campaigns/1";
const owner = 1, gm = 2, author = 3, reader = 4, outsider = 5, admin = 6;

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubEnv("APP_URL", origin);
  for (const flag of ["MCP", "GITHUB", "IMPORTS"]) vi.stubEnv("CAMPAIGNREPO_" + flag, undefined);
  fixture.hidden = false;
  db.exec(`
    DELETE FROM investigation_events;
    DELETE FROM api_tokens;
    DELETE FROM sessions;
    DELETE FROM campaign_memberships;
    DELETE FROM campaigns;
    DELETE FROM users;
    INSERT INTO users(id,name,email,passwordHash,isAdmin) VALUES
      (1,'Owner','o@test','x',0),(2,'GM','g@test','x',0),(3,'Author','a@test','x',0),
      (4,'Reader','r@test','x',0),(5,'Other','b@test','x',0),(6,'Admin','admin@test','x',1);
    INSERT INTO sessions(token,userId,expiresAt) SELECT 'test-'||id,id,'2099-01-01' FROM users;
    INSERT INTO campaigns(id,userId,name,owner,repo,gameType) VALUES
      (1,1,'A','private-org','private-repo','Custom'),(2,5,'B','elsewhere','another','Custom');
    INSERT INTO campaign_memberships(campaignId,userId,role) VALUES
      (1,1,'owner'),(1,2,'gm'),(1,3,'player'),(1,4,'player'),(2,5,'owner'),(2,3,'player');
  `);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function request(user: number, path: string, method = "GET", payload?: unknown) {
  fixture.session = "test-" + user;
  const body = JSON.stringify(payload);
  return new NextRequest(origin + path, { method, body, headers: {
    cookie: "campaignrepo_session=" + fixture.session, origin, host: "localhost",
    "content-type": "application/json", "content-length": String(Buffer.byteLength(body ?? "")),
    "X-Board-Viewer": String(user)
  }});
}

it("pins the session and campaign middleware boundary in writable mode", async () => {
  // 200 means middleware passed the request on. Handlers still authorize the resource.
  const cases: [string, string, number[]][] = [
    ["GET", "/api/admin/users", [401,403,403,403,403,200]],
    ["POST", "/api/campaigns", [401,200,200,200,200,200]],
    ["GET", a + "/pages", [401,200,200,200,404,404]],
    ["POST", a + "/pages", [401,200,200,403,404,404]],
    ["GET", a + "/pages/alias/history", [401,200,200,403,404,404]],
    ["GET", a + "/export", [401,200,403,403,404,404]],
    ["POST", a + "/investigation", [401,200,200,200,404,404]],
    ["GET", "/api/campaigns/2/graph", [401,404,404,200,200,404]],
    ["GET", "/campaigns/1/graph", [307,200,200,200,404,404]],
    ["GET", "/campaign-media/1/portrait.png", [401,200,200,200,404,404]]
  ];
  for (const [method,path,statuses] of cases) {
    const users = [0,owner,gm,author,outsider,admin];
    for (const [index,user] of users.entries()) {
      const res = await middleware(request(user,path,method,method === "POST" ? {} : undefined));
      expect(res.status, method + " " + path + " as " + user).toBe(statuses[index]);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      if (res.status === 307) expect(res.headers.get("location")).toBe(origin + "/login");
    }
  }
  request(author,"/api/campaigns");
  const {campaigns} = await (await list()).json();
  expect(campaigns).toHaveLength(2);
  for (const c of campaigns) expect(c).toMatchObject({role:"player",userId:0,owner:"",repo:"",branch:""});
  db.exec("UPDATE users SET mustChangePassword=1 WHERE id=3");
  expect((await middleware(request(author,a+"/graph"))).status).toBe(403);
  expect((await middleware(request(author,"/campaigns/1/graph"))).headers.get("location")).toBe(origin+"/change-password");
  db.exec("UPDATE users SET disabled=1 WHERE id=3");
  expect((await middleware(request(author,a+"/graph"))).status).toBe(401);
  db.exec("UPDATE sessions SET expiresAt='2000-01-01' WHERE userId=1");
  expect((await middleware(request(owner,a+"/graph"))).status).toBe(401);
});

it("keeps disabled routes closed and restricts opt-in imports to managers", async () => {
  for (const path of ["/api/mcp","/api/tokens","/api/github/repos","/api/auth/register",
    "/api/ai-settings","/site",a+"/imports/foundry",a+"/migrate-to-github"]) {
    expect((await middleware(request(owner,path))).status,path).toBe(404);
  }
  vi.stubEnv("CAMPAIGNREPO_IMPORTS","1");
  for (const user of [owner,gm,author]) {
    const res = await middleware(request(user,a+"/imports/foundry","POST",{}));
    expect(res.status).toBe(user === author ? 403 : 200);
  }
});

it("requires live rights on every token lookup, including after a role change", () => {
  expect(() => createApiToken(admin,"test",1)).toThrow("Forbidden");
  expect(() => createApiToken(author,"test",1,"write")).toThrow("Forbidden");
  const grant = createApiToken(gm,"test",1,"write");
  expect(getUserByApiToken(grant.token)).toMatchObject({campaignId:1,scope:"write"});
  db.exec("UPDATE campaign_memberships SET role='player' WHERE userId=2");
  expect(getUserByApiToken(grant.token)).toBeNull();
  const read = createApiToken(author,"test",1);
  db.exec("DELETE FROM campaign_memberships WHERE userId=3 AND campaignId=1");
  expect(getUserByApiToken(read.token)).toBeNull();
});

it("filters board revisions by audience, campaign, membership and both endpoints", async () => {
  async function call(user: number, status: number, method="GET", payload?:unknown, id=1) {
    const req = request(user,"/api/campaigns/"+id+"/investigation",method,payload);
    const guard = await middleware(req);
    const res = guard.headers.has("x-middleware-next")
      ? await board(req,{params:Promise.resolve({id:String(id)})}) : guard;
    expect(res.status).toBe(status);
    return res.json();
  }
  const note = {source:"alias",target:"place",kind:"theory",tags:["clue"],text:"sensitive",audience:"all",recipients:[]};
  await call(author,200,"POST",note);
  const shared = await call(reader,200);
  expect(shared.entries[0]).toMatchObject(note);
  expect(JSON.stringify(shared)).not.toContain("private-key-");
  const {id,revision} = shared.entries[0];
  await call(reader,404,"DELETE",{id,revision});
  await call(author,404,"DELETE",{id,revision},2);
  await call(author,200,"PUT",{...note,id,revision,audience:"author"});
  await call(author,409,"DELETE",{id,revision});
  expect(await call(reader,200)).toMatchObject({entries:[],history:[]});
  for (const user of [author,gm,owner]) expect((await call(user,200)).entries).toHaveLength(1);
  await call(admin,404);
  await call(outsider,404);
  fixture.hidden = true;
  for (const user of [author,gm,owner,reader]) {
    const result = await call(user,200);
    expect(result).toMatchObject({entries:[],history:[]});
    expect(JSON.stringify(result)).not.toMatch(/sensitive|clue|place|private-key-/);
  }
  db.exec("DELETE FROM campaign_memberships WHERE campaignId=1 AND userId=3");
  await call(author,404);
  expect(await call(author,200,"GET",undefined,2)).toMatchObject({entries:[],history:[]});
  expect(db.prepare("SELECT count(*) n FROM investigation_events").get()).toEqual({n:2});
});
