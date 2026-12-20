import { isReadOnly } from "@/lib/maintenance";
import fs from "node:fs";
import { getDb } from "@/lib/db";
import { campaignDirectory, campaignRoot, checkedPath } from "@/lib/local-path";
import { recoverLocal } from "@/lib/local-write";
import { sweepPendingJobs } from "@/lib/jobs";

const worker = globalThis as typeof globalThis & { recoverySweep?: NodeJS.Timeout };

export async function startRecovery() {
  if (worker.recoverySweep) return;
  campaignRoot();
  const db = getDb();
  const locals = db.prepare("SELECT id, repo, localPath FROM campaigns WHERE storageBackend='local'").all() as
    { id: number; repo: string; localPath: string }[];
  const seen = new Set<string>();
  for (const row of locals) {
    const base = campaignDirectory(row.repo);
    if (seen.has(base) || row.localPath !== base) throw new Error("Local campaign requires operator-assisted relocation.");
    seen.add(base);
    if (!fs.lstatSync(checkedPath(base, "wiki"), {throwIfNoEntry:false})?.isDirectory()) {
      throw new Error("Missing campaign wiki. Restore the volume before restarting.");
    }
    if (!isReadOnly()) await recoverLocal(base, row.id);
  }
  if (isReadOnly()) {
    if (db.prepare("SELECT 1 FROM page_conflicts LIMIT 1").get() ||
        db.prepare("SELECT 1 FROM write_operations WHERE state <> 'applied' LIMIT 1").get() ||
        db.prepare("SELECT 1 FROM campaigns WHERE storageBackend IS NOT 'local' LIMIT 1").get() ||
        db.prepare("SELECT 1 FROM campaign_page_cache WHERE dirty = 1 LIMIT 1").get()) {
      throw new Error("Maintenance requires drained local campaigns.");
    }
    return;
  }
  // An old installation may have crashed after persisting an edit but before
  // scheduling its retry. Preserve existing backoff and conflict decisions.
  db.prepare(`INSERT OR IGNORE INTO pending_jobs(campaignId,kind,dueAt,revision)
    SELECT DISTINCT c.campaignId,'sync',?,1 FROM campaign_page_cache c
    LEFT JOIN page_conflicts p ON p.campaignId=c.campaignId AND p.slug=c.slug
    WHERE c.dirty=1 AND p.id IS NULL`).run(Date.now());
  sweepPendingJobs();
  worker.recoverySweep = setInterval(sweepPendingJobs, 60_000);
  worker.recoverySweep.unref();
}
