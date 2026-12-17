// Run from a production build with its public/, static/ and SQLite binding staged.
// Never connect to an existing instance or inherit deployment configuration.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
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
  return async (path, { body, method = body ? "POST" : "GET", status = 200, source = origin } = {}) => {
    const response = await fetch(origin + path, {
      method, redirect: "manual", signal: AbortSignal.timeout(15000),
      headers: { origin: source, cookie, "content-type": "application/json" },
      body: body && JSON.stringify(body)
    });
    assert.equal(response.status, status, `${method} ${path} returned ${response.status}, expected ${status}`);
    const session = response.headers.get("set-cookie");
    if (session) {
      assert.ok(/httponly/i.test(session) && /samesite=lax/i.test(session), "Missing cookie protections");
      cookie = session.split(";")[0];
    }
    if (response.headers.get("content-type")?.includes("application/json")) return response.json();
    return Buffer.from(await response.arrayBuffer());
  };
}

async function mobile(id) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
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
    const quests = page.getByRole("button", { name: "Quests", exact: true });
    await quests.focus();
    await page.keyboard.press("Enter");
    await page.locator(".player-tab-row button.active", { hasText: "Quests" }).waitFor();
    await page.getByRole("link", { name: "Graph", exact: true }).click();
    const canvas = page.locator(".graph-canvas");
    await canvas.waitFor();
    assert.ok(await canvas.evaluate(el => el.clientWidth >= innerWidth * 0.85), "Graph squeezed by sidebar");
    assert.deepEqual(errors, [], "Client-side runtime errors");
  } finally {
    await browser.close();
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
  await mobile(campaign.id);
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
  await rm(scratch, { recursive: true, force: true });
}
