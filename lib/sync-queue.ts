import { isReadOnly } from "@/lib/maintenance";
import type { Campaign, WikiPage } from "@/lib/types";
import type { StorageAdapter } from "@/lib/storage";
import { getDb } from "@/lib/db";
import { getStorageAdapter, isNotFoundError } from "@/lib/storage";
import { parsePage } from "@/lib/markdown";
import { scheduleSearchIndexRebuild } from "@/lib/search";
import { refreshPageCacheInBackground } from "@/lib/page-cache";
import { executePendingJob, persistPendingJob } from "@/lib/pending-jobs";

export type PageConflict = {
  id: number;
  editRevision: number;
  campaignId: number;
  slug: string;
  baseSha: string | null;
  localRaw: string;
  remoteText: string;
  remoteSha: string;
  createdAt: string;
};

export type SyncResult = {
  ok: boolean;
  committed: number;
  conflicts: string[];
  error?: string;
};

/**
 * Record an unsynced local edit. The row is the working copy: reads serve it,
 * refresh and repair preserve it, and the sync queue flushes it to Git.
 * `baseSha` is the file sha the edit was made against, used for conflict
 * detection at flush time.
 */
export function markPageDirty(campaignId: number, page: WikiPage, baseSha?: string, expectedRevision: number | null = null) {
  const db = getDb();
  return db.transaction(() => {
    const current = db.prepare("SELECT editRevision FROM campaign_page_cache WHERE campaignId=? AND slug=? AND dirty=1")
      .get(campaignId, page.slug) as {editRevision:number} | undefined;
    // Two failed saves based on the same remote SHA must never replace
    // each other's only working copy. Replacing a pending edit requires
    // the exact pending revision, including when the base SHA is unchanged.
    if ((current?.editRevision ?? null) !== expectedRevision) return false;
    db.prepare(`
      INSERT INTO campaign_page_cache (campaignId, slug, sha, pageJson, updatedAt, dirty, lastSyncedSha, lastSyncError, editRevision)
      VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, 1, ?, NULL, 1)
      ON CONFLICT(campaignId, slug) DO UPDATE SET
        sha = excluded.sha, pageJson = excluded.pageJson, updatedAt = CURRENT_TIMESTAMP,
        dirty = 1, editRevision = editRevision + 1, lastSyncedSha = excluded.lastSyncedSha, lastSyncError = NULL
    `).run(campaignId, page.slug, baseSha || page.sha || "", JSON.stringify(page), baseSha || page.sha || null);
    return true;
  }).immediate();
}

type Pending = { page: WikiPage; baseSha: string | null; editRevision: number };

export function listDirtyPages(campaignId: number): Pending[] {
  const rows = getDb()
    .prepare("SELECT slug, pageJson, lastSyncedSha, editRevision FROM campaign_page_cache WHERE campaignId = ? AND dirty = 1 ORDER BY slug")
    .all(campaignId) as Array<{ slug: string; pageJson: string; lastSyncedSha: string | null; editRevision: number }>;
  return rows.map(row => {
    const page = JSON.parse(row.pageJson) as WikiPage;
    if (!page || page.slug !== row.slug || typeof page.raw !== "string") {
      throw new Error("Pending edit failed validation.");
    }
    return {page, baseSha: row.lastSyncedSha, editRevision: row.editRevision};
  });
}

export function listDirtySlugs(campaignId: number): string[] {
  return (getDb().prepare("SELECT slug FROM campaign_page_cache WHERE campaignId = ? AND dirty = 1 ORDER BY slug").all(campaignId) as Array<{ slug: string }>).map((row) => row.slug);
}

export function countDirtyPages(campaignId: number): number {
  const row = getDb().prepare("SELECT COUNT(*) AS n FROM campaign_page_cache WHERE campaignId = ? AND dirty = 1").get(campaignId) as { n: number };
  return row.n;
}

export function listPageConflicts(campaignId: number): PageConflict[] {
  return getDb().prepare("SELECT * FROM page_conflicts WHERE campaignId = ? ORDER BY slug").all(campaignId) as PageConflict[];
}

function current(campaignId: number, slug: string, editRevision: number) {
  return Boolean(getDb().prepare(`SELECT 1 FROM campaign_page_cache
    WHERE campaignId=? AND slug=? AND dirty=1 AND editRevision=?`).get(campaignId, slug, editRevision));
}

type Remote = { sha: string; text: string };
async function remotePage(storage: StorageAdapter, slug: string): Promise<Remote | null> {
  try {
    return await storage.getTextFile(`wiki/pages/${slug}.md`);
  } catch (error) {
    if (!isNotFoundError(error)) throw error;
    return null;
  }
}

function recordConflict(campaignId: number, { page, baseSha, editRevision }: Pending, remote: Remote | null) {
  // Empty remoteSha denotes deletion. The sha of an empty file is nonempty.
  getDb().prepare(`
    INSERT INTO page_conflicts (campaignId,slug,baseSha,localRaw,remoteText,remoteSha,editRevision)
    VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(campaignId,slug) DO UPDATE SET
      baseSha=excluded.baseSha, localRaw=excluded.localRaw, remoteText=excluded.remoteText,
      remoteSha=excluded.remoteSha, editRevision=excluded.editRevision, createdAt=CURRENT_TIMESTAMP
  `).run(campaignId, page.slug, baseSha, page.raw, remote?.text ?? "", remote?.sha ?? "", editRevision);
}

