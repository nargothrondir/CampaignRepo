import { isReadOnly } from "@/lib/maintenance";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { getDb } from "@/lib/db";
import { checkedPath } from "@/lib/local-path";
import { StorageError, type StorageChange } from "@/lib/storage";

// Preserve existing content-based local revisions. Operation identifiers use SHA-256 separately.
export function contentHash(data: string | Buffer) {
  return crypto.createHash("sha1").update(data).digest("hex");
}

type Change = StorageChange & { expectedSha: string | null };
type Write = { operationId: string; requestHash: string; state: string; payload: string | null };
type Queue = { tail: Promise<void>; version: number };

// One local writer process, shared by the server bundles and startup registration.
const state = globalThis as typeof globalThis & { campaignWriteQueues?: Map<string, Queue> };
const queues = state.campaignWriteQueues ??= new Map<string, Queue>();

export function readVersion(base: string, id?: number) {
  const version = queues.get(base)?.version ?? 0;
  if (version % 2 || (id && getDb().prepare("SELECT 1 FROM write_operations WHERE campaignId=? AND state <> 'applied'").get(id))) {
    throw new StorageError("Campaign write in progress or awaiting recovery.", 503);
  }
  return version;
}

async function serialized<T>(base: string, work: () => Promise<T>) {
  if (isReadOnly()) throw new Error("Read-only maintenance");
  const queue = queues.get(base) ?? { tail: Promise.resolve(), version: 0 };
  queues.set(base, queue);
  const result = queue.tail.then(async () => {
    queue.version++;
    try {
      return await work();
    } finally {
      queue.version++;
    }
  });
  queue.tail = result.then(() => {}, () => {});
  return result;
}

