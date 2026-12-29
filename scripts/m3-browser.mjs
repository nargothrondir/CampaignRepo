// Use only with the local M3 fixture and its disposable session.
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

export async function browserChecks({ origin, token, id, slug, alias, hidden }) {
  assert.match(origin, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
  assert.ok(token && slug && alias && hidden);
  const board = `/campaigns/${id}/investigation`;
  const dossier = `/campaigns/${id}/pages/${encodeURIComponent(slug)}`;
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    for (const mobile of [false, true]) {
      const context = await browser.newContext({
        locale: "en-US", colorScheme: "light", serviceWorkers: "block",
        viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 960 },
        isMobile: mobile, hasTouch: mobile
      });
      await context.addCookies([{ url: origin, name: "campaignrepo_session", value: token, httpOnly: true }]);
      const issues = new Set();
      const inspect = text => {
        if (text.includes(hidden) || text.includes(token)) issues.add("Private marker or credential exposed");
      };
      let denyBoard = false;
      await context.route("**/*", route => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin !== origin || req.method() !== "GET") {
          issues.add("Unexpected external request or mutation");
          return route.abort();
        }
        inspect(decodeURIComponent(url.href));
        if (denyBoard && url.pathname === "/api" + board) {
          return route.fulfill({ status: 404, json: { error: "Not found" } });
        }
        return route.continue();
      });
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      page.on("pageerror", () => issues.add("Uncaught browser error"));
      page.on("console", msg => inspect(msg.text()));
      const html = page.locator("html");
      async function checkScreen() {
        inspect(await page.content());
        inspect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage])));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          "Horizontal overflow");
        assert.deepEqual([...issues], []);
      }
      async function tabTo(target) {
        // Follow the actual tab order, including the header, without focusing via JS.
        for (let n = 0; n < 20; n++) {
          await page.keyboard.press("Tab");
          if (await target.evaluate(el => el === document.activeElement)) return;
        }
        assert.fail("Keyboard could not reach " + target);
      }
      await page.goto(origin + "/campaigns/" + id + "/graph?board=1&focus=" + encodeURIComponent(slug));
      await expect(page.locator(`.pin[href="${dossier}"]`)).toBeFocused();
      await checkScreen();
      await page.goto(origin + "/dashboard");
      const campaign = page.locator(`.campaign[href="${board}"]`);
      await expect(campaign).toBeVisible();
      await checkScreen();
      await tabTo(campaign);
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(origin + board);
      await expect(page.locator("h1")).toHaveText("Investigation");
      const pin = page.locator(`.pin[href="${dossier}"]`);
      await expect(pin).toContainText(alias);
      await expect(html).toHaveAttribute("data-theme", "light");
      const background = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
      const light = await background();
      await checkScreen();
      await tabTo(page.locator("[data-language]"));
      await page.keyboard.press("Enter");
      await expect(html).toHaveAttribute("lang", "ru");
      await expect(page.locator("h1")).toHaveText("Расследование");
      const theme = page.locator("[data-theme-toggle]");
      await tabTo(theme);
      await expect(theme).toHaveAttribute("data-theme-mode", "system");
      await page.keyboard.press("Space");
      await expect(theme).toHaveAttribute("data-theme-mode", "light");
      await page.keyboard.press("Space");
      await expect(html).toHaveAttribute("data-theme", "dark");
      await expect.poll(background).not.toBe(light);
      const search = page.locator('[type="search"]');
      await tabTo(search);
      await page.keyboard.insertText(alias);
      await page.keyboard.press("Enter");
      const hit = page.locator(`.results a[href="${dossier}"]`);
      await expect(hit).toContainText(alias);
      await checkScreen();
      await tabTo(hit);
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(origin + dossier);
      await expect(page.locator(".dossier h1")).toHaveText(alias);
      await page.reload();
      await expect(page.locator(".dossier h1")).toHaveText(alias);
      await expect(html).toHaveAttribute("lang", "ru");
      await expect(html).toHaveAttribute("data-theme", "dark");
      await checkScreen();
      await page.locator(".back").click();
      await expect(page).toHaveURL(origin + board);
      await expect(pin).toBeVisible();
      // Isolate UI handling of a denied refresh. The HTTP harness revokes real membership.
      denyBoard = true;
      await search.fill(alias);
      await search.press("Enter");
      await expect(page.getByRole("alert")).toBeVisible();
      await expect(page.locator(".pin, .entry, .results a")).toHaveCount(0);
      await checkScreen();
      await context.close();
    }
  } finally {
    await browser.close();
  }
}
