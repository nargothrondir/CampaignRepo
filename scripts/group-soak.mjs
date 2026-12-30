// Linux candidate image only. Mount this file read-only and use two NEW empty volumes.
// All requests stay on container loopback. No host deployment settings are inherited.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import Database from "better-sqlite3";

const seconds = Number(process.argv[2]);
assert(Number.isInteger(seconds) && seconds >= 10 && seconds <= 86400, "Specify 10..86400 seconds");
assert(process.cwd() === "/app" && process.getuid() !== 0 && fs.existsSync("/.dockerenv"));
assert.deepEqual(fs.readdirSync("/sys/class/net"), ["lo"], "Run with --network none");
for (const dir of ["/app/data", "/app/campaigns"]) {
  assert(fs.readFileSync("/proc/self/mountinfo","utf8").includes(" " + dir + " "));
  assert.equal(fs.readdirSync(dir).length, 0, "Use fresh test volumes");
}
process.umask(0o077);
const origin = "http://127.0.0.1:3000";
const secret = "PrivateCanary";
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const report = (event, fields = {}) => console.log(JSON.stringify({ time: new Date().toISOString(), event, ...fields }));
function stores(name) {
  const data = join("/app/data", name);
  const root = join("/app/campaigns", name);
  fs.mkdirSync(data);
  fs.mkdirSync(root);
  return {
    PATH: process.env.PATH, HOME: "/tmp", HOSTNAME: "127.0.0.1", PORT: "3000", APP_URL: origin,
    CAMPAIGNREPO_DB: join(data, "store.sqlite"), CAMPAIGNREPO_ROOT: root,
    NEXT_TELEMETRY_DISABLED: "1", NODE_ENV: "production"
  };
}
let env = stores("source");
let server, base, other, campaignId, gmId, folder, lastSha, media;
let requests = 0, rounds = 0, conflicts = 0, restarts = 0, retries = 0, jobErrors = 0;
let durations = [], statuses = {};
const detail = () => base + "/pages/Entry";
const graph = () => base + "/graph";

function cli(command, args, input) {
  const result = spawnSync(command, args, { env, input, encoding: "utf8", timeout: 30000 });
  assert.equal(result.status, 0, "CLI failed: " + command + " " + (args[1] || ""));
  return result.stdout.trim();
}

async function start() {
  server = spawn(process.execPath, ["server.js"], {env, stdio:["ignore", "ignore", "pipe"]});
  createInterface({input:server.stderr}).on("line", line => {
    if (/"event":"jobs?\.[a-z_]*failed"/.test(line)) jobErrors++;
  });
  for (let i = 0; i < 150; i++) {
    assert.equal(server.exitCode, null, "Unexpected server exit");
    const response = await fetch(origin + "/api/health/ready", {signal: AbortSignal.timeout(2000)}).catch(() => null);
    if (response?.ok && (await response.json()).ready) return;
    await sleep(100);
  }
  throw Error("Server readiness timeout");
}

async function stop() {
  if (!server) return;
  const child = server;
  server = undefined;
  assert(child.exitCode === null && !child.signalCode, "Unexpected server exit");
  const done = once(child, "exit");
  child.kill("SIGTERM");
  const kill = setTimeout(() => child.kill("SIGKILL"), 15000);
  try { await done; } finally { clearTimeout(kill); }
  assert(child.exitCode === 0 || child.signalCode === "SIGTERM", "Unclean shutdown");
}

