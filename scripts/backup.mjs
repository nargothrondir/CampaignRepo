// Offline only. age encrypts the manifest, database snapshot and complete campaign tree.
// The operator keeps the identity off the application volumes.
import Database from "better-sqlite3";
if (!["0", undefined].includes(process.env.CAMPAIGNREPO_READ_ONLY)) {
  throw new Error("Offline writer disabled during maintenance.");
}
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { pipeline } from "node:stream/promises";
import assert from "node:assert/strict";

process.umask(0o077);
const [command, key, archive] = process.argv.slice(2);
assert(["backup","verify-backup","restore"].includes(command) && key && archive && process.argv.length === 5,
  "Usage: backup RECIPIENT OUTPUT.age | verify-backup IDENTITY INPUT.age | restore IDENTITY INPUT.age");
const root = path.resolve(process.env.CAMPAIGNREPO_ROOT || "campaigns");
const database = path.resolve(process.env.CAMPAIGNREPO_DB || "data/campaignrepo.sqlite");
assert(!fs.lstatSync(database + ".maintenance", { throwIfNoEntry: false }), "Writer fenced for maintenance.");
const work = fs.mkdtempSync(path.join(tmpdir(), "campaignrepo-offline-"));
const snapshot = path.join(work, "database");
const maxManifest = 32 * 1024 * 1024;
const format = "campaignrepo.offline.v1";
const hash = () => createHash("sha256");

function checkDatabase(filename, campaignRoot, relocating = false) {
  const db = new Database(filename, {readonly: !relocating, fileMustExist:true});
  try {
    assert([1, 2].includes(db.pragma("user_version", {simple:true})), "Unsupported schema");
    assert.equal(db.pragma("integrity_check", {simple:true}), "ok");
    assert.deepEqual(db.pragma("foreign_key_check"), []);
    const locals = db.prepare("SELECT id,repo,localPath FROM campaigns WHERE storageBackend='local'").all();
    const seen = new Set();
    for (const row of locals) {
      assert(!seen.has(row.repo), "Duplicate campaign root");
      seen.add(row.repo);
      assert(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(row.repo));
      const folder = path.join(campaignRoot, row.repo);
      assert(fs.lstatSync(path.join(folder, "wiki")).isDirectory(), "Missing campaign");
      if (relocating) db.prepare("UPDATE campaigns SET localPath=? WHERE id=?").run(path.join(root, row.repo),row.id);
      else assert.equal(row.localPath, folder, "Unmanaged campaign path");
    }
    if (relocating) {
      // A restored copy must not resurrect sessions revoked after this backup.
      db.exec("DELETE FROM sessions; DELETE FROM api_tokens; UPDATE campaign_invites SET revokedAt=CURRENT_TIMESTAMP WHERE acceptedAt IS NULL AND revokedAt IS NULL");
      db.pragma("wal_checkpoint(TRUNCATE)");
    }
  } finally { db.close(); }
}

function checkDirectory(dir) {
  assert(fs.lstatSync(dir).isDirectory() && fs.realpathSync(dir) === dir, "Use a real directory");
}

