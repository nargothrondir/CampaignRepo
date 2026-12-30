// Visual rehearsal only. The separate Foundation job verifies the real Rust API.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {chromium,expect} from '@playwright/test';
import {people,initial,project,chapters,notes,approved} from '../../.edition-source/people.mts';

const dir='bench/foundation/pairs';
mkdirSync(dir,{recursive:true});
const origin='http://localhost:3703';
const csp="default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'";
const story=parts=>parts.map(([h,p])=>'## '+h+'\n\n'+p).join('\n\n');
const world=project(initial);
const gm=people.map(p=>({
  slug:'actor-'+p.id,sha:'a'.repeat(40),
  frontmatter:{name:p.name,category:'npc',summary:p.role,visibility:initial[p.id]?'players':'gm',
    approvalStatus:approved(p.id)?'approved':'pending',
    relationships:p.id?[]:people.slice(1).map(other=>({target:'actor-'+other.id,type:'contact',label:other.verb})),
    keyLinks:p.id?[]:people.slice(1).map(other=>'actor-'+other.id),
    ...(p.alias?{playerName:p.alias,playerDescription:world[0].summary,playerId:'person-0'}:{})},
  body:':::gm\n'+notes[p.id]+'\n:::\n\n'+p.fact+'\n\n'+(p.id?'':story(chapters))
}));
const player=world.map((p,i)=>({
  slug:'person-'+i,frontmatter:{name:p.name,category:'npc',summary:p.summary,
    keyLinks:[],relationships:[]},
  // The Rust player projection strips GM graph metadata. Only published
  // Markdown links may carry the equivalent mentions into this fixture.
  body:[story(p.story),p.mentions.map(name=>'[['+name+']]').join(' ')].filter(Boolean).join('\n\n')
}));
function payload(path,role){
  const pages=role==='gm'?gm:player;
  if(path==='/api/m5/session')return {user:{id:role==='gm'?1:2,isAdmin:false}};
  if(path==='/api/campaigns')return {campaigns:[{id:1,name:'Северный прилив',storageBackend:'local',role,gameType:'Custom'}]};
  if(path==='/api/campaigns/1/wiki')return {pages,templates:[]};
  if(path==='/api/campaigns/1/pages/actor-0/watch'&&role==='gm')return {watching:false};
  if(path==='/api/campaigns/1/pages/person-1'&&role==='player'){
    const {slug,frontmatter,body}=player[1];
    return {page:{slug,frontmatter,content:body}};
  }
  if(path==='/api/campaigns/1/investigation'&&role==='player'){
    return {nodes:player.map(p=>({slug:p.slug,name:p.frontmatter.name,category:'npc',tags:[]})),entries:[]};
  }
}
const browser=await chromium.launch();
const metrics={},issues=[];
async function exercise(reference,role,mobile,mode){
  const kind=reference?'reference':'candidate';
  const dist=reference?'.edition-source/lab/dist':'m3/web/dist';
  const viewport=mobile?{width:390,height:844}:{width:1200,height:675};
  const context=await browser.newContext({viewport,locale:'ru-RU',hasTouch:mobile,isMobile:mobile,colorScheme:mode,serviceWorkers:'block'});
  try {
    const page=await context.newPage();
    page.setDefaultTimeout(7000);
    page.on('pageerror',e=>issues.push([kind,e.name]));
    await page.addInitScript(()=>{
      window.violations=[];
      document.addEventListener('securitypolicyviolation',e=>window.violations.push(e.effectiveDirective));
    });
    const start=reference?(role==='gm'?'/':'/world'):(role==='gm'?'/campaigns/1':'/campaigns/1/pages/person-1');
    await context.route('**/*',route=>{
      const req=route.request();
      const {origin:host,pathname}=new URL(req.url());
      if(host===origin && req.method()==='GET'){
        if(pathname===start){
          let body=readFileSync(dist+'/index.html','utf8');
          if(!reference)body=body.replace('</head>','<meta name="campaignrepo-mode" content="m5"></head>');
          return route.fulfill({contentType:'text/html; charset=utf-8',body,headers:{'Content-Security-Policy':csp}});
        }
        if(/^\/_app\/[\w./-]+$/.test(pathname)&&!pathname.includes('..')){
          return route.fulfill({path:dist+pathname});
        }
        if(!reference){
          const json=payload(pathname,role);
          if(json)return route.fulfill({json});
        }
      }
      issues.push([kind,req.method(),pathname]);
      return route.abort();
    });
    const hit=async locator=>mobile?locator.tap():locator.click();
    const capture=async screen=>{
      const label=[role,mobile?'mobile':'desktop',mode,screen].join('-');
      await page.evaluate(async()=>{
        await document.fonts.ready;
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      });
      await page.mouse.move(1,1);
      const measurements=await page.evaluate(()=>{
        const box=selector=>{
          const el=document.querySelector(selector);
          if(!el||!el.getClientRects().length)return null;
          const rect=el.getBoundingClientRect();
          return [rect.x,rect.y,rect.width,rect.height].map(Math.round);
        };
        const intro=box('.reader article p');
        const section=box('.reader article h2');
        return {title:box('.head h1'),sectionGap:intro&&section?section[1]-intro[1]-intro[3]:null,document:box('.reader > article'),editor:box('textarea:focus'),overflow:document.documentElement.scrollWidth>innerWidth,violations:window.violations};
      });
      (metrics[label]??={})[kind]=measurements;
      await page.screenshot({path:dir+'/'+label+'-'+kind+'.png',animations:'disabled'});
      if(measurements.overflow||measurements.violations.length)issues.push([label,kind,measurements]);
      if(role==='player')assert.doesNotMatch(await page.locator('body').innerText(),/Мира Вейл|Скрывает второй маршрут|Работает на совет|Арден Торн/);
    };
    await page.goto(origin+start);
    if(role==='gm'){
      await hit(page.locator(reference?'[data-id="0"]':'[data-page="actor-0"] [data-read]'));
      await expect(page.locator('.head h1')).toHaveText('Мира Вейл');
      await expect(page.locator('.reader')).toContainText('Скрывает второй маршрут');
      await capture('read');
      if(!reference){
        await page.keyboard.press('Control+k');
        await expect(page.getByRole('dialog').getByRole('searchbox')).toBeFocused();
        await page.keyboard.press('Escape');
      }
      await hit(page.locator('[data-all]'));
      await expect(page.locator('[data-related]')).toHaveCount(40);
      await expect(page.locator('[data-related]').first()).toContainText('Передал карту');
      await capture('links');
      await hit(page.locator('[data-dismiss]'));
      await hit(page.locator(reference?'[data-edit]':'[data-reading] [data-edit]'));
      const field=page.locator(reference?'.editing textarea':'textarea[name=body]');
      await expect(field).toBeVisible();
      await expect(field).toHaveValue(/Скрывает второй маршрут/);
      await field.focus();
      await field.evaluate(el=>{el.setSelectionRange(0,0);el.scrollTop=0});
      await capture('edit');
      if(!reference){
        await expect(page.locator('[data-save]')).toBeDisabled();
        const settings=page.locator('[data-fields]');
        const audience=page.locator('select[name=visibility]');
        await hit(settings);
        await audience.selectOption('gm');
        await hit(settings);
        await expect(page.locator('[data-audience-status]')).toContainText('Опубликовано · скроется после сохранения');
        await expect(page.locator('[data-save]')).toBeEnabled();
        await hit(settings);
        await audience.selectOption('players');
        await hit(settings);
        await expect(page.locator('[data-save]')).toBeDisabled();
        const text=await field.inputValue();
        await field.fill(text+' unsaved');
        await hit(page.locator('[data-all]'));
        await expect(page.locator('[data-save]')).toBeEnabled();
        await page.locator('#filter').fill('Элиас');
        await page.locator('#filter').press('Enter');
        await hit(page.locator('[data-dismiss]'));
        await expect(field).toHaveValue(text+' unsaved');
        await expect(page.locator('[role=alert]')).toHaveCount(0);
      }
    }else{
      if(reference)await hit(page.locator('.world nav .results button').filter({hasText:'Элиас Ренн'}).first());
      await expect(page.locator('.head h1')).toHaveText('Элиас Ренн');
      await expect(page.locator('.reader')).toContainText('В лавке Элиаса');
      await capture('read');
    }
  }finally{await context.close()}
}
try{
  for(const mobile of [false,true])for(const mode of ['light','dark'])for(const role of ['gm','player']){
    for(const reference of [true,false]){
      try{await exercise(reference,role,mobile,mode)}
      catch(error){issues.push([role,mobile,mode,reference,error.message.slice(0,1000)])}
    }
  }
}finally{
  // Assemble untouched captures side by side on a blank page, reference on the left.
  const sheet=await browser.newPage();
  for(const [label,pair] of Object.entries(metrics)){
    if(!pair.reference||!pair.candidate)continue;
    const inputs=['reference','candidate'].map(kind=>readFileSync(dir+'/'+label+'-'+kind+'.png').toString('base64'));
    const png=await sheet.evaluate(async inputs=>{
      const canvas=document.createElement('canvas');
      const images=await Promise.all(inputs.map(async data=>{
        const image=new Image();
        image.src='data:image/png;base64,'+data;
        await image.decode();
        return image;
      }));
      canvas.width=images[0].width*2+8;
      canvas.height=images[0].height;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#888';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      images.forEach((image,i)=>ctx.drawImage(image,i*(image.width+8),0));
      return canvas.toDataURL().split(',')[1];
    },inputs);
    writeFileSync(dir+'/'+label+'-pair.png',Buffer.from(png,'base64'));
  }
  await browser.close();
  for(const item of Object.values(metrics)){
    if(item.reference?.title&&item.candidate?.title){
      item.titleDeltaPx=item.candidate.title.map((v,i)=>v-item.reference.title[i]);
    }
  }
  writeFileSync(dir+'/measurements.json',JSON.stringify({metrics,issues},null,2));
}
assert.deepEqual(issues,[]);
assert.equal(Object.keys(metrics).length,16);
for(const [screen,{reference,candidate}] of Object.entries(metrics)){
  if(!screen.startsWith('player-'))continue;
  assert.ok(reference.sectionGap>0 && candidate.sectionGap>0 &&
    Math.abs(reference.sectionGap-candidate.sectionGap)<=1,
    screen+' intro spacing '+reference.sectionGap+' vs '+candidate.sectionGap);
}
