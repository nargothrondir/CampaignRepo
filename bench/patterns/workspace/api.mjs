// Standalone contract rehearsal. Never accept a server address or human credentials.
import {spawn} from 'node:child_process';
import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {once} from 'node:events';
import assert from 'node:assert/strict';
assert.equal(process.env.GITHUB_ACTIONS,'true');
const child=spawn(process.execPath,['scripts/m52-preview.mjs'],{stdio:['ignore','pipe','inherit']});
try {
 const [line]=await Promise.race([once(child.stdout,'data',{signal:AbortSignal.timeout(45000)}),once(child,'exit').then(()=>{throw Error('Fixture startup failed')})]);
 const [,origin,file]=line.toString().match(/^(http:\/\/127\.0\.0\.1:\d+)\/login (\/tmp\/campaignrepo-m5-[A-Za-z0-9]+\/demo\.txt) pid /);
 const sessions={};
 async function api(user,path,status=200,data,method=data?'POST':'GET'){
  const res=await fetch(origin+'/api/'+path,{method,redirect:'error',signal:AbortSignal.timeout(10000),
   headers:{origin,cookie:sessions[user]||'','content-type':'application/json'},body:JSON.stringify(data)});
  assert.equal(res.status,status,method+' '+path+' returned '+res.status);
  assert.equal(res.headers.get('cache-control'),'private, no-store');
  if(res.headers.has('set-cookie'))sessions[user]=res.headers.get('set-cookie').split(';')[0];
  if(status===200)return res.json();
 }
 for(const row of readFileSync(file,'utf8').trim().split('\n')){
  const [login,password]=row.split(/\s+/);await api(login,'auth/login',200,{login,password});
 }
 const root='campaigns/1/',pages=root+'pages',path=pages+'/north',wiki=root+'wiki';
 const fm={category:'npc',name:'Кассиан',playerName:'Странник',playerDescription:'Проводник',visibility:'gm',approvalStatus:'approved',hidePortraitFromPlayers:true,tags:['Уловка'],aliases:['Сапфир']};
 const body='Закрытый замысел';
 const first=await api('gm',pages,200,{slug:'north',frontmatter:fm,body});
 await api('gm',pages,200,{slug:'signal',frontmatter:{name:'Сигнал',category:'npc',visibility:'players'},body:'У берега [[north|Настоящее имя]]'});
 const search=(q,preview=false)=>api('player','search?campaignId=1&'+(preview?'mode=player&':'')+'q='+encodeURIComponent(q));
 const clean=v=>assert.doesNotMatch(JSON.stringify(v),/Кассиан|Уловка|Закрытый замысел|Сапфир|Настоящее имя|north|entityId|lastEditedBy|"sha"|Альбрехт|Совет хранителей/u);
 async function hidden(){
  await api('player',root+'export',403);
  const board=await api('player',root+'investigation');clean(board);
  assert.doesNotMatch(JSON.stringify(board),/Странник/);
  const v=await api('player',wiki);clean(v);assert.doesNotMatch(JSON.stringify(v),/Странник|Проводник/);
  assert.equal((await search('Странник')).results.length,0);
  await api('player',path,404);return v.pages.length;
 }
 const before=await hidden();
 const reveal={sha:first.sha,frontmatter:{visibility:'players',playerName:fm.playerName},body};
 await api('player',path,403,reveal,'PUT');
 await api('gm',path,409,{...reveal,frontmatter:{visibility:'players'}},'PUT');
 const snapshot=async()=> (await api('gm',wiki)).pages.filter(p=>['north','signal'].includes(p.slug));
 const original=await snapshot();
 await api('gm',path,422,{...reveal,frontmatter:{visibility:'players',playerName:'сИГНаЛ'}},'PUT');
 assert.deepEqual(await snapshot(),original);await hidden();
 // Refuse writes only in this random disposable fixture.
 const marker=file.replace(/demo\.txt$/,'clone.sqlite.maintenance');
 writeFileSync(marker,'',{flag:'wx',mode:0o600});
 try{await api('gm',path,503,reveal,'PUT')}finally{unlinkSync(marker)}
 assert.deepEqual(await snapshot(),original);await hidden();
 const second=await api('gm',path,200,reveal,'PUT');
 await api('gm',path,409,reveal,'PUT');
 const world=await api('player',wiki);clean(world);
 assert.equal(world.pages.length,before+1);
 const mask=world.pages.find(p=>p.frontmatter.name==='Странник');
 assert.ok(mask);assert.equal(mask.body,'');assert.equal(mask.frontmatter.summary,'Проводник');
 assert.ok(world.pages.find(p=>p.slug==='signal').body.includes(mask.slug));
 const publicPath=pages+'/'+mask.slug;
 await api('player',root+'export',403);
 await api('player',publicPath+'/history',403);
 const board=await api('player',root+'investigation');clean(board);assert.match(JSON.stringify(board),/Странник/);
 clean(await api('player',publicPath));await api('player',path,404);
 assert.deepEqual(await api('gm',wiki+'?mode=player'),world);
 for(const q of ['Кассиан','Сапфир','Уловка','замысел','Настоящее имя'])assert.equal((await search(q)).results.length,0);
 assert.deepEqual(await search('Странник',true),await search('Странник'));
 const found=await search('Странник');clean(found);assert.ok(found.results.some(p=>p.title==='Странник'));
 await api('gm',path,200,{...reveal,sha:second.sha,frontmatter:{visibility:'gm',playerName:fm.playerName}},'PUT');
 assert.equal(await hidden(),before);await api('player',publicPath,404);
 const final=(await api('gm',wiki)).pages.find(p=>p.slug==='north');
 assert.equal(final.body.trim(),body);assert.equal(final.frontmatter.playerName,fm.playerName);
 console.log('Rust projection, maintenance refusal, alias collision, no-store, export denial, aliases, links, search, write denial, conflicts and withdrawal passed');
}finally{if(child.exitCode===null)child.kill('SIGTERM')}