async function backup() {
  checkDirectory(root);
  assert(!path.resolve(archive).startsWith(root + path.sep), "Keep backups outside campaign storage");
  assert(/^age1[a-z0-9]+$/.test(key), "Expected a public age recipient");
  const db = new Database(database, {readonly:true, fileMustExist:true});
  try { await db.backup(snapshot); } finally { db.close(); }
  checkDatabase(snapshot, root);
  const entries = [];
  async function add(name, full) {
    const stat = fs.lstatSync(full);
    if (stat.isDirectory()) {
      entries.push({name, directory:true});
      for (const child of fs.readdirSync(full).sort()) {
        assert(!child.includes("\\"), "Invalid campaign path");
        await add(name + "/" + child, path.join(full,child));
      }
      return;
    }
    assert(stat.isFile() && stat.nlink === 1, "Links and special files are unsupported");
    const digest = hash();
    for await (const chunk of fs.createReadStream(full)) digest.update(chunk);
    entries.push({name, size:stat.size, sha256:digest.digest("hex")});
  }
  await add("database", snapshot);
  await add("campaigns", root);
  const manifest = Buffer.from(JSON.stringify({format,entries}));
  assert(manifest.length <= maxManifest, "Manifest too large");
  async function* payload() {
    const header = Buffer.alloc(4);
    header.writeUInt32BE(manifest.length);
    yield header;
    yield manifest;
    for (const entry of entries) {
      if (entry.directory) continue;
      const digest = hash();
      const full = entry.name === "database" ? snapshot : path.join(root, entry.name.slice(10));
      for await (const chunk of fs.createReadStream(full)) {
        digest.update(chunk);
        yield chunk;
      }
      assert.equal(digest.digest("hex"), entry.sha256, "Backup source changed");
    }
  }
  const out = fs.openSync(archive,"wx",0o600);
  try {
    const child = spawn("age",["-r",key],{stdio:["pipe",out,"inherit"]});
    const [[code]] = await Promise.all([once(child,"close"),pipeline(payload(),child.stdin)]);
    assert.equal(code,0,"Encryption failed");
    fs.fsyncSync(out);
  } finally { fs.closeSync(out); }
}

// Never ask an archive tool to interpret paths, links or permissions. Decode
// the bounded manifest into private staging and verify every byte before copy.
function unpack(filename) {
  const fd = fs.openSync(filename,"r");
  function read(n) {
    const chunk = Buffer.alloc(n);
    assert.equal(fs.readSync(fd,chunk,0,n,null),n,"Truncated archive");
    return chunk;
  }
  try {
    const length = read(4).readUInt32BE();
    assert(length <= maxManifest);
    const data = JSON.parse(read(length).toString("utf8"));
    assert.equal(data.format,format);
    assert(Array.isArray(data.entries));
    for (const entry of data.entries) {
      const parts = entry.name.split("/");
      assert(entry.name === "database" || parts[0] === "campaigns");
      assert(parts.every(part => part && part !== "." && part !== ".." && !/[\\\0]/.test(part)));
      const file = path.join(work,entry.name);
      if (entry.directory === true) { fs.mkdirSync(file); continue; }
      assert(Number.isSafeInteger(entry.size) && entry.size >= 0);
      const dest = fs.openSync(file,"wx",0o600);
      try {
        const digest = hash();
        for (let n=entry.size; n>0; n-=65536) {
          const chunk = read(Math.min(n,65536));
          fs.writeFileSync(dest,chunk);
          digest.update(chunk);
        }
        assert.equal(digest.digest("hex"), entry.sha256, "Checksum mismatch");
      } finally { fs.closeSync(dest); }
    }
    assert.equal(fs.readSync(fd, Buffer.alloc(1)),0,"Unexpected trailing bytes");
  } finally { fs.closeSync(fd); }
}

async function verify() {
  const plain = path.join(work, "decrypted");
  const child = spawn("age",["-d","-i",path.resolve(key),"-o",plain,path.resolve(archive)],{stdio:["ignore","ignore","inherit"]});
  const [status] = await once(child,"close");
  assert.equal(status,0,"Decryption failed");
  unpack(plain);
  const tree = path.join(work,"campaigns");
  checkDirectory(tree);
  checkDatabase(snapshot, tree, true);
  if (command !== "restore") return;
  checkDirectory(root);
  checkDirectory(path.dirname(database));
  assert.equal(fs.readdirSync(root).length,0,"Restore requires an empty campaign directory");
  assert.equal(fs.readdirSync(path.dirname(database)).length,0,"Restore requires an empty database directory");
  assert(!database.startsWith(root + path.sep) && !root.startsWith(path.dirname(database) + path.sep), "Use independent volumes");
  for (const child of fs.readdirSync(tree)) {
    fs.cpSync(path.join(tree,child),path.join(root,child),{recursive:true,force:false,errorOnExist:true});
  }
  fs.copyFileSync(snapshot,database,fs.constants.COPYFILE_EXCL);
  checkDatabase(database,root);
}

try {
  if (command === "backup") await backup();
  else await verify();
  console.log(command + " succeeded");
} finally {
  fs.rmSync(work,{recursive:true,force:true});
}
