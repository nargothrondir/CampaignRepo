"""M0 only. Exercise a pinned local image with disposable volumes and no network."""
import json
import secrets
import subprocess
from contextlib import ExitStack
from pathlib import Path

IMAGE = "sha256:3ff98d170a487bc75ae91fb165f1d353e73897bb9efa0bf2464f5b0285ab1369"
PROBE = r"""
const assert = require("node:assert/strict");
const db = require("better-sqlite3")(process.env.CAMPAIGNREPO_DB, {readonly:true});
const hash = value => require("node:crypto").createHash("sha256").update(value).digest("hex");
const origin = process.env.APP_URL;
const login = "m0@example.test";
const password = require("fs").readFileSync(0,"utf8").trim();
const first = process.argv[1] === "seed";
let cookie = "";
async function get(path, body, status=200, extra={}) {
  const res = await fetch(origin + path, {method:body?"POST":"GET",redirect:"error",
    headers:{origin,cookie,"content-type":"application/json",...extra},
    body:body && JSON.stringify(body),signal:AbortSignal.timeout(10000)});
  assert.equal(res.status,status,path);
  if(res.headers.has("set-cookie")) cookie = res.headers.get("set-cookie").split(";")[0];
  if(status === 200) return res.json();
}
(async()=>{
  assert.notEqual(process.getuid(),0);
  assert.equal((await get("/api/health/ready")).ready,true);
  await get("/api/health/live");
  await get("/api/campaigns/1/investigation",null,401);
  await get("/api/auth/login",{login,password});
  const base="/api/campaigns/1";
  if(first){
    const {campaign}=await get("/api/campaigns",{name:"M0",mode:"local",gameType:"Custom"});
    assert.equal(campaign.id,1);
    await get(base+"/pages",{name:"Альбрехт",category:"npc",visibility:"players",content:"M0"});
  }
  const url=base+"/investigation";
  const board=await get(url);
  assert.equal(board.nodes[0].name,"Альбрехт");
  const move={action:"move",source:board.nodes[0].slug,x:123,y:456,revision:0};
  const headers={"X-Board-Viewer":String(board.viewerId)};
  if(first) await get(url,move,200,headers);
  await get(url,move,409,headers);
  const current=await get(url);
  assert.equal(current.positions.length,1);
  assert.equal(current.positions[0].x,123);
  assert.equal(current.positions[0].y,456);
  assert.equal(current.history.length,1);
  assert.equal(db.pragma("user_version",{simple:true}),2);
  assert.equal(db.pragma("integrity_check",{simple:true}),"ok");
  assert.deepEqual(db.pragma("foreign_key_check"),[]);
  const schema=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name").all();
  console.log(JSON.stringify({schemaSha256:hash(JSON.stringify(schema)),schemaVersion:2,
    sqlite:db.prepare("SELECT sqlite_version() v").get().v,node:process.version,uid:process.getuid(),
    licenseSha256:hash(require("fs").readFileSync("LICENSE")),root:process.env.CAMPAIGNREPO_ROOT,
    file:process.env.CAMPAIGNREPO_DB}));
})().catch(e=>{console.error(e);process.exitCode=1});
"""

def docker(*args, data=None):
    return subprocess.check_output(["docker",*args],input=data,text=True,timeout=90).strip()

def check():
    password = secrets.token_hex(24)
    with ExitStack() as cleanup:
        mounts = []
        for folder in ("data","campaigns"):
            volume = docker("volume","create")
            cleanup.callback(docker,"volume","rm",volume)
            mounts.extend(["--volume",volume+":/app/"+folder])
        results = []
        for step in ("seed","reopen"):
            cid = docker("run","-d","--pull=never","--network=none","--read-only",
                         "--init","--cap-drop=ALL","--security-opt=no-new-privileges",
                         "--tmpfs","/tmp:rw,nosuid,nodev,noexec,mode=1777",
                         "--tmpfs","/app/.next/cache:uid=1000,gid=1000,mode=0700",
                         "-e","APP_URL=http://127.0.0.1:3000","-e","SECURE_COOKIES=false",
                         *mounts, IMAGE)
            try:
                run = ["exec","-i",cid,"node"]
                docker(*run,"-e", """(async()=>{for(let n=0;n<150;n++){
                    if((await fetch(process.env.APP_URL+"/api/health/ready").catch(()=>null))?.ok)return;
                    await new Promise(r=>setTimeout(r,200))}process.exit(1)})()""")
                if step == "seed":
                    docker(*run,"scripts/operator.mjs","bootstrap","m0@example.test",data=password)
                results.append(json.loads(docker(*run,"-e",PROBE,step,data=password)))
                docker("stop","-t","30",cid)
            finally:
                docker("rm","-f",cid)
        if results[0] != results[1]:
            raise RuntimeError("Runtime changed across recreation")
        observed = dict(results[0], image=IMAGE)
        pinned = Path(__file__).resolve().parents[1] / "docs/m0/runtime.json"
        if observed != json.loads(pinned.read_text()):
            raise RuntimeError("Runtime differs from docs/m0/runtime.json")
        print(json.dumps(observed, indent=2))

if __name__ == "__main__":
    check()
