// Only for the candidate synthetic Rust Preview inside its private network namespace.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, expect } from '@playwright/test';
import axe from '../ui/node_modules/axe-core/axe.js';

const origin = 'http://127.0.0.4:3703';
const users = Object.fromEntries(readFileSync(0, 'utf8').trim().split('\n').map(line => line.split(' ')));
const browser = await chromium.launch();
const findings = [];

const desktop={width:1200,height:675};
const mobile={width:390,height:844};

async function login(context,role) {
  const response=await context.request.post(origin+'/api/auth/login',{headers:{origin},data:{login:role,password:users[role]}});
  assert.equal(response.status(),200);
}

async function exercise(role, touch, lang, mode) {
  const viewport=touch?mobile:desktop;
  const prefix=[role,lang,mode,touch?'mobile':'desktop'].join('-');
  const context = await browser.newContext({
    colorScheme: mode, locale: lang==='ru' ? 'ru-RU' : 'en-US', hasTouch: touch,
    viewport,
    serviceWorkers:'block'
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  let writing=false;
  const metrics={role,lang,mode,viewport};
  const visible=el=>el.evaluate(node=>{
    const r=node.getBoundingClientRect();
    return r.top>=0 && r.bottom<=innerHeight && node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  });
  const measure=async (name,el)=>{
    metrics[name]=await el.evaluate(node=>{
      const r=node.getBoundingClientRect();
      return [r.x,r.y,r.width,r.height,scrollY].map(Math.round);
    });
  };
  const capture = async name => {
    await page.evaluate(() => document.fonts.ready);
    const key = prefix + '-' + name;
    await page.screenshot({path:'bench/foundation/'+key+'.png',fullPage:true,animations:'disabled'});
    const layout = await page.evaluate(() => ({
      overflow:document.documentElement.scrollWidth > innerWidth,
      controls:[...document.querySelectorAll('.masthead button')].filter(el=>el.getClientRects().length).every(el=>{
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
      if(new URL(req.url()).origin!==origin || (req.method()!=='GET' &&
        !(writing && req.method()==='PUT' && req.url()===origin+'/api/campaigns/1/pages/albrecht'))) {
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
    await expect(language).toHaveAccessibleName(lang==='ru'?/^EN/:/^RU/);
    await capture('login');
    const canvas=()=>page.evaluate(()=>getComputedStyle(document.documentElement).backgroundColor);
    const initial=await canvas();
    const html=page.locator('html');
    const other=mode==='dark'?'light':'dark';
    await expect(appearance).toHaveAttribute('data-theme-mode','system');
    await page.emulateMedia({colorScheme:other});
    await expect(html).toHaveAttribute('data-theme',other);
    await expect.poll(canvas).not.toBe(initial);
    for(const setting of ['light','dark','system']) {
      await activate(appearance);
      await expect(appearance).toHaveAttribute('data-theme-mode',setting);
      await expect(html).toHaveAttribute('data-theme',setting==='system'?other:setting);
      if(setting==='dark') {
        await page.reload();
        await expect(appearance).toHaveAttribute('data-theme-mode','dark');
      }
    }
    await page.emulateMedia({colorScheme:mode});
    await expect(html).toHaveAttribute('data-theme',mode);
    const size=async px=>{
      const option=page.locator('[data-size="'+px+'"]');
      if(!await option.isVisible()) await activate(page.locator('[data-more]'));
      await activate(option);
      await expect(html).toHaveAttribute('data-scale',String(px));
      if(await option.isVisible()) await page.keyboard.press('Escape');
    };
    await size(16);
    await size(20);
    await activate(language);
    await expect(page.locator('html')).toHaveAttribute('lang',lang==='ru'?'en':'ru');
    await activate(language);
    // Use the API so credentials can never be captured in a screenshot.
    await login(context,role);
    await page.goto(origin+'/dashboard');
    await page.locator('.campaign').first().waitFor();
    await expect(page.locator('html')).toHaveAttribute('lang',lang);
    await expect(page.locator('html')).toHaveAttribute('data-theme',mode);
    await expect(html).toHaveAttribute('data-scale','20');
    await size(18);
    await capture('dashboard');
    await activate(page.locator('.library .campaign').first());
    const pin=page.locator('.pin').filter({hasText:'Сущность во Тьме'}).first();
    await pin.waitFor();
    await capture('board');
    // Hold the real session request long enough to inspect the transition.
    const gate=Promise.withResolvers();
    await page.route(origin+'/api/m5/session',async route=>{
      await gate.promise;
      await route.continue();
    },{times:1});
    try {
      await activate(pin);
      const status=page.locator('main[aria-busy="true"] [data-loading]');
      await expect(page.locator('[data-loading-status][role="status"]')).toHaveText(lang==='ru'?'Загрузка…':'Loading…');
      await expect(status).toHaveText('');
      await expect(status.locator('svg')).toBeVisible();
      await expect(status.locator('svg')).toHaveCSS('animation-name','spin');
      await page.emulateMedia({reducedMotion:'reduce'});
      await expect(status.locator('svg')).toHaveCSS('animation-name','none');
      await page.screenshot({path:'bench/foundation/'+prefix+'-loading.png'});
    } finally {
      gate.resolve();
      await page.emulateMedia({reducedMotion:'no-preference'});
    }
    await page.locator('.dossier h1').waitFor();
    await expect(page.locator('main')).toHaveAttribute('aria-busy','false');
    await expect(page.locator('.dossier h1')).toHaveText('Сущность во Тьме');
    assert.ok(!/Альбрехт|Совет хранителей/.test(await page.locator('body').innerText()));
    await expect(page.locator('.dossier .portrait img')).toHaveCount(0);
    await capture('dossier');
    for(const font of ['Inter','Literata']) {
      assert.ok(await page.evaluate(async family=>{
        const query='16px "'+family+'"';
        const sample='Сущность во Тьме';
        const faces=await document.fonts.load(query,sample);
        return faces.length>0 && document.fonts.check(query,sample);
      },font),'Load Cyrillic font locally '+font);
    }
    if(await page.locator('.dossier .portrait').count())await measure('portrait',page.locator('.dossier .portrait'));
    await measure('title',page.locator('.dossier h1'));
    await page.goto(origin+'/campaigns/1');
    await page.locator('[data-wiki-search]').waitFor();
    if(role==='player') {
      await expect(page.locator('[data-settings],[data-edit],[data-visibility]')).toHaveCount(0);
      assert.ok(!/Альбрехт|Совет хранителей/.test(await page.locator('body').innerText()));
    } else await expect(page.locator('[data-page="albrecht"]')).toBeVisible();
    await expect(page.locator('nav [aria-current="page"]')).toHaveText(lang==='ru'?'Каталог':'Catalog');
    await expect(page.locator('[data-page="council"] [data-player-view]')).toHaveCount(0);
    if(role==='player') await expect(page.locator('[data-player-view],[data-members]')).toHaveCount(0);
    await capture('wiki');
    const tools=page.locator('[data-palette], [data-settings], [data-new-page], [data-logout], [data-page="albrecht"] :is([data-player-view],[data-visibility],[data-read],[data-edit])');
    await expect(tools).toHaveCount(role==='gm'?8:2);
    for(const tool of await tools.all()){
      await expect(tool).toHaveAccessibleName(/.+/);
      await expect(tool).toHaveText('');
      await expect(tool.locator('svg')).toBeVisible();
      const box=await tool.boundingBox();
      assert.ok(box.width>=44 && box.height>=44,'Minimum icon target 44px');
    }
    if(!touch && role==='gm'){
      const settings=page.locator('[data-settings]');
      const hint=page.getByRole('tooltip').filter({hasText:lang==='ru'?'Настройки':'Settings'});
      await settings.hover();
      await expect(hint).toBeVisible();
      await page.mouse.move(0,0);
      await expect(hint).toBeHidden();
      await page.locator('[data-palette]').focus();
      await page.keyboard.press('Tab');
      await expect(settings).toBeFocused();
      await expect(hint).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(hint).toBeHidden();
    }
    await measure('workspace',page.locator('main'));
    await measure('directory',page.locator('[data-page]').first().locator('..'));
    await measure('first',page.locator('[data-page]').first());
    metrics.visibleRows=await page.locator('[data-page]').evaluateAll(nodes=>nodes.filter(n=>{
      const r=n.getBoundingClientRect();
      return r.top>=0 && r.bottom<=innerHeight;
    }).length);
    const search=page.locator('[data-wiki-search]');
    if(role==='player'){
      await search.fill('Альбрехт');
      await expect(page.locator('[data-page]')).toHaveCount(0);
    }
    await search.fill(role==='gm'?'Альбрехт':'Сущность во Тьме');
    const target=role==='gm'?page.locator('[data-page="albrecht"]'):page.locator('[data-page]').filter({hasText:'Сущность во Тьме'}).first();
    await expect(target).toBeVisible();
    await measure('result',target);
    const filter=page.locator('[data-category-filter]');
    await filter.selectOption('npc');
    await expect(page.locator('[data-page]')).toHaveCount(1);
    await filter.selectOption('');
    await search.fill('');
    await page.evaluate(()=>scrollTo(0,0));
    await page.keyboard.press('Control+k');
    await page.getByRole('dialog').waitFor();
    await capture('palette');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).not.toBeVisible();
    const pier=page.locator('[data-page]').filter({hasText:'Северная пристань'}).first();
    await activate(role==='gm'?pier.locator('[data-read]'):pier);
    const connections=page.locator('[data-connections]');
    await expect(connections).toHaveText(/^[0-9]+$/);
    await expect(connections).toHaveAccessibleName(lang==='ru'?/^Связи /:/^Connections /);
    await activate(connections);
    const panel=page.locator('[data-connections-panel]');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('Ирина Волкова');
    assert.equal(await panel.evaluate(el=>el.matches(':modal')),touch);
    if(!touch) {
      const divider=page.locator('.divider.right');
      const old=Number(await divider.getAttribute('aria-valuenow'));
      await divider.press('ArrowLeft');
      await expect(divider).toHaveAttribute('aria-valuenow',String(old+8));
    }
    if(role==='player') {
      await expect(page.locator('body')).not.toContainText('За складом находится второй вход');
    } else {
      await expect(page.locator('body')).toContainText('За складом находится второй вход');
    }
    await capture('connections');
    await activate(panel.locator('[data-dismiss]'));
    await expect(panel).not.toBeVisible();
    if(role==='player'){
      await activate(page.locator('[data-portal]'));
      await activate(target);
      await expect(page.locator('.dossier h1')).toHaveText('Сущность во Тьме');
      assert.ok(!/albrecht/i.test(page.url()));
      assert.ok(!/Альбрехт|Совет хранителей|Ищет старый реестр/.test(await page.locator('body').innerText()));
      await expect(page.locator('[data-projection],[data-read],[data-edit],[data-visibility]')).toHaveCount(0);
      await expect(page.locator('.dossier [data-menu]')).toHaveText('');
      await capture('reading');
      await page.goBack();
      await expect(search).toBeVisible();
      await page.goForward();
      await expect(page.locator('.dossier h1')).toHaveText('Сущность во Тьме');
      await expect(page.locator('[data-edit],[data-visibility],[data-player-view]')).toHaveCount(0);
    } else {
      await activate(page.locator('[data-wiki-back]'));
      await search.fill('Альбрехт');
      await activate(target.locator('[data-read]'));
      const reading=page.locator('[data-reading]');
      await expect(reading).toBeVisible();
      await expect(reading.locator('[data-menu]')).toHaveText('');
      await expect(reading.locator('[data-edit]')).toHaveText('');
      await capture('reading');
      const heading=reading.locator('.head h1');
      const dossier=async name=>{
        await expect(heading).toHaveText(name);
        await expect(heading).toBeFocused();
        await expect(page).toHaveURL(origin+'/campaigns/1');
        assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(history.state)),/albrecht|Альбрехт|Ирина|Волкова|UX draft/i);
      };
      await dossier('Альбрехт');
      if(touch){
        const menu=reading.locator('[data-menu]');
        await expect(menu).toHaveAccessibleName(lang==='ru'?'Каталог':'Catalog');
        const controls=reading.locator('.actions button:visible');
        const oneRow=async()=>assert.ok(await controls.evaluateAll(buttons=>buttons.length>=7 && buttons.every(button=>{
          const box=button.getBoundingClientRect();
          return box.left>=0 && box.right<=innerWidth && Math.abs(box.top-buttons[0].getBoundingClientRect().top)<8;
        })), 'Keep GM tools in one mobile row');
        await oneRow();
        await page.setViewportSize({width:320,height:700});
        await oneRow();
        await page.setViewportSize(viewport);
        await activate(menu);
        await expect(page.locator('#catalog')).toBeVisible();
        await capture('catalog');
      }
      const second=page.locator('.rail-row [data-id]').filter({hasText:'Ирина Волкова'}).first();
      if(!touch && mode==='light') await second.click();
      else await activate(second);
      await dossier('Ирина Волкова');
      await page.goBack();
      await dossier('Альбрехт');
      await page.goForward();
      await dossier('Ирина Волкова');
      await activate(reading.locator('[data-edit]'));
      const draft=page.locator('textarea[name="body"]');
      await draft.fill('UX draft');
      await draft.evaluate(el=>el.setSelectionRange(1,5));
      const entry=await page.evaluate(()=>history.state);
      for(const discard of [false,true]){
        const prompt=page.waitForEvent('dialog').then(async dialog=>{
          assert.equal(dialog.type(),'confirm');
          if(discard) await dialog.accept();
          else await dialog.dismiss();
        });
        await Promise.all([prompt,page.goBack()]);
        if(!discard){
          await expect.poll(()=>page.evaluate(()=>history.state)).toEqual(entry);
          await expect(draft).toBeFocused();
          await expect(draft).toHaveValue('UX draft');
          assert.deepEqual(await draft.evaluate(el=>[el.selectionStart,el.selectionEnd]),[1,5]);
          assert.ok(!JSON.stringify(await page.evaluate(()=>history.state)).includes('UX draft'));
        }
      }
      await dossier('Альбрехт');
      await expect(draft).toHaveCount(0);
      console.log('GM history and draft guard passed',prefix);
      if(!touch) {
        const collapse=page.locator('[data-wiki-toggle]');
        const rail=page.locator('[data-wiki-rail]');
        await expect(rail).toBeVisible();
        await activate(collapse);
        await expect(rail).not.toBeVisible();
        await expect(reading).toBeVisible();
        await page.setViewportSize({width:1920,height:1080});
        await capture('focus-wide');
        await page.setViewportSize(viewport);
        await activate(collapse);
        await expect(rail).toBeVisible();
        if(lang==='ru' && mode==='light'){
          const slider=page.locator('[aria-controls="wiki-rail"][role="slider"]');
          const box=await slider.boundingBox();
          assert.ok(box);
          const x=box.x+box.width/2,y=box.y+10;
          await page.mouse.move(x,y);
          await page.mouse.down();
          await page.mouse.move(x+90,y,{steps:8});
          await page.mouse.up();
          const preferred=Number(await slider.getAttribute('aria-valuenow'));
          assert.ok(preferred>300);
          await page.setViewportSize({width:950,height:675});
          await expect(slider).toHaveAttribute('aria-valuenow','294');
          await capture('compact');
          await page.setViewportSize({width:1200,height:550});
          await expect(slider).toHaveAttribute('aria-valuenow',String(preferred));
          await capture('short');
          await page.setViewportSize(viewport);
          await activate(collapse);
          await activate(collapse);
          await expect(slider).toHaveAttribute('aria-valuenow',String(preferred));
        }
      }
      await activate(page.locator('[data-wiki-back]'));
      await expect(search).toHaveValue('Альбрехт');
      await expect(search).toBeFocused();
      await page.goForward();
      await dossier('Альбрехт');
      await page.goBack();
      await expect(search).toHaveValue('Альбрехт');
      await activate(target.locator('[data-player-view]'));
      await expect(page.locator('[data-projection]')).toBeVisible();
      await expect(page.locator('.dossier h1')).toHaveText('Сущность во Тьме');
      assert.ok(!/albrecht/i.test(page.url()));
      assert.ok(!/Альбрехт|Совет хранителей|Ищет старый реестр/.test(await page.locator('body').innerText()));
      await expect(page.locator('.dossier .portrait img')).toHaveCount(0);
      await capture('published');
      await activate(page.locator('[data-portal]'));
      await expect(target).toBeVisible();
      const edit=target.locator('[data-edit]');
      await measure('edit',edit);
      await edit.scrollIntoViewIfNeeded();
      metrics.scrollToEdit=await page.evaluate(()=>scrollY);
      await activate(edit);
      const fields=page.locator('[data-fields]');
      await activate(fields);
      const portrait=page.locator('input[name="hidePortrait"]');
      await expect(portrait).toBeVisible();
      await expect(portrait).toBeChecked();
      await capture('editor');
      assert.ok(await portrait.evaluate(el=>{
        const label=el.labels[0].getBoundingClientRect();
        const box=el.getBoundingClientRect();
        return label.height>=44 && box.width>=20 && box.left-label.left<12;
      }), 'Keep the portrait checkbox next to its clickable label');
      await activate(fields);
      const save=page.locator('[data-save]');
      await expect(save).toBeVisible();
      await measure('save',save);
      metrics.initialSave=await visible(save);
      const body=page.locator('textarea[name="body"]');
      const original=await body.inputValue();
      const read=async()=>{
        const r=await context.request.get(origin+'/api/campaigns/1/wiki');
        assert.equal(r.status(),200);
        return (await r.json()).pages.find(p=>p.slug==='albrecht');
      };
      const initialPage=await read();
      assert.equal(initialPage.body,original);
      await body.scrollIntoViewIfNeeded();
      const edited=original+'\n\nUX rehearsal';
      await body.fill(edited);
      await expect(body).toBeFocused();
      metrics.bodySave=await visible(save);
      assert.ok(metrics.initialSave && metrics.bodySave, "Save must remain visible");
      await page.screenshot({path:'bench/foundation/'+prefix+'-typing.png',animations:'disabled'});
      await body.evaluate(el=>el.setSelectionRange(1,5));
      if(touch) await activate(page.locator('[data-wiki-reference]'));
      await activate(page.locator('.rail-row button').filter({hasText:'Ирина Волкова'}).first());
      await expect(page.locator('[data-reference-title]')).toContainText('Ирина Волкова');
      await capture('reference');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).not.toBeVisible();
      await expect(body).toBeFocused();
      assert.deepEqual(await body.evaluate(el=>[el.selectionStart,el.selectionEnd]),[1,5]);
      await page.setViewportSize(touch?desktop:mobile);
      await expect(body).toHaveValue(edited);
      await page.setViewportSize(viewport);
      const dialog=page.waitForEvent('dialog').then(async prompt=>{
        await prompt.dismiss();
        assert.equal(prompt.type(),'confirm');
      });
      await activate(page.locator('[data-more]'));
      await Promise.all([dialog,activate(page.locator('[data-members]'))]);
      await expect(page).toHaveURL(origin+'/campaigns/1');
      await expect(body).toHaveValue(edited);
      assert.equal((await read()).sha,initialPage.sha);
      const fill=el=>el.evaluate(node=>getComputedStyle(node).backgroundColor);
      assert.notEqual(await fill(save),await fill(page.locator('[data-cancel]')));
      const write=async value=>{
        await body.fill(value);
        writing=true;
        try {
          await activate(save);
          await expect(edit).toBeVisible();
        } finally {writing=false;}
        await page.reload();
        await expect(edit).toBeVisible();
        const current=await read();
        assert.equal(current.body.trimEnd(),value.trimEnd());
        assert.deepEqual(current.frontmatter,initialPage.frontmatter);
        return current;
      };
      const changed=await write(edited);
      assert.notEqual(changed.sha,initialPage.sha);
      await activate(edit);
      await expect(body).toHaveValue(changed.body);
      const restored=await write(original);
      assert.equal(restored.body,original);
      // Keep this editor on the original revision while a second GM tab saves.
      let expectedSha=restored.sha;
      const endpoint=origin+'/api/campaigns/1/pages/albrecht';
      await activate(target.locator('[data-visibility]'));
      await expect(page.locator('select[name="visibility"]')).toBeFocused();
      await body.fill(edited);
      if(mode==='light'){
        const player=await browser.newContext({viewport,hasTouch:touch,locale:lang,serviceWorkers:'block'});
        const writer=await context.newPage();
        try {
          await login(player,'player');
          await player.route('**/*',route=>{
            const req=route.request();
            if(new URL(req.url()).origin===origin && req.method()==='GET') return route.continue();
            findings.push([prefix,'unexpected player request']);
            return route.abort();
          });
          const reader=await player.newPage();
          const {playerId,cover}=restored.frontmatter;
          assert.match(playerId,/^person-/);
          assert.equal(cover,'wiki/media/u08.png');
          const url=origin+'/campaign-media/1/~portrait/'+playerId+'.jpg';
          const checkPlayer=async stage=>{
            const shown=stage==='shown';
            await reader.goto(origin+'/campaigns/1/pages/'+playerId);
            await expect(reader.locator('.dossier h1')).toHaveText('Сущность во Тьме');
            assert.doesNotMatch(await reader.locator('body').innerText(),/Альбрехт|Ищет старый реестр|Совет хранителей/);
            assert.doesNotMatch(await reader.content(),/albrecht|u08\.png/i);
            const img=reader.locator('.dossier .portrait img');
            const media=await player.request.get(url,{maxRedirects:0});
            assert.equal(media.status(),shown?200:404);
            if(shown){
              assert.equal(media.headers()['content-type'],'image/png');
              await expect(img).toBeVisible();
              assert.equal(await img.evaluate(el=>el.src),url);
              await img.evaluate(el=>el.decode());
              assert.equal(await img.evaluate(el=>el.naturalWidth),1);
            } else await expect(img).toHaveCount(0);
            await reader.screenshot({path:'bench/foundation/'+prefix+'-player-'+stage+'.png'});
          };
          const toggle=async box=>touch?box.tap():box.press('Space');
          const change=async hidden=>{
            await writer.goto(origin+'/campaigns/1');
            await activate(writer.locator('[data-page="albrecht"] [data-visibility]'));
            const box=writer.locator('input[name="hidePortrait"]');
            await expect(box).toBeChecked({checked:!hidden});
            await toggle(box);
            await expect(box).toBeChecked({checked:hidden});
            writing=true;
            try {
              await activate(writer.locator('[data-save]'));
              await expect(writer.locator('[data-page="albrecht"]')).toBeVisible();
            } finally {writing=false;}
            const current=await read();
            assert.deepEqual(current.frontmatter,{...restored.frontmatter,hidePortraitFromPlayers:hidden});
            assert.equal(current.body,original);
            return current.sha;
          };
          await checkPlayer('initial');
          await toggle(portrait);
          const shownSha=await change(false);
          assert.notEqual(shownSha,restored.sha);
          await checkPlayer('shown');
          writing=true;
          try {
            const response=page.waitForResponse(r=>r.url()===endpoint && r.request().method()==='PUT');
            await activate(save);
            assert.equal((await response).status(),409);
          } finally {writing=false;}
          await expect(portrait).not.toBeChecked();
          await expect(body).toHaveValue(edited);
          assert.equal((await read()).sha,shownSha);
          expectedSha=await change(true);
          assert.notEqual(expectedSha,shownSha);
          await checkPlayer('hidden');
          console.log('U08 masked PNG, stale draft and revoked URL passed',prefix);
        } finally {
          await writer.close();
          await player.close();
        }
      } else {
        await page.route(endpoint,route=>{
          assert.equal(route.request().method(),'PUT');
          return touch?route.abort('failed'):route.fulfill({status:409,json:{}});
        },{times:1});
        await activate(save);
      }
      await expect(page.locator('#wiki-editor [role="alert"]')).toBeVisible();
      await expect(body).toHaveValue(edited);
      page.once('dialog',prompt=>prompt.accept());
      await activate(page.locator('[data-cancel]'));
      await expect(edit).toBeVisible();
      await expect(target.locator('[data-player-view],[data-visibility]')).toHaveCount(0);
      await activate(edit);
      await expect(page.locator('.revision')).toContainText(lang==='ru'?'не подтверждена':'unconfirmed');
      assert.equal((await read()).sha,expectedSha);
    }
    console.log('UX',JSON.stringify(metrics));
  } finally {
    await context.close();
  }
}
try {
  for(const role of ['gm','player']) for(const touch of [false,true]) {
    for(const lang of ['en','ru']) for(const mode of ['light','dark']) {
      console.log('Testing',role,touch?'mobile':'desktop',lang,mode);
      await exercise(role,touch,lang,mode);
    }
  }
} finally {
  await browser.close();
  console.log('Findings',JSON.stringify(findings));
}
assert.deepEqual(findings,[]);
