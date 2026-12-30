// A CI client in the disposable container network. Credentials arrive on stdin only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const credentials = Object.fromEntries(readFileSync(0, "utf8").trim().split("\n").map(row => row.split(" ")));
const origin = "http://127.0.0.4:3703";
const sessions = {};
async function request(user, path, status, body, method = body ? "POST" : "GET", site = origin) {
  const response = await fetch(origin + "/api/" + path, {
    method, redirect:"error", signal:AbortSignal.timeout(10000),
    headers:{origin:site, cookie:sessions[user] || "", "content-type":"application/json"},
    body:JSON.stringify(body)
  });
  assert.equal(response.status,status,method+" "+path+" received "+response.status);
  if(response.headers.has("set-cookie")) sessions[user] = response.headers.get("set-cookie").split(";")[0];
  if(status === 200) return response.json();
}
const login = await fetch(origin+"/login");
assert.match(await login.text(), /name="campaignrepo-mode" content="m5"/);
const csp = login.headers.get("content-security-policy");
assert.ok(csp?.includes("default-src 'self'"));
assert.doesNotMatch(csp,/unsafe-inline|unsafe-eval/);
assert.ok(["write","reset"].includes(process.argv[1]));
await request("guest","campaigns",401);
await request("guest","auth/login",403,{},"POST","https://foreign.invalid");
for (const user of ["gm","player"]) {
  assert.ok(credentials[user]?.length===32);
  await request(user,"auth/login",200,{login:user,password:credentials[user]});
}
const prefix="campaigns/1/";
const player = await request("player",prefix+"wiki",200);
assert.match(JSON.stringify(player),/Сущность во Тьме/);
assert.doesNotMatch(JSON.stringify(player),/Альбрехт|Совет хранителей/);
const gm=await request("gm",prefix+"wiki",200);
assert.match(JSON.stringify(gm),/Совет хранителей/);
assert.ok(!gm.pages.some(p=>p.slug==="probe"));
if(process.argv[1]==="write"){
  const data={slug:"probe",body:"First",frontmatter:{name:"Probe",category:"npc",visibility:"gm",approvalStatus:"approved"}};
  const pages=prefix+"pages";
  await request("player",pages,403,data);
  const created=await request("gm",pages,200,data);
  const edit={frontmatter:data.frontmatter,body:"Second",sha:created.sha};
  await request("player",pages+"/probe",403,edit,"PUT");
  const updated=await request("gm",pages+"/probe",200,edit,"PUT");
  assert.ok(updated.sha && updated.sha!==created.sha);
  await request("gm",pages+"/probe",409,{...edit,body:"Stale"},"PUT");
  const saved=(await request("gm",prefix+"wiki",200)).pages.find(p=>p.slug==="probe");
  assert.equal(saved.sha,updated.sha);
  assert.equal(saved.body.trim(),"Second");
  assert.ok(!(await request("player",prefix+"wiki",200)).pages.some(p=>p.slug==="probe"));
}
console.log("Preview checks passed", process.argv[1]);
