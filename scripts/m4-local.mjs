// Linux, Node 24. Start the actual M0 server on the latest clone, never the seed.
import assert from "node:assert/strict";
import {execFileSync, spawn, spawnSync} from "node:child_process";
import {createHash,randomUUID} from "node:crypto";
import {once} from "node:events";
import {copyFileSync,cpSync,mkdirSync,mkdtempSync,readFileSync,unlinkSync,rmSync,writeFileSync} from "node:fs";
import {registerHooks} from "node:module";
import {createServer} from "node:net";
import {join,resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import Database from "better-sqlite3";
import {parse} from "yaml";

const pin="253e3e465148e5fdc6500ef1ce312f216674a36b";
assert.equal(process.argv.length,3,"Pass the clean pinned fallback checkout");
const ref=resolve(process.argv[2]);
const git=(...args)=>execFileSync("git",args,{cwd:ref,encoding:"utf8"}).trim();
assert.equal(git("rev-parse","HEAD"),pin);
assert.equal(git("status","--porcelain","--untracked-files=no"),"");
const migrations=new URL("../lib/migrations.ts",import.meta.url);
assert.equal(git("show","HEAD:lib/migrations.ts"),readFileSync(migrations,"utf8").trim());
const hooks=registerHooks({load(url,ctx,next){
  return next(url,url===migrations.href?{...ctx,format:"module-typescript"}:ctx);
}});
const {migrate}=await import(migrations.href);
hooks.deregister();
const binary=resolve("m3/server/target/debug/m4_local");
const sha=bytes=>createHash("sha1").update(bytes).digest("hex");
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
const extra={unknown:["не потерять",123,true],future:{revision:42}};
const media=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64");

const secondImage=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAE0lEQVQImWP4z8DwnwGM/zMwAAAf7gP9qS/A4gAAAABJRU5ErkJggg==","base64");

async function drill(cut){
  const dir=mkdtempSync("/tmp/campaignrepo-m4-"),fixture=randomUUID(),repo=randomUUID();
  const root=join(dir,"campaigns"),dbPath=join(dir,"clone.sqlite");
  const seed=join(dir,"seed.sqlite"),original=join(dir,"seed"),wiki=join(root,repo,"wiki");
  const tokens=Array.from({length:7},()=>randomUUID());
  const alias="person-"+randomUUID(),player=3;
  const page=slug=>join(wiki,"pages",slug+".md");
  const env={PATH:process.env.PATH,HOME:dir};
  let server,origin,logs="";
  function setup(){
    writeFileSync(join(dir,".disposable"),fixture);
    const db=new Database(seed);
    migrate(db);
    for(let id=1;id<=6;id++){
      db.prepare("INSERT INTO users(id,email,name,passwordHash) VALUES(?,?,?,'x')").run(id,id+"@example.test","Viewer"+id);
      db.prepare("INSERT INTO sessions(token,userId,expiresAt) VALUES(?,?,'2099-01-01')").run(tokens[id],id);
    }
    db.prepare("INSERT INTO campaigns(id,userId,name,owner,repo,gameType,storageBackend,localPath) VALUES(1,1,'Fixture','local',?,'Custom','local',?)").run(repo,join(root,repo));
    for(let id=1;id<=6;id++){
      db.prepare("INSERT INTO campaign_memberships(id,campaignId,userId,role) VALUES(?,1,?,?)").run(id,id,id===1?"owner":id===2?"gm":"player");
    }
    for(const id of [5,6]){
      db.prepare("INSERT INTO api_tokens(userId,campaignId,name,tokenHash) VALUES(?,1,'test',?)").run(id,randomUUID());
      db.prepare("INSERT INTO notifications(userId,campaignId,type,title) VALUES(?,1,'test','test')").run(id);
      db.prepare("INSERT INTO page_watches(userId,campaignId,slug) VALUES(?,1,'other')").run(id);
      db.prepare("INSERT INTO campaign_invites(campaignId,token,role,createdBy) VALUES(1,?,'player',?)").run(randomUUID(),id);
    }
    db.close();
    const files=join(original,repo,"wiki");
    for(const sub of ["pages","media"])mkdirSync(join(files,sub),{recursive:true});
    const grants={};
    for(const slug of ["Albrecht","Elena"]){
      const cover="wiki/media/"+slug+".png";
      const fm={name:slug,category:"npc",visibility:"players",approvalStatus:"approved",entityId:"stable-"+slug,cover,extra,
        ...(slug==="Albrecht"?{playerName:"Фигура",playerId:alias,playerDescription:"О мосте"}:{})};
      writeFileSync(join(files,"pages",slug+".md"),"---\n"+JSON.stringify(fm)+"\n---\n\nBody "+slug+"\n");
      const image=slug==="Elena"?secondImage:media;
      writeFileSync(join(files,"media",slug+".png"),image);
      grants[cover]={playerVisible:true,publishedSha:sha(image)};
    }
    writeFileSync(join(files,"media/media.json"),JSON.stringify(grants));
    copyFileSync(seed,dbPath);
    cpSync(original,root,{recursive:true});
  }
  function read(fn){
    const db=new Database(dbPath,{readonly:true,fileMustExist:true});
    try{return fn(db)}finally{db.close()}
  }
  const schema=()=>read(db=>db.prepare("SELECT type,name,sql FROM sqlite_master ORDER BY type,name").all());
  const events=()=>read(db=>db.prepare("SELECT * FROM investigation_events ORDER BY seq").all());
  function checkRevoked(id){
    read(db=>{
      for(const table of ["campaign_memberships","page_watches","notifications","api_tokens"]){
        assert.equal(db.prepare("SELECT 1 FROM "+table+" WHERE userId=? AND campaignId=1").get(id),undefined);
      }
      assert.ok(db.prepare("SELECT revokedAt FROM campaign_invites WHERE createdBy=?").get(id).revokedAt);
    });
  }
  const request=(viewer,op,command)=>({fixture,campaign:1,session:tokens[viewer],viewer,op,command});
  function rust(req,denied=false){
    assert.ok(!server);
    const result=spawnSync(binary,[],{env,cwd:dir,input:JSON.stringify(req),encoding:"utf8",timeout:5000});
    assert.equal(result.status,denied?1:0,req.op+" "+result.stderr);
    if(!denied)return JSON.parse(result.stdout);
    assert.equal(result.stderr.trim(),"M4 command refused");
  }
  async function interrupt(req,phase){
    assert.ok(!server);
    const child=spawn(binary,[],{env:{...env,M4_STOP:phase},cwd:dir});
    const exit=once(child,"exit");
    child.stdin.end(JSON.stringify(req));
    try{
      const [line]=await once(child.stdout,"data",{signal:AbortSignal.timeout(5000)});
      assert.equal(line.toString().trim(),"checkpoint "+phase);
    }finally{
      child.kill("SIGKILL");
      const [,signal]=await exit;
      assert.equal(signal,"SIGKILL");
    }
  }
  async function start(){
    assert.ok(!server);
    const socket=createServer().listen(0,"127.0.0.1");
    await once(socket,"listening");
    const port=socket.address().port;
    await new Promise(done=>socket.close(done));
    origin="http://127.0.0.1:"+port;
    server=spawn(process.execPath,[join(ref,".next/standalone/server.js")],{cwd:dir,env:{
      ...env,HOSTNAME:"127.0.0.1",PORT:String(port),APP_URL:origin,NODE_ENV:"production",NEXT_TELEMETRY_DISABLED:"1",
      CAMPAIGNREPO_DB:dbPath,CAMPAIGNREPO_ROOT:root
    }});
    for(const stream of [server.stdout,server.stderr])stream.on("data",chunk=>{logs+=chunk});
    for(let i=0;i<100;i++){
      if((await fetch(origin+"/api/health/ready",{signal:AbortSignal.timeout(1500)}).catch(()=>null))?.ok)return;
      await delay(100);
    }
    throw Error("Pinned server failed readiness");
  }
  async function stop(){
    if(!server)return;
    const child=server;
    server=null;
    if(child.exitCode!==null)throw Error("Unexpected server exit");
    const exit=once(child,"exit");
    child.kill("SIGTERM");
    const timer=setTimeout(()=>child.kill("SIGKILL"),10000);
    try{assert.notEqual((await exit)[1],"SIGKILL")}finally{clearTimeout(timer)}
  }
  const base="/api/campaigns/1",board=base+"/investigation";
  async function http(user,path,method="GET",body,status=200,headers={}){
    const res=await fetch(origin+path,{method,redirect:"manual",signal:AbortSignal.timeout(5000),
      headers:{cookie:"campaignrepo_session="+tokens[user],origin,"content-type":"application/json","x-board-viewer":String(user),...headers},
      body:body&&JSON.stringify(body)});
    assert.equal(res.status,status,method+" "+path+" returned "+res.status);
    return res.headers.get("content-type")?.includes("application/json")?res.json():Buffer.from(await res.arrayBuffer());
  }
  async function verifyReader(views){
    // Never move a running writer's DB behind its back. The previous process has exited.
    assert.ok(!server);
    const snapshot=join(dir,"latest.sqlite");
    execFileSync(process.execPath,["scripts/maintenance.mjs",snapshot],{
      env:{...env,CAMPAIGNREPO_DB:dbPath},timeout:5000
    });
    const before=digest(readFileSync(snapshot));
    server=spawn(resolve("m3/server/target/debug/campaignrepo-reader"),[],{cwd:dir,env:{
      ...env,M3_SYNTHETIC:"1",M3_DIST:resolve("m3/web/dist"),CAMPAIGNREPO_ROOT:root,
      CAMPAIGNREPO_DB:snapshot,CAMPAIGNREPO_READ_ONLY:"1"
    }});
    const [address]=await once(server.stdout,"data",{signal:AbortSignal.timeout(5000)});
    assert.match(address.toString().trim(),/^127[.]0[.]0[.]1:[0-9]+$/);
    origin="http://"+address.toString().trim();
    for(const [index,id] of [2,3,4].entries())assert.deepEqual(await http(id,board),views[index]);
    for(const id of [5,6])await http(id,board,"GET",undefined,404);
    for(const name of ["Albrecht","Elena","~portrait/"+alias]){
      const suffix=name.startsWith("~")?".jpg":".png";
      await http(3,"/campaign-media/1/"+name+suffix,"GET",undefined,404);
    }
    await http(3,board,"POST",{},503);
    await stop();
    assert.equal(digest(readFileSync(snapshot)),before);
    unlinkSync(dbPath+".maintenance");
  }
  const inspect=id=>rust(request(id,"inspect"));
  const note={source:alias,kind:"note",text:"Rust-private",tags:["#След"],audience:"author",recipients:[],retryId:randomUUID()};
  const create=request(player,"board",note);
  const move={action:"move",source:alias,x:221,y:-52,revision:0,retryId:randomUUID()};
  const layout=request(player,"board",move);
  const revoke=request(1,"revoke",{userId:5,membershipId:5,retryId:randomUUID()});
  try{
    setup();
    const initial=digest(readFileSync(seed)),structure=schema();
    const hide=request(2,"hide",{slug:"Albrecht",sha:sha(readFileSync(page("Albrecht"))),retryId:randomUUID()});
    rust({...hide,viewer:3,session:tokens[3]},true);
    rust({...revoke,viewer:3,session:tokens[3]},true);
    rust({...layout,viewer:4},true);
    rust({...layout,campaign:2},true);
    await interrupt(create,"transaction");
    assert.equal(events().length,0);
    await interrupt(create,"commit");
    const receipt=rust(create);
    assert.equal(receipt.id,note.retryId);
    assert.deepEqual(rust(create),receipt);
    rust({...create,command:{...note,text:"Different"}},true);
    const moved=rust(layout);
    assert.equal(inspect(4).entries.length,0);
    rust(layout,true);
    const committed=events();
    assert.equal(committed.length,2);
    assert.equal(committed[0].revision,receipt.revision);
    assert.equal(committed[0].actorId,player);
    assert.ok(Date.parse(JSON.parse(committed[0].snapshot).updatedAt));
    rust({...revoke,command:{...revoke.command,membershipId:6}},true);
    await interrupt(revoke,"transaction");
    assert.equal(inspect(5).viewerId,5);
    rust(revoke);rust(revoke);
    checkRevoked(5);
    rust(request(5,"inspect"),true);
    assert.ok(inspect(3).nodes.find(n=>n.slug===alias).image);
    rust({...hide,command:{...hide.command,sha:"stale"}},true);
    await interrupt(hide,cut);
    const state=read(db=>db.prepare("SELECT * FROM write_operations WHERE operationId=?").get(hide.command.retryId));
    assert.equal(state.state,cut==="commit"?"applied":"pending");
    assert.equal(sha(readFileSync(page("Albrecht")))===hide.command.sha,cut==="intent");
    if(cut!=="commit"){
      assert.equal(state.requestHash,digest(state.payload));
      rust(request(3,"inspect"),true);
    }
    const startTime=performance.now();
    await start();
    const ready=performance.now();
    const rustView=await http(3,board);
    assert.equal(rustView.entries[0].text,note.text);
    assert.deepEqual(rustView.entries[0].tags,["След"]);
    assert.equal(rustView.positions[0].revision,moved.revision);
    assert.equal(rustView.positions[0].x,221);
    assert.ok(!rustView.nodes.find(n=>n.slug===alias).image);
    assert.equal((await http(4,board)).entries.length,0);
    assert.deepEqual(await http(3,"/campaign-media/1/Elena.png"),secondImage);
    assert.ok(!JSON.stringify(rustView).includes("Albrecht"));
    assert.equal((await http(2,board)).entries.length,1);
    await http(5,board,"GET",undefined,404);
    await http(3,"/campaign-media/1/Albrecht.png","GET",undefined,404);
    await http(3,"/campaign-media/1/~portrait/"+alias+".jpg","GET",undefined,404);
    assert.deepEqual(events(),committed);
    const persisted=readFileSync(page("Albrecht"),"utf8");
    assert.equal(digest(JSON.stringify([{path:"wiki/pages/Albrecht.md",content:persisted,expectedSha:hide.command.sha}])),state.requestHash);
    await stop();
    assert.deepEqual(inspect(3),rustView);
    const replay=rust(hide);
    assert.equal(replay.sha,sha(persisted));
    await start();
    assert.deepEqual(await http(3,board),rustView);
    const next={action:"move",source:alias,x:501,y:670,revision:moved.revision};
    await http(3,board,"POST",next);
    await http(3,board,"POST",next,409);
    await http(3,board,"POST",{source:alias,kind:"note",audience:"author",recipients:[],text:"Fallback-private",tags:["Город"]});
    const detail=base+"/pages/Elena";
    const {page:prior}=await http(2,detail);
    const update={sha:prior.sha,frontmatter:{...prior.frontmatter,hidePortraitFromPlayers:true},content:prior.content};
    await http(2,detail,"PUT",update,200,{"idempotency-key":randomUUID()});
    await http(2,detail,"PUT",update,409);
    await http(1,base+"/admin/members","DELETE",{userId:6});
    await http(6,board,"GET",undefined,404);
    const views=await Promise.all([2,3,4].map(id=>http(id,board)));
    assert.equal(views[1].entries.length,2);
    assert.equal(views[2].entries.length,0);
    await stop();
    const back=performance.now();
    await verifyReader(views);
    for(const [index,id] of [2,3,4].entries())assert.deepEqual(inspect(id),views[index]);
    for(const id of [5,6]){
      checkRevoked(id);
      rust(request(id,"inspect"),true);
    }
    const returned=performance.now();
    assert.deepEqual(rust(create),receipt);
    const records=events();
    assert.equal(records.length,4);
    assert.deepEqual(records.slice(0,2),committed);
    assert.deepEqual(views[1].entries.map(e=>e.text),["Fallback-private","Rust-private"]);
    assert.equal(views[1].positions[0].x,501);
    assert.ok(views[1].nodes.every(n=>!n.image));
    for(const name of ["Albrecht","Elena"]){
      const raw=readFileSync(page(name),"utf8");
      const fm=parse(raw.split("---\n")[1]);
      assert.equal(fm.hidePortraitFromPlayers,true);
      assert.equal(fm.entityId,"stable-"+name);
      assert.deepEqual(fm.extra,extra);
      assert.ok(raw.endsWith("Body "+name+"\n"));
      assert.ok(!raw.includes("-private"));
    }
    const fileState=()=>["Albrecht","Elena"].map(name=>digest(readFileSync(page(name))));
    const priorFiles=fileState();
    assert.deepEqual(readFileSync(join(wiki,"media/Albrecht.png")),media);
    assert.deepEqual(readFileSync(join(wiki,"media/Elena.png")),secondImage);
    const finalMove=request(3,"board",{...move,x:800,revision:views[1].positions[0].revision,retryId:randomUUID()});
    rust(finalMove);
    const expected=inspect(3);
    await start();
    assert.deepEqual(await http(3,board),expected);
    for(const id of [5,6])await http(id,board,"GET",undefined,404);
    await stop();
    assert.deepEqual(fileState(),priorFiles);
    assert.equal(events().length,5);
    assert.deepEqual(events().slice(0,4),records);
    assert.deepEqual(schema(),structure);
    for(const name of ["Albrecht","Elena"]){
      assert.ok(!readFileSync(join(original,repo,"wiki/pages",name+".md"),"utf8").includes("hidePortraitFromPlayers"));
    }
    read(db=>{
      assert.equal(db.pragma("integrity_check",{simple:true}),"ok");
      assert.deepEqual(db.pragma("foreign_key_check"),[]);
      assert.equal(db.pragma("user_version",{simple:true}),2);
      assert.equal(db.prepare("SELECT count(*) n FROM write_operations WHERE state!='applied' OR payload IS NOT NULL").get().n,0);
      assert.equal(db.prepare("SELECT count(*) n FROM write_operations WHERE operationId=?").get(hide.command.retryId).n,1);
    });
    assert.equal(digest(readFileSync(seed)),initial);
    assert.ok(![...tokens,note.text,"Fallback-private"].some(v=>logs.includes(v)));
    console.log(cut,"passed",{fallbackReadyMs:Math.round(ready-startTime),rustVerificationMs:Math.round(returned-back)});
  }finally{
    try{await stop()}finally{rmSync(dir,{recursive:true,force:true})}
  }
}
for(const cut of ["intent","rename","commit"])await drill(cut);
