import assert from 'node:assert/strict';
import {readFileSync as read, readdirSync, writeFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';
import {chromium,expect} from '@playwright/test';
import axe from 'axe-core';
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
  const row={role,mobile,axe:{},csp:[],errors:[],overflow:[],cleared:[],repeat:[],toggle:[]};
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
    const cd=await c.newCDPSession(p);
    await cd.send('Network.enable');
    for(let i=0;i<(role==='gm'?6:1);i++){
      if(i%2===0)await cd.send('Network.clearBrowserCache');
      const response=await p.goto(url);
      assert.match(response.headers()['content-security-policy'],/default-src 'self'/);
      assert.doesNotMatch(response.headers()['content-security-policy'],/unsafe-inline|unsafe-eval/);
      await p.locator('[data-wiki-search]').waitFor();
      row[i%2?'repeat':'cleared'].push(Math.round(await p.evaluate(()=>performance.now())));
      assert.equal(await p.locator('html').getAttribute('lang'),mobile?'ru':'en');
      assert.equal(await p.locator('html').getAttribute('data-theme'),mobile?'dark':'light');
    }
    const names=await p.locator('body').innerText();
    if(role==='player'){
      assert.match(names,/Сущность во Тьме/);
      assert.doesNotMatch(names,/Совет хранителей|Альбрехт/);
      assert.equal(await p.locator('[data-edit],[data-template],[data-settings]').count(),0);
      await capture('player');
      row.player=true;return;
    }
    await p.locator('[data-wiki-search]').fill('Альбрехт');
    await expect(p.locator('[data-page="albrecht"]')).toBeVisible();
    await p.locator('[data-wiki-search]').fill('');
    const trigger=p.locator('summary, button').filter({hasText:/Create from template|Создать по шаблону/}).first();
    const template=p.locator('[data-template]').first();
    const activate=async el=>mobile?el.tap():el.press('Enter');
    async function tabTo(el){
      if(mobile)return;
      for(let i=0;i<60;i++){
        if(await el.evaluate(node=>document.activeElement===node))return;
        await p.keyboard.press('Tab');
      }
      throw Error('Keyboard tab order skipped control');
    }
    await tabTo(trigger);
    await expect(template).not.toBeVisible();
    for(let i=0;i<3;i++){
      const start=performance.now();
      await activate(trigger);await template.waitFor();
      row.toggle.push(Math.round(performance.now()-start));
      if(!i)await capture('panel');
      await activate(trigger);await template.waitFor({state:'hidden'});
    }
    row.panel=true;
    await activate(p.locator('[data-page="albrecht"] [data-edit]'));
    const control=p.getByRole('switch',{name:/Hide portrait|Скрыть портрет/}).or(p.getByRole('checkbox',{name:/Hide portrait|Скрыть портрет/})).first();
    await expect(control).toBeChecked();
    await tabTo(control);
    await capture('editor');
    if(mobile)await p.getByText('Скрыть портрет от игроков',{exact:true}).first().tap();
    else await control.press('Space');
    await expect(control).not.toBeChecked();
    const save=p.waitForResponse(r=>r.request().method()==='PUT');
    await activate(p.locator('[data-save]'));
    assert.equal((await save).status(),200);
    await p.locator('[data-wiki-search]').waitFor();
    await p.reload();
    await activate(p.locator('[data-page="albrecht"] [data-edit]'));
    await expect(control).not.toBeChecked();
    await control.press('Space');
    await expect(control).toBeChecked();
    const restore=p.waitForResponse(r=>r.request().method()==='PUT');
    await activate(p.locator('[data-save]'));
    assert.equal((await restore).status(),200);
    const fresh=await c.request.get(origin+'/api/campaigns/1/wiki');
    const entity=(await fresh.json()).pages.find(x=>x.slug==='albrecht');
    assert.equal(entity.frontmatter.hidePortraitFromPlayers,true);
    row.saved=true;
  }catch(e){
    row.failure=e.message.split('\n').slice(0,5).join(' ').slice(0,380);
  }finally{
    await c.close();
    row.additional=Object.values(row.axe).flat().filter(([rule,,count,target])=>
      !(rule==='label-content-name-mismatch'&&count===1&&target[0]==='button[data-language=""]'));
    console.log('PROFILE',JSON.stringify(row));
  }
}
try{
  for(const mobile of [false,true])for(const role of ['gm','player'])await profile(mobile,role);
}finally{await browser.close();writeFileSync('bench/ui/result.json',JSON.stringify(result,null,2))}
assert.ok(result.profiles.every(r=>!r.failure&&!r.errors.length&&!r.csp.length&&!r.overflow.length&&!r.additional.length));
