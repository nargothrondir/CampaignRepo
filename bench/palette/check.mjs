import assert from 'node:assert/strict';
import {readFileSync as read, readdirSync, writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {chromium,expect} from '@playwright/test';
import axe from '../ui/node_modules/axe-core/axe.js';
const ui=process.argv[2],dir='m3/web/dist/',origin='http://127.0.0.4:3703';
const accounts=Object.fromEntries(read(0,'utf8').trim().split('\n').map(x=>x.split(' ')));
const files=readdirSync(dir,{recursive:true});
const result={ui,profiles:[],events:[]};
for(const kind of ['js','css']){
  const buffers=files.filter(x=>x.endsWith('.'+kind)).map(x=>read(dir+x));
  result[kind]=buffers.reduce((a,b)=>a+b.length,0);
  result[kind+'Gzip']=buffers.reduce((a,b)=>a+gzipSync(b,{level:9}).length,0);
}
console.log('SIZE',JSON.stringify(result));
const browser=await chromium.launch();
const url=origin+'/campaigns/1';
async function profile(mobile,role){
  const c=await browser.newContext({locale:mobile?'ru-RU':'en-US',colorScheme:mobile?'dark':'light',viewport:mobile?{width:390,height:844}:{width:1440,height:960},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
  const login=await c.request.post(origin+'/api/auth/login',{headers:{origin},data:{login:role,password:accounts[role]}});
  assert.equal(login.status(),200);
  const p=await c.newPage();
  p.setDefaultTimeout(4500);
  const row={role,mobile,axe:{},csp:[],errors:[],overflow:[],open:[],ux:[]};
  result.profiles.push(row);
  p.on('pageerror',e=>row.errors.push(e.name));
  let scanning=false;
  row.axeCsp=[];
  await p.exposeFunction('violation',d=>(scanning?row.axeCsp:row.csp).push(d));
  await p.addInitScript(()=>document.addEventListener('securitypolicyviolation',e=>window.violation([e.effectiveDirective,e.sourceFile?.split('/').pop(),e.lineNumber])));
  async function capture(stage){
    if(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth))row.overflow.push([stage,await p.evaluate(()=>[...document.querySelectorAll('body *')].filter(x=>x.getBoundingClientRect().right>innerWidth).map(x=>x.tagName+' '+x.className).slice(0,3))]);
    await p.screenshot({path:'bench/ui/'+role+'-'+mobile+'-'+stage+'.png'});
    scanning=true;
    await p.evaluate(axe.source);
    const issues=await p.evaluate(async()=> (await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>[v.id,v.impact,v.nodes.length,v.nodes[0]?.target]));
    scanning=false;
    row.axe[stage]=issues;
  }
  try {
    const loaded=new Set();
    p.on('request',req=>{
      const u=new URL(req.url());
      if(req.method()!=='GET'||u.origin!==origin)row.errors.push('mutation or external request');
      if(/\.(css|js)$/.test(u.pathname))loaded.add(u.pathname);
    });
    const r=await p.goto(url);
    assert.equal(r.headers()['content-security-policy'],"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'");
    const search=p.locator('[data-wiki-search]');
    await search.waitFor();
    assert.equal(await p.locator('html').getAttribute('lang'),mobile?'ru':'en');
    assert.equal(await p.locator('html').getAttribute('data-theme'),mobile?'dark':'light');
    const button=p.locator('[data-palette]'), dialog=p.getByRole('dialog'), input=dialog.locator('input');
    const choices=dialog.locator('[data-choice]');
    const after=()=>p.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok()))));
    const focused=el=>el.evaluate(node=>node===document.activeElement);
    const test=(ok,reason)=>{if(!ok&&!row.ux.includes(reason))row.ux.push(reason)};
    for(let i=0;i<7;i++){
      await search.focus();
      const ms=await p.evaluate(async()=>{
        const t=performance.now();
        window.dispatchEvent(new KeyboardEvent('keydown',{key:'k',code:'KeyK',ctrlKey:true,bubbles:true,cancelable:true}));
        for(let frame=0;frame<40;frame++){
          await new Promise(ok=>requestAnimationFrame(ok));
          if(document.activeElement.matches('input[type="search"]:not([data-wiki-search])')&&document.activeElement.checkVisibility())return performance.now()-t;
        }
        return -1;
      });
      row.open.push(Math.round(ms));
      test(ms>=0,'autofocus');
      await expect(dialog).toBeVisible();
      await p.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();
      await after();test(await focused(search),'return to search');
    }
    if(mobile)await button.tap();else await button.click();
    await expect(dialog).toBeVisible();
    await after();
    test(await focused(input),'button autofocus');
    test(await p.getByRole('dialog',{name:mobile?'Перейти':'Jump to',exact:true}).count()===1,'dialog name');
    const geometry=await dialog.evaluate(el=>{
      const r=el.getBoundingClientRect(),s=getComputedStyle(el);
      return [Math.round(r.width),Math.round(r.height),r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1&&el.scrollWidth<=el.clientWidth+1,s.backgroundColor];
    });
    row.box=geometry;
    test(geometry[2]&&geometry[3]!=='rgba(0, 0, 0, 0)','geometry');
    row.loadedGzip=[...loaded].reduce((n,url)=>n+gzipSync(read(dir+url.slice(1)),{level:9}).length,0);
    const labels=await choices.allTextContents();
    row.choices=labels.length;
    if(role==='player'){
      assert.doesNotMatch(await p.content(),/Альбрехт|Совет хранителей/);
      assert.ok(!labels.some(x=>['Members','Участники'].includes(x)));
      assert.ok(labels.includes('Сущность во Тьме'));
    }
    await capture('dialog');
    for(const key of ['Shift+Tab','Tab']){
      for(let n=0;n<labels.length+4;n++){
        await p.keyboard.press(key);
        test(await dialog.evaluate(el=>el.contains(document.activeElement)||document.activeElement===document.body||document.activeElement.hasAttribute('data-focus-guard')),'tab escaped');
      }
    }
    // Tab visits options and updates selection. A fresh query resets it to -1.
    await input.fill('zzz');await input.fill('');
    await expect(choices).toHaveCount(labels.length);
    await p.keyboard.press('ArrowUp');test(await focused(choices.last()),'wrap last');
    await p.keyboard.press('ArrowDown');test(await focused(choices.first()),'wrap first');
    await p.keyboard.press('Escape');await expect(dialog).not.toBeVisible();await after();
    test(await focused(button),'return to trigger');
    await search.focus();await p.keyboard.press('Control+k');
    await input.fill('zzz-no-match');
    await expect(choices).toHaveCount(0);
    await input.fill(role==='gm'?'Альбрехт':'Сущность во Тьме');
    await expect(choices).toHaveCount(1);
    if(mobile)await choices.first().tap();else await p.keyboard.press('Enter');
    if(role==='gm'){
      const article=p.locator('[data-reading]');
      await article.waitFor();
      await p.waitForTimeout(250);
      test(await focused(article),'article focus');
    }else{
      await p.locator('.dossier h1').waitFor();
      assert.doesNotMatch(await p.content(),/Альбрехт|Совет хранителей/);
    }
    row.done=true;
  }catch(e){row.failure=e.message.split('\n').slice(0,4).join(' ').slice(0,300)}
  finally{
    await c.close();
    console.log('PROFILE',JSON.stringify(row));
  }
}
try{
  for(const mobile of [false,true])for(const role of ['gm','player'])await profile(mobile,role);
}finally{await browser.close();writeFileSync('bench/ui/result.json',JSON.stringify(result,null,2))}
// Security and core flows are hard gates. Report differences in focus and axe separately.
assert.ok(result.profiles.every(r=>r.done&&!r.errors.length&&!r.csp.length&&!r.overflow.length));
