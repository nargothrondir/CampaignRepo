import {chromium,expect} from '@playwright/test';
import axe from 'axe-core';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const origin='http://localhost:3703';
const csp="default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'";
const browser=await chromium.launch();
const findings=[],stats=[];
async function run(pattern,mobile,dark,portable=false,short=false){
 const height=short?550:675;
 const name=[pattern,short?'compact':mobile?'mobile':'desktop',dark?'dark':'light'].join('-');
 const ctx=await browser.newContext({locale:'ru-RU',viewport:mobile?{width:390,height:844}:{width:1200,height},colorScheme:dark?'dark':'light',hasTouch:mobile,isMobile:mobile,serviceWorkers:'block'});
 const page=await ctx.newPage();
 page.setDefaultTimeout(4500);
 page.on('pageerror',e=>{findings.push(e.message);console.log('Page error',e.message)});
 page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,240))});
 await page.addInitScript(()=>{
   window.violations=[];document.addEventListener('securitypolicyviolation',e=>window.violations.push(e.effectiveDirective));
   window.actions=0;window.scrollDistance=0;
   document.addEventListener('click',()=>window.actions++,true);
   const last=new WeakMap();
   document.addEventListener('scroll',e=>{
     const node=e.target===document?document.scrollingElement:e.target;
     window.scrollDistance+=Math.abs(node.scrollTop-(last.get(node)||0));last.set(node,node.scrollTop);
   },true);
 });
 await ctx.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(portable&&url.protocol==='file:')return route.continue();
   if(url.origin!==origin||route.request().method()!=='GET'||portable){findings.push('unexpected request');return route.abort()}
   const path='lab/dist'+(url.pathname==='/'?'/index.html':url.pathname);
   if(!fs.existsSync(path))return route.fulfill({status:404});
   return route.fulfill({path,headers:{'Content-Security-Policy':csp}});
 });
 const el=s=>page.locator(s),hit=s=>mobile?el(s).tap():el(s).click();
 const check=async screen=>{
   if(portable)return;
   const file='results/'+name+'-'+screen+'.png';
   await page.screenshot({path:file,animations:'disabled'});
   const issues=await page.evaluate(async()=>{
    const report=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}});
    return report.violations.map(v=>[v.id,v.nodes[0].target,v.nodes[0].failureSummary]);
   });
   const overflow=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('main,.reader,.results,.actions,.bar,article,aside,.targets,.inset,.sheet')].filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.tagName));
   if(issues.length||overflow.length){console.log(file,JSON.stringify({issues,overflow}));findings.push(file)}
 };
 try{
  console.log(name,portable);
  await page.goto((portable?pathToFileURL('results/prototypes.html').href:origin+'/')+'#'+pattern);
  await el('[data-search]').waitFor();
  await expect(el('[data-'+pattern+']')).toHaveAttribute('aria-pressed','true');
  if(!portable)await page.evaluate(axe.source);
  const sample='Ёж Щука йод съёмка Дд Лл Жж Цц Чч Ээ Яя Ъъ ьы Юю Фф';
  await page.evaluate(async sample=>{
   const lab=document.querySelector('.lab');
   for(const key of ['ui','serif']){
    const n=document.createElement('span');n.id='probe-'+key;n.textContent=sample;
    (key==='ui'?lab:document.querySelector('article')).append(n);
    if(key==='serif'&&document.querySelector('main').offsetWidth===0)lab.append(n);
    n.className='probe-'+key;
   }
   await document.fonts.ready;
  },sample);
  const cdp=await ctx.newCDPSession(page);
  await cdp.send('DOM.enable');await cdp.send('CSS.enable');
  const {root}=await cdp.send('DOM.getDocument');
  const families=[];
  for(const selector of ['#probe-ui','#probe-serif']){
   const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector});
   const {fonts}=await cdp.send('CSS.getPlatformFontsForNode',{nodeId});
   families.push(fonts.map(f=>f.familyName));
   if(!fonts.length||fonts.some(f=>!f.isCustomFont)){console.log(name,selector,fonts);findings.push(name+' fallback')}
  }
  await page.evaluate(()=>document.querySelectorAll('[id^=probe-]').forEach(n=>n.remove()));
  await check('index');
  const catalog=await el('nav .results').first().evaluate(n=>Array.from(n.children).filter(b=>b.getBoundingClientRect().bottom<=n.getBoundingClientRect().bottom).length);
  if(!mobile){
   await el('[data-search]').fill('Кай');
   await hit('[data-edit]');await el('textarea').fill('не терять');
   await page.setViewportSize({width:390,height:844});
   await expect(el('[data-save]')).toBeInViewport({ratio:1});
   await expect(el('[data-menu]')).toBeDisabled();
   await expect(el('textarea')).toHaveValue('не терять');
   await page.setViewportSize({width:1200,height});
   await expect(el('[data-search]')).toHaveValue('Кай');
   await hit('[data-cancel]');await hit('[data-drop]');
  }
  await el('[data-search]').fill('Мира');
  await hit('[data-id="0"]');
  if(!mobile){
   await el('[data-search]').clear();
   await hit('[data-grip]');await el('[type=range]').press('ArrowRight');
   await check('width');await page.keyboard.press('Escape');
   await hit('[data-menu]');await expect(el('.workspace nav')).toBeHidden();await hit('[data-menu]');
   await hit('[data-focus]');await expect(el('.workspace nav')).toBeHidden();await hit('[data-focus]');
   await expect(el('.workspace nav')).toHaveCSS('width','276px');
  }
  await page.evaluate(()=>document.fonts.ready);
  await check('read');
  if(!mobile&&!portable){
   await page.evaluate(()=>{const specimen=document.createElement('div');specimen.className='sample';
    for(const family of ['ui','serif'])for(const weight of [400,500]){
     const n=document.createElement('p');n.className=family+'-w'+weight;
     n.textContent='Ёж, йод, щука, съёмка · Дд Лл Жж Цц Чч Ъъ Ыы Ээ Юю Яя Фф · № 17 — «Маяк»';specimen.append(n);
    }
    document.querySelector('.lab').append(specimen);
   });
   await page.evaluate(()=>document.fonts.ready);
   await el('.sample').screenshot({path:'results/'+name+'-sample.png'});
   await el('.sample').evaluate(n=>n.remove());
  }
  const lines=await el('article h3+p').first().evaluate(n=>{
   const line={};const r=new Range();
   for(let i=0;i<n.textContent.length;i++){r.setStart(n.firstChild,i);r.setEnd(n.firstChild,i+1);const y=r.getBoundingClientRect().top;line[y]=(line[y]||0)+1}
   return Object.values(line);
  });
  const pos=()=>el('.reader').evaluate(n=>[n.scrollTop,n.scrollHeight,n.clientHeight]);
  await el('.reader').evaluate(n=>n.scrollTop=610);
  const before=await pos();assert.ok(before[0]>0);
  await hit('.shortcut:first-of-type, .targets button:nth-child(2)');
  await hit('#dismiss');assert.deepEqual(await pos(),before);
  await hit('[data-edit]');
  await expect(el('[data-save]')).toBeDisabled();
  const ta=el('textarea'),text='ТЕСТ '+await ta.inputValue()+'\n\n## Ёж и Щука\n[[Архив|дело]] **ключ**  \n- [ ] запись\n';
  const editorHeight=await ta.evaluate(n=>n.clientHeight);
  await ta.fill(text);
  await ta.evaluate(n=>{n.setSelectionRange(0,0);n.scrollTop=0});
  await check('start');
  if(mobile){
   await page.setViewportSize({width:390,height:430});
   await expect(el('[data-save]')).toBeInViewport({ratio:1});
   await expect(ta).toBeInViewport({ratio:1});
   assert.ok(await ta.evaluate(n=>n.clientHeight>=160));
   await check('short');
   await page.setViewportSize({width:390,height:844});
   await expect(ta).toHaveValue(text);
  }
  await ta.evaluate(n=>{n.setSelectionRange(910,936);n.scrollTop=550});
  const state=()=>ta.evaluate(n=>[n.value,n.selectionStart,n.selectionEnd,n.scrollTop]);
  const draft=await state();assert.ok(draft[3]>0);
  await expect(el('[data-view]')).toBeDisabled();
  const save=el('[data-save]');
  async function visible(){
   await expect(save).toBeInViewport({ratio:1});
   assert.ok(await save.evaluate(n=>{const b=n.getBoundingClientRect();return n.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))}));
  }
  await visible();
  if(!mobile){
   const color=()=>save.evaluate(n=>getComputedStyle(n).filter);
   await page.mouse.move(0,0);const normal=await color();
   await save.hover();await expect.poll(color).not.toBe(normal);
   await page.mouse.move(0,0);
  }
  await check('draft');
  await page.evaluate(()=>window.actions=0);
  await hit('[data-all]');await expect(el('[data-link]')).toHaveCount(40);
  await check('links');
  await el('#filter').fill('Леон Мар-Вега');await hit('[data-link="37"]');
  await check('reference');
  if(!mobile){
   await visible();
   await page.setViewportSize({width:390,height:844});
   await expect(el('dialog:modal .reference')).toBeVisible();
   await page.setViewportSize({width:1200,height});
   await expect(el('.side .reference')).toBeVisible();
   await expect(el('[type=range]')).toHaveValue('3');
  }
  await hit('[data-back]');await expect(el('#filter')).toHaveValue('Леон Мар-Вега');
  await hit('#dismiss');await expect(el('[data-all]')).toBeFocused();
  const returned=await state();
  if(JSON.stringify(returned)!==JSON.stringify(draft)){console.log('draft mismatch',draft.slice(1),returned.slice(1));findings.push(name+' draft')}
  const actions=await page.evaluate(()=>window.actions);
  stats.push({name,portable,actions,catalog,lines,families,editorHeight,reader:before,draftChars:text.length,selection:draft.slice(1)});
  await hit('[data-cancel]');await check('discard');await page.keyboard.press('Escape');
  await expect(ta).toHaveValue(text);await visible();await hit('[data-save]');
  await expect(save).toHaveAttribute('aria-busy','true');
  if(!portable)await page.screenshot({path:'results/'+name+'-busy.png'});
  await expect(el('section>p')).toContainText('ТЕСТ');
  await hit('[data-edit]');await expect(ta).toHaveValue(text);await ta.fill('потерять');await hit('[data-cancel]');await hit('[data-drop]');
  await expect(el('section>p')).toContainText('ТЕСТ');
  await hit('[data-view]');await check('player');
  await el('summary.public').focus();
  await expect(el('summary.public')).toBeFocused();
  await page.keyboard.press('PageDown');
  await expect.poll(async()=>(await pos())[0]).toBeGreaterThan(0);
  await hit('[data-all]');
  await expect(el('[data-link]')).toHaveCount(38);
  await expect(el('body')).not.toContainText(/Мира Вейл|ТЕСТ|Только мастер|Тея Брин-Вега/);
  await expect(el('[data-edit]')).toHaveCount(0);
  assert.deepEqual(await page.evaluate(()=>window.violations),[]);
 }catch(e){console.log(name,String(e).slice(0,450));await page.screenshot({path:'results/'+name+'-error.png'});throw e}
 finally{await ctx.close()}
}
for(const pattern of ['edition','archive'])for(const mobile of [false,true]){
 for(const dark of [false,true])await run(pattern,mobile,dark);
 await run(pattern,mobile,false,true);
 if(!mobile)for(const dark of [false,true])await run(pattern,false,dark,false,true);
}
await browser.close();
fs.writeFileSync('results/metrics.json',JSON.stringify(stats,null,2));
assert.deepEqual(findings,[]);
