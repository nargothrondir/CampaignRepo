import {chromium} from '@playwright/test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:1200,height:675}});
 await page.addInitScript(()=>{
  window.violations=[];
  document.addEventListener('securitypolicyviolation',e=>window.violations.push([e.effectiveDirective,e.blockedURI]));
 });
 await page.route('**/*',route=>{
  const u=new URL(route.request().url());
  assert.equal(u.origin,'http://localhost:3703');
  return route.fulfill({path:'lab/dist'+(u.pathname==='/panes'?'/index.html':u.pathname),
   headers:{'Content-Security-Policy':"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'"}});
 });
 await page.goto('http://localhost:3703/panes');
 const box=await page.locator('.divider').boundingBox({timeout:8000});
 const measure=()=>page.locator('#left').evaluate(n=>n.clientWidth);
 const before=await measure();
 await page.mouse.move(box.x+box.width/2,box.y+20);
 await page.mouse.down();await page.mouse.move(box.x+113,box.y+20,{steps:8});await page.mouse.up();
 const result={before,after:await measure(),violations:await page.evaluate(()=>window.violations)};
 console.log('PaneForge rehearsal',result);
 assert.ok(result.after>before);
 fs.writeFileSync('results/paneforge.json',JSON.stringify(result));
}finally{await browser.close()}
