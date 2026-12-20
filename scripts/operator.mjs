import Database from "better-sqlite3";
if (!["0", undefined].includes(process.env.CAMPAIGNREPO_READ_ONLY)) {
  throw new Error("Offline writer disabled during maintenance.");
}
import bcrypt from "bcryptjs";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { stdin, stderr } from "node:process";
import { readFileSync, lstatSync } from "node:fs";

async function readPassword() {
  if (!stdin.isTTY) return readFileSync(0, "utf8").replace(/\r?\n$/, "");
  const input = createInterface({ input: stdin, terminal: true, output: new Writable({
    write(_data, _encoding, done) { done(); }
  }) });
  try {
    stderr.write("Operator password (hidden) ");
    const password = await input.question("");
    stderr.write("\nRepeat password ");
    if (password !== await input.question("")) throw new Error("Passwords differ");
    return password;
  } finally {
    input.close();
    stderr.write("\n");
  }
}

const [action, account] = process.argv.slice(2);
const email = account?.trim().toLowerCase();
if (action !== "bootstrap" || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || process.argv.length !== 4) {
  throw new Error("Usage: node scripts/operator.mjs bootstrap operator@example.com");
}
const database = process.env.CAMPAIGNREPO_DB || "data/campaignrepo.sqlite";
if (lstatSync(database + ".maintenance", { throwIfNoEntry: false })) throw new Error("Writer fenced for maintenance.");
const db = new Database(database, { fileMustExist: true });
try {
  if (db.pragma("user_version", {simple:true}) !== 2) throw new Error("Start the server to initialize the schema first");
  const password = await readPassword();
  if (password.length < 12 || Buffer.byteLength(password) > 72 || /[\r\n]/.test(password)) {
    throw new Error("Use at least 12 characters and at most 72 UTF-8 bytes on a single line");
  }
  const hash = await bcrypt.hash(password, 12);
  db.transaction(() => {
    if (db.prepare("SELECT 1 FROM users WHERE isAdmin=1 AND disabled=0").get()) throw new Error("Operator already provisioned");
    if (db.prepare("SELECT 1 FROM users WHERE lower(email)=?").get(email)) throw new Error("Choose an unused email");
    db.prepare("INSERT INTO users(email,name,passwordHash,isAdmin,mustChangePassword) VALUES (?,?,?,1,0)").run(email,email,hash);
  }).immediate();
  console.log("Operator provisioned.");
} finally {
  db.close();
}
