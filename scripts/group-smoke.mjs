// Run from a production build with its public/, static/ and SQLite binding staged.
// Never connect to an existing instance or inherit deployment configuration.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import Database from "better-sqlite3";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { copyFile, readdir, readFile, stat, unlink, mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "@playwright/test";

const host = "127.0.0.1";
const listener = createServer().listen(0, host);
await once(listener, "listening");
const port = listener.address().port;
await new Promise(resolve => listener.close(resolve));
const origin = `http://${host}:${port}`;
const scratch = await mkdtemp(join(tmpdir(), "campaignrepo-smoke-"));
const env = {
  PATH: process.env.PATH, HOME: scratch, HOSTNAME: host, PORT: String(port),
  APP_URL: origin, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1",
  CAMPAIGNREPO_DB: join(scratch, "test.sqlite"), CAMPAIGNREPO_ROOT: join(scratch, "campaigns")
};
const password = () => randomBytes(24).toString("hex");
const operator = { login: "operator@example.test", password: password() };
const player = { login: "player@example.test", password: password() };
const secret = "SecretCanary";
const visible = "Виктор";
let server;
let logs = "";

async function start() {
  server = spawn(process.execPath, [".next/standalone/server.js"], { env });
  for (const stream of [server.stdout, server.stderr]) {
    stream.on("data", bytes => { logs += bytes.toString(); });
  }
  for (let i = 0; i < 150; i++) {
    if (server.exitCode !== null) throw new Error(`Standalone exited with status ${server.exitCode}`);
    const health = await fetch(origin + "/api/health/ready", { signal: AbortSignal.timeout(2000) }).catch(() => null);
    if (health?.ok && (await health.json()).ready === true) return;
    await delay(100);
  }
  throw new Error("Server did not become ready");
}

async function stop() {
  if (!server || server.exitCode !== null || server.signalCode) return;
  const exited = once(server, "exit");
  server.kill("SIGTERM");
  const timer = setTimeout(() => server.kill("SIGKILL"), 12000);
  try { await exited; } finally { clearTimeout(timer); }
  assert.notEqual(server.signalCode, "SIGKILL", "Server shutdown timed out");
}

function client() {
  let cookie = "";
  const request = async (path, { body, method = body ? "POST" : "GET", status = 200, source = origin } = {}) => {
    const response = await fetch(origin + path, {
      method, redirect: "manual", signal: AbortSignal.timeout(15000),
      headers: { origin: source, cookie, "content-type": "application/json" },
      body: body && JSON.stringify(body)
    });
    assert.equal(response.status, status, `${method} ${path} returned ${response.status}, expected ${status}`);
    if (env.CAMPAIGNREPO_READ_ONLY) {
      assert.equal(response.headers.get("x-campaignrepo-read-only"), "1");
      assert.match(response.headers.get("cache-control"), /no-store/);
      assert.ok(!response.headers.has("set-cookie"));
    }
    const session = response.headers.get("set-cookie");
    if (session) {
      assert.ok(/httponly/i.test(session) && /samesite=lax/i.test(session), "Missing cookie protections");
      cookie = session.split(";")[0];
    }
    if (response.headers.get("content-type")?.includes("application/json")) return response.json();
    return Buffer.from(await response.arrayBuffer());
  };
  request.cookie = () => cookie;
  return request;
}

