// Run offline, after draining traffic and stopping all writers. Never overwrite a snapshot.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

process.umask(0o077);
const source = path.resolve(process.env.CAMPAIGNREPO_DB || "data/campaignrepo.sqlite");
const destination = process.argv[2];
assert(destination && process.argv.length === 3, "Usage: maintenance.mjs NEW_DATABASE_PATH");
assert(["0", undefined].includes(process.env.CAMPAIGNREPO_READ_ONLY), "Run from the stopped writer environment");
assert(fs.lstatSync(source).isFile(), "Expected a local database");
const fence = file => fs.writeFileSync(file + ".maintenance", "Writer disabled during maintenance\n", { flag: "wx" });
for (const suffix of ["", "-journal", "-wal", "-shm", ".maintenance"]) {
  assert(!fs.lstatSync(destination + suffix, { throwIfNoEntry: false }), "Choose a fresh destination");
}
fence(source);
// Failure deliberately leaves the fence in place for operator inspection.
fs.closeSync(fs.openSync(destination, "wx"));
fence(destination);
const db = new Database(source, { fileMustExist: true, readonly: true });
try {
  for (const query of [
    "SELECT 1 FROM campaigns WHERE storageBackend IS NOT 'local'",
    "SELECT 1 FROM write_operations WHERE state <> 'applied'",
    "SELECT 1 FROM campaign_page_cache WHERE dirty = 1",
    "SELECT 1 FROM page_conflicts"
  ]) assert(!db.prepare(query + " LIMIT 1").get(), "Drain and reconcile local campaigns before maintenance");
  await db.backup(destination);
} finally {
  db.close();
}
const copy = new Database(destination, { fileMustExist: true });
try {
  assert.equal(copy.pragma("journal_mode = DELETE", { simple: true }), "delete");
  assert.equal(copy.pragma("integrity_check", { simple: true }), "ok");
  assert.deepEqual(copy.pragma("foreign_key_check"), []);
} finally {
  copy.close();
}
console.log("Reader snapshot verified. Keep the source fenced until the reader stops.");
