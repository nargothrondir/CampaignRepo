import {chromium,expect} from '@playwright/test';
import axe from 'axe-core';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const origin='http://localhost:3703';
const csp="default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'";
const browser=await chromium.launch();
const findings=[],stats=[];
async function run(pattern,mobile,dark,portable=false){
 const reveal=async locator=>{
   await locator.scrollIntoViewIfNeeded();
   await expect(locator).toBeInViewport({ratio:0.99});
   const clear=()=>locator.evaluate(n=>{
     const b=n.getBoundingClientRect();
     return n.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
   });
   if(!await clear())await locator.evaluate(n=>n.scrollIntoView({block:'center'}));
   assert.ok(await clear(),'Fact is occluded');
 };
 const name=[pattern,mobile?'mobile':'desktop',dark?'dark':'light'].join('-');
 const ctx=await browser.newContext({locale:'ru-RU',viewport:mobile?{width:390,height:844}:{width:1440,height:960},colorScheme:dark?'dark':'light',hasTouch:mobile,isMobile:mobile,serviceWorkers:'block'});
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
 const mark=async stage=>{
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
   const result=await page.evaluate(()=>{
     const stats={clicks:window.actions,px:Math.round(window.scrollDistance)};
     window.actions=window.scrollDistance=0;return stats;
   });
   if(!portable){stats.push({name,stage,...result});console.log(name,stage,result)}
 };
 try{
   await page.goto((portable?pathToFileURL('results/prototypes.html').href:origin+'/')+'#'+pattern);
   await el('[data-search]').waitFor();
   await expect(el('[data-'+pattern+']')).toHaveAttribute('aria-pressed','true');
   if(!portable)await page.evaluate(axe.source);
   await check('index');
   if(pattern!=='b'&&!mobile)await expect(el('[data-id="0"]')).toHaveAttribute('aria-current','true');
   if(pattern!=='b'&&!mobile&&!dark&&!portable){
     await hit('[data-view]');
     await page.setViewportSize({width:390,height:844});
     await expect(el('[data-title]')).toBeVisible();
     await hit('[data-return]');
     await page.setViewportSize({width:1440,height:960});
     await hit('[data-role]');await hit('[data-role]');
     await hit('[data-edit]');
     const old=await el('[data-note]').inputValue();
     await el('[data-note]').fill('Проверка размера');
     await page.setViewportSize({width:390,height:844});
     await expect(el('[data-note]')).toBeVisible();
     await expect(el('[data-note]')).toHaveValue('Проверка размера');
     await el('[data-note]').fill(old);await hit('[data-cancel]');
     await hit('[data-back]');
     await page.setViewportSize({width:1440,height:960});
   }
   await mark('initial');
   await hit('[data-search]');await page.keyboard.insertText('Мира');
   await el('[data-filter]').selectOption('Причал');
   await expect(el('[data-id]')).toHaveCount(2);
   await hit('[data-id="4"]');
   await expect(el('[data-title]')).toHaveText('Мира Венн');
   await expect(el('[data-private]')).toContainText('Совет');
   await mark('find');await check('read');
   await hit('[data-edit]');await hit('[data-note]');await el('[data-note]').fill('Новая запись мастера');
   await expect(el('[data-save]')).toBeInViewport({ratio:1});
   await check('edit');await hit('[data-save]');
   await expect(el('[data-private]')).toHaveText('Новая запись мастера');
   await mark('edit');
   await hit('[data-link="0"]');
   const fact=pattern==='a'?'[data-story]':'[data-fact]';
   await expect(el(fact)).toContainText('Указывает путь');
   const proof=el(pattern==='a'?'[data-private]':'[data-linked-note]');
   await expect(proof).toContainText('Дважды гасил');
   await reveal(proof);
   await check('link');
   await hit(pattern==='a'?'[data-back]':'[data-close]');
   await expect(el('[data-link="0"]')).toBeFocused();
   await expect(el('[data-title]')).toHaveText('Мира Венн');
   await mark('relation');
   await hit('[data-link="0"]');
   if(pattern!=='a')await hit('[data-full]');
   await expect(el('[data-title]')).toHaveText('Элиас Норд');
   await hit('[data-back]');
   await expect(el('[data-title]')).toHaveText('Мира Венн');
   await mark('full');
   await hit('[data-view]');
   await expect(el('[data-linked-note],[data-private],[data-id],[data-note]')).toHaveCount(0);
   await expect(el('[data-title]')).toHaveText('Мира в сером');
   const hidden=/Венн|Ида Грей|Тайный договор|Новая запись мастера/;
   assert.ok(!hidden.test(await el('body').innerText()));
   await check('preview');await hit('[data-return]');
   await expect(el('[data-view]')).toBeFocused();
   await mark('preview');
   if(pattern!=='a'){
     await hit('[data-link="0"]');
     await expect(el('[data-linked-note]')).toBeVisible();
     await hit('[data-view]');
     await expect(el('[data-linked-note],[data-private],[data-id],[data-close]')).toHaveCount(0);
     assert.ok(!hidden.test(await el('body').innerText()));
     await hit('[data-return]');
     await mark('openPanePreview');
   }
   await hit('[data-edit]');await el('[data-note]').fill('Черновик');
   let blocked=false;
   page.on('dialog',async d=>{blocked=true;await d.dismiss()});
   await hit('[data-link="0"]');
   if(pattern!=='a'){
     await expect(proof).toContainText('Дважды гасил');
     await reveal(proof);
     await expect(el('[data-note]')).toHaveValue('Черновик');
     await check('draft');
     await page.keyboard.press('Escape');
     await expect(el('[data-link="0"]')).toBeFocused();
   }else await check('draft');
   assert.equal(blocked,pattern==='a');
   await expect(el('[data-note]')).toHaveValue('Черновик');
   await el('[data-note]').fill('Новая запись мастера');await hit('[data-cancel]');
   await mark('draft-check');
   if(pattern==='b'||mobile)await hit('[data-back]');
   await expect(el('[data-search]')).toHaveValue('Мира');
   await expect(el('[data-filter]')).toHaveValue('Причал');
   await hit('[data-id="3"]');
   await expect(el('[data-title]')).toHaveText('Мира Соль');
   await mark('pickSecond');
   if(pattern==='b'||mobile)await hit('[data-back]');
   await hit('[data-id="4"]');
   await hit('[data-edit]');
   const longText=Array.from({length:10},(_,i)=>'День '+(i+1)+'. Волны разбиваются о скалы. Ветер с севера меняет курс судна, и на горизонте показывается белая башня.').join('\n\n');
   await el('[data-public]').fill(longText);
   await hit('[data-save]');
   await expect(el('[data-story]')).toContainText('День 10.');
   await el('.reader').evaluate(n=>n.scrollTop=0);
   await mark('prepareLong');
   await check('long');
   await hit('[data-link="0"]');
   await reveal(proof);
   await hit(pattern==='a'?'[data-back]':'[data-close]');
   await expect(el('[data-link="0"]')).toBeFocused();
   await mark('longRelation');
   await el('.reader').evaluate(n=>n.scrollTop=n.scrollHeight);
   await mark('prepareEnd');
   await hit('[data-link="0"]');
   await reveal(proof);
   await hit(pattern==='a'?'[data-back]':'[data-close]');
   await expect(el('[data-link="0"]')).toBeFocused();
   await mark('endRelation');
   if(pattern!=='a')await hit('[data-link="0"]');
   await hit('[data-role]');
   await expect(el('[data-linked-note],[data-private],[data-close]')).toHaveCount(0);
   await el('[data-search]').fill('Мира');
   await el('[data-id="4"]').press('Enter');
   await expect(el('[data-title]')).toHaveText('Мира в сером');
   await expect(el('[data-edit],[data-private]')).toHaveCount(0);
   assert.ok(!hidden.test(await el('body').innerText()));
   await check('player');
   await mark('preparePlayer');
   await el('[data-link="0"]').press('Enter');
   await expect(el(fact)).toContainText('Указывает путь');
   await reveal(el(fact));
   await expect(el('[data-linked-note],[data-private]')).toHaveCount(0);
   assert.ok(!hidden.test(await el('body').innerText()));
   await el(pattern==='a'?'[data-back]':'[data-close]').press('Enter');
   await expect(el('[data-link="0"]')).toBeFocused();
   await mark('playerKeyboard');
   await hit('[data-link="3"]');
   await expect(el(fact)).toContainText('Командует судном');
   await reveal(el(fact));
   await hit(pattern==='a'?'[data-back]':'[data-close]');
   await expect(el('[data-link="3"]')).toBeFocused();
   await mark('lastPublic');
   await hit('[data-dark]');
   await expect(el('[data-dark]')).toHaveAttribute('aria-pressed',String(!dark));
   await page.setViewportSize({width:320,height:700});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'320px detail');
   await hit('[data-back]');
   await expect(el('[data-search]')).toBeVisible();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'320px catalog');
   if(pattern==='c'&&!portable&&!dark&&!mobile){
     for(const width of [768,1119,1120]){
       await page.setViewportSize({width,height:820});
       await hit('[data-id="4"]');
       await hit('[data-link="0"]');
       await reveal(el('[data-fact]'));
       assert.ok(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.sheet,article,aside,.targets')].every(n=>n.scrollWidth<=n.clientWidth+1)),'reference reflow '+width);
       await hit('[data-close]');
     }
   }
   await hit('[data-'+({a:'b',b:'c',c:'a'}[pattern])+']');
   await expect(el('[data-search]')).toBeVisible();
   assert.deepEqual(await page.evaluate(()=>window.violations),[]);
 }catch(e){
   await page.screenshot({path:'results/'+name+'-error.png'});throw e;
 }finally{await ctx.close()}
}
try{
 for(const p of ['a','b','c'])for(const mobile of [false,true])for(const dark of [false,true])await run(p,mobile,dark);
 for(const p of ['a','b','c'])for(const mobile of [false,true])await run(p,mobile,mobile,true);
 assert.deepEqual(findings,[]);
}finally{
 fs.writeFileSync('results/metrics.json',JSON.stringify({stats,findings},null,2));
 await browser.close();
}