async function browserChecks(id, emptyId) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "en-US" });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.name));
    await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.goto(origin + "/login");
    await page.getByLabel("Email or username").fill(player.login);
    await page.keyboard.press("Tab");
    assert.ok(await page.getByLabel("Password").evaluate(el => el === document.activeElement));
    await page.keyboard.type(player.password);
    await page.keyboard.press("Enter");
    await page.waitForURL(origin + "/dashboard");
    await page.getByRole("heading", { name: "Campaign dashboard" }).waitFor();
    await page.goto(origin + `/campaigns/${id}/player`);
    await page.getByText(visible, { exact: true }).first().waitFor();
    assert.ok(!(await page.content()).includes(secret), "Private content in player HTML");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Horizontal overflow");
    await page.getByLabel("Language", { exact: true }).selectOption("ru");
    await page.getByRole("heading", { name: "Портал игрока" }).waitFor();
    await page.getByLabel("Оформление", { exact: true }).selectOption("dark");
    await page.reload();
    await page.getByText(visible, { exact: true }).first().waitFor();
    assert.equal(await page.locator("html").getAttribute("lang"), "ru");
    assert.equal(await page.locator("html").getAttribute("data-appearance"), "dark");
    const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const dark = await background();
    const appearance = page.getByLabel("Оформление", { exact: true });
    await appearance.selectOption("light");
    const light = await background();
    assert.notEqual(light, dark);
    await appearance.selectOption("system");
    for (const [colorScheme, color] of [["dark", dark], ["light", light]]) {
      await page.emulateMedia({ colorScheme });
      assert.equal(await background(), color);
    }
    assert.equal(await page.locator(".ux-tabs a").count(), 3);
    const quick = page.getByRole("button", { name: "Быстрый поиск" });
    await quick.focus();
    await page.keyboard.press("Control+k");
    const palette = page.getByRole("dialog");
    await palette.getByText("Расследование", { exact: true }).waitFor();
    assert.ok(await palette.getByRole("combobox").evaluate(el => el === document.activeElement));
    assert.equal(await palette.getByText("Управление", { exact: true }).count(), 0);
    await palette.getByRole("combobox").fill("Public");
    await palette.getByText(visible, { exact: true }).waitFor();
    assert.ok(!(await page.content()).includes(secret));
    await page.keyboard.press("Escape");
    await palette.waitFor({ state: "hidden" });
    assert.ok(await quick.evaluate(el => el === document.activeElement));
    await page.getByLabel("Язык", { exact: true }).selectOption("en");
    const quests = page.getByRole("button", { name: "Quests", exact: true });
    await quests.focus();
    await page.keyboard.press("Enter");
    await page.locator(".player-tab-row button.active", { hasText: "Quests" }).waitFor();
    await page.getByRole("link", { name: "Board", exact: true }).click();
    await page.locator(".case-create").waitFor();
    assert.equal(await page.locator(".graph-canvas, .graph-modes").count(), 0);
    await page.locator('select[name="source"]').selectOption(visible);
    await page.getByRole("button", {name:"Fit cards"}).click();
    const pin = page.locator('.case-pin[aria-pressed="false"]').first();
    await pin.waitFor();
    assert.ok(await pin.evaluate(el => {
      const label = el.querySelector("strong");
      const bounds = el.closest(".case-field").getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      return rect.left >= bounds.left && rect.right <= bounds.right && label.scrollWidth <= label.clientWidth;
    }), "Neighbor card or short name was clipped");
    await page.getByRole("button",{name:"Zoom in",exact:true}).click();
    await page.getByRole("button",{name:"Fit cards"}).click();
    const pos = await pin.boundingBox();
    const moved = page.waitForResponse(res => res.url().endsWith("/investigation") && res.request().method() === "POST");
    await page.mouse.move(pos.x+pos.width/2, pos.y+pos.height/2);
    await page.mouse.down();
    await page.mouse.move(pos.x+pos.width/2, pos.y+pos.height/2+50, {steps:5});
    await page.mouse.up();
    const movement = await moved;
    assert.equal(movement.status(), 200);
    const placement = movement.request().postDataJSON();
    assert.equal(placement.action, "move");
    assert.equal(placement.source, "Лев-Рейн");
    await page.locator(".case-create").click();
    await page.locator('select[name="target"]').selectOption("Лев-Рейн");
    await page.locator('input[name="color"][value="violet"]').check();
    await page.locator(".case-form textarea").fill("A shared test theory");
    await page.locator('.case-form [name="kind"]').selectOption("theory");
    await page.locator('.case-form [name="tags"]').fill("Полночь, тест");
    await page.locator(".case-privacy").click();
    await page.locator('.case-form input[value="author"]').check();
    await page.locator(".focus-toggle").click();
    await page.locator('.focus-surface[data-expanded="true"]').waitFor();
    assert.equal(await page.locator(".case-form textarea").inputValue(), "A shared test theory");
    await page.locator(".focus-toggle").click();
    await page.locator('.focus-surface[data-expanded="false"]').waitFor();
    await page.locator('.case-form button[type="submit"]').click();
    await page.locator(".case-record", {hasText:"A shared test theory"}).waitFor();
    await page.locator('.case-threads line[data-thread="violet"]').waitFor({state:"attached"});
    await page.locator(".case-filter").click();
    await page.locator(".case-filter-panel button", {hasText:"Полночь"}).click();
    assert.equal(await page.locator(".case-pin").count(),2);
    await page.locator(".case-history").click();
    await page.locator(".case-record", {hasText:"Moved"}).waitFor();
    await page.locator(".case-record time").first().waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Board overflow");
    await page.locator(".case-center").click();
    await page.locator(".dossier h2", {hasText:visible}).waitFor();
    await page.locator(".dossier-board").click();
    await page.locator(".case-create").waitFor();
    assert.equal(await page.locator('select[name="source"]').inputValue(), visible);
    assert.ok(!(await page.content()).includes(secret));

    const owner = await browser.newPage({ viewport: { width: 1440, height: 960 }, locale: "ru-RU" });
    owner.setDefaultTimeout(10000);
    owner.on("pageerror", error => errors.push(error.name));
    await owner.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const login = await owner.request.post(origin + "/api/auth/login", { data: operator, headers: { origin } });
    assert.equal(login.status(), 200);
    await owner.goto(origin + `/campaigns/${id}`);
    await owner.getByText(visible, { exact: true }).first().waitFor();
    assert.equal(await owner.locator("html").getAttribute("lang"), "ru");
    assert.equal(await owner.locator(".demo-controls").count(), 0);
    const draft = owner.locator('.create-page-panel input[name="name"]');
    await draft.fill("Черновик");
    await owner.getByLabel("Язык", { exact: true }).selectOption("en");
    await owner.getByRole("button", { name: "Collapse sidebar" }).click();
    await owner.getByRole("button", { name: "Expand sidebar" }).waitFor();
    assert.equal(await draft.inputValue(), "Черновик");
    assert.ok(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await owner.setViewportSize({ width: 390, height: 844 });
    await owner.getByRole("button", { name: "More", exact: true }).click();
    await owner.getByRole("dialog").getByRole("link", { name: "GM admin" }).waitFor();
    await owner.keyboard.press("Escape");
    assert.ok(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await owner.goto(origin + `/campaigns/${id}/graph`);
    const canvas = owner.locator(".graph-canvas");
    await canvas.waitFor();
    assert.ok(await canvas.evaluate(el => el.clientWidth >= innerWidth * 0.85), "Graph squeezed by sidebar");
    await owner.locator(".graph-node circle").first().waitFor();
    await owner.waitForFunction(() => {
      const bounds = document.querySelector(".graph-canvas").getBoundingClientRect();
      return Array.from(document.querySelectorAll(".graph-node circle")).every(node => {
        const rect = node.getBoundingClientRect();
        return rect.left >= bounds.left && rect.right <= bounds.right &&
          rect.top >= bounds.top && rect.bottom <= bounds.bottom;
      });
    });
    await owner.locator(".graph-search-input").fill(visible);
    await owner.locator(".graph-search-results button").first().waitFor();
    await owner.keyboard.press("Tab");
    await owner.keyboard.press("Enter");
    await owner.locator(".graph-detail").waitFor();
    await owner.getByRole("button", {name:"Players’ board"}).click();
    await owner.locator(".case-create").waitFor();
    await owner.locator('select[name="source"]').selectOption(visible);
    const sharedPin = owner.locator('.case-pin[data-pin="Лев-Рейн"]');
    assert.deepEqual(await sharedPin.evaluate(el => [el.style.left, el.style.top]), [placement.x+"px", placement.y+"px"]);
    await owner.locator(".case-record", {hasText:"A shared test theory"}).waitFor();
    await owner.goto(origin + `/campaigns/${id}/pages/${encodeURIComponent(visible)}`);
    await owner.getByRole("button", { name: "Player preview", exact: true }).first().click();
    await owner.locator(".reader-shell .dossier h2", {hasText:visible}).waitFor();
    assert.ok(!(await owner.locator(".reader-shell").innerText()).includes(secret));
    await owner.goto(origin + `/campaigns/${emptyId}`);
    await owner.locator(".demo-controls").waitFor();
    await owner.getByRole("button", { name: "No thanks" }).click();
    await owner.reload();
    await owner.locator(".create-page-panel details").waitFor();
    assert.equal(await owner.locator(".demo-controls").count(), 0);
    await owner.goto(origin + `/campaigns/${id}?tab=media`);
    await owner.locator(".media-library").waitFor();
    await owner.goto(origin + `/campaigns/${id}/family`);
    await owner.locator(".family-echo-shell").waitFor();
    for (const width of [390, 1440]) {
      await owner.setViewportSize({ width, height: 844 });
      assert.ok(await owner.evaluate(() => {
        const box = selector => document.querySelector(selector).getBoundingClientRect();
        const tree = box(".family-echo-shell");
        return tree.top >= box(".ux-bar").bottom && tree.left >= box(".ux-rail").right &&
          tree.bottom <= innerHeight - box(".ux-tabs").height && tree.right <= innerWidth;
      }), "Family tree overlaps navigation");
    }
    assert.deepEqual(errors, [], "Client-side runtime errors");
  } finally {
    await browser.close();
  }
}

