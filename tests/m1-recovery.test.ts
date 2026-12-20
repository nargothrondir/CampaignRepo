import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { expect, it, vi } from "vitest";
import { migrate } from "@/lib/migrations";

const tools = ["age", "age-keygen"].every(tool => spawnSync(tool, ["--version"]).status === 0);

function files(root: string) {
  return fs.readdirSync(root, { recursive: true, encoding: "utf8" }).sort().map(name => {
    const full = join(root, name);
    const stat = fs.lstatSync(full);
    if (stat.isDirectory()) return [name, "dir"];
    expect(stat.isFile()).toBe(true);
    return [name, stat.size, createHash("sha256").update(fs.readFileSync(full)).digest("hex")];
  });
}

function records(db: Database.Database) {
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all() as { name: string }[];
  return Object.fromEntries(tables.map(({name}) => {
    if (!/^\w+$/.test(name)) throw Error("Unexpected fixture table");
    return [name, db.prepare(`SELECT * FROM "${name}" ORDER BY 1`).all() as Record<string, unknown>[]];
  }));
}

it.skipIf(!tools).each([1, 2])("M1 preserves a WAL-backed v%i snapshot through two independent restores and journal replay", async version => {
  const tmp = fs.mkdtempSync(join(tmpdir(), "m1-offline-"));
  const target = (name: string) => {
    const dir = join(tmp, name);
    fs.mkdirSync(join(dir, "db"), {recursive:true});
    fs.mkdirSync(join(dir, "files"));
    return { CAMPAIGNREPO_DB:join(dir, "db", "db.sqlite"), CAMPAIGNREPO_ROOT:join(dir, "files") };
  };
  const source = target("original");
  const db = new Database(source.CAMPAIGNREPO_DB);
  const repo = randomUUID();
  const key = join(tmp, "identity", "key");
  const archive = join(tmp, "snapshots", "instance.age");
  try {
    const root = join(source.CAMPAIGNREPO_ROOT, repo);
    fs.mkdirSync(join(root, "wiki/pages"), {recursive:true});
    fs.mkdirSync(join(root, ".campaignrepo"));
    fs.mkdirSync(join(root, "empty"));
    fs.writeFileSync(join(root, ".campaignrepo/index.json"), '{"extension":true}');
    fs.writeFileSync(join(root, "wiki/pages/Москва.md"), "---\nunknown: [1, 2]\n---\nСвидетель");
    fs.writeFileSync(join(root, "binary"), Buffer.alloc(131073, 0xff));
    db.pragma("journal_mode=WAL");
    db.pragma("wal_autocheckpoint=0");
    migrate(db);
    if (version === 1) db.exec("DROP TABLE investigation_events; PRAGMA user_version=1");
    db.exec(`INSERT INTO users(name,email,passwordHash) VALUES
      ('Owner','owner@test','stub'), ('GM','gm@test','stub'), ('Player','player@test','stub')`);
    db.prepare("INSERT INTO campaigns(userId,name,owner,repo,gameType,storageBackend,localPath) VALUES(1,'A','local',?,'Custom','local',?)")
      .run(repo,root);
    db.exec(`
      INSERT INTO campaigns(userId,name,owner,repo,gameType) VALUES(1,'B','fixture','remote','Custom');
      INSERT INTO campaign_memberships(campaignId,userId,role,groups) VALUES
        (1,1,'owner','[]'), (1,2,'gm','[]'), (1,3,'player','["red"]'), (2,1,'owner','[]');
      INSERT INTO app_settings(key,value) VALUES('extension','{"custom":true}');
      INSERT INTO user_ai_settings(userId,endpoint,apiKey) VALUES(1,'https://offline.invalid','synthetic-canary-only');
      INSERT INTO sessions(token,userId,expiresAt) VALUES('old',1,'2099-01-01');
      INSERT INTO api_tokens(userId,name,tokenHash,campaignId,scope,expiresAt) VALUES(1,'mock','old',1,'read','2099-01-01');
      INSERT INTO campaign_invites(campaignId,token,role,createdBy,revokedAt,acceptedAt) VALUES
        (1,'open','player',1,NULL,NULL), (1,'revoked','gm',1,'2020-01-01',NULL), (1,'joined','gm',1,NULL,'2021-01-01');
      INSERT INTO imports(campaignId,source,sourceId,pageSlug,sourceHash) VALUES(1,'foundry','world.Actor.42','Москва','source');
      INSERT INTO campaign_page_cache(campaignId,slug,sha,pageJson,dirty,lastSyncedSha,editRevision)
        VALUES(2,'pending','draft','{"content":"only copy"}',1,'base',9);
      INSERT INTO pending_jobs(campaignId,kind,dueAt,revision,attempts,lastError)
        VALUES(2,'sync',2000000000000,4,2,'offline');
      INSERT INTO page_conflicts(campaignId,slug,baseSha,localRaw,remoteText,remoteSha,editRevision)
        VALUES(2,'pending','base','only copy','other','upstream',9);
      INSERT INTO write_operations(campaignId,operationId,requestHash,state,payload)
        VALUES(1,'pending','hash','pending','[{"path":"wiki/pages/new.md","content":"Recovered","expectedSha":null}]');
    `);
    if (version === 2) db.exec(`INSERT INTO investigation_events VALUES
      (1,1,1,'entry',15,3,'Player','create','{"text":"first"}'),
      (2,1,1,'entry',7,3,'Player','update','{"text":"second"}'),
      (3,NULL,42,'archive',21,2,'GM','create','{"text":"detached"}')`);
    expect(fs.statSync(source.CAMPAIGNREPO_DB+"-wal").size).toBeGreaterThan(0);
    const rows = records(db);
    const tree = files(source.CAMPAIGNREPO_ROOT);
    fs.mkdirSync(join(tmp,"identity"));
    fs.mkdirSync(join(tmp,"snapshots"));
    expect(spawnSync("age-keygen", ["-o",key]).status).toBe(0);
    const recipient = spawnSync("age-keygen", ["-y",key], {encoding:"utf8"}).stdout.trim();
    function run(action: string, env: typeof source) {
      const result = spawnSync(process.execPath, ["scripts/backup.mjs", action, action === "backup" ? recipient : key, archive],
        {env:{...process.env,...env}, encoding:"utf8", timeout:10000});
      expect(result.status, result.stderr).toBe(0);
    }
    run("backup", source);
    run("verify-backup", source);
    const denied = target("wrong-key");
    const wrong = join(tmp,"identity","other");
    expect(spawnSync("age-keygen", ["-o",wrong]).status).toBe(0);
    const failed = spawnSync(process.execPath, ["scripts/backup.mjs","restore",wrong,archive],
      {env:{...process.env,...denied},encoding:"utf8",timeout:10000});
    expect(failed.stderr).toContain("Decryption failed");
    expect(failed.stderr).not.toContain("synthetic-canary-only");
    expect(fs.readdirSync(denied.CAMPAIGNREPO_ROOT)).toEqual([]);
    expect(fs.readdirSync(join(tmp,"wrong-key","db"))).toEqual([]);
    for (const name of ["first", "second"]) {
      const dest = target(name);
      run("restore", dest);
      const base = join(dest.CAMPAIGNREPO_ROOT,repo);
      expect(files(dest.CAMPAIGNREPO_ROOT)).toEqual(tree);
      const copy = new Database(dest.CAMPAIGNREPO_DB,{fileMustExist:true});
      try {
        const expected = records(db);
        expected.campaigns[0].localPath = base;
        expected.sessions = [];
        expected.api_tokens = [];
        expected.campaign_invites[0].revokedAt = expect.stringMatching(/^\d{4}-\d\d-\d\d /);
        expect(copy.pragma("integrity_check",{simple:true})).toBe("ok");
        expect(copy.pragma("foreign_key_check")).toEqual([]);
        expect(copy.pragma("user_version",{simple:true})).toBe(version);
        expect(records(copy)).toEqual(expected);
        expected.investigation_events ??= [];
        for (let i=0; i<2; i++) {
          migrate(copy);
          expect(copy.pragma("user_version",{simple:true})).toBe(2);
          expect(records(copy)).toEqual(expected);
        }
      } finally { copy.close(); }

      // Replay just the local operation on this copy. No dispatch to external providers.
      vi.resetModules();
      vi.stubEnv("CAMPAIGNREPO_DB", dest.CAMPAIGNREPO_DB);
      vi.stubEnv("CAMPAIGNREPO_ROOT", dest.CAMPAIGNREPO_ROOT);
      const { getDb } = await import("@/lib/db");
      try {
        const { recoverLocal } = await import("@/lib/local-write");
        await recoverLocal(base,1);
        expect(fs.readFileSync(join(base,"wiki/pages/new.md"),"utf8")).toBe("Recovered");
        const applied = records(getDb());
        expect(applied.write_operations[0]).toMatchObject({state:"applied", payload:null});
        expect(applied.campaign_page_cache).toEqual(rows.campaign_page_cache);
        await recoverLocal(base,1);
        expect(records(getDb())).toEqual(applied);

        // Exercise the restored scheduler with a stub. Never contact a provider.
        const { executePendingJob, listCampaignPendingJobs } = await import("@/lib/pending-jobs");
        const [job] = listCampaignPendingJobs(2);
        const work = vi.fn().mockRejectedValueOnce(new Error("unavailable")).mockResolvedValue(undefined);
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        vi.useFakeTimers();
        try {
          vi.setSystemTime(job.dueAt - 1);
          expect(await executePendingJob(job, work)).toBe(false);
          expect(work).not.toHaveBeenCalled();
          vi.setSystemTime(job.dueAt);
          expect(await executePendingJob(job, work)).toBe(false);
          expect(listCampaignPendingJobs(2)[0]).toMatchObject({
            revision:4, attempts:3, dueAt:job.dueAt + 20 * 60000
          });
          await vi.advanceTimersByTimeAsync(20 * 60000);
          expect(work).toHaveBeenCalledTimes(2);
          expect(listCampaignPendingJobs(2)).toEqual([]);
          expect(records(getDb()).campaign_page_cache).toEqual(rows.campaign_page_cache);
          expect(records(getDb()).page_conflicts).toEqual(rows.page_conflicts);
        } finally {
          vi.useRealTimers();
          log.mockRestore();
        }
      } finally {
        getDb().close();
        vi.unstubAllEnvs();
        vi.resetModules();
      }
    }
    expect(files(source.CAMPAIGNREPO_ROOT)).toEqual(tree);
    expect(records(db)).toEqual(rows);
    expect(db.pragma("user_version",{simple:true})).toBe(version);
  } finally {
    db.close();
    fs.rmSync(tmp, {recursive:true,force:true});
  }
}, 30000);
