// A fresh local demonstration only. No database, directory or target URL arguments.
import assert from "node:assert/strict";
import {spawn,execFileSync} from "node:child_process";
import {createHash,randomBytes,randomUUID} from "node:crypto";
import {once} from "node:events";
import {mkdirSync,mkdtempSync,writeFileSync,cpSync} from "node:fs";
import {registerHooks} from "node:module";
import {join,resolve} from "node:path";
import Database from "better-sqlite3";
import bcrypt from "bcryptjs";

const exportSeed=process.argv[2]==="--export-seed";
assert.equal(process.argv.length,exportSeed?4:2);
process.umask(0o077);
const dir=mkdtempSync("/tmp/campaignrepo-m5-");
const root=join(dir,"campaigns"), dbPath=join(dir,"clone.sqlite");
const fixture=randomUUID(), packs=join(dir,"packs.json");
const env={HOME:dir,PATH:process.env.PATH,CAMPAIGNREPO_ROOT:root,CAMPAIGNREPO_DB:dbPath};
mkdirSync(root);
cpSync("m3/web/dist",join(dir,"dist"),{recursive:true});
writeFileSync(join(dir,".disposable"),fixture);
writeFileSync(packs,execFileSync(process.execPath,["scripts/m5-packs.cjs"],{env,maxBuffer:16<<20}));
const migrations=new URL("../lib/migrations.ts",import.meta.url);
const hooks=registerHooks({load(url,ctx,next){
  return next(url,url===migrations.href?{...ctx,format:"module-typescript"}:ctx);
}});
const {migrate}=await import(migrations.href);
hooks.deregister();
const credentials=join(dir,"demo.txt");
const accounts=["gm","player"].map(login=>({login,password:randomBytes(12).toString("base64url")}));
const db=new Database(dbPath);
try{
  migrate(db);
  for(const {login,password} of accounts){
    db.prepare("INSERT INTO users(email,name,passwordHash,isAdmin,mustChangePassword) VALUES(?,?,?,?,0)")
      .run(login+"@example.test",login,bcrypt.hashSync(password,12),Number(login==="gm"));
  }
  db.pragma("journal_mode = DELETE");
}finally{db.close()}
const server=spawn(resolve("m3/server/target/debug/campaignrepo-reader"),[],{cwd:dir,stdio:["ignore","pipe","inherit"],env:{
  ...env,M3_SYNTHETIC:"1",M5_SYNTHETIC:fixture,M5_PACKS:packs,M3_DIST:join(dir,"dist")
}});
for(const signal of ["SIGINT","SIGTERM"])process.once(signal,()=>server.kill("SIGTERM"));
try{
  const [address]=await once(server.stdout,"data",{signal:AbortSignal.timeout(5000)});
  const origin="http://"+address.toString().trim();
  assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
  let cookie="";
  async function post(path,body){
    const res=await fetch(origin+"/api/"+path,{method:"POST",headers:{origin,cookie,"content-type":"application/json"},
      body:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(12000)});
    assert.equal(res.status,200,path);
    if(res.headers.has("set-cookie"))cookie=res.headers.get("set-cookie").split(";")[0];
    return res.json();
  }
  await post("auth/login",accounts[0]);
  const {campaign}=await post("campaigns",{mode:"local",gameType:"Custom",name:"Ночь у Чёрной реки"});
  const prefix="campaigns/"+campaign.id+"/";
  await post(prefix+"admin/members",{email:"player@example.test",role:"player"});
  async function page(slug,name,category,summary,body,extra={}){
    await post(prefix+"pages",{slug,frontmatter:{name,category,summary,tags:[category],visibility:"players",...extra},body});
  }
  await page("pier","Северная пристань","location","Заброшенный причал на Чёрной реке.",
    "## Зацепки\n\n- На двери свежий мел.\n- На перилах клочок красной ткани.\n\nПоследней здесь была [[Ирина Волкова]].\n\n:::gm\nЗа складом находится второй вход.\n:::");
  await page("wolf","Ирина Волкова","character","Хронистка. Ищет пропавшего брата.",
    "В полночь у воды погасли фонари. **Кто-то ждал на причале.**\n\nСм. [[Северная пристань]].");
  const cover="wiki/media/u08.png";
  await page("albrecht","Альбрехт","npc","Посредник, который скрывает своё имя.",
    "Ищет старый реестр. Знает, куда пропал брат Ирины.",{...(exportSeed?{cover}:{}),playerName:"Сущность во Тьме",playerDescription:"В темноте прозвучал голос. Он предложил сделку.",hidePortraitFromPlayers:true});
  await page("ledger","Реестр долгов","item","Книга с вырванными страницами.",
    "На полях указан адрес [[Северная пристань]].\n\n## Следующая встреча\n\nСпросить о владельце книги.");
  await page("council","Совет хранителей","organization","Только для мастера.",
    "Они поручили Альбрехту забрать реестр.",{visibility:"gm"});
  await post("auth/logout",{});
  if(exportSeed){
    const stopped=once(server,"exit");
    server.kill("SIGTERM");
    await stopped;
    const target=resolve(process.argv[3]),seed=join(target,"seed");
    mkdirSync(seed);
    const source=new Database(dbPath,{fileMustExist:true});
    try{
      source.exec("PRAGMA secure_delete=ON; DELETE FROM sessions; UPDATE users SET passwordHash='!'");
      const row=source.prepare("SELECT repo FROM campaigns").get();
      // Install the same synthetic pixel used by M4 only in the stopped Preview seed.
      const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64");
      const publishedSha=createHash("sha1").update(png).digest("hex");
      writeFileSync(join(root,row.repo,cover),png,{flag:"wx"});
      writeFileSync(join(root,row.repo,"wiki/media/media.json"),JSON.stringify({[cover]:{playerVisible:true,publishedSha}}));
      assert.equal(source.prepare("UPDATE campaigns SET localPath=?").run("/tmp/campaignrepo-m5-preview/campaigns/"+row.repo).changes,1);
      assert.equal(source.prepare("SELECT count(*) AS n FROM write_operations WHERE state!='applied'").get().n,0);
      source.prepare("VACUUM INTO ?").run(join(seed,"clone.sqlite"));
    }finally{ source.close(); }
    cpSync(root,join(seed,"campaigns"),{recursive:true});
    cpSync(packs,join(target,"packs.json"));
  }else{
  writeFileSync(credentials,accounts.map(a=>a.login+"    "+a.password).join("\n")+"\n",{flag:"wx",mode:0o600});
  console.log(origin+"/login",credentials,"pid",process.pid);
  const [code,signal]=await once(server,"exit");
  if(signal!=="SIGTERM" && signal!=="SIGINT")process.exitCode=code||1;
  }
}finally{if(!server.killed)server.kill("SIGTERM")}