// An old network response must never acknowledge a newer working copy.
function acknowledge(id: number, slug: string, revision: number, remote: Remote | null) {
  const db = getDb();
  return db.transaction(() => {
    if (!current(id, slug, revision)) return false;
    if (remote) {
      const page = parsePage(slug, remote.text, remote.sha);
      db.prepare(`UPDATE campaign_page_cache SET sha=?, pageJson=?, updatedAt=CURRENT_TIMESTAMP,
        dirty=0, lastSyncedSha=?, lastSyncError=NULL WHERE campaignId=? AND slug=?`)
        .run(remote.sha, JSON.stringify(page), remote.sha, id, slug);
    } else {
      db.prepare("DELETE FROM campaign_page_cache WHERE campaignId=? AND slug=?").run(id, slug);
    }
    db.prepare("DELETE FROM page_conflicts WHERE campaignId=? AND slug=?").run(id, slug);
    return true;
  }).immediate();
}

export async function flushCampaignSync(storage: StorageAdapter, campaign: Campaign): Promise<SyncResult> {
  if (isReadOnly()) throw new Error("Read-only maintenance");
  let dirty: Pending[] = [];
  const batch: Pending[] = [];
  const conflicts: string[] = [];
  let committed = 0;
  try {
    dirty = listDirtyPages(campaign.id);
    for (const item of dirty) {
      const {page, baseSha, editRevision} = item;
      const remote = await remotePage(storage, page.slug);
      if (!current(campaign.id, page.slug, editRevision)) continue;
      if (remote?.text === page.raw) {
        // The prior attempt may have committed successfully before disconnect.
        acknowledge(campaign.id, page.slug, editRevision, remote);
        committed++;
      } else if ((remote?.sha ?? null) !== baseSha) {
        recordConflict(campaign.id, item, remote);
        conflicts.push(page.slug);
      } else batch.push(item);
    }
    const ready = batch.filter(item => current(campaign.id, item.page.slug, item.editRevision));
    if (ready.length) {
      await storage.commitFiles(
        ready.map(({ page, baseSha }) => ({ path: `wiki/pages/${page.slug}.md`, content: page.raw, expectedSha: baseSha })),
        `CampaignRepo: sync ${ready.length} page(s)`
      );
      for (const { page, editRevision } of ready) {
        // Verify the actual stored bytes and retain the resulting revision.
        const saved = await remotePage(storage, page.slug);
        if (!saved || saved.text !== page.raw) throw new Error("Could not verify write");
        acknowledge(campaign.id, page.slug, editRevision, saved);
        committed++;
      }
    }
    return { ok: conflicts.length === 0, committed, conflicts };
  } catch {
    const error = "Could not verify synchronization. Pending edits retained.";
    const stmt = getDb().prepare(`UPDATE campaign_page_cache SET lastSyncError=?
      WHERE campaignId=? AND slug=? AND dirty=1 AND editRevision=?`);
    for (const item of dirty) stmt.run(error, campaign.id, item.page.slug, item.editRevision);
    return { ok: false, committed, conflicts, error };
  } finally {
    if (committed) {
      scheduleSearchIndexRebuild(campaign);
      refreshPageCacheInBackground(storage, campaign);
    }
  }
}

export type ConflictResolution = "local" | "remote";

export async function resolvePageConflict(storage: StorageAdapter, campaign: Campaign, slug: string, resolution: ConflictResolution): Promise<{ ok: boolean; error?: string }> {
  if (isReadOnly()) throw new Error("Read-only maintenance");
  const find = getDb().prepare("SELECT * FROM page_conflicts WHERE campaignId=? AND slug=?");
  const conflict = find.get(campaign.id, slug) as PageConflict | undefined;
  if (!conflict) return { ok: false, error: "No such conflict." };
  const stale = { ok: false, error: "Conflict changed. Synchronize again before deciding." };
  try {
    let remote = await remotePage(storage, slug);
    const latest = find.get(campaign.id, slug) as PageConflict | undefined;
    if ((remote?.sha ?? "") !== conflict.remoteSha || latest?.remoteSha !== conflict.remoteSha ||
        !current(campaign.id, slug, conflict.editRevision)) return stale;
    if (resolution === "local") {
      const saved = await storage.putFile(`wiki/pages/${slug}.md`, conflict.localRaw,
        `CampaignRepo: resolve conflict on ${slug} (keep local)`, remote?.sha);
      remote = { text: conflict.localRaw, sha: saved.sha };
    }
    if (!acknowledge(campaign.id, slug, conflict.editRevision, remote)) return stale;
    scheduleSearchIndexRebuild(campaign);
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not resolve conflict. Pending edits retained." };
  }
}

const scheduledSyncs = new Map<number, ReturnType<typeof setTimeout>>();

/** Debounced background flush — the retry path for locally-saved edits. */
export function scheduleCampaignSync(campaign: Campaign, delayMs = 60_000) {
  if (isReadOnly()) return;
  const existing = scheduledSyncs.get(campaign.id);
  if (existing) clearTimeout(existing);
  persistPendingJob(campaign.id, "sync", Date.now() + delayMs);
  const timer = setTimeout(() => {
    scheduledSyncs.delete(campaign.id);
    void executePendingJob({ campaignId: campaign.id, kind: "sync", dueAt: Date.now() }, async () => {
      const storage = getStorageAdapter(campaign);
      if (!storage) throw new Error("Campaign storage is unavailable.");
      const result = await flushCampaignSync(storage, campaign);
      if (result.error) throw new Error(result.error);
    });
  }, delayMs);
  scheduledSyncs.set(campaign.id, timer);
}
