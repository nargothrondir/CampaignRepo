import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import bcrypt from "bcryptjs";
import { it, expect } from "vitest";
import { migrate } from "@/lib/migrations";

it("boots an empty disk database without known credentials and preserves disabled users on reopen", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "campaignrepo-upgrade-"));
  const filename = path.join(dir, "db.sqlite");
  let db = new Database(filename);
  try {
    migrate(db);
    expect(db.prepare("SELECT * FROM users").all()).toEqual([]);
    db.prepare("INSERT INTO users(name,email,passwordHash,disabled) VALUES('admin','admin@example.local','x',1)").run();
    db.close();
    db = new Database(filename);
    migrate(db);
    expect(db.pragma("user_version", { simple: true })).toBe(1);
    expect(db.prepare("SELECT disabled,isAdmin FROM users").get()).toEqual({ disabled: 1, isAdmin: 0 });
  } finally {
    db.close();
    rmSync(dir, { recursive: true });
  }
});

it("quarantines an unchanged legacy bootstrap account", () => {
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, email TEXT, passwordHash TEXT)");
    db.prepare("INSERT INTO users VALUES (1, 'admin', 'admin@example.local', ?)").run(bcrypt.hashSync("admin",4));
    migrate(db);
    expect(db.prepare("SELECT disabled FROM users").get()).toEqual({ disabled: 1 });
  } finally {
    db.close();
  }
});

it("rolls back DDL on incompatible legacy data and refuses a newer schema", () => {
  const db = new Database(":memory:");
  try {
    db.exec("CREATE TABLE imports(campaignId INTEGER, source TEXT, sourceId TEXT); INSERT INTO imports VALUES(1,'a','x'),(1,'a','x')");
    expect(() => migrate(db)).toThrow(/UNIQUE/);
    expect(db.pragma("table_info(imports)")).toHaveLength(3);
    expect(db.pragma("user_version", { simple: true })).toBe(0);
    db.pragma("user_version = 100");
    expect(() => migrate(db)).toThrow(/Unsupported/);
  } finally {
    db.close();
  }
});