async function maintenanceChecks({owner, reader, base, second, id, maskedSlug, projection, portrait}) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  const source = env.CAMPAIGNREPO_DB;
  const directory = join(scratch, "reader");
  const mounted = [];
  const command = (cmd, args) => {
    const result = spawnSync(cmd, args, {env, timeout: 15000});
    assert.equal(result.status, 0, cmd + " failed: " + result.stderr);
  };
  async function digest(dir) {
    const hash = createHash("sha256");
    for (const file of (await readdir(dir, {recursive:true})).sort()) {
      const path = join(dir, file);
      if ((await stat(path)).isFile()) hash.update(file).update(await readFile(path));
    }
    return hash.digest("hex");
  }
  try {
    const page = await browser.newPage({locale:"en-US"});
    page.setDefaultTimeout(10000);
    await page.context().addCookies([{url:origin, name:"campaignrepo_session", value:reader.cookie().split("=")[1]}]);
    await page.goto(origin + "/campaigns/" + id + "/player");
    await page.getByRole("link", {name:"Board", exact:true}).click();
    await page.locator(".case-create").waitFor();
    await page.locator('select[name="source"]').selectOption(maskedSlug);
    await page.locator(".case-create").click();
    const draft = "UnsentMaintenanceDraft";
    await page.locator(".case-form textarea").fill(draft);
    const begin = performance.now();
    await stop();
    const db = new Database(source, {fileMustExist:true});
    db.prepare("INSERT OR REPLACE INTO pending_jobs(campaignId,kind,dueAt,revision) VALUES (?,'rebuild',0,721)").run(id);
    db.close();
    await mkdir(directory);
    const snapshot = join(directory, "reader.sqlite");
    command(process.execPath, ["scripts/maintenance.mjs", snapshot]);
    // A bad destination must not fence an unrelated database. A pending edit
    // must stay fenced, even if the operator accidentally retries the command.
    const pending = join(scratch,"pending.sqlite");
    await copyFile(snapshot,pending);
    const pendingDb = new Database(pending);
    pendingDb.prepare("INSERT INTO write_operations(campaignId,operationId,requestHash,state,payload) VALUES (?,'test','test','pending','only copy')").run(id);
    pendingDb.close();
    const rejected = dest => spawnSync(process.execPath, ["scripts/maintenance.mjs",dest],
      {env:{...env,CAMPAIGNREPO_DB:pending},timeout:10000});
    assert.equal(rejected(pending).status,1);
    await assert.rejects(stat(pending+".maintenance"),{code:"ENOENT"});
    const rejectedCopy = rejected(join(scratch,"rejected.sqlite"));
    assert.equal(rejectedCopy.status,1);
    assert.match(rejectedCopy.stderr.toString(),/Drain and reconcile/);
    assert.ok((await stat(pending+".maintenance")).isFile());
    const fenced = spawnSync(process.execPath, [".next/standalone/server.js"], {env,timeout:10000});
    assert.ok(fenced.status === 1 && fenced.stderr.toString().includes("startup.writer_fenced"), "Writer restart was not fenced");
    env.CAMPAIGNREPO_DB = snapshot;
    env.CAMPAIGNREPO_READ_ONLY = "1";
    env.CAMPAIGNREPO_MCP = "1";
    env.CAMPAIGNREPO_IMPORTS = "1";
    const roots = [directory, env.CAMPAIGNREPO_ROOT];
    if (process.env.M2_BIND_RO === "1") for (const dir of roots) {
      command("mount", ["--bind",dir,dir]);
      mounted.push(dir);
      command("mount", ["-o","remount,bind,ro",dir]);
    }
    const hashes = await Promise.all(roots.map(digest));
    await start();
    const ready = performance.now();
    const attempt = page.waitForResponse(r => r.request().method() === "POST" && r.url().endsWith("/investigation"));
    await page.locator('.case-form button[type="submit"]').click();
    assert.equal((await attempt).status(),503);
    await page.locator(".case-form [role=alert]").waitFor();
    assert.equal(await page.locator(".case-form textarea").inputValue(), draft);
    await page.reload();
    await page.locator(".maintenance-banner").waitFor();
    await page.locator(".case-pin").getByText("Фигура в тени", {exact:true}).first().waitFor();
    const hidden = [visible, portrait.name, "GMOnlyMotive", secret, draft];
    const safe = text => hidden.forEach(value => assert.ok(!text.includes(value), "Private marker exposed"));
    safe(await page.content());
    for (const path of [base+"/pages", base+"/graph",base+"/investigation",base+"/pages/"+maskedSlug,
      "/api/search?q="+encodeURIComponent(visible),"/api/search?q="+encodeURIComponent("Фигура")]) {
      safe(JSON.stringify(await reader(path)));
    }
    await reader(second+"/pages",{status:404});
    await reader(base+"/pages/"+maskedSlug+"/history",{status:403});
    await reader(base+"/export",{status:403});
    for (const file of [portrait.name, "~portrait/"+maskedSlug+".jpg"]) {
      await reader("/campaign-media/"+id+"/"+file,{status:404});
      await reader(base+"/media/"+file,{status:404});
    }
    assert.ok((await owner(base+"/pages?refresh=wait")).pages.length);
    for (const path of [base+"/investigation",base+"/imports/foundry","/api/mcp","/api/auth/login",base+"/pages"]) {
      assert.deepEqual(await owner(path,{body:{},status:503}),{error:"Read-only maintenance",code:"READ_ONLY"});
    }
    const logout = await page.request.post(origin+"/api/auth/logout",{
      headers:{accept:"text/html",origin},form:{},maxRedirects:0
    });
    assert.equal(logout.status(),303);
    assert.equal(new URL(logout.headers().location, origin).href,origin+"/login");
    assert.ok(!(await page.context().cookies()).some(c => c.name === "campaignrepo_session"));
    await stop();
    await start();
    assert.deepEqual(await reader(base+"/investigation"),projection);
    await stop();
    safe(logs);
    assert.deepEqual(await Promise.all(roots.map(digest)), hashes);
    const end = performance.now();
    while (mounted.length) command("umount",["-l",mounted.pop()]);
    env.CAMPAIGNREPO_DB = source;
    delete env.CAMPAIGNREPO_READ_ONLY;
    delete env.CAMPAIGNREPO_MCP;
    delete env.CAMPAIGNREPO_IMPORTS;
    await unlink(source+".maintenance");
    await start();
    // Wait for the deliberately overdue rebuild. Publication reads fail closed
    // if a local commit changes their snapshot while it is being projected.
    const check = new Database(source,{readonly:true});
    try {
      for (let i=0;i<50;i++) {
        if (!check.prepare("SELECT 1 FROM pending_jobs WHERE campaignId=? AND kind='rebuild'").get(id)) break;
        await delay(100);
      }
      assert.ok(!check.prepare("SELECT 1 FROM pending_jobs WHERE campaignId=? AND kind='rebuild'").get(id));
    } finally { check.close(); }
    assert.deepEqual(await reader(base+"/investigation"),projection);
    console.log("Maintenance timings (ms)", {enter:Math.round(ready-begin), reader:Math.round(end-ready), return:Math.round(performance.now()-end)});
  } finally {
    await browser.close();
    while (mounted.length) command("umount",["-l",mounted.pop()]);
  }
}

