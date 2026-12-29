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
   if(url.href.split('#')[0]===pathToFileURL('results/player.html').href||portable&&url.protocol==='file:')return route.continue();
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
  async function theme(){
   const chooser=el('[data-theme-mode]'),root=el('.lab'),current=dark?'dark':'light',other=dark?'light':'dark';
   await expect(el('#themes,#widths,[data-grip],[data-reset-context]')).toHaveCount(0);
   await expect(chooser).toHaveAttribute('data-theme-mode','system');
   await expect(root).toHaveCSS('color-scheme',current);
   await page.emulateMedia({colorScheme:other});await expect(root).toHaveCSS('color-scheme',other);
   await hit('[data-theme-mode]');
   await expect(chooser).toHaveAttribute('data-theme-mode','light');
   await expect(root).toHaveCSS('color-scheme','light');
   await expect(el(':popover-open')).toHaveCount(0);
   if(mobile)await hit('[data-theme-mode]');else await chooser.press('Enter');
   await expect(chooser).toHaveAttribute('data-theme-mode','dark');
   if(!portable&&!mobile&&!short&&!dark&&page.url().startsWith(origin)){
    await page.reload();await expect(chooser).toHaveAttribute('data-theme-mode','dark');
   }
   await page.emulateMedia({colorScheme:current});await expect(root).toHaveCSS('color-scheme','dark');
   await hit('[data-theme-mode]');await expect(chooser).toHaveAttribute('data-theme-mode','system');
   await expect(root).toHaveCSS('color-scheme',current);
  }
  async function toolsOrder(){
   const buttons=el('.tools button:visible');
   assert.ok(await buttons.last().evaluate(n=>n.hasAttribute('data-more')));
   const first=el('[data-view],[data-leave]');
   if(await first.count())assert.ok((await first.boundingBox()).x<(await el('[data-theme-mode]').boundingBox()).x);
   assert.ok((await el('[data-theme-mode]').boundingBox()).x<(await el('[data-more]').boundingBox()).x);
  }
  async function singleRow(){
   if(!mobile)return;
   await expect(el('.banner')).toHaveCount(0);
   const layout=await el('.actions').evaluate(n=>Array.from(n.querySelectorAll('button')).filter(b=>b.offsetWidth).map(b=>{
    const r=b.getBoundingClientRect();return [r.left,r.right,r.top+r.height/2,r.height];
   }));
   assert.ok(layout.length>=3&&layout.every(([x,end,y,h],i)=>x>=0&&end<=390&&h>=44&&Math.abs(y-layout[0][2])<1&&(!i||x>=layout[i-1][1])),JSON.stringify(layout));
   if(await el('[data-save]').count())return;
   await toolsOrder();
   const toggle=el('[data-view],[data-leave]');
   if(await toggle.count())await expect(toggle.locator('svg')).toBeVisible();
  }
  async function setWidth(){
   const divider=el('.divider:not(.right)');
   await divider.press('End');
   for(let i=0;i<4;i++)await divider.press('Shift+ArrowLeft');
   await expect(divider).toHaveAttribute('aria-valuenow','276');
  }
  await el('[data-search]').waitFor();await theme();await toolsOrder();
  await el('[data-eye="3"]').waitFor();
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
  await hit('[data-more]');await check('reading');await page.keyboard.press('Escape');
  const catalog=await el('nav .results').first().evaluate(n=>Array.from(n.children).filter(b=>b.getBoundingClientRect().bottom<=n.getBoundingClientRect().bottom).length);
  const eye=i=>el('[data-eye="'+i+'"]');
  await eye(3).press('Enter');await expect(el('[data-abort]')).toBeFocused();
  await expect(el('.publish')).toContainText('Кай Велл');
  await check('publish');
  await page.keyboard.press('Escape');await expect(eye(3)).toBeFocused();
  await expect(eye(3)).toHaveAttribute('data-muted','true');
  await hit('[data-eye="4"]');await expect(el('.publish')).toContainText('утверждение');
  await expect(el('[data-apply]')).toHaveCount(0);await hit('[data-abort]');
  await hit('[data-eye="3"]');await hit('[data-apply]');
  await expect(eye(3)).toHaveAttribute('data-muted','false');
  await expect(el('.catalog-title')).toHaveText('Персонажи');
  await expect(el('.feedback')).toContainText('Кай Велл');await check('notification');
  await expect(el('[data-id="0"]')).toHaveAttribute('aria-current','true');
  await hit('[data-view]');
  const world=el('.world'),search=el('.world nav input[type=search]');
  async function clean(){
   const dom=await world.evaluate(n=>n.outerHTML);
   assert.doesNotMatch(dom,/Дождь заглушал|Мира Вейл|Смотрительница порта|ТЕСТ|Только мастер|Видно игрокам|Глазами игрока|Скрыто|Арден Торн|Тея Брин-Вега|Скрывает второй маршрут|Работает на совет|data-eye|data-id=|data-link|data-edit|data-save/);
  }
  async function lookup(value){
   await search.fill(value);
   return el('.world nav .results button').count();
  }
  await clean();
  assert.equal(await lookup('Кай Велл'),3); // Page plus two published mentions.
  await search.fill('');
  await hit('.world nav .results button:nth-child(2)');
  await singleRow();
  const mentioned=el('#context [data-related]');
  await hit('[data-all]');
  await expect(mentioned).toHaveCount(3);
  await expect(el('#context')).toContainText('Кай Велл');await hit('[data-dismiss]');
  await hit('[data-leave]');
  await hit('[data-eye="3"]');await check('withdraw');await hit('[data-apply]');
  await expect(eye(3)).toHaveAttribute('data-muted','true');
  await hit('[data-view]');await clean();
  assert.equal(await lookup('Кай Велл'),0);
  await expect(el('.world nav .results button').filter({hasText:/^Кай ВеллЛоцман/})).toHaveCount(0);
  await search.fill('');
  await hit('.world nav .results button:nth-child(2)');
  await hit('[data-all]');await expect(mentioned).toHaveCount(2);
  await expect(el('#context')).not.toContainText('Кай Велл');await hit('[data-dismiss]');
  await hit('[data-leave]');
  if(!mobile){
   await el('[data-search]').fill('Кай');
   await hit('[data-edit]');await el('textarea').fill('не терять');
   await page.setViewportSize({width:390,height:844});
   await expect(el('[data-save]')).toBeInViewport({ratio:1});
   await hit('[data-menu]');await expect(el('[data-return]')).toBeVisible();await hit('[data-return]');
   await expect(el('textarea')).toHaveValue('не терять');
   await page.setViewportSize({width:1200,height});
   await expect(el('[data-search]')).toHaveValue('Кай');
   await hit('[data-cancel]');await hit('[data-drop]');
  }
  await el('[data-search]').clear();
  await hit('[data-id="1"]');
  await expect(el('h1')).toHaveText('Элиас Ренн');
  if(mobile)await hit('[data-menu]');
  await el('[data-search]').fill('Мира');
  await hit('[data-id="0"]');
  if(!mobile){
   await el('[data-search]').clear();
   const gutter=el('.divider');
   const bounds=await gutter.boundingBox();
   await page.mouse.move(bounds.x+5,bounds.y+120);await page.mouse.down();
   await page.mouse.move(bounds.x+61,bounds.y+120,{steps:9});
   await page.mouse.up();
   await expect(gutter).toHaveAttribute('aria-valuenow','296');
   await gutter.press('Home');await expect(gutter).toHaveAttribute('aria-valuenow','210');
   await gutter.press('End');await expect(gutter).toHaveAttribute('aria-valuenow','372');
   await gutter.press('ArrowLeft');await expect(gutter).toHaveAttribute('aria-valuenow','364');
   await page.setViewportSize({width:950,height});await expect(gutter).toHaveAttribute('aria-valuenow','294');
   await page.setViewportSize({width:1200,height});await expect(gutter).toHaveAttribute('aria-valuenow','364');
   await gutter.press('Enter');await expect(el('[data-menu]')).toBeFocused();
   await page.keyboard.press('Enter');await expect(gutter).toBeVisible();
   await setWidth();
   await check('width');await page.keyboard.press('Escape');
   await hit('[data-menu]');await expect(el('.workspace nav')).toBeHidden();await hit('[data-menu]');
   await hit('[data-menu]');await hit('[data-focus]');await expect(el('.workspace nav')).toBeHidden();await hit('[data-menu]');
   await expect(el('.workspace nav')).toHaveCSS('width','276px');
  }
  await page.evaluate(()=>document.fonts.ready);
  async function centered(){
   const layout=await page.evaluate(()=>{
    const rect=s=>document.querySelector(s).getBoundingClientRect();
    const main=rect('main'),doc=rect('.reader article');
    return [Math.abs((doc.x+doc.width/2)-(main.x+main.width/2)),Math.abs(rect('.head h1').x-doc.x),Math.abs(rect('[data-all]').x-doc.x)];
   });
   assert.ok(layout.every(d=>d<2),JSON.stringify(layout));
  }
  const measure=()=>page.evaluate(()=>['.head h1','.reader article','main'].map(selector=>{
   const r=document.querySelector(selector).getBoundingClientRect();return [r.left,r.top];
  }));
  const gm=await measure();
  await centered();await singleRow();await check('read');
  if(!mobile){
   await hit('[data-all]');
   const right=el('.divider.right'),b=await right.boundingBox();
   await page.mouse.move(b.x+5,b.y+100);await page.mouse.down();
   await page.mouse.move(b.x-27,b.y+100,{steps:8});await page.mouse.up();
   await expect(right).toHaveAttribute('aria-valuenow','320');
   await centered();await check('split');
   await el('#filter').fill('Леон');await hit('[data-more]');await page.keyboard.press('Escape');
   await expect(el('#filter')).toHaveValue('Леон');await hit('[data-dismiss]');
  }
  if(mobile)for(const selector of ['[data-menu]','[data-edit]']){
   assert.ok(await el(selector).evaluate(button=>{
    const b=button.getBoundingClientRect(),label=button.querySelector('.touch').getBoundingClientRect();
    return label.right<=b.right && label.left>=b.left && b.right<=innerWidth;
   }),selector+' must contain its touch label');
  }
  if(!mobile){
   await page.setViewportSize({width:1920,height:1080});
   await centered();await check('wide');
   await hit('[data-focus]');await centered();await check('focus');await hit('[data-focus]');
   await hit('[data-all]');await centered();await check('wide-links');await hit('[data-dismiss]');
   await page.setViewportSize({width:1200,height});
   await el('[data-all]').hover();
   await expect(page.getByRole('tooltip').filter({hasText:'Связи персонажа'})).toBeVisible();
   await check('tooltip');
   await page.mouse.move(0,0);
   await el('[data-edit]').focus();await page.keyboard.press('Shift+Tab');
   await page.keyboard.press('Tab');
   await expect(page.getByRole('tooltip').filter({hasText:'Править заметки'})).toBeVisible();
   await page.keyboard.press('Escape');
  }
  await hit('[data-more]');await hit('[data-size="20"]');
  await expect(el('article h3+p').first()).toHaveCSS('font-size','20px');
  await check('large');
  await hit('[data-more]');await hit('[data-size="16"]');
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
  await hit('.shortcut:nth-of-type(2)');await centered();
  await hit('[data-dismiss]');assert.deepEqual(await pos(),before);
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
  await expect(el('[data-view]')).toBeDisabled();await expect(eye(0)).toBeDisabled();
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
  await singleRow();await check('draft');
  await page.goBack();await expect(el('h1')).toHaveText('Элиас Ренн');
  await expect(el('[data-resume]')).toBeVisible();await expect(ta).not.toBeVisible();
  assert.doesNotMatch(await page.evaluate(()=>location.href+JSON.stringify(history.state)),/ТЕСТ|Вейл|Элиас|Скрывает/);
  await page.goForward();await expect(el('h1')).toHaveText('Мира Вейл');
  await expect(ta).toBeVisible();assert.deepEqual(await state(),draft);
  if(mobile){await hit('[data-menu]');await el('[data-search]').clear()}
  {
   await hit('[data-eye="3"]');
   await expect(el('[data-abort]')).toBeFocused();
   await hit('[data-apply]');await expect(eye(3)).toHaveAttribute('data-muted','true');
   await expect(eye(3)).toHaveAttribute('data-muted','false');
   await expect(eye(3)).toBeFocused();
   if(!mobile)assert.deepEqual(await state(),draft);
   await hit('[data-eye="3"]');await hit('[data-apply]');
   await expect(eye(3)).toHaveAttribute('data-muted','true');
   if(mobile)await hit('[data-return]');
   assert.deepEqual(await state(),draft);
  }
  await page.evaluate(()=>window.actions=0);
  await hit('[data-all]');await expect(el('[data-related]')).toHaveCount(40);
  await check('links');
  await el('#filter').fill('Леон Мар-Вега');await hit('[data-related="Леон Мар-Вега"]');
  await check('reference');
  if(!mobile){
   await visible();
   await page.setViewportSize({width:390,height:844});
   await expect(el('dialog:modal .reference')).toBeVisible();
   await page.setViewportSize({width:1200,height});
   await expect(el('.side .reference')).toBeVisible();
   await expect(el('.divider:not(.right)')).toHaveAttribute('aria-valuenow','276');
  }
  await hit('[data-back]');await expect(el('#filter')).toHaveValue('Леон Мар-Вега');
  await hit('[data-dismiss]');await expect(el('[data-all]')).toBeFocused();
  const returned=await state();
  if(JSON.stringify(returned)!==JSON.stringify(draft)){console.log('draft mismatch',draft.slice(1),returned.slice(1));findings.push(name+' draft')}
  const actions=await page.evaluate(()=>window.actions);
  stats.push({name,portable,actions,catalog,lines,families,editorHeight,reader:before,draftChars:text.length,selection:draft.slice(1)});
  await hit('[data-cancel]');await check('discard');await page.keyboard.press('Escape');
  await expect(ta).toHaveValue(text);await visible();await hit('[data-save]');
  await expect(save).toHaveAttribute('aria-busy','true');
  if(!portable)await page.screenshot({path:'results/'+name+'-busy.png'});
  await page.goBack();await expect(el('h1')).toHaveText('Элиас Ренн');
  await expect(ta).toHaveCount(0);await expect(el('.actions')).not.toContainText('Сохранено');
  await page.goForward();await expect(el('article section>p')).toContainText('ТЕСТ');
  await hit('[data-edit]');await expect(ta).toHaveValue(text);await ta.fill('потерять');await hit('[data-cancel]');await hit('[data-drop]');
  await expect(el('article section>p')).toContainText('ТЕСТ');
  await hit('[data-view]');await clean();
  async function readWorld(standalone=false){
   await toolsOrder();
   if(mobile)await hit('.world nav .results button:first-child');
   await expect(el('.world h1')).toHaveText('Серая чайка');
   await singleRow();
   await expect(el('.world [data-all]')).toHaveCount(0);
   await check(standalone?'world-alias':'alias');
   if(mobile)await hit('[data-menu]');
   for(const q of ['Мира Вейл','Смотрительница','Арден Торн','Тея Брин-Вега','Работает на совет'])assert.equal(await lookup(q),0);
   assert.equal(await lookup('мерной цепью'),1);await search.fill('');
   await hit('.world nav .results button:nth-child(2)');
   if(standalone&&!mobile){
    await setWidth();await page.keyboard.press('Escape');
    await page.mouse.move(0,0);await page.keyboard.press('Escape');
   }
   await clean();await centered();await singleRow();await check(standalone?'world':'player');
   assert.deepEqual(await measure(),gm);
   const reader=el('.world .reader');
   await expect(reader).toHaveAttribute('tabindex','0');
   if(!mobile){
    await el('.shortcut').last().focus();await page.keyboard.press('Tab');await expect(reader).toBeFocused();
    await page.keyboard.press('PageDown');await expect.poll(()=>reader.evaluate(n=>n.scrollTop)).toBeGreaterThan(0);
    await page.keyboard.press('Home');await expect.poll(()=>reader.evaluate(n=>n.scrollTop)).toBe(0);
   }
   await hit('[data-all]');await clean();
   if(!mobile){
    await centered();
    const right=el('.divider.right');
    if(!standalone)await expect(right).toHaveAttribute('aria-valuenow','320');
    await expect(el('[data-reset-context]')).toHaveCount(0);
    await right.press('Home');await expect(right).toHaveAttribute('aria-valuenow','252');
    await right.press('ArrowLeft');await expect(right).toHaveAttribute('aria-valuenow','260');
    await right.press('Enter');await expect(el('[data-all]')).toBeFocused();
    await hit('[data-all]');await expect(right).toHaveAttribute('aria-valuenow','260');
    await right.press('Shift+ArrowLeft');await right.press('Shift+ArrowLeft');await right.press('ArrowLeft');
    await expect(right).toHaveAttribute('aria-valuenow','316');
    await centered();
   }
   await check(standalone?'world-links':'player-links');
   if(mobile){
    const sheet=await el('#context').boundingBox();
    console.log('Sheet height',name,sheet.height);
    assert.ok(sheet.height>150&&sheet.height<370);
   }
   await expect(mentioned).toHaveCount(2);
   await mentioned.first().click();await clean();
   await check(standalone?'world-reference':'player-reference');await hit('[data-visit]');
   await expect(el('.world h1')).toHaveText('Серая чайка');
   await el('[data-prev]').press('Enter');await expect(el('.world h1')).toHaveText('Элиас Ренн');
   await page.goForward();await expect(el('.world h1')).toHaveText('Серая чайка');
   await page.goBack();await expect(el('.world h1')).toHaveText('Элиас Ренн');
   await hit('[data-all]');await mentioned.first().click();
   await expect(el('.reference')).toBeVisible();
   await page.goBack();await expect(el('.world h1')).toHaveText('Серая чайка');
   await expect(el('#context')).toHaveCount(0);
   await page.goForward();await expect(el('.world h1')).toHaveText('Элиас Ренн');
   await clean();
  }
  await readWorld();await hit('[data-leave]');
  await expect(el('h1')).toHaveText('Мира Вейл');
  await expect(el('article section>p').first()).toContainText('ТЕСТ');
  if(mobile)await hit('[data-menu]');
  await hit('[data-eye="0"]');await hit('[data-apply]');
  await hit('[data-view]');assert.equal(await lookup('Серая чайка'),0);
  await search.fill('');await hit('.world nav .results button:first-child');
  await hit('[data-all]');await expect(mentioned).toHaveCount(1);await hit('[data-dismiss]');await hit('[data-leave]');
  await hit('[data-eye="0"]');await expect(el('.release')).toContainText('Серая чайка');
  await expect(el('.release')).not.toContainText('Мира Вейл');await check('masked');
  await hit('[data-apply]');await hit('[data-view]');assert.equal(await lookup('Серая чайка'),2); // Alias and one published mention.
  assert.deepEqual(await page.evaluate(()=>window.violations),[]);
  if(!mobile&&!portable&&!short&&!dark){
   for(const failure of ['taken','stale','denied','offline']){
    await page.goto(origin+'/#'+failure);await page.reload();
    await expect(el('.workspace nav')).toHaveCSS('width','276px');
    await hit('[data-edit]');await ta.fill('Сохранить этот текст');
    await hit('[data-eye="3"]');await hit('[data-apply]');
    await expect(el('[role=alert]')).toBeVisible();
    await expect(eye(3)).not.toHaveAttribute('data-muted','false');
    await page.screenshot({path:'results/rejection-'+failure+'.png'});
    if(['stale','offline'].includes(failure)){
     await expect(eye(3)).toContainText('?');
     await hit('[data-abort]');await expect(eye(3)).toContainText('?');
     await hit('[data-eye="3"]');
     await hit('[data-apply]');
     await expect(eye(3)).toHaveAttribute('data-muted',failure==='offline'?'false':'true');
    }else await hit('[data-abort]');
    await expect(ta).toHaveValue('Сохранить этот текст');
    await hit('[data-cancel]');await hit('[data-drop]');
    assert.deepEqual(await page.evaluate(()=>window.violations),[]);
   }
  }
  {
   await page.goto(pathToFileURL('results/player.html').href+'#'+pattern);
   if(!portable)await page.evaluate(axe.source);
   await world.waitFor();await theme();await expect(el('[data-leave]')).toHaveCount(0);
   await expect(el('[data-view]')).toHaveCount(0);await expect(el('body')).not.toContainText('К мастеру');
   await readWorld(true);
  }
  assert.deepEqual(await page.evaluate(()=>window.violations),[]);
 }catch(e){console.log(name,String(e).slice(0,450));await page.screenshot({path:'results/'+name+'-error.png'});throw e}
 finally{await ctx.close()}
}
for(const pattern of ['edition'])for(const mobile of [false,true]){
 for(const dark of [false,true])await run(pattern,mobile,dark);
 await run(pattern,mobile,false,true);
 if(!mobile)for(const dark of [false,true])await run(pattern,false,dark,false,true);
}
await browser.close();
fs.writeFileSync('results/metrics.json',JSON.stringify(stats,null,2));
assert.deepEqual(findings,[]);