function client(name) {
  const account = {login: name + "@example.test", password: randomBytes(24).toString("hex")};
  let cookie = "";
  async function request(path, method = "GET", body, expected = [200]) {
    const started = performance.now();
    const res = await fetch(origin + "/api" + path, {
      method, redirect: "error", headers: {origin, cookie, "Content-Type": "application/json"},
      body: JSON.stringify(body), signal: AbortSignal.timeout(15000)
    });
    const bytes = Buffer.from(await res.arrayBuffer());
    requests++;
    statuses[res.status] = (statuses[res.status] ?? 0) + 1;
    durations.push(performance.now() - started);
    assert(expected.includes(res.status), method + " " + path + " returned " + res.status);
    if (res.headers.has("set-cookie")) cookie = res.headers.get("set-cookie").split(";")[0];
    const data = res.headers.get("content-type")?.includes("application/json") ? JSON.parse(bytes) : bytes;
    return {status: res.status, data};
  }
  // A concurrent write may invalidate a projection in progress. Never retry mutations.
  async function get(path, status = 200) {
    for (let attempt = 0; ; attempt++) {
      const result = await request(path, "GET", undefined, attempt < 3 ? [status,503] : [status]);
      if (result.status !== 503) return result.data;
      assert(!JSON.stringify(result.data).includes(secret));
      retries++;
      await sleep(100 * (attempt + 1));
    }
  }
  const post = async (path, body) => (await request(path, "POST", body)).data;
  return {request, get, post, account, login: () => post("/auth/login", account)};
}
const owner = client("owner"), gm = client("gm"), player = client("player");

async function setup() {
  await start();
  cli(process.execPath, ["scripts/operator.mjs", "bootstrap", owner.account.login], owner.account.password);
  await owner.login();
  const create = async name => (await owner.post("/campaigns", {mode:"local", gameType:"Custom", name})).campaign;
  const campaign = await create("Shared");
  campaignId = campaign.id;
  base = "/campaigns/" + campaignId;
  other = "/campaigns/" + (await create("Separate")).id;
  folder = campaign.repo;
  assert.match(folder, /^[0-9a-f-]{36}$/);
  for (const [user, role] of [[gm, "gm"], [player, "player"]]) {
    const email = user.account.login;
    const {temporaryPassword} = await owner.post("/admin/users", {email, name: role});
    await user.post("/auth/login", {login: email, password: temporaryPassword});
    await user.post("/auth/change-password", {currentPassword: temporaryPassword, newPassword: user.account.password});
    const {members} = await owner.post(base + "/admin/members", {email, role});
    if (user === gm) gmId = members.find(row => row.email === email).userId;
  }
  const page = {category:"npc", visibility:"gm", name:secret, content:secret};
  await owner.post(other + "/pages", page);
  await owner.post(base + "/pages", page);
  await owner.post(base + "/pages", {...page, visibility:"players", name:"Entry", content:content("Initial")});
  lastSha = (await owner.get(detail())).page.sha;
  assert(lastSha);
  await owner.post(base + "/admin/invites", {role:"player"});
}

function content(marker) {
  return "PublicLore " + marker + " [[" + secret + "]]\n:::gm\n" + secret + "\n:::";
}

async function verifyViews(reader) {
  const views = await Promise.all([reader.get(detail()), reader.get(graph()), reader.get("/search?q=PublicLore")]);
  for (const view of views) {
    const text = JSON.stringify(view);
    assert(text.includes("Entry") && !text.includes(secret), "Incorrect player projection");
  }
  await reader.get(other + "/pages", 404);
  await reader.get(base + "/pages/" + secret, 404);
  await reader.get(base + "/export", 403);
}

async function race() {
  const {page} = await owner.get(detail());
  assert.equal(page.sha, lastSha, "Prior edit disappeared");
  const writers = [owner, gm];
  const markers = ["Owner", "GM"].map(name => name + "-" + rounds);
  const results = await Promise.all([
    ...writers.map((user, i) => user.request(detail(), "PUT", {
      sha: page.sha, frontmatter: page.frontmatter, content:content(markers[i])
    }, [200,409])),
    player.get(detail())
  ]);
  assert(results[2].page.content.includes("PublicLore") && !JSON.stringify(results[2]).includes(secret));
  const edits = results.slice(0, 2);
  assert.deepEqual(edits.map(r => r.status).sort(), [200,409], "Expected exactly one conflict");
  const winner = edits.findIndex(r => r.status === 200);
  lastSha = edits[winner].data.sha;
  const saved = (await gm.get(detail())).page;
  assert(lastSha && saved.sha === lastSha && saved.content.includes(markers[winner]), "Acknowledged edit missing");
  checkFile();
  conflicts++;
}

function checkFile() {
  const bytes = fs.readFileSync(join(env.CAMPAIGNREPO_ROOT, folder, "wiki/pages/Entry.md"));
  assert.equal(createHash("sha1").update(bytes).digest("hex"), lastSha);
}

