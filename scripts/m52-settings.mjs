import assert from "node:assert/strict";

const sections=["categories","category-properties","muted-tags","theme","dashboard","templates"];
export async function exerciseSettings({admin,member,campaign,request}){
  const api="/api/campaigns/"+campaign.id+"/";
  for(const section of sections){
    if(!["dashboard","muted-tags"].includes(section)) await request(member,api+section,"GET",undefined,403);
    await request(member,api+section,section==="templates"?"POST":"PUT",{},403);
  }
  const initial=await request(admin,api+"categories");
  const categories=[...initial.categories,{id:"clue_card",label:"Улики"}];
  await request(admin,api+"categories","PUT",{categories},428);
  await request(admin,api+"categories","PUT",{sha:initial.sha,categories:[...categories,{id:"My-ID",label:"Ambiguous"}]},400);
  let {sha}=await request(admin,api+"categories","PUT",{sha:initial.sha,categories});
  assert.notEqual(sha,initial.sha);
  await request(admin,api+"muted-tags","PUT",{sha:initial.sha,tags:["lost"]},409);
  const properties={clue_card:[{name:"Источник",type:"text"}]};
  for(const [key,fields] of [
    ["category-properties",{categoryProperties:properties}],
    ["muted-tags",{tags:["Draft","draft"]}],
    ["theme",{theme:{accent:"#663344"}}],
    ["dashboard",{dashboard:{widgets:["timeline","counts"]}}]
  ]){
    const result=await request(admin,api+key,"PUT",{sha,...fields});
    assert.ok(result.sha && result.sha!==sha);
    sha=result.sha;
  }
  assert.deepEqual(await request(member,api+"dashboard"),{dashboard:{widgets:["timeline","counts"]},canManage:false});
  assert.deepEqual(await request(member,api+"muted-tags"),{mutedTags:["draft"]});
  const t=await request(admin,api+"templates","POST",{name:"Evidence",category:"clue_card",gameType:"Custom",content:"First"});
  const path=api+"templates/Evidence";
  const edit={sha:t.sha,body:"Second",frontmatter:{summary:"Evidence details"}};
  await request(member,path,"PUT",edit,403);
  await request(admin,path,"PUT",{...edit,body:"x".repeat(256*1024)},413);
  await request(admin,path,"PUT",edit);
  await request(admin,path,"PUT",edit,409);
  await checkSettings({actor:admin,campaign,request});
}

export async function checkSettings({actor,campaign,request}){
  const get=section=>request(actor,"/api/campaigns/"+campaign.id+"/"+section);
  assert.equal((await get("categories")).categories.find(c=>c.id==="clue_card")?.label,"Улики");
  assert.equal((await get("category-properties")).categoryProperties.clue_card[0].name,"Источник");
  assert.deepEqual((await get("muted-tags")).mutedTags,["draft"]);
  assert.equal((await get("theme")).theme.accent,"#663344");
  assert.deepEqual((await get("dashboard")).dashboard.widgets,["timeline","counts"]);
  const template=(await get("templates")).templates.find(t=>t.slug==="Evidence");
  assert.equal(template.content.trim(),"Second");
  assert.equal(template.summary,"Evidence details");
}
