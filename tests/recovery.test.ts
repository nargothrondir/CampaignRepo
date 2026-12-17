import { randomUUID } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it, expect, vi } from "vitest";
import { getDb } from "@/lib/db";
import { startRecovery } from "@/lib/recovery";

it("refuses startup if a campaign directory is present but its wiki is missing", async () => {
  const root = mkdtempSync(join(tmpdir(), "recovery-"));
  const repo = randomUUID();
  const dir = join(root, repo);
  const db = getDb();
  vi.stubEnv("CAMPAIGNREPO_ROOT", root);
  try {
    mkdirSync(dir);
    const user = db.prepare("INSERT INTO users(email,name,passwordHash) VALUES (?,'operator','x')").run(repo);
    db.prepare("INSERT INTO campaigns(userId,name,owner,repo,gameType,storageBackend,localPath) VALUES (?,'A','local',?,'Custom','local',?)")
      .run(user.lastInsertRowid, repo, dir);
    await expect(startRecovery()).rejects.toThrow("Missing campaign wiki");
    expect(db.prepare("SELECT COUNT(*) AS n FROM pending_jobs").get()).toEqual({n:0});
  } finally {
    vi.unstubAllEnvs();
    rmSync(root, {recursive:true, force:true});
  }
});
