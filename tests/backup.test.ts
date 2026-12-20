import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import Database from "better-sqlite3";
import { expect, it } from "vitest";
import { migrate } from "@/lib/migrations";

const available = spawnSync("age",["--version"]).status === 0 && spawnSync("age-keygen",["--version"]).status === 0;
it.skipIf(!available).each([1, 2])("round-trips schema %i with the WAL snapshot, pending edits and binary media through age, and refuses damaged and occupied targets", async (version) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),"cr-roundtrip-"));
  const target = (name: string) => {
    const base = path.join(tmp,name);
    fs.mkdirSync(path.join(base,"data"),{recursive:true});
    fs.mkdirSync(path.join(base,"campaigns"));
    return {CAMPAIGNREPO_DB:path.join(base,"data","db"), CAMPAIGNREPO_ROOT:path.join(base,"campaigns")};
  };
  const src = target("src"), dest = target("dest");
  const key = path.join(tmp,"key"), archive = path.join(tmp,"copy.age");
  const db = new Database(src.CAMPAIGNREPO_DB);
  try {
    const id = randomUUID();
    const folder = path.join(src.CAMPAIGNREPO_ROOT,id);
    fs.mkdirSync(path.join(folder,"wiki"), {recursive:true});
    const media = Buffer.alloc(150000, 253);
    fs.writeFileSync(path.join(folder,"wiki","Москва.png"),media);
    db.pragma("journal_mode=WAL");
    migrate(db);
    db.exec("INSERT INTO users(name,email,passwordHash) VALUES('operator','a@test','x')");
    db.prepare("INSERT INTO campaigns(userId,name,owner,repo,gameType,storageBackend,localPath) VALUES(1,'Test','local',?,'Custom','local',?)").run(id,folder);
    db.exec("INSERT INTO campaign_page_cache(campaignId,slug,sha,pageJson,dirty) VALUES(1,'pending','abc','{}',1)");
    if (version === 1) db.exec("DROP TABLE investigation_events; PRAGMA user_version = 1");
    else db.exec(`INSERT INTO investigation_events VALUES
      (1,1,1,'entry',3,1,'Writer','create','{"text":"clue"}'),
      (2,1,1,'layout:entity:abc',4,1,'Writer','create','{"x":-20,"y":40,"updatedAt":"2026-01-01T12:00:00Z"}')`);
    expect(spawnSync("age-keygen",["-o",key]).status).toBe(0);
    const recipient = spawnSync("age-keygen",["-y",key],{encoding:"utf8"}).stdout.trim();
    const run = (command:string) => spawnSync(process.execPath,["scripts/backup.mjs",command,command === "backup" ? recipient : key,archive],
      {env:{...process.env,...(command === "backup" ? src : dest)}, encoding:"utf8"});
    db.prepare("INSERT INTO campaigns(userId,name,owner,repo,gameType,storageBackend,localPath) VALUES(1,'Duplicate','other',?,'Custom','local',?)").run(id,folder);
    expect(run("backup").stderr).toContain("Duplicate campaign root");
    expect(fs.existsSync(archive)).toBe(false);
    db.exec("DELETE FROM campaigns WHERE name='Duplicate'");
    for (const action of ["backup","verify-backup","restore"]) {
      const result = run(action);
      expect(result.status, result.stderr).toBe(0);
    }
    expect(run("restore").status).not.toBe(0);
    const copy = new Database(dest.CAMPAIGNREPO_DB);
    try {
      expect(copy.pragma("user_version",{simple:true})).toBe(version);
      migrate(copy);
      expect(copy.prepare("SELECT * FROM investigation_events ORDER BY seq").all())
        .toEqual(version === 1 ? [] : db.prepare("SELECT * FROM investigation_events ORDER BY seq").all());
      const moved = path.join(dest.CAMPAIGNREPO_ROOT,id);
      expect(copy.prepare("SELECT localPath FROM campaigns").get()).toEqual({localPath:moved});
      expect(copy.prepare("SELECT dirty FROM campaign_page_cache").get()).toEqual({dirty:1});
      expect(fs.readFileSync(path.join(moved,"wiki","Москва.png")).equals(media)).toBe(true);
    } finally { copy.close(); }
    fs.truncateSync(archive,128);
    expect(run("verify-backup").status).not.toBe(0);
  } finally {
    db.close();
    fs.rmSync(tmp,{recursive:true,force:true});
  }
}, 20000);
