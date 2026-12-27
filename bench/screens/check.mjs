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

for(const mobile of [false,true]){
 const role=mobile?'player':'gm'
 const c=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:960},hasTouch:mobile,serviceWorkers:'block'})
 const login=await c.request.post(origin+'/api/auth/login',{headers:{origin},data:{login:role,password:accounts[role]}})
 assert.equal(login.status(),200)
 const p=await c.newPage()
 p.setDefaultTimeout(5000)
 const row={role,errors:[],axe:{},geometry:{},csp:[]}
 result.profiles.push(row)
 p.on('pageerror',e=>row.errors.push(e.message.slice(0,120)))
 p.on('request',r=>{if(r.method()!=='GET'||new URL(r.url()).origin!==origin)row.errors.push('unexpected request')})
 await p.exposeFunction('violation',v=>row.csp.push(v))
 await p.addInitScript(()=>document.addEventListener('securitypolicyviolation',e=>window.violation(e.effectiveDirective)))
 const el=k=>p.locator('[data-'+k+']').first()
 const click=async k=>mobile?el(k).tap():el(k).click()
 async function screen(name){
   await expect(p.locator('h1')).toHaveCount(1)
   await p.evaluate(()=>document.fonts.ready)
   await p.screenshot({path:'bench/ui/'+role+'-'+name+'.png',fullPage:true,animations:'disabled'})
   row.geometry[name]=await p.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,document.documentElement.scrollHeight,document.documentElement.lang,document.documentElement.classList.contains('dark')])
   await p.evaluate(axe.source)
   row.axe[name]=await p.evaluate(async()=> (await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>[v.id,v.impact,v.nodes.length,v.nodes[0].target[0].slice(0,65)]))
 }
 try{
   const res=await p.goto(origin+'/')
   assert.equal(res.headers()['content-security-policy'],"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'")
   await expect(p.locator('[data-person]')).toHaveCount(6)
   const prefs=async()=>{
     await click('settings')
     if(ui==='skeleton')await expect(p.locator('[data-scope="switch"][data-part="control"]').first()).toBeVisible()
     for(const k of ['language','theme-toggle','density','save'])await click(k)
     await expect(p.locator('html')).toHaveAttribute('lang','ru')
     await screen('settings-ru')
     await click('home')
     await el('search').waitFor()
     await p.reload()
     await expect(p.locator('html')).toHaveAttribute('lang','ru')
     await expect(p.locator('html')).toHaveClass(/dark/)
     assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('trial.preferences')).compact),true)
   }
   if(mobile)await prefs()
   await screen('dashboard')
   await el('search').fill('xyz123')
   await expect(p.locator('[data-person]')).toHaveCount(0)
   await el('search').fill(mobile?'Вера':'Vera')
   await expect(p.locator('[data-person]')).toHaveCount(1)
   if(mobile)await click('open')
   else {await el('open').focus();await p.keyboard.press('Enter')}
   await el('pin').waitFor()
   await expect(p.locator('body')).toContainText(mobile?'Вера':'Vera')
   await screen('dossier')
   await click('pin')
   await expect(el('pin')).toHaveAttribute('aria-pressed','true')
   await click('related')
   await expect(p.locator('body')).toContainText(mobile?'Доставил'.toLowerCase():'Delivered',{ignoreCase:true})
   await click('pin')
   await click('favorites')
   await expect(p.locator('[data-entry]')).toHaveCount(2)
   await screen('favorites')
   await click('star')
   await expect(p.locator('body')).toContainText(mobile?'Ведёт второй':'Keeps a second')
   await expect(el('pin')).toHaveAttribute('aria-pressed','true')
   await click('favorites')
   await click('remove'); await click('remove')
   await expect(p.locator('[data-entry]')).toHaveCount(0)
   await expect(p.locator('main')).toContainText(/Star a profile|Star someone|No favorites yet|Отметьте|Пока нет/)
   await click('settings');await el('save').waitFor();await screen('settings')
   if(!mobile)await prefs()
   row.done=true
 }catch(e){
   row.failure=e.message.slice(0,290)
   await p.screenshot({path:'bench/ui/'+role+'-failure.png',fullPage:true})
 }finally{
   await c.close()
   console.log('PROFILE',JSON.stringify(row))
   writeFileSync('bench/ui/result.json',JSON.stringify(result,null,2))
 }
}
await browser.close()
assert.ok(result.profiles.every(r=>r.done&&!r.errors.length&&!r.csp.length&&Object.values(r.geometry).every(([overflow])=>!overflow)))
