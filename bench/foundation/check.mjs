// Only for the pinned synthetic Rust Preview inside its private network namespace.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, expect } from '@playwright/test';
import axe from '../ui/node_modules/axe-core/axe.js';

const origin = 'http://127.0.0.4:3703';
const users = Object.fromEntries(readFileSync(0, 'utf8').trim().split('\n').map(line => line.split(' ')));
const browser = await chromium.launch();
const findings = [];

async function exercise(role, touch) {
  const mode = touch ? 'dark' : 'light';
  const lang = touch ? 'ru' : 'en';
  const context = await browser.newContext({
    colorScheme: mode, locale: touch ? 'ru-RU' : 'en-US', hasTouch: touch,
    viewport: touch ? {width:390,height:844} : {width:1440,height:960},
    serviceWorkers:'block'
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  const capture = async name => {
    await page.evaluate(() => document.fonts.ready);
    const key = role + '-' + mode + '-' + name;
    await page.screenshot({path:'bench/foundation/'+key+'.png',fullPage:true,animations:'disabled'});
    const layout = await page.evaluate(() => ({
      overflow:document.documentElement.scrollWidth > innerWidth,
      controls:[...document.querySelectorAll('.masthead button')].every(el=>{
        const r=el.getBoundingClientRect();
        return r.width>=44 && r.height>=44 && r.left>=0 && r.right<=innerWidth;
      })
    }));
    if(layout.overflow || !layout.controls) findings.push([key,layout]);
    await page.evaluate(axe.source);
    const issues=await page.evaluate(async()=> (await window.axe.run(document,{
      runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}
    })).violations.map(v=>[v.id,v.nodes.length,v.nodes[0].target]));
    if(issues.length) findings.push([key,issues]);
    console.log('Checked',key);
  };
  try {
    await context.route('**/*',route=>{
      const req=route.request();
      if(new URL(req.url()).origin!==origin || req.method()!=='GET') {
        findings.push([role,'unexpected page request']);
        return route.abort();
      }
      return route.continue();
    });
    page.on('pageerror',e=>findings.push([role,e.name]));
    await page.exposeFunction('recordViolation',d=>findings.push([role,d]));
    await page.addInitScript(()=>document.addEventListener('securitypolicyviolation',e=>window.recordViolation(e.effectiveDirective)));
    const response=await page.goto(origin+'/login');
    assert.equal(response.headers()['content-security-policy'],"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'");
    await page.locator('#login').waitFor();
    await expect(page.locator('html')).toHaveAttribute('lang',lang);
    await expect(page.locator('html')).toHaveAttribute('data-theme',mode);
    const language=page.locator('[data-language]');
    const appearance=page.locator('[data-theme-toggle]');
    const activate=el=>touch?el.tap():el.press('Enter');
    await expect(language).toHaveAccessibleName(touch?/^EN/:/^RU/);
    await capture('login');
    const canvas=()=>page.evaluate(()=>getComputedStyle(document.documentElement).backgroundColor);
    const initial=await canvas();
    await activate(appearance);
    assert.notEqual(await canvas(),initial);
    await activate(appearance);
    await activate(language);
    await expect(page.locator('html')).toHaveAttribute('lang',touch?'en':'ru');
    await activate(language);
    // Use the API so credentials can never be captured in a screenshot.
    const login=await context.request.post(origin+'/api/auth/login',{headers:{origin},data:{login:role,password:users[role]}});
    assert.equal(login.status(),200);
    await page.goto(origin+'/dashboard');
    await page.locator('.campaign').first().waitFor();
    await expect(page.locator('html')).toHaveAttribute('lang',lang);
    await expect(page.locator('html')).toHaveAttribute('data-theme',mode);
    await capture('dashboard');
    await page.goto(origin+'/campaigns/1/investigation');
    const pin=page.locator('.pin').filter({hasText:'Сущность во Тьме'}).first();
    await pin.waitFor();
    await capture('board');
    await activate(pin);
    await page.locator('.dossier h1').waitFor();
    await expect(page.locator('.dossier h1')).toHaveText('Сущность во Тьме');
    if(role==='player'){
      assert.ok(!/Альбрехт|Совет хранителей/.test(await page.locator('body').innerText()));
      await expect(page.locator('.dossier .portrait img')).toHaveCount(0);
    }
    await capture('dossier');
    await page.goto(origin+'/campaigns/1');
    await page.locator('[data-wiki-search]').waitFor();
    if(role==='player') {
      await expect(page.locator('[data-settings],[data-edit]')).toHaveCount(0);
      assert.ok(!/Альбрехт|Совет хранителей/.test(await page.locator('body').innerText()));
    } else await expect(page.locator('[data-page="albrecht"]')).toBeVisible();
    await capture('wiki');
    await page.keyboard.press('Control+k');
    await page.getByRole('dialog').waitFor();
    await capture('palette');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).not.toBeVisible();
    if(role==='gm'){
      await activate(page.locator('[data-page="albrecht"] [data-edit]'));
      const portrait=page.locator('input[name="hidePortrait"]');
      await expect(portrait).toBeVisible();
      await expect(portrait).toBeChecked();
      await capture('editor');
      assert.ok(await portrait.evaluate(el=>{
        const label=el.labels[0].getBoundingClientRect();
        const box=el.getBoundingClientRect();
        return label.height>=44 && box.width>=20 && box.left-label.left<12;
      }), 'Keep the portrait checkbox next to its clickable label');
      const save=page.locator('[data-save]');
      await expect(save).toBeVisible();
      const fill=el=>el.evaluate(node=>getComputedStyle(node).backgroundColor);
      assert.notEqual(await fill(save),await fill(page.locator('[data-cancel]')));
    }
  } finally {
    await context.close();
  }
}
try {
  for(const role of ['gm','player']) for(const touch of [false,true]) await exercise(role,touch);
} finally {
  await browser.close();
  console.log('Findings',JSON.stringify(findings));
}
assert.deepEqual(findings,[]);
