// Linux, Node 24. Start the actual M0 server on the latest clone, never the seed.
import assert from "node:assert/strict";
import {execFileSync, spawn, spawnSync} from "node:child_process";
import {createHash,randomUUID} from "node:crypto";
import {once} from "node:events";
import {renameSync,copyFileSync,cpSync,readdirSync,mkdirSync,mkdtempSync,readFileSync,unlinkSync,rmSync,writeFileSync} from "node:fs";
import {registerHooks} from "node:module";
import {createServer} from "node:net";
import {join,resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import Database from "better-sqlite3";
import {parse} from "yaml";
import {exerciseSettings,checkSettings} from "./m52-settings.mjs";
import {portraitPath,portraitChecks,checkPortrait,nativeChecks,fallbackChecks,restoredChecks} from "./m52-check.mjs";
import {browserChecks} from "./m5-browser.mjs";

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

process.umask(0o077);
const dir=mkdtempSync("/tmp/campaignrepo-m5-"), fixture=randomUUID();
const root=join(dir,"campaigns"), dbPath=join(dir,"clone.sqlite"), packs=join(dir,"packs.json");
const env={HOME:dir,PATH:process.env.PATH,CAMPAIGNREPO_ROOT:root,CAMPAIGNREPO_DB:dbPath};
const login="operator@example.test", password=randomUUID(), memberEmail="player@example.test", memberPassword=randomUUID();
let server,origin;
function setup(){
  mkdirSync(root);
  writeFileSync(join(dir,".disposable"),fixture);
  writeFileSync(packs,execFileSync(process.execPath,["scripts/m5-packs.cjs"],{env,maxBuffer:16<<20}));
  const seed=join(dir,"seed.sqlite");
  const db=new Database(seed);
  try{ migrate(db); }finally{ db.close(); }
  function bootstrap(){
    return spawnSync(process.execPath,[join(ref,"scripts/operator.mjs"),"bootstrap",login],
      {cwd:dir,input:password,env:{...env,CAMPAIGNREPO_DB:seed},timeout:15000,encoding:"utf8"});
  }
  assert.equal(bootstrap().status,0);
  assert.match(bootstrap().stderr,/Operator already provisioned/);
  copyFileSync(seed,dbPath);
}
async function native(options={}){
  assert.ok(!server);
  server=spawn(resolve("m3/server/target/debug/campaignrepo-reader"),[],{cwd:dir,env:{
    ...env,...options,M3_SYNTHETIC:"1",M5_SYNTHETIC:fixture,M5_PACKS:packs,M3_DIST:resolve("m3/web/dist")
  }});
  const [address]=await once(server.stdout,"data",{signal:AbortSignal.timeout(5000)});
  origin="http://"+address.toString().trim();
  assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
}
async function fallback(){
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
  for(const stream of [server.stdout,server.stderr])stream.resume();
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

// Both transitions drain the only writer and retain an offline copy of the
// newest state. Continue with the same paths recorded in campaigns.localPath.
function checkpoint(name){
  assert.ok(!server);
  const destination=join(dir,name+".sqlite");
  execFileSync(process.execPath,["scripts/maintenance.mjs",destination],{env});
  cpSync(root,join(dir,name),{recursive:true});
  const db=new Database(dbPath,{fileMustExist:true});
  try{
    assert.equal(db.pragma("journal_mode = DELETE",{simple:true}),"delete");
    assert.deepEqual(db.pragma("foreign_key_check"),[]);
    assert.equal(db.pragma("integrity_check",{simple:true}),"ok");
    assert.equal(db.pragma("user_version",{simple:true}),2);
  }finally{db.close()}
  assert.deepEqual(manifest(root),manifest(join(dir,name)));
  // Keep the stopped files. Start each successor from the verified latest backup
  // at identical localPath values. No seed replay or WAL sidecars from the old writer.
  renameSync(dbPath,join(dir,name+"-stopped.sqlite"));
  renameSync(root,join(dir,name+"-stopped"));
  copyFileSync(destination,dbPath);
  cpSync(join(dir,name),root,{recursive:true});
  assert.deepEqual(manifest(root),manifest(join(dir,name+"-stopped")));
  unlinkSync(dbPath+".maintenance");
}
function manifest(path,semantic=false){
  const out={};
  for(const entry of readdirSync(path,{recursive:true,withFileTypes:true})){
    if(entry.isDirectory())continue;
    assert.ok(entry.isFile());
    const file=join(entry.parentPath,entry.name);
    const data=readFileSync(file,semantic?"utf8":undefined);
    const frontmatter=semantic && data.match(/^---\n([\s\S]+?)\n---\n([\s\S]*)$/);
    out[file.slice(path.length)]=frontmatter?[parse(frontmatter[1]),frontmatter[2]]:
      createHash("sha256").update(data).digest("hex");
  }
  return out;
}
async function request(actor,path,method="GET",body,status=200,source=origin){
  const headers={"content-type":"application/json",origin:source};
  if(actor.cookie)headers.cookie=actor.cookie;
  const res=await fetch(origin+path,{method,headers,redirect:"manual",body:JSON.stringify(body),
    signal:AbortSignal.timeout(15000)});
  assert.equal(res.status,status,method+" "+path.replace(/invite_.*/,"[token]")+" returned "+res.status);
  const cookie=res.headers.get("set-cookie");
  if(cookie){
    assert.match(cookie,/HttpOnly/i);
    actor.cookie=cookie.split(";")[0];
  }
  if(res.ok && res.headers.get("content-type")==="image/png")return Buffer.from(await res.arrayBuffer());
  if(res.ok)return res.json();
  await res.arrayBuffer();
}
const signIn=(actor,login,password)=>request(actor,"/api/auth/login","POST",{login,password});
const admin={}, member={};
const accounts="/api/admin/users", campaigns="/api/campaigns";
const settings={mode:"local",gameType:"Custom",name:"Хроника: Тень"};
try{
  setup();
  await native();
  await request({},"/api/auth/login","POST",{login,password:randomUUID()},401);
  await signIn(admin,login,password);
  await request(admin,accounts,"POST",{email:memberEmail,name:"Player"},403,"https://example.invalid");
  writeFileSync(dbPath+".maintenance","test",{flag:"wx"});
  await request(admin,accounts,"POST",{email:memberEmail,name:"Player"},503);
  unlinkSync(dbPath+".maintenance");
  await request(admin,accounts,"POST",{email:memberEmail,name:"x".repeat(66000)},413);
  const provision=await request(admin,accounts,"POST",{email:memberEmail,name:"Player"});
  const userId=provision.users.find(u=>u.email===memberEmail).id;
  assert.ok((await signIn(member,memberEmail,provision.temporaryPassword)).mustChangePassword);
  await request(member,campaigns,"GET",undefined,403);
  const stale={...member};
  await request(member,"/api/auth/change-password","POST",{
    currentPassword:provision.temporaryPassword,newPassword:memberPassword
  });
  await request(stale,campaigns,"GET",undefined,401);
  await request(member,accounts,"GET",undefined,403);
  await browserChecks({origin,login,password,memberEmail});
  assert.equal((await request(member,campaigns)).campaigns.length,2);
  const {campaign}=await request(admin,campaigns,"POST",settings);
  const members=campaigns+"/"+campaign.id+"/admin/members", invites=members.replace("members","invites");
  await request(member,members,"GET",undefined,404);
  const issue=async()=> (await request(admin,invites,"POST",{role:"player"})).invites.find(i=>!i.revokedAt);
  const revoked=await issue();
  await request(admin,invites,"DELETE",{inviteId:revoked.id});
  await request(member,"/api/invites/"+revoked.token,"POST",{},400);
  const link="/api/invites/"+(await issue()).token;
  assert.equal((await request(member,link)).invite.campaignName,settings.name);
  assert.equal((await request(member,link,"POST",{})).campaignId,campaign.id);
  await request(member,link,"POST",{},400);
  await request(member,members,"GET",undefined,403);
  const board=await request(member,campaigns+"/"+campaign.id+"/investigation");
  assert.deepEqual(board.nodes,[]);
  await request(member,campaigns+"/"+campaign.id+"/pages/getting-started", "GET",undefined,404);
  const starter=manifest(join(root,campaign.repo),true);
  // Mutate only the stopped disposable media fixture, never the page or its journal.
  const image=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64");
  const publishedSha=createHash("sha1").update(image).digest("hex");
  async function setMedia(playerVisible,bytes){
    await stop();
    writeFileSync(join(root,campaign.repo,portraitPath),bytes);
    writeFileSync(join(root,campaign.repo,"wiki/media/media.json"),JSON.stringify({
      [portraitPath]:{playerVisible,publishedSha}
    }));
    await native();
  }
  await setMedia(true,image);
  const state=await nativeChecks({origin,admin,member,userId,request,campaign,login,password,memberEmail,memberPassword});
  const portrait={admin,member,userId,request,campaign,state};
  await portraitChecks(portrait,image);
  await setMedia(false,image);
  await checkPortrait(portrait);
  await setMedia(true,Buffer.concat([image,Buffer.from("changed")]));
  await checkPortrait(portrait);
  await setMedia(true,image);
  await checkPortrait(portrait,image);
  await exerciseSettings({admin,member,campaign,request});
  const detail=campaigns+"/"+campaign.id+"/pages/";
  const extra=await request(admin,detail.slice(0,-1),"POST",{
    slug:"temporary",frontmatter:{name:"Temporary",category:"npc",visibility:"players",keyLinks:["Witness"],
      relationships:[{target:"Witness",type:"secret",label:"GM-only link"}],parent:"Witness"},
    body:'Public :::secret group="Ночь"NightMarker :::gmNeverDisclose::::::'
  });
  const temp=detail+extra.slug;
  const publicPage=(await request(member,temp)).page;
  assert.deepEqual(publicPage.frontmatter.keyLinks,[]);
  assert.deepEqual(publicPage.frontmatter.relationships,[]);
  assert.equal(publicPage.frontmatter.parent,undefined);
  assert.doesNotMatch(JSON.stringify(publicPage),/NightMarker|NeverDisclose|GM-only link/);
  await request(member,temp,"DELETE",{sha:extra.sha},403);
  await request(admin,temp,"DELETE",{},428);
  await request(admin,temp,"DELETE",{sha:"stale"},409);
  await request(admin,members,"PATCH",{userId,expectedGroups:"[]",groups:["Ночь"]});
  const scoped=(await request(member,temp)).page;
  assert.match(scoped.content,/NightMarker/);
  assert.doesNotMatch(scoped.content,/NeverDisclose/);
  const shared=await request(member,campaigns+"/"+campaign.id+"/investigation");
  assert.deepEqual(shared.nodes.find(n=>n.slug===extra.slug).keyLinks,[]);
  assert.doesNotMatch(JSON.stringify(shared),/NightMarker|NeverDisclose|GM-only link/);
  assert.doesNotMatch(JSON.stringify(await request(admin,temp+"?mode=player")),/NightMarker/);
  assert.equal((await request(admin,temp,"DELETE",{sha:extra.sha})).ok,true);
  await request(admin,temp,"GET",undefined,404);
  await request(admin,members,"PATCH",{userId,expectedGroups:"[]",groups:["День"]},409);
  await request(admin,accounts,"PATCH",{action:"set-disabled",userId,disabled:true});
  await request(member,campaigns,"GET",undefined,401);
  await request(admin,members,"PATCH",{userId,role:"owner"},400);
  await request(admin,accounts,"PATCH",{action:"set-disabled",userId,disabled:false});
  await request(member,campaigns,"GET",undefined,401);
  await signIn(member,memberEmail,memberPassword);
  await request(admin,members,"PATCH",{userId,role:"gm"});
  const gmWiki=await request(member,campaigns+"/"+campaign.id+"/wiki");
  assert.ok(gmWiki.templates.length && gmWiki.pages.some(p=>p.slug===state.slug));
  await request(member,campaigns+"/"+campaign.id+"/pages/"+state.slug,"PUT",
    {sha:"stale",frontmatter:{name:"Stale GM"},body:"stale"},409);
  await request(member,invites,"POST",{role:"gm"},400);
  await request(member,members,"PATCH",{userId,role:"owner"},403);
  await request(admin,members,"PATCH",{userId,role:"owner"});
  const before=await request(member,members);
  assert.equal(before.campaign.userId,userId);
  assert.equal(before.members[0].groups,'["Ночь"]');
  const view=await request(member,campaigns);
  await stop();
  checkpoint("rust");
  const original=manifest(root);

  await fallback();
  assert.deepEqual(await request(member,members),before);
  assert.deepEqual(await request(member,campaigns),view);
  assert.equal((await request(member,invites)).invites.find(i=>i.acceptedBy)?.acceptedBy,userId);
  await signIn(member,memberEmail,memberPassword);
  await checkSettings({actor:member,campaign,request});
  await fallbackChecks({admin,member,request,campaign,state});
  await request(member,members,"PATCH",{userId:campaign.userId,role:"owner"});
  await request(admin,members,"DELETE",{userId});
  await request(member,members,"GET",undefined,404);
  const after=await request(admin,members);
  const {campaign:legacy}=await request(member,campaigns,"POST",settings);
  const updated=await request(member,campaigns);
  assert.equal(updated.campaigns.length,3);
  await stop();
  checkpoint("fallback");
  const files=manifest(root);
  const editedPath="/"+campaign.repo+"/wiki/pages/"+state.slug+".md";
  for(const [name,hash] of Object.entries(original)){
    if(name===editedPath || name==="/"+campaign.repo+"/wiki/search/index.json")continue;
    assert.equal(files[name],hash,name);
  }
  assert.notEqual(files[editedPath],original[editedPath]);
  assert.deepEqual(starter,manifest(join(root,legacy.repo),true));

  await native();
  await checkSettings({actor:admin,campaign,request});
  await restoredChecks({admin,member,request,campaign,state});
  assert.deepEqual(await request(admin,members),after);
  await request(member,members,"GET",undefined,404);
  assert.deepEqual(await request(member,campaigns),updated);
  await request(member,campaigns,"POST",{...settings,name:"После возврата"});
  assert.equal((await request(member,campaigns)).campaigns.length,4);
  await stop();
  checkpoint("returned");
  const returned=manifest(root);
  for(const [name,hash] of Object.entries(files))assert.equal(returned[name],hash,name);
  // A page rename alone must never be mistaken for a committed multi-file save.
  const interrupted="m52-interrupted";
  const endpoint=campaigns+"/"+campaign.id+"/pages";
  await native({M52_INTERRUPT_AFTER_PAGE:interrupted});
  const exit=once(server,"exit",{signal:AbortSignal.timeout(15000)});
  await assert.rejects(request(admin,endpoint,"POST",{name:interrupted,category:"npc",content:"Recovered text"}),/fetch failed/);
  assert.equal((await exit)[0],86);
  server=null;
  function pending(){
    const db=new Database(dbPath,{readonly:true,fileMustExist:true});
    try{return db.prepare("SELECT count(*) n FROM write_operations WHERE state!='applied'").get().n}
    finally{db.close()}
  }
  assert.equal(pending(),1);
  const manifestPath=join(root,campaign.repo,".campaignrepo/index.json");
  const manifestCount=()=>JSON.parse(readFileSync(manifestPath,"utf8")).pages.filter(p=>p.path==="wiki/pages/"+interrupted+".md").length;
  assert.equal(manifestCount(),0);
  await native();
  await request(admin,endpoint,"GET",undefined,503);
  await request(admin,endpoint,"POST",{name:"refused",category:"npc"},503);
  await stop();
  // Recover the pending intent with the pinned writer before taking an M2 checkpoint.
  await fallback();
  assert.equal((await request(admin,endpoint+"/"+interrupted)).page.content.trim(),"Recovered text");
  await stop();
  assert.equal(pending(),0);
  assert.equal(manifestCount(),1);
  checkpoint("recovered");
  await native();
  const recovered=(await request(admin,endpoint+"/"+interrupted)).page;
  assert.equal(recovered.content.trim(),"Recovered text");
  await request(admin,endpoint,"POST",{name:interrupted,category:"npc"},409);
  await stop();
  assert.equal(manifestCount(),1);
  console.log("M5.2 interrupted create recovered exactly once through the pinned writer");
  await native({M52_INTERRUPT_AFTER_PAGE:interrupted});
  const remove=endpoint+"/"+interrupted;
  assert.equal((await request(admin,remove+"/watch","POST",{})).watching,true);
  const stopped=once(server,"exit",{signal:AbortSignal.timeout(15000)});
  await assert.rejects(request(admin,remove,"DELETE",{sha:recovered.sha}),/fetch failed/);
  assert.equal((await stopped)[0],86);
  server=null;
  assert.equal(pending(),1);
  assert.equal(manifestCount(),1);
  await fallback();
  await request(admin,remove,"GET",undefined,404);
  assert.equal((await request(admin,remove+"/watch")).watching,false);
  await stop();
  assert.equal(pending(),0);
  assert.equal(manifestCount(),0);
  checkpoint("deleted");
  await native();
  await request(admin,remove,"GET",undefined,404);
  await checkSettings({actor:admin,campaign,request});
  await restoredChecks({admin,member,request,campaign,state});
  await stop();
  console.log("Interrupted deletion recovered without ghost page or watch");
  console.log("M5 local auth, browser, membership, invites and Rust → M0 → Rust passed");
}finally{
  await stop();
  rmSync(dir,{recursive:true,force:true});
}