async function rotate() {
  const role = role => owner.request(base + "/admin/members", "PATCH", {userId: gmId, role});
  assert(JSON.stringify(await gm.get(graph())).includes(secret));
  await role("player");
  await verifyViews(gm);
  await role("gm");
  assert(JSON.stringify(await gm.get(graph())).includes(secret));

  const path = base + "/media";
  const url = path + "/card.pdf";
  if (media) await owner.request(path, "DELETE", {path:media.path, sha:media.sha});
  const bytes = Buffer.from("%PDF-1.7\n% " + rounds + "\n%%EOF");
  media = (await owner.post(path, {fileName:"card.pdf", base64:bytes.toString("base64")})).media;
  await player.get(url, 404);
  await owner.request(path, "PATCH", {path:media.path, sha:media.sha, playerVisible:true});
  assert((await player.get(url)).equals(bytes), "Published file mismatch");
}

function database(work, readonly = true) {
  const db = new Database(env.CAMPAIGNREPO_DB, {fileMustExist:true, readonly});
  try { return work(db); } finally { db.close(); }
}

function inventory(restored) {
  return database(db => {
    assert.equal(db.pragma("integrity_check", {simple:true}), "ok");
    assert.deepEqual(db.pragma("foreign_key_check"), []);
    for (const query of ["sessions", "api_tokens", "campaign_invites WHERE acceptedAt IS NULL AND revokedAt IS NULL"]) {
      const count = db.prepare("SELECT count(*) FROM " + query).pluck().get();
      assert(restored ? count === 0 : count > 0, "Credential inventory mismatch");
    }
    const root = env.CAMPAIGNREPO_ROOT;
    const files = fs.readdirSync(root, {recursive:true}).sort()
      .filter(path => fs.statSync(join(root, path)).isFile())
      .map(path => [path, sha256(fs.readFileSync(join(root, path)))]);
    return {
      files,
      memberships:db.prepare("SELECT * FROM campaign_memberships ORDER BY id").all(),
      writes:db.prepare("SELECT * FROM write_operations ORDER BY campaignId, operationId").all()
    };
  });
}

// Seed a two-file journal row with the first rename already completed, offline.
async function recover(snapshot) {
  await stop();
  const marker = "Replay" + restarts;
  const files = ["A","B"].map(letter => ({
    path:"wiki/pages/" + marker + letter + ".md", expectedSha:null,
    content:"---\nname: " + marker + letter + "\ncategory: npc\nvisibility: gm\napprovalStatus: unapproved\n---\n" + secret + "\n"
  }));
  const payload = JSON.stringify(files);
  database(db => {
    const campaign = db.prepare("SELECT * FROM campaigns WHERE id=?").get(campaignId);
    assert.equal(campaign.localPath, join(env.CAMPAIGNREPO_ROOT, folder));
    assert(!db.prepare("SELECT 1 FROM write_operations WHERE state != 'applied'").get());
    db.prepare("INSERT INTO write_operations(campaignId,operationId,requestHash,state,payload) VALUES (?,?,?,'pending',?)")
      .run(campaignId, marker, sha256(payload), payload);
    if (snapshot) db.prepare("INSERT INTO api_tokens(userId,name,tokenHash,campaignId,scope,expiresAt) VALUES (?,'test',?,?,'read',datetime('now','+1 day'))")
      .run(campaign.userId, sha256(randomUUID()), campaignId);
  }, false);
  const path = file => join(env.CAMPAIGNREPO_ROOT, folder, file.path);
  fs.writeFileSync(path(files[0]), files[0].content, {flag:"wx"});
  assert(!fs.existsSync(path(files[1])));
  if (snapshot) {
    const before = inventory(false);
    const key = "/tmp/key", archive = "/tmp/snapshot.age";
    cli("age-keygen", ["-o", key]);
    const recipient = cli("age-keygen", ["-y", key]);
    cli(process.execPath, ["scripts/backup.mjs", "backup", recipient, archive]);
    cli(process.execPath, ["scripts/backup.mjs", "verify-backup", key, archive]);
    assert.deepEqual(inventory(false), before);
    env = stores("recovered");
    cli(process.execPath, ["scripts/backup.mjs", "restore", key, archive]);
    assert.deepEqual(inventory(true), before);
    report("restore", {files:before.files.length, memberships:before.memberships.length});
  }
  const inode = fs.statSync(path(files[0])).ino;
  await start();
  restarts++;
  assert.equal(fs.statSync(path(files[0])).ino, inode);
  for (const file of files) assert.equal(fs.readFileSync(path(file),"utf8"), file.content);
  database(db => {
    assert.deepEqual(db.prepare("SELECT state,payload FROM write_operations WHERE campaignId=? AND operationId=?")
      .get(campaignId, marker), {state:"applied", payload:null});
  });
  if (snapshot) {
    for (const user of [owner, gm, player]) {
      await user.get("/campaigns", 401);
      await user.login();
    }
  }
  const replay = base + "/pages/" + marker + "B";
  assert((await owner.get(replay)).page.content.includes(secret));
  await player.get(replay, 404);
  assert.equal((await owner.get(detail())).page.sha, lastSha);
  await verifyViews(player);
  await player.get(base + "/media/card.pdf");
  report("replay", {restarts, snapshot});
}

