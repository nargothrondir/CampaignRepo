// Both HTTP servers are spawned here. There is no option to target a live service.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createHash, randomUUID} from "node:crypto";
import {once} from "node:events";
import {mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync, readFileSync, readdirSync, statSync} from "node:fs";
import {createServer} from "node:net";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import Database from "better-sqlite3";
import { registerHooks } from "node:module";
import {browserChecks} from "./m3-browser.mjs";

const migrations=new URL("../lib/migrations.ts",import.meta.url);
const hooks=registerHooks({load(url,context,next){
  return next(url,url===migrations.href?{...context,format:"module-typescript"}:context);
}});
const {migrate}=await import(migrations.href);
hooks.deregister();
const dir=mkdtempSync(join(tmpdir(),"campaignrepo-m3-"));
const root=join(dir,"campaigns"),source=join(dir,"reference.sqlite"),copy=join(dir,"candidate.sqlite");
const hidden="HiddenAlbrecht",alias="Фигура в тени",slug="person-"+randomUUID();
const tokens=Array.from({length:8},()=>randomUUID());
const children=[];
let logs="",checks=0;
function seed(){
 const db=new Database(source);
 migrate(db);
 for(let id=1;id<=7;id++){
  db.prepare("INSERT INTO users(id,name,email,passwordHash,disabled) VALUES(?,?,?,'x',?)").run(id,"Viewer"+id,id+"@example.test",Number(id===6));
  db.prepare("INSERT INTO sessions(token,userId,expiresAt) VALUES(?,?,?)").run(tokens[id],id,id===5?"2000-01-01":"2099-01-01");
 }
 db.prepare("UPDATE users SET mustChangePassword=1 WHERE id=7").run();
 for(const id of [1,2]){
  const repo=randomUUID(),path=join(root,repo),wiki=join(path,"wiki");
  for(const sub of ["media","pages"])mkdirSync(join(wiki,sub),{recursive:true});
  db.prepare("INSERT INTO campaigns(id,userId,name,owner,repo,gameType,storageBackend,localPath,createdAt) VALUES(?,1,?,'local',?,'Custom','local',?,?)")
    .run(id,id===1?"First":"Second",repo,path,"2026-01-0"+id);
  for(const [user,role] of [[1,"owner"],[2,"gm"],[id===1?3:4,"player"],[5,"player"],[6,"player"]]){
    db.prepare("INSERT INTO campaign_memberships(campaignId,userId,role) VALUES(?,?,?)").run(id,user,role);
  }
  const grants={};
  for(const file of ["allowed.png","hidden.png","stale.png"]){
   const bytes=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64");
   writeFileSync(join(wiki,"media",file),bytes);
   grants["wiki/media/"+file]={playerVisible:true,publishedSha:file==="stale.png"?"expired":createHash("sha1").update(bytes).digest("hex")};
  }
  writeFileSync(join(wiki,"media/media.json"),JSON.stringify(grants));
  function page(key,fm,text=""){
   const data={visibility:"players",approvalStatus:"approved",category:"npc",name:key,...fm};
   writeFileSync(join(wiki,"pages",key+".md"),"---\n"+JSON.stringify(data)+"\n---\n\n"+text);
  }
  page(hidden,{playerName:id===1?alias:"Другой псевдоним",playerId:slug,playerDescription:"На мосту",entityId:"stable",cover:"wiki/media/hidden.png",hidePortraitFromPlayers:true},hidden);
  page("Агата",{cover:"wiki/media/allowed.png",tags:["улика"],aliases:["Агата М."]},"[[HiddenAlbrecht|Secret label]] [[Vault]] :::gm:::secret Nested :::"+hidden+":::");
  page("Борис",{playerName:"Вестник",playerId:"person-11111111-1111-4111-8111-111111111111",cover:"wiki/media/allowed.png"});
  page("Vault",{visibility:"gm"},hidden);
  page("Unapproved",{approvalStatus:"draft"},hidden);
 }
 const add=db.prepare("INSERT INTO investigation_events(campaignId,originalCampaignId,entryId,revision,actorId,actor,action,snapshot) VALUES(1,1,?,?,2,'Viewer2','create',?)");
 for(const [i,audience] of ["all","author","selected"].entries()){
  const id=randomUUID();
  add.run(id,i+1,JSON.stringify({id,revision:i+1,source:"entity:stable",target:"slug:Агата",color:"red",kind:"note",tags:["вечер"],text:i===1?"PrivateBoardMarker":"Note "+i,authorId:2,author:"Viewer2",audience,recipients:i===2?[3]:[],updatedAt:"2026-01-01T12:34:00Z"}));
 }
 add.run("layout:entity:stable",4,JSON.stringify({x:140,y:210,updatedAt:"2026-01-01T12:35:00Z"}));
 db.close();
 copyFileSync(source,copy);
}
function digest(){
 const h=createHash("sha256");
 for(const file of readdirSync(dir,{recursive:true}).sort()){
  const path=join(dir,file);
  if(statSync(path).isFile())h.update(file).update(readFileSync(path));
 }
 return h.digest("hex");
}
function launch(argv,extra){
 const env={PATH:process.env.PATH,NODE_ENV:"production",NEXT_TELEMETRY_DISABLED:"1",CAMPAIGNREPO_ROOT:root,CAMPAIGNREPO_READ_ONLY:"1",...extra};
 const child=spawn(argv[0],argv.slice(1),{env});
 children.push(child);
 for(const stream of [child.stdout,child.stderr])stream.on("data",data=>{logs+=data.toString()});
 return child;
}
async function run(){
 seed();
 const before=digest();
 const socket=createServer().listen(0,"127.0.0.1");
 await once(socket,"listening");
 const port=socket.address().port;
 await new Promise(resolve=>socket.close(resolve));
 const ref="http://127.0.0.1:"+port;
 const legacy=launch([process.execPath,".next/standalone/server.js"],{HOSTNAME:"127.0.0.1",PORT:String(port),APP_URL:ref,CAMPAIGNREPO_DB:source});
 for(let n=0;;n++){
  if((await fetch(ref+"/api/health/ready").catch(()=>null))?.ok)break;
  if(n>=100||legacy.exitCode!==null)throw Error("Reference failed readiness");
  await delay(100);
 }
 const server=launch(["m3/server/target/debug/campaignrepo-reader"],{M3_DIST:resolve("m3/web/dist"),M3_SYNTHETIC:"1",CAMPAIGNREPO_DB:copy});
 const [address]=await once(server.stdout,"data",{signal:AbortSignal.timeout(5000)});
 assert.match(String(address).trim(),/^127\.0\.0\.1:\d+$/);
 const origin="http://"+String(address).trim();
 const base="/api/campaigns/1",board=base+"/investigation",detail=base+"/pages/"+slug+"?mode=player",search="/api/search?campaignId=1&mode=player&q=";
 async function compare(id,path,status=200,method="GET"){
  const responses=await Promise.all([ref,origin].map(async host=>{
   const res=await fetch(host+path,{method,redirect:"manual",headers:{cookie:"campaignrepo_session="+tokens[id]},signal:AbortSignal.timeout(5000)});
   assert.equal(res.status,status,host+" "+path+" status "+res.status);
   assert.ok(!res.headers.has("set-cookie"));
   assert.match(res.headers.get("cache-control")||"",/no-store/);
   const mime=res.headers.get("content-type")?.split(";")[0];
   const body=mime==="application/json"?await res.json():Buffer.from(await res.arrayBuffer());
   if(id===3){
    for(const marker of [hidden,"PrivateBoardMarker","Secret label","hidden.png"]){
     assert.ok(!JSON.stringify(body).includes(marker),"private marker on "+path);
    }
   }
   return {mime,body};
  }));
  assert.deepEqual(responses[1],responses[0],id+" "+path);
  checks++;
  return responses[1].body;
 }
 for(const user of [1,2,3,4])await compare(user,"/api/campaigns");
 for(const user of [1,2,3]){
  await compare(user,detail);
  await compare(user,base+"/pages/Агата?mode=player");
  await compare(user,board);
  for(const q of ["",alias,hidden,"улика","Агата"])await compare(user,search+encodeURIComponent(q));
  await compare(user,"/campaign-media/1/allowed.png");
  await compare(user,"/campaign-media/1/~portrait/person-11111111-1111-4111-8111-111111111111.jpg");
  await compare(user,"/campaign-media/1/hidden.png",user===3?404:200);
  await compare(user,"/campaign-media/1/~portrait/"+slug+".jpg",404);
 }
 await compare(7,board,403);
 await compare(3,base+"/media/hidden.png",404);
 await compare(3,base+"/media/allowed.png");
 await compare(3,search.replace("campaignId=1","campaignId=2"));
 const other=await compare(4,detail.replace("/1/","/2/"));
 assert.equal(other.page.frontmatter.name,"Другой псевдоним");
 await compare(4,"/api/campaigns/2/investigation");
 for(const user of [0,5,6])await compare(user,board,401);
 for(const path of [board,detail,"/campaign-media/1/allowed.png"])await compare(4,path,404);
 for(const path of [base+"/pages/"+hidden,base+"/pages/Vault",base+"/pages/Unapproved","/campaign-media/1/stale.png","/api/campaigns/2/investigation"])await compare(3,path,404);
 for(const path of [base+"/export",base+"/pages/"+slug+"/history"])await compare(3,path,403);
 await compare(3,board,503,"POST");
 assert.equal((await compare(3,board)).entries.length,2);
 await browserChecks({origin,token:tokens[3],id:1,slug,alias,hidden});
 assert.equal(digest(),before);
 // Only the fixture controller changes membership. Both servers retain their processes and cookies.
 for(const path of [source,copy]){
  const db=new Database(path,{fileMustExist:true});
  db.prepare("DELETE FROM campaign_memberships WHERE campaignId=1 AND userId=3").run();
  db.close();
 }
 const revoked=digest();
 for(const path of [board,detail,"/campaign-media/1/allowed.png"])await compare(3,path,404);
 assert.deepEqual((await compare(3,search)).results,[]);
 assert.deepEqual((await compare(3,"/api/campaigns")).campaigns,[]);
 assert.equal(digest(),revoked);
 assert.ok(![hidden,...tokens].some(v=>logs.includes(v)));
 console.log(checks+" matched HTTP cases, browser checks and revocation passed");
}
try{await run()}finally{
 for(const child of children)if(child.exitCode===null&&!child.signalCode){
  const exit=once(child,"exit");
  child.kill("SIGTERM");
  const timer=setTimeout(()=>child.kill("SIGKILL"),5000);
  await exit;
  clearTimeout(timer);
 }
 rmSync(dir,{recursive:true,force:true});
}
