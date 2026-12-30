// Use the same identities and the same restored data as the access drill.
import assert from "node:assert/strict";
import {portalChecks} from "./m52-browser.mjs";

const extension={nested:[true,7,"Секрет"]};
const original="## Клуб\n\n**Первый след**";
const edited=original+"\n\n[[Архив]]";
const legacy=edited+"\n\nЗапись после отката";
const base=id=>"/api/campaigns/"+id;
function compare(page,sha,text,body){
  assert.equal(page.sha,sha);
  assert.equal(page[body].trimEnd(),text);
  assert.equal(page.frontmatter.visibility,"gm");
}
function verifyShadow(page){
  assert.equal(page.frontmatter.name,"Тень");
  assert.equal(page.frontmatter.category,"npc");
  assert.deepEqual(page.frontmatter.m52Extension,extension);
}
export const portraitPath="wiki/media/u08.png";
const portraitAlias=state=>"~portrait/"+state.publicId+".jpg";

export async function checkPortrait({member,request,campaign,state},image){
  const wiki=await request(member,base(campaign.id)+"/wiki");
  const mask=wiki.pages.find(p=>p.slug===state.publicId);
  assert.equal(mask.frontmatter.name,state.alias);
  assert.equal(mask.body,"");
  assert.equal(mask.frontmatter.cover,image?portraitAlias(state):undefined);
  assert.doesNotMatch(JSON.stringify(wiki),/Тайный|Hidden motive|u08\.png|entityId|lastEditedBy|sha"/);
  await request(member,state.sourceUrl,"GET",undefined,404);
  for(const prefix of [base(campaign.id)+"/media/","/campaign-media/"+campaign.id+"/"]){
    for(const file of [portraitPath.slice("wiki/media/".length),portraitAlias(state)]){
      const bytes=await request(member,prefix+file,"GET",undefined,image?200:404);
      if(image)assert.deepEqual(bytes,image);
    }
  }
}

export async function portraitChecks(args,image){
  const {admin,member,userId,request,campaign,state}=args;
  const role=role=>request(admin,base(campaign.id)+"/admin/members","PATCH",{userId,role});
  await checkPortrait(args);
  await role("gm");
  const {page}=await request(member,state.sourceUrl);
  assert.equal(page.frontmatter.hidePortraitFromPlayers,true);
  // Match the GM editor's partial update. The server must retain cover and public ID.
  const {name,category,summary,playerName}=page.frontmatter;
  const save=(sha,hidden,status=200)=>request(member,state.sourceUrl,"PUT",{
    sha,body:page.content,frontmatter:{name,category,summary,playerName,hidePortraitFromPlayers:hidden}
  },status);
  const shown=await save(page.sha,false);
  assert.notEqual(shown.sha,page.sha);
  await role("player");
  await checkPortrait(args,image);
  await role("gm");
  const hidden=await save(shown.sha,true);
  await save(shown.sha,false,409);
  await role("player");
  await checkPortrait(args);
  await role("gm");
  state.portraitSha=(await save(hidden.sha,false)).sha;
  assert.ok(state.portraitSha);
  await role("player");
  await checkPortrait(args,image);
}

export async function nativeChecks(args){
  const {admin,member,request,campaign}=args;
  const slug="m52-shadow",browserSlug="m52-browser";
  const root=base(campaign.id),wiki=root+"/wiki",pages=root+"/pages",url=pages+"/"+slug;
  await request({},wiki,"GET",undefined,401);
  const catalog=await request(admin,wiki);
  assert.ok(catalog.templates.length>0);
  assert.ok(catalog.pages.some(p=>p.slug==="getting-started"));
  const frontmatter={name:"Тень",category:"npc",visibility:"gm",approvalStatus:"approved",m52Extension:extension};
  const create={slug,frontmatter,body:original};
  await request(member,pages,"POST",create,403);
  await request(admin,pages,"POST",{...create,slug:"bad..slug"},400);
  await request(admin,pages,"POST",{...create,frontmatter:{...frontmatter,visibility:"players"},body:":::secret restricted"},422);
  await request(admin,pages,"POST",{...create,template:{path:catalog.templates[0].path,sha:"stale"}},409);
  const npcTemplate=catalog.templates.find(t=>t.slug==="npc");
  const first=await request(admin,pages,"POST",{...create,template:{path:npcTemplate.path,sha:npcTemplate.sha}});
  assert.ok(first.ok && first.slug===slug && first.sha);
  await request(admin,pages,"POST",create,409);
  const edit={sha:first.sha,frontmatter:{...frontmatter},body:edited};
  delete edit.frontmatter.m52Extension; // A client without the extension must not erase it.
  await request(member,url,"PUT",edit,403);
  const second=await request(admin,url,"PUT",edit);
  assert.ok(second.ok && second.sha && second.sha!==first.sha);
  await request(admin,url,"PUT",{...edit,body:"Outdated copy"},409);
  const current=(await request(admin,wiki)).pages.find(p=>p.slug===slug);
  compare(current,second.sha,edited,"body");
  verifyShadow(current);
  assert.deepEqual(current.frontmatter.tags,["npc"]);
  const browser=await portalChecks({...args,browserSlug});
  const projection=await request(member,wiki);
  assert.deepEqual(projection.pages,[]);
  assert.deepEqual(projection.templates,[]);
  assert.doesNotMatch(JSON.stringify(projection),/m52-shadow|m52-browser|Секрет|Первый след/u);
  await request(member,url,"GET",undefined,404);
  // Exercise the legacy template request shape, including a Unicode source slug.
  const source="Тайный-источник";
  const sourceUrl=pages+"/"+encodeURIComponent(source);
  const npc=await request(admin,pages,"POST",{name:"Тайный источник",category:"npc",templatePath:"wiki/templates/Custom/npc.md"});
  assert.equal(npc.slug,source);
  const template=(await request(admin,sourceUrl)).page;
  assert.match(template.content,/^# Тайный источник/);
  const alias="Сущность во Тьме";
  const visible=await request(admin,sourceUrl,"PUT",{
    sha:npc.sha,content:"Hidden motive",frontmatter:{...template.frontmatter,visibility:"players",playerName:alias,playerDescription:"A voice",cover:portraitPath,hidePortraitFromPlayers:true}
  });
  await request(admin,sourceUrl,"PUT",{sha:visible.sha,frontmatter:{name:"Forgot alias"},content:"Unsafe"},409);
  const witness=await request(admin,pages,"POST",{name:"Witness",category:"location",visibility:"players",
    content:"A lead [[Тайный-источник|Identifying label]] [[m52-shadow]] :::gmGM clue:::"});
  const playerView=await request(member,wiki);
  const mask=playerView.pages.find(p=>p.frontmatter.name===alias);
  assert.match(mask.slug,/^person-[0-9a-f-]{36}$/);
  assert.equal(mask.body,"");
  assert.equal(mask.frontmatter.summary,"A voice");
  assert.equal(mask.frontmatter.coverDisplay,"none");
  assert.equal(playerView.pages.length,2);
  assert.ok(playerView.pages.find(p=>p.slug===witness.slug).body.includes(mask.slug));
  assert.doesNotMatch(JSON.stringify(playerView),/Тайный|Hidden motive|Identifying label|m52-shadow|GM clue|entityId|lastEditedBy|sha"/);
  await request(member,sourceUrl,"GET",undefined,404);
  assert.deepEqual(await request(admin,wiki+"?mode=player"),playerView);
  return {slug,browserSlug,browser,sha:second.sha,publicId:mask.slug,sourceUrl,alias};
}

export async function fallbackChecks({member,request,campaign,state}){
  const pages=base(campaign.id)+"/pages/";
  const mask=(await request(member,pages+state.publicId+"?mode=player")).page;
  assert.equal(mask.frontmatter.name,state.alias);
  assert.equal(mask.content,"");
  assert.equal(mask.frontmatter.cover,portraitAlias(state));
  assert.equal((await request(member,state.sourceUrl)).page.sha,state.portraitSha);
  const {page}=await request(member,pages+state.slug);
  compare(page,state.sha,edited,"content");
  verifyShadow(page);
  compare((await request(member,pages+state.browserSlug)).page,state.browser.sha,state.browser.body,"content");
  const saved=await request(member,pages+state.slug,"PUT",{sha:page.sha,content:legacy,frontmatter:page.frontmatter});
  assert.ok(saved.ok && saved.sha && saved.sha!==state.sha);
  state.fallbackSha=saved.sha;
  return state;
}

export async function restoredChecks({admin,member,request,campaign,state}){
  const wiki=base(campaign.id)+"/wiki";
  await request(member,wiki,"GET",undefined,404);
  const {pages}=await request(admin,wiki);
  assert.equal(pages.length,5);
  const masked=pages.find(p=>p.frontmatter.playerName===state.alias);
  assert.equal(masked.frontmatter.playerId,state.publicId);
  assert.equal(masked.sha,state.portraitSha);
  assert.equal(masked.frontmatter.hidePortraitFromPlayers,false);
  assert.equal(masked.frontmatter.cover,portraitPath);
  const projection=await request(admin,wiki+"?mode=player");
  assert.equal(projection.pages.find(p=>p.slug===state.publicId).frontmatter.cover,portraitAlias(state));
  await request(member,"/campaign-media/"+campaign.id+"/"+portraitAlias(state),"GET",undefined,404);
  const page=pages.find(p=>p.slug===state.slug);
  compare(page,state.fallbackSha,legacy,"body");
  verifyShadow(page);
  compare(pages.find(p=>p.slug===state.browserSlug),state.browser.sha,state.browser.body,"body");
  console.log("M5.2 portal, stale editor, private pages and latest backup round trip passed");
}
