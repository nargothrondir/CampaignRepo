// Run only against the disposable local M5 fixture. Never capture credentials in traces.
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

export async function browserChecks({ origin, login, password, memberEmail }) {
  assert.match(origin, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
  assert.ok(login && password && memberEmail);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    for (const mobile of [false, true]) {
      const context = await browser.newContext({
        locale: "en-US", colorScheme: "light", serviceWorkers: "block",
        viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 960 },
        isMobile: mobile, hasTouch: mobile
      });
      let unsafe = false;
      await context.route("**/*", route => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin !== origin || url.href.includes(encodeURIComponent(password)) ||
            (req.method() !== "GET" && !(req.method() === "POST" &&
              /^\/api\/(auth\/(login|logout)|campaigns(\/\d+\/admin\/members)?)$/.test(url.pathname)))) {
          unsafe = true;
          return route.abort();
        }
        return route.continue();
      });
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      page.on("pageerror", () => { unsafe = true; });
      page.on("console", msg => { if (msg.text().includes(password)) unsafe = true; });
      const html = page.locator("html");
      const heading = page.locator("h1");
      const campaign = mobile ? "M5 Mobile" : "M5 Desktop";
      async function screen() {
        const storage = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
        assert.ok(!unsafe && !storage.includes(password) && !(await page.content()).includes(password),
          "Unexpected request, browser error or exposed credential");
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          "Horizontal overflow");
      }
      async function reach(target) {
        await expect(target).toBeVisible();
        if (mobile) return target.tap();
        const limit = await page.locator("a, input, button, select").count() + 2;
        for (let n = 0; n < limit; n++) {
          await page.keyboard.press("Tab");
          if (await target.evaluate(el => el === document.activeElement)) return;
        }
        assert.fail("Keyboard could not reach " + target);
      }
      async function activate(target) {
        await reach(target);
        if (!mobile) await page.keyboard.press("Enter");
      }
      async function enter(target, value) {
        await reach(target);
        await expect(target).toBeFocused();
        await page.keyboard.insertText(value);
      }

      await page.goto(origin + "/login");
      await expect(heading).toHaveText("Sign in");
      await expect(html).toHaveAttribute("lang", "en");
      await expect(html).toHaveAttribute("data-theme", "light");
      await screen();
      if (mobile) {
        await activate(page.locator("[data-language]"));
        const theme = page.locator("[data-theme-toggle]");
        await activate(theme);
        await expect(theme).toHaveAttribute("data-theme-mode", "light");
        await activate(theme);
        await expect(theme).toHaveAttribute("data-theme-mode", "dark");
        await expect(heading).toHaveText("Вход");
      }
      await enter(page.locator("#login input[name=login]"), login);
      await enter(page.locator("#login input[type=password]"), password);
      await activate(page.locator("#login button"));
      await expect(page).toHaveURL(origin + "/dashboard");
      await expect(heading).toHaveText(mobile ? "Кампании" : "Campaigns");
      await expect(page.locator("[data-accounts]")).toBeVisible();
      await screen();
      const create = page.locator("#create-campaign");
      await enter(create.locator("input"), campaign);
      await expect(create.locator("select")).toHaveValue("Custom");
      await activate(create.locator("button"));
      const card = page.locator(".cards > div").filter({ hasText: campaign });
      await expect(card).toContainText("Custom");
      await expect(card).toContainText(mobile ? "Владелец" : "Owner");
      await activate(card.locator("[data-members]"));
      await expect(heading).toHaveText(mobile ? "Участники" : "Members");
      const add = page.locator("#add-member");
      await enter(add.locator("input"), memberEmail);
      await expect(add.locator("select")).toHaveValue("player");
      await activate(add.locator("button"));
      const member = page.locator("article.member").filter({ hasText: memberEmail });
      await expect(member).toContainText(mobile ? "Игрок" : "Player");
      await screen();
      await page.reload();
      await expect(member).toContainText(mobile ? "Игрок" : "Player");
      await expect(html).toHaveAttribute("data-theme", mobile ? "dark" : "light");
      await expect(html).toHaveAttribute("lang", mobile ? "ru" : "en");
      const protectedUrl = page.url();
      await activate(page.locator("[data-logout]"));
      await expect(heading).toHaveText(mobile ? "Вход" : "Sign in");
      await page.goto(protectedUrl);
      await expect(page).toHaveURL(origin + "/login");
      await expect(heading).toHaveText(mobile ? "Вход" : "Sign in");
      await expect(page.locator(".member, [data-logout]")).toHaveCount(0);
      await screen();
      await context.close();
    }
  } finally {
    await browser.close();
  }
}
