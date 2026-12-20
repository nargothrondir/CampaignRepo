// Executed via stdin inside the pinned offline server. All identities are synthetic.
const assert = require("node:assert/strict");
const origin = process.env.APP_URL;
const base = "/api/campaigns/1";
const board = base + "/investigation";

function client(cookie = "") {
  const request = async (path, body, status = 200, headers = {}) => {
    const r = await fetch(origin + path, {
      method: body ? "POST" : "GET", body: body && JSON.stringify(body),
      headers: {origin, cookie, "content-type":"application/json", ...headers},
      signal: AbortSignal.timeout(10000), redirect: "error"
    });
    assert.equal(r.status, status, path);
    if (r.headers.has("set-cookie")) cookie = r.headers.get("set-cookie").split(";")[0];
    if (status === 200) return r.json();
  };
  request.cookie = () => cookie;
  return request;
}

async function exercise({password, seed, stale}) {
  const owner = client();
  const tokenCheck = (token, status) => client()("/api/mcp", null, status, {authorization:"Bearer "+token});
  if (!seed) {
    await client(stale.cookie)(board, null, 401);
    await tokenCheck(stale.token, 401);
  }
  await owner("/api/auth/login", {login:"owner@example.test", password});
  if (seed) {
    await owner("/api/campaigns", {name:"Chronicle", gameType:"Custom", mode:"local"});
    for (const [name,visibility] of [["Виктор","players"],["Лев","players"],["SecretNPC","gm"]])
      await owner(base+"/pages", {name,visibility,category:"npc",content:"Synthetic"});
  }
  const {token} = await owner("/api/tokens", {campaignId:1,scope:"read",name:"recovery check"});
  await tokenCheck(token.token, 200);
  const players = [];
  for (const name of ["Author","Reader"]) {
    const login = name.toLowerCase()+"@example.test";
    const player = client();
    if (seed) {
      const user = await owner("/api/admin/users", {email:login,name});
      await player("/api/auth/login", {login,password:user.temporaryPassword});
      await player("/api/auth/change-password", {currentPassword:user.temporaryPassword,newPassword:password});
      await owner(base+"/admin/members",{email:login,role:"player"});
    } else await player("/api/auth/login",{login,password});
    players.push(player);
  }
  const [author, reader] = players;
  const view = await author(board);
  const source = view.nodes.find(n=>n.name==="Виктор").slug;
  const target = view.nodes.find(n=>n.name==="Лев").slug;
  const headers = {"X-Board-Viewer":String(view.viewerId)};
  const move = {action:"move",source,x:123,y:-77,revision:0};
  if (seed) {
    await author(board,move,200,headers);
    await author(board,{source,target,color:"violet",kind:"theory",text:"Shared",tags:["Тень"],audience:"all",recipients:[]},200,headers);
    await author(board,{source,kind:"note",text:"OnlyAuthor",tags:["PrivateTag"],audience:"author",recipients:[]},200,headers);
  }
  await author(board,move,409,headers);
  await reader(base+"/export",null,403);
  const results=[];
  for (const actor of [owner,author,reader]) {
    const b = await actor(board);
    assert.equal(b.entries.length,actor===reader?1:2);
    assert.equal(b.history.length,actor===reader?2:3);
    assert.equal(b.positions.length,1);
    assert.deepEqual([b.positions[0].x,b.positions[0].y],[123,-77]);
    const link=b.entries.find(e=>e.text==="Shared");
    assert.deepEqual([link.source,link.target,link.color,...link.tags],[source,target,"violet","Тень"]);
    if (actor===reader) assert.ok(!/OnlyAuthor|PrivateTag/.test(JSON.stringify(b)));
    else assert.ok(b.entries.some(e=>e.text==="OnlyAuthor"));
    if (actor!==owner) assert.ok(!JSON.stringify(b).includes("SecretNPC"));
    results.push([b.entries,b.positions,b.history]);
  }
  const digest = require("node:crypto").createHash("sha256").update(JSON.stringify(results)).digest("hex");
  // Only the parent process reads this synthetic session. No secrets in the report.
  return {digest, stale:seed ? {cookie:owner.cookie(),token:token.token} : undefined};
}
