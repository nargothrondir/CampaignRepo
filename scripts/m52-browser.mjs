// Chromium exercises the isolated M5 listener only. No traces, external URLs or stored credentials.
import assert from "node:assert/strict";
import {chromium,expect} from "@playwright/test";

export async function portalChecks({origin,campaign,admin,member,userId,login,password,memberEmail,memberPassword,request,browserSlug}) {
  assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  const portal="/campaigns/"+campaign.id;
  const wiki="/api"+portal+"/wiki";
  const url="/api"+portal+"/pages/"+browserSlug;
  const title="Ключ от архива";
  let unexpected=false;
  function checkNavigation(req){
    if(req.resourceType()==="document")unexpected=true;
  }
  async function open(actor,mobile){
    const context=await browser.newContext({
      locale:mobile?"ru-RU":"en-US",colorScheme:mobile?"dark":"light",
      viewport:mobile?{width:390,height:844}:{width:1280,height:800},
      isMobile:mobile,hasTouch:mobile,serviceWorkers:"block"
    });
    const [name,value]=actor.cookie.split("=");
    await context.addCookies([{name,value,url:origin,httpOnly:true,sameSite:"Lax"}]);
    await context.route("**/*",route=>{
      const req=route.request();
      if(new URL(req.url()).origin!==origin || (mobile && req.method()!=="GET")){
        unexpected=true;
        return route.abort();
      }
      return route.continue();
    });
    const page=await context.newPage();
    page.on("pageerror",()=>{unexpected=true;});
    page.setDefaultTimeout(8000);
    page.on("console",message=>{
      if(/content security policy/i.test(message.text()))unexpected=true;
    });
    const shell=await page.goto(origin+"/dashboard");
    assert.ok(shell.headers()["content-security-policy"]);
    // Only explicit direct visits and reloads should fetch an HTML document.
    page.on("request",checkNavigation);
    const link=page.locator('[data-portal][href="'+portal+'"]');
    if(mobile)await link.tap();
    else await link.press("Enter");
    await expect(page.locator("[data-wiki-search]")).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang",mobile?"ru":"en");
    await expect(page.locator("html")).toHaveAttribute("data-theme",mobile?"dark":"light");
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    return page;
  }
  try{
    const page=await open(admin,false);
    await expect(page.locator("[data-template]").first()).toBeAttached();
    await page.locator("[data-settings]").click();
    const categoryId = page.getByLabel("ID", {exact:true}).first();
    await expect(categoryId).toHaveJSProperty("readOnly", true);
    await page.getByRole("button", {name:"Back to pages"}).click();
    await page.locator("[data-new-template]").click();
    await page.locator('#wiki-editor [name="name"]').fill('Field Notes');
    await page.locator('#wiki-editor textarea[name="body"]').fill('Observations');
    await page.locator('[data-save][form=wiki-editor]').click();
    await expect(page.locator('[data-template="Field-Notes"]')).toBeAttached();
    await page.keyboard.press('Control+k');
    const palette=page.getByRole('dialog');
    await palette.getByRole('searchbox').fill(await page.locator('[data-page="m52-shadow"] h3').innerText());
    await page.keyboard.press('Escape');
    await expect(palette).not.toBeVisible();
    await page.keyboard.press("Control+k");
    await palette.getByRole("searchbox").fill(await page.locator('[data-page="m52-shadow"] h3').innerText());
    await expect(palette.locator("[data-choice]")).toHaveText(["Тень","Welcome to Хроника: Тень"]);
    await page.keyboard.press("Enter");
    await expect(page.locator("[data-article] strong")).toHaveText("Первый след");
    await page.locator("[data-actions]").click();
    await page.locator("[data-watch]").click();
    await expect(page.locator("[data-watch]")).toHaveText("Unwatch");
    await page.locator("[data-watch]").click();
    await expect(page.locator("[data-watch]")).toHaveText("Watch");
    await page.keyboard.press("Escape");
    await page.getByRole("button",{name:"All pages"}).click();
    await page.locator("[data-new-page]").press("Enter");
    const form=page.locator("#wiki-editor");
    await form.locator('[name="name"]').fill(title);
    await form.locator('[name="slug"]').fill(browserSlug);
    const body=form.locator('textarea[name="body"]');
    await body.fill("## Archive\n\nFirst clue");
    await form.locator("[data-preview]").click();
    await expect(form.locator("[data-article] h2")).toHaveText("Archive");
    await page.locator("[data-save][form=wiki-editor]").press("Enter");
    const row=page.locator("[data-page]").filter({hasText:title});
    await expect(row).toBeVisible();
    await page.locator("[data-wiki-search]").fill("архива");
    await expect(page.locator("[data-page]")).toHaveCount(1);
    await row.locator("[data-edit]").press("Enter");
    await expect(body).toHaveValue(/First clue/);
    const alias="Голос в тумане";
    await page.locator("[data-fields]").click();
    await form.locator('[name="visibility"]').selectOption("players");
    await form.locator('[name="playerName"]').fill(alias);
    await form.locator('[name="playerDescription"]').fill("Only a whisper");
    await form.locator('[name="hidePortrait"]').check();
    page.once("dialog",dialog=>dialog.accept());
    await page.locator("[data-save][form=wiki-editor]").press("Enter");
    await expect(row).toBeVisible();
    const mobilePage=await open(member,true);
    await expect(mobilePage.locator("[data-page]")).toContainText(alias);
    await expect(mobilePage.locator("body")).not.toContainText(title);
    await expect(mobilePage.locator("body")).not.toContainText("First clue");
    await row.locator("[data-edit]").press("Enter");
    await page.locator("[data-fields]").click();
    await form.locator('[name="visibility"]').selectOption("gm");
    await page.locator("[data-save][form=wiki-editor]").press("Enter");
    await expect(row).toBeVisible();
    await row.locator("[data-edit]").press("Enter");
    await expect(body).toHaveValue(/First clue/);
    const saved=(await request(admin,wiki)).pages.find(p=>p.slug===browserSlug);
    assert.equal(saved.frontmatter.playerName,alias);
    assert.equal(saved.frontmatter.hidePortraitFromPlayers,true);
    assert.equal(saved.frontmatter.visibility,"gm");
    const winner="## Archive\n\nConcurrent change";
    const {sha}=await request(admin,url,"PUT",{sha:saved.sha,frontmatter:saved.frontmatter,body:winner});
    const draft="Unsaved local copy";
    await body.fill(draft);
    await page.locator("[data-save][form=wiki-editor]").press("Enter");
    await expect(page.locator('[role="alert"]').first()).toBeVisible();
    await expect(body).toHaveValue(draft);
    const brand=page.locator('.brand[href="/dashboard"]');
    async function navigateWithDraft(action,discard){
      const answer=page.waitForEvent("dialog").then(async dialog=>{
        if(discard)await dialog.accept();
        else await dialog.dismiss();
        return dialog.type();
      });
      const [type]=await Promise.all([answer,action()]);
      assert.equal(type,"confirm");
      if(!discard){
        await expect(page).toHaveURL(origin+portal);
        await expect(body).toHaveValue(draft);
      }
    }
    await navigateWithDraft(()=>brand.press("Enter"),false);
    await navigateWithDraft(()=>page.goBack(),false);
    await navigateWithDraft(()=>page.goBack(),true);
    await expect(page).toHaveURL(origin+"/dashboard");
    await expect(page.locator("[data-portal]").first()).toBeVisible();
    await page.goForward();
    await expect(page).toHaveURL(origin+portal);
    await expect(row).toBeVisible();
    await expect(form).toHaveCount(0);
    await brand.click();
    await page.locator(".cards > div").filter({hasText:"M5 Desktop"}).locator("[data-portal]").click();
    await expect(page.locator("h1")).toHaveText("M5 Desktop");
    await expect(page.locator("[data-wiki-search]")).toHaveValue("");
    await expect(row).toHaveCount(0);
    await expect(page.locator('[data-page="m52-shadow"]')).toHaveCount(0);
    const committed=(await request(admin,wiki)).pages.find(p=>p.slug===browserSlug);
    assert.equal(committed.sha,sha);
    assert.equal(committed.body.trimEnd(),winner);

    // Restore a history entry after both a visibility change and a role downgrade.
    await mobilePage.goBack();
    await expect(mobilePage).toHaveURL(origin+"/dashboard");
    await expect(mobilePage.locator('[data-portal][href="'+portal+'"]')).toBeVisible();
    const members="/api"+portal+"/admin/members";
    await request(admin,members,"PATCH",{userId,role:"gm"});
    await mobilePage.goForward();
    await expect(mobilePage.locator("[data-new-page]")).toBeVisible();
    await expect(mobilePage.locator("body")).toContainText(title);
    await mobilePage.goBack();
    await expect(mobilePage.locator('[data-members][href="'+portal+'/admin"]')).toBeVisible();
    await request(admin,members,"PATCH",{userId,role:"player"});
    await mobilePage.goForward();
    await expect(mobilePage.locator("[data-wiki-search]")).toBeVisible();
    await expect(mobilePage.locator("[data-new-page],[data-template],[data-edit]")).toHaveCount(0);
    await expect(mobilePage.locator("body")).not.toContainText(title);
    await expect(mobilePage.locator("body")).not.toContainText(alias);
    const denied=await mobilePage.request.get(origin+url,{headers:{accept:"text/html"},maxRedirects:0});
    assert.equal(denied.status(),404);
    assert.match(denied.headers()["content-type"],/^application\/json/);
    assert.deepEqual(await denied.json(),{error:"Not found"});

    const player=await open(member,true);
    player.off("request",checkNavigation);
    const direct=await player.reload();
    assert.equal(direct.status(),200);
    assert.match(direct.headers()["content-type"],/^text\/html/);
    await expect(player).toHaveURL(origin+portal);
    await expect(player.locator("[data-wiki-search]")).toBeVisible();
    await expect(player.locator("[data-new-page],[data-template],[data-edit]")).toHaveCount(0);
    await player.locator("[data-palette]").tap();
    await player.getByRole("dialog").getByRole("searchbox").fill("Тень");
    await expect(player.locator("[data-choice]")).toHaveCount(0);
    await expect(player.locator("body")).not.toContainText(title);
    // A separate session keeps the primary rollback actor authenticated.
    const shared=await browser.newContext({locale:"en-US"});
    const first=await shared.newPage();
    const second=await shared.newPage();
    async function signIn(account,secret){
      await second.locator("#login [name=login]").fill(account);
      await second.locator("#login [type=password]").fill(secret);
      await second.locator("#login button").click();
      await expect(second.locator("[data-portal]").first()).toBeVisible();
    }
    await second.goto(origin+"/login");
    await signIn(login,password);
    await first.goto(origin+portal);
    await expect(first.locator("[data-new-page]")).toBeVisible();
    await expect(first.locator("body")).toContainText(title);
    await second.locator("[data-logout]").click();
    await expect(first.locator("#login")).toBeVisible();
    await expect(first.locator("body")).not.toContainText(title);
    await signIn(memberEmail,memberPassword);
    await expect(first.locator("[data-portal]").first()).toBeVisible();
    await first.locator('[data-portal][href="'+portal+'"]').click();
    await expect(first.locator("[data-wiki-search]")).toBeVisible();
    await expect(first.locator("body")).not.toContainText(title);
    await expect(first.locator("[data-new-page]")).toHaveCount(0);
    await shared.close();
    assert.equal(unexpected,false);
    return {sha,body:winner};
  }finally{await browser.close()}
}