async function exercise() {
  await mkdir(env.CAMPAIGNREPO_ROOT);
  await start();
  const bootstrap = () => spawnSync(process.execPath, ["scripts/operator.mjs", "bootstrap", operator.login],
    { env, input: operator.password, timeout: 10000 });
  assert.equal(bootstrap().status, 0, "Bootstrap failed");
  assert.equal(bootstrap().status, 1, "Repeated bootstrap must fail");

  const owner = client();
  const reader = client();
  await owner("/api/auth/register", { body: {}, status: 404 });
  await owner("/api/auth/login", { body: operator, source: "https://other.invalid", status: 403 });
  await owner("/api/auth/login", { body: operator });
  for (const path of ["/api/ai-settings", "/api/mcp", "/api/tokens", "/site"]) {
    await owner(path, { status: 404 });
  }

  const newUser = await owner("/api/admin/users", { body: { email: player.login, name: "Reader" } });
  const temporary = newUser.temporaryPassword;
  assert.ok(temporary);
  const login = await reader("/api/auth/login", { body: { login: player.login, password: temporary } });
  assert.equal(login.mustChangePassword, true);
  await reader("/api/campaigns", { status: 403 });
  await reader("/api/auth/change-password", { body: { currentPassword: temporary, newPassword: temporary }, status:400 });
  await reader("/api/campaigns", {status:403});
  await reader("/api/auth/change-password", { body: { currentPassword: temporary, newPassword: player.password } });
  await reader("/api/admin/users", { status: 403 });
  await client()("/api/auth/login", { body: { login: player.login, password: temporary }, status: 401 });

  const settings = { mode: "local", gameType: "Custom", name: "First" };
  await owner("/api/campaigns", { body: { ...settings, localPath: env.CAMPAIGNREPO_ROOT }, status: 400 });
  const { campaign } = await owner("/api/campaigns", { body: settings });
  const { campaign: other } = await owner("/api/campaigns", { body: { ...settings, name: "Second" } });
  assert.notEqual(campaign.id, other.id);
  const base = `/api/campaigns/${campaign.id}`;
  const second = `/api/campaigns/${other.id}`;
  const members = base + "/admin/members";
  const {campaign: personal} = await reader("/api/campaigns", {body:{...settings, name:"Player chronicle"}});
  await owner(`/api/campaigns/${personal.id}/pages`, {status:404});
  await owner("/api/admin/users", {method:"PATCH", body:{action:"set-campaign-membership", userId:1, campaignId:personal.id, role:"gm"},status:403});
  const added = await owner(members, { body: { email: player.login, role: "player" } });
  const userId = added.members.find(member => member.email === player.login).userId;
  const listed = (await reader("/api/campaigns")).campaigns;
  assert.deepEqual(listed.map(row => row.id).sort(), [campaign.id,personal.id].sort());
  assert.equal(listed.find(row => row.id === campaign.id).repo, "");

  const page = { name: visible, category: "npc", visibility: "players" };
  await owner(second + "/pages", { body: { ...page, content: secret } });
  await owner(base + "/pages", { body: { ...page, visibility: "gm", name: secret, content: "Private" } });
  const created = await owner(base + "/pages", { body: { ...page, content: `Public lore [[${secret}]]\n:::gm\n${secret}\n:::` } });
  assert.equal(created.slug, visible);
  const detail = "/pages/" + encodeURIComponent(visible);
  // Warm the manager graph, then verify both invalidation and role isolation.
  assert.ok(JSON.stringify(await owner(base + "/graph")).includes(secret));
  const original = (await owner(base + detail)).page;
  const edit = {sha:original.sha,frontmatter:{...original.frontmatter,summary:"Changed summary"},content:original.content};
  await owner(base + detail, {method:"PUT",body:edit});
  assert.ok(JSON.stringify(await owner(base + "/graph")).includes("Changed summary"));
  await owner(base + detail, {method:"PUT",body:{...edit,content:"stale"},status:409});
  await owner(base + detail, {method:"DELETE",status:428});
  await owner(base + "/imports/foundry", {body:{},status:404});
  await reader(second + detail, { status: 404 });
  await reader(base + "/pages/" + secret, { status: 404 });
  for (const suffix of ["/admin/members", "/export", detail + "/history"]) {
    await reader(base + suffix, { status: 403 });
  }
  await reader(base + "/pages", { body: page, status: 403 });
  for (const path of [base + "/pages", base + detail, base + "/graph", "/api/search?q=Public"]) {
    const data = JSON.stringify(await reader(path));
    assert.ok(data.includes(visible), `Missing visible page in ${path}`);
    assert.ok(!data.includes(secret), `Private marker in ${path}`);
  }
  assert.equal((await reader("/api/search?q=" + secret)).results.length, 0);

  const { media } = await owner(base + "/media", {
    body: { fileName: "card.pdf", base64: Buffer.from("%PDF-1.7\n%%EOF").toString("base64") }
  });
  const url = base + "/media/card.pdf";
  await reader(url, { status: 404 });
  const publish = playerVisible => owner(base + "/media", {
    method: "PATCH", body: { path: media.path, sha: media.sha, playerVisible }
  });
  await publish(true);
  assert.ok((await reader(url)).toString().startsWith("%PDF"));
  await publish(false);
  await reader(url, { status: 404 });

  await stop();
  await start();
  assert.ok((await reader(base + detail)).page.content.includes("Public lore"));
  const { campaign: empty } = await owner("/api/campaigns", { body: { ...settings, name: "Empty" } });
  await owner(base + "/pages", {body: {...page, name:"Лев Рейн", content:"Pianist"}});
  await browserChecks(campaign.id, empty.id);
  // A manager can change the name without changing the record the players linked.
  const latest = (await owner(base + detail)).page;
  const {media:portrait} = await owner(base+"/media",{body:{fileName:"hidden-face.png",
    base64:"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="}});
  const masked = {...latest.frontmatter,cover:portrait.path,hidePortraitFromPlayers:true, playerName:"Фигура в тени", playerDescription:"Встречена на мосту"};
  const hiddenBody = "GMOnlyMotive";
  await owner(base + detail,{method:"PUT",body:{sha:latest.sha, frontmatter:masked, content:hiddenBody}});
  const projection = await reader(base + "/investigation");
  const maskedSlug = projection.nodes.find(n => n.name === masked.playerName)?.slug;
  assert.match(maskedSlug, /^person-/);
  assert.equal(projection.entries[0].source, maskedSlug);
  assert.equal(projection.history[0].entry.source, maskedSlug);
  await reader(base + detail, {status:404});
  const preview = await owner(base + detail + "?mode=player");
  assert.equal(preview.page.slug, maskedSlug);
  assert.deepEqual((await reader(base + "/graph")).edges, []);
  for (const payload of [projection,preview,await reader(base+"/pages"),await reader(base+"/graph"),
    await reader(base+"/pages/"+maskedSlug), await reader("/api/search?q="+encodeURIComponent(visible))]) {
    assert.ok(!JSON.stringify(payload).includes(visible), "Canonical identity exposed");
    assert.ok(!JSON.stringify(payload).includes(hiddenBody), "GM-only motive exposed");
  }
  assert.equal((await owner(base+"/export?format=json")).format,"campaignrepo.backup.v2");
  assert.equal((await owner(base+"/export")).subarray(0,2).toString(),"PK");
  if (process.env.M2_SMOKE === "1") {
    await maintenanceChecks({owner, reader, base, second, id:campaign.id, maskedSlug, projection, portrait});
  }
  const maskedPage = (await owner(base + detail)).page;
  await owner(base+detail,{method:"PUT",body:{sha:maskedPage.sha,frontmatter:{...maskedPage.frontmatter,playerName:""},content:latest.content}});
  const revealed = await reader(base + "/investigation");
  assert.equal(revealed.nodes.find(n => n.name === visible)?.slug, maskedSlug);
  assert.equal(revealed.entries[0].source, maskedSlug);
  assert.deepEqual(revealed.positions,projection.positions);
  assert.equal(revealed.positions.length,1);
  await stop();
  await start();
  assert.deepEqual((await reader(base + "/investigation")).positions,revealed.positions);
  await owner(members,{method:"PATCH", body:{userId,role:"gm"}});
  assert.ok(JSON.stringify(await reader(base + "/graph")).includes(secret));
  await reader(base + "/export",{status:403});
  await reader(members,{method:"PATCH",body:{userId,role:"owner"},status:403});
  await reader(members,{body:{email:"new@example.test",role:"player",createAccount:true,name:"New"},status:403});
  await owner(members,{method:"PATCH", body:{userId,role:"player"}});
  assert.ok(!JSON.stringify(await reader(base + "/graph")).includes(secret));
  await owner(members, { method: "DELETE", body: { userId } });
  await reader(base + detail, { status: 404 });
  await reader(base + "/graph", { status: 404 });
  await reader(base + "/investigation", { status: 404 });
  assert.equal((await reader("/api/search?q=Public")).results.length, 0);
  for (const value of [operator.password, player.password, temporary, secret]) {
    assert.ok(!logs.includes(value), "Sensitive content in server logs");
  }
}

try {
  await exercise();
  console.log("Private group HTTP, restart and mobile checks passed.");
} finally {
  await stop();
  await rm(scratch, { recursive: true, force: true }).catch(error => { console.error(error.code); process.exitCode = 1; });
}