function sample() {
  const rss = fs.readFileSync("/proc/" + server.pid + "/status", "utf8").match(/VmRSS:\s+(\d+)/);
  const cpu = fs.readFileSync("/sys/fs/cgroup/cpu.stat", "utf8").match(/usage_usec (\d+)/);
  const bytes = ["/app/data", "/app/campaigns"].reduce((sum, root) =>
    sum + fs.readdirSync(root, {recursive:true}).reduce((n, name) => {
      const info = fs.statSync(join(root, name), {throwIfNoEntry:false});
      return n + (info?.isFile() ? info.size : 0);
    }, 0), 0);
  durations.sort((a,b) => a-b);
  const p95ms = Math.round(durations[Math.ceil(durations.length * .95) - 1] ?? 0);
  report("sample", {rounds,requests,conflicts,restarts,retries,jobErrors,statuses,p95ms,serverRssKiB:+rss[1],containerCpuUs:+cpu[1],bytes});
  durations = [];
  statuses = {};
}

async function exercise() {
  await setup();
  await race();
  await rotate();
  await recover(true);
  sample();
  const begin = performance.now();
  const end = begin + seconds * 1000;
  let nextSample = begin + 60000;
  report("begin", {seconds});
  while (performance.now() < end) {
    rounds++;
    if (rounds % 6 === 1) await race();
    if (rounds % 30 === 1) await rotate();
    await Promise.all([verifyViews(player), owner.get(graph()), gm.get(detail())]);
    const now = performance.now();
    if (now >= nextSample) {
      sample();
      nextSample = now + 60000;
    }
    if (restarts === 1 && now - begin >= seconds * 500) await recover(false);
    await sleep(Math.max(0, Math.min(5000, end - performance.now())));
  }
  if (restarts === 1) await recover(false);
  assert.equal((await owner.get(detail())).page.sha, lastSha);
  await verifyViews(player);
  sample();
  await stop();
  database(db => {
    assert.equal(db.pragma("integrity_check", {simple:true}), "ok");
    assert.deepEqual(db.pragma("foreign_key_check"), []);
    assert(!db.prepare("SELECT 1 FROM write_operations WHERE state != 'applied'").get());
    assert(!db.prepare("SELECT 1 FROM pending_jobs WHERE attempts > 0").get());
  });
  checkFile();
  assert.equal(jobErrors, 0, "Review background job failures");
  report("passed", {rounds, requests, conflicts, restarts, retries, jobErrors, elapsedSec:Math.floor((performance.now()-begin)/1000)});
}

try {
  await exercise();
} catch (error) {
  // No response bodies, credentials or server logs in the evidence stream.
  report("failed", {rounds, requests, statuses, type:error.name, message:error.message.split("\n")[0].slice(0,120),
    location:error.stack?.split("\n").filter(line => line.includes("group-soak.mjs")).slice(0,3)});
  process.exitCode = 1;
} finally {
  await stop();
}