async function syncDir(directory: string) {
  const handle = await fs.open(directory, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function replace(full: string, content: Buffer) {
  const dir = path.dirname(full);
  const first = await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  if (first) {
    for (let parent = path.dirname(dir); ; parent = path.dirname(parent)) {
      await syncDir(parent);
      if (parent === path.dirname(first)) break;
    }
  }
  const temp = path.join(dir, ".campaignrepo-tmp-" + crypto.randomUUID());
  const handle = await fs.open(temp, "wx", 0o600);
  try {
    try {
      await handle.writeFile(content);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(temp, full);
  } catch (error) {
    await fs.unlink(temp).catch(() => {});
    throw error;
  }
  await syncDir(dir);
}

function bytes(file: StorageChange) {
  return Buffer.from(file.content ?? "", file.encoding ?? "utf-8");
}

async function current(full: string) {
  try {
    return contentHash(await fs.readFile(full));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function conflict(): never {
  throw new StorageError("File revision changed. Reload and compare before saving.", 409);
}

function budget(name: string) {
  const value = Number(process.env[name] || 0);
  if (!Number.isSafeInteger(value) || value < 0) throw new StorageError("Invalid storage limit.", 503);
  return value;
}

async function prepare(base: string, requested: StorageChange[], observed: Map<string, string>) {
  const files: Change[] = [];
  const paths = new Set<string>();
  let total = 0;
  for (const file of requested) {
    const full = checkedPath(base, file.path);
    if (paths.has(full) || (file.delete && file.content !== undefined)) throw new StorageError("Invalid change set.", 400);
    paths.add(full);
    const sha = await current(full);
    const derived = file.path === "wiki/search/index.json" || file.path === ".campaignrepo/index.json";
    const expectedSha = file.expectedSha !== undefined ? file.expectedSha : observed.get(file.path) ?? (derived ? sha : null);
    if (sha !== expectedSha || (file.delete && !sha)) conflict();
    total += file.delete ? 0 : Buffer.byteLength(file.content ?? "", file.encoding);
    files.push({ ...file, expectedSha });
  }
  const max = budget("CAMPAIGNREPO_MAX_WRITE_BYTES");
  if (max && total > max) throw new StorageError("Change set exceeds configured limit.", 413);
  const disk = await fs.statfs(base);
  if (disk.bavail * disk.bsize < total + budget("CAMPAIGNREPO_MIN_FREE_BYTES")) {
    throw new StorageError("Not enough free storage.", 507);
  }
  return files;
}

// Recheck each precondition on recovery. A crash after a rename but before the
// database acknowledgement can already have produced exactly the desired file.
async function apply(base: string, id: number | undefined, operationId: string, files: Change[]) {
  try {
    for (const file of files) {
      const full = checkedPath(base, file.path);
      const desired = file.delete ? null : bytes(file);
      const sha = await current(full);
      if (sha === (desired === null ? null : contentHash(desired))) {
        // A power failure may have interrupted the preceding directory sync.
        await syncDir(path.dirname(full));
        continue;
      }
      if (sha !== file.expectedSha) conflict();
      if (desired === null) {
        await fs.unlink(full);
        await syncDir(path.dirname(full));
      } else {
        await replace(full, desired);
      }
    }
    if (id) {
      const db = getDb();
      db.transaction(() => {
        db.prepare("UPDATE write_operations SET state='applied', payload=NULL WHERE campaignId=? AND operationId=?").run(id, operationId);
        // Track edits independently of the request handler, which might never resume.
        const pages = files.filter(file => file.path.startsWith("wiki/pages/") && file.path.endsWith(".md"));
        if (pages.length) {
          const invalidate = db.prepare("DELETE FROM campaign_page_cache WHERE campaignId=? AND slug=? AND dirty=0");
          for (const file of pages) invalidate.run(id, path.basename(file.path, ".md"));
          db.prepare("UPDATE campaign_page_cache_state SET refreshedAt=NULL WHERE campaignId=?").run(id);
          db.prepare(`
            INSERT INTO pending_jobs(campaignId,kind,dueAt,revision) VALUES (?,'rebuild',?,1)
            ON CONFLICT(campaignId,kind) DO UPDATE SET revision=revision+1, dueAt=excluded.dueAt
          `).run(id, Date.now() + 15000);
        }
      })();
    }
  } catch (error) {
    if (id) getDb().prepare("UPDATE write_operations SET state=? WHERE campaignId=? AND operationId=?")
      .run(error instanceof StorageError && error.status === 409 ? "conflict" : "failed", id, operationId);
    throw error;
  }
}

export function commitLocal(base: string, id: number | undefined, files: StorageChange[], observed: Map<string, string>, key?: string) {
  return serialized(base, async () => {
    const operationId = key ?? crypto.randomUUID();
    if (!/^[A-Za-z0-9_.:-]{1,200}$/.test(operationId)) throw new StorageError("Invalid operation ID.", 400);
    const requestHash = crypto.createHash("sha256").update(JSON.stringify(files)).digest("hex");
    if (id) {
      const existing = getDb().prepare("SELECT * FROM write_operations WHERE campaignId=? AND operationId=?").get(id, operationId) as Write | undefined;
      if (existing) {
        if (requestHash !== existing.requestHash || existing.state !== "applied") conflict();
        // An acknowledgement can be replayed only while the result is current.
        // Otherwise the caller could repopulate the cache with obsolete content.
        for (const file of files) {
          const desired = file.delete ? null : contentHash(bytes(file));
          if (await current(checkedPath(base, file.path)) !== desired) conflict();
        }
        return;
      }
      if (getDb().prepare("SELECT 1 FROM write_operations WHERE campaignId=? AND state <> 'applied'").get(id)) {
        throw new StorageError("An earlier operation requires recovery.", 503);
      }
    }
    const changes = await prepare(base, files, observed);
    if (id && !getDb().prepare("SELECT 1 FROM campaigns WHERE id=? AND storageBackend='local' AND repo=?").get(id, path.basename(base))) {
      throw new StorageError("Campaign storage has changed.", 409);
    }
    if (id) getDb().prepare(`
      INSERT INTO write_operations(campaignId,operationId,requestHash,state,payload)
      VALUES (?,?,?,'pending',?)
    `).run(id, operationId, requestHash, JSON.stringify(changes));
    await apply(base, id, operationId, changes);
    for (const file of changes) {
      if (file.delete) observed.delete(file.path);
      else observed.set(file.path, contentHash(bytes(file)));
    }
  });
}

export function recoverLocal(base: string, id: number) {
  return serialized(base, async () => {
    const op = getDb().prepare("SELECT * FROM write_operations WHERE campaignId=? AND state <> 'applied'").get(id) as Write | undefined;
    if (!op) return;
    if (!op.payload || op.state === "conflict") throw new StorageError("Resolve pending file conflict offline.", 409);
    await apply(base, id, op.operationId, JSON.parse(op.payload) as Change[]);
  });
}
