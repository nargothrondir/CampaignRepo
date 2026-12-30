import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { ZipFile } from "yazl";
import { requireUser } from "@/lib/auth";
import { getCampaign, getCampaignRole, getDb } from "@/lib/db";
import { getStorageAdapter, isNotFoundError, type StorageAdapter } from "@/lib/storage";

export const dynamic = "force-dynamic";

function revision(id: number) {
  const db = getDb();
  if (db.prepare(`SELECT 1 FROM campaign_page_cache WHERE campaignId=? AND dirty=1
      UNION ALL SELECT 1 FROM page_conflicts WHERE campaignId=?
      UNION ALL SELECT 1 FROM write_operations WHERE campaignId=? AND state <> 'applied' LIMIT 1`).get(id,id,id)) return null;
  return (db.prepare("SELECT coalesce(max(rowid),0) AS n FROM write_operations WHERE campaignId=?").get(id) as {n:number}).n;
}

const maxBytes = 64 * 1024 * 1024;

async function inventory(storage: StorageAdapter) {
  let size = 0;
  const paths: string[] = [];
  async function walk(dir: string) {
    if (dir.split("/").length > 64) throw new Error("Directory too deep");
    for (const entry of await storage.listDirectory(dir, false)) {
      if (!entry.name || /[/\\\x00-\x1f]/.test(entry.name) || entry.name === "." || entry.name === ".." ||
          entry.path !== dir + "/" + entry.name) throw new Error("Invalid entry");
      if ([".git", "node_modules", ".ai-config.json"].includes(entry.name)) continue;
      if (entry.type === "dir") await walk(entry.path);
      else if (entry.type === "file") {
        size += entry.size ?? 0;
        if (size > maxBytes) throw new RangeError();
        paths.push(entry.path);
      }
      else throw new Error("Unsupported entry");
      if (paths.length > 10000) throw new RangeError();
    }
  }
  await walk("wiki");
  if (!paths.length) throw new Error("No wiki files");
  return paths.sort();
}

// Collect and verify the entire bounded snapshot before emitting a successful status.
let busy = false;
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const campaign = getCampaign(user.id, Number(id));
  const fail = (status: number, error: string) => Response.json({error}, {status});
  if (!campaign) return fail(404, "Not found");
  if (campaign.role !== "owner") return fail(403, "Forbidden");
  const storage = getStorageAdapter(campaign, user.githubToken);
  if (!storage) return fail(503, "Storage unavailable");
  const format = new URL(req.url).searchParams.get("format") || "zip";
  if (!["zip","json"].includes(format)) return fail(400, "Unsupported format");
  const start = revision(campaign.id);
  if (start === null) return fail(409, "Resolve pending writes before exporting.");
  if (busy) return fail(429, "Another export is in progress.");
  busy = true;
  try {
    const files = [];
    let total = 0;
    for (const path of ["README.md", ...await inventory(storage)]) {
      let raw;
      try { raw = await storage.getRawFile(path, maxBytes - total); }
      catch (error) {
        if (path === "README.md" && isNotFoundError(error)) continue;
        throw error;
      }
      const data = Buffer.from(raw.bytes);
      total += data.length;
      if (total > maxBytes) throw new RangeError();
      files.push({path, data, size:data.length, contentType:raw.contentType, sha256:createHash("sha256").update(data).digest("hex")});
    }
    if (getCampaignRole(user.id, campaign.id) !== "owner") return fail(403, "Forbidden");
    if (revision(campaign.id) !== start) return fail(409, "Campaign changed. Retry export.");
    const manifest = {
      format:"campaignrepo.backup.v2", campaignId:campaign.id, campaignName:campaign.name,
      owner:campaign.owner, repo:campaign.repo, branch:campaign.branch, gameType:campaign.gameType,
      exportedAt:new Date().toISOString(), fileCount:files.length,
      files:files.map(({data, ...meta}) => {
        if (format !== "json") return meta;
        const text = /\.(md|json|ya?ml|txt|csv|css|html|js|svg)$/i.test(meta.path) && data.toString("utf8");
        return text !== false && Buffer.from(text).equals(data)
          ? {...meta,encoding:"utf-8",content:text} : {...meta,encoding:"base64",content:data.toString("base64")};
      })
    };
    const headers = {
      "Content-Disposition": `attachment; filename="campaign-${campaign.id}-backup.${format}"`,
      "Cache-Control":"private, no-store"
    };
    if (format === "json") return Response.json(manifest, {headers});
    const archive = new ZipFile();
    const stream = archive.outputStream as Readable;
    archive.on("error", error => stream.destroy(error));
    archive.addBuffer(Buffer.from(JSON.stringify(manifest)), "campaignrepo-export-manifest.json");
    for (const file of files) archive.addBuffer(file.data, file.path, {compress:false});
    archive.end();
    return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, {
      headers: {...headers, "Content-Type":"application/zip"}
    });
  } catch (err) {
    return err instanceof RangeError ? fail(413, "Use an offline backup for large campaigns.") : fail(503, "Export incomplete. Retry later.");
  } finally {
    busy = false;
  }
}
