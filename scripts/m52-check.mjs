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
  const first=await request(admin,pages,"POST",create);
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
  const browser=await portalChecks({...args,browserSlug});
  const projection=await request(member,wiki);
  assert.deepEqual(projection.pages,[]);
  assert.deepEqual(projection.templates,[]);
  assert.doesNotMatch(JSON.stringify(projection),/m52-shadow|m52-browser|Секрет|Первый след/u);
  await request(member,url,"GET",undefined,404);
  return {slug,browserSlug,browser,sha:second.sha};
}

export async function fallbackChecks({member,request,campaign,state}){
  const pages=base(campaign.id)+"/pages/";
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
  assert.equal(pages.length,3);
  const page=pages.find(p=>p.slug===state.slug);
  compare(page,state.fallbackSha,legacy,"body");
  verifyShadow(page);
  compare(pages.find(p=>p.slug===state.browserSlug),state.browser.sha,state.browser.body,"body");
  console.log("M5.2 portal, stale editor, private pages and latest backup round trip passed");
}
