import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { canManageCampaign, getCampaign } from "@/lib/db";
import { getStorageAdapter, isNotFoundError, type StorageChange, type StorageAdapter } from "@/lib/storage";
import { cleanFileName, cleanFolder, mediaNameFromPath, mediaPathFor } from "@/lib/media-path";
import type { Campaign, CampaignMedia } from "@/lib/types";
import { scheduleSearchIndexRebuild } from "@/lib/search";
import { validUpload } from "@/lib/media-access";
import { optimizeImageUpload } from "@/lib/media-optimize";

export const dynamic = "force-dynamic";

type MediaMetadata = { playerVisible?: boolean; publishedSha?: string; alt?: string; caption?: string; tags?: string[] };

const metadataPath = "wiki/media/media.json";

const uploadSchema = z.object({
  fileName: z.string().min(1),
  mimeType: z.string().optional(),
  base64: z.string().min(1),
  alt: z.string().optional(),
  caption: z.string().optional(),
  tags: z.array(z.string()).default([])
});

const deleteSchema = z.object({ sha: z.string().min(1), path: z.string().min(1) });

const renameSchema = z.object({
  playerVisible: z.boolean().optional(),
  sha: z.string().optional(),
  path: z.string().min(1),
  fileName: z.string().min(1).optional(),
  folder: z.string().optional(),
  alt: z.string().optional(),
  caption: z.string().optional(),
  tags: z.array(z.string()).optional()
});

const bulkSchema = z.object({
  action: z.enum(["bulk"]),
  paths: z.array(z.string().min(1)).min(1).max(50),
  revisions: z.record(z.string(), z.string()),
  folder: z.string().optional(),
  caption: z.string().optional(),
  tags: z.array(z.string()).optional(),
  appendTags: z.boolean().optional().default(false)
});

function mediaType(name: string, mimeType?: string): CampaignMedia["mediaType"] {
  const lower = name.toLowerCase();
  if (mimeType?.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg)$/.test(lower)) return "image";
  if (mimeType === "application/pdf" || lower.endsWith(".pdf")) return "pdf";
  if (mimeType?.startsWith("audio/") || /\.(mp3|wav|ogg|m4a|flac)$/.test(lower)) return "audio";
  return "other";
}

function encodeMediaPath(name: string) {
  return name.split("/").map(encodeURIComponent).join("/");
}

function markdownFor(name: string, type: CampaignMedia["mediaType"], alt?: string) {
  const path = `/wiki/media/${encodeMediaPath(name)}`;
  if (type === "image") return `![${alt || name}](${path})`;
  return `[${alt || name}](${path})`;
}

async function readMetadata(storage: StorageAdapter) {
  try {
    const file = await storage.getTextFile(metadataPath);
    const parsed = JSON.parse(file.text || "{}") as Record<string, MediaMetadata>;
    return { sha: file.sha, metadata: parsed && typeof parsed === "object" ? parsed : {} };
  } catch (error) {
    if (isNotFoundError(error)) return { sha: undefined, metadata: {} as Record<string, MediaMetadata> };
    throw error;
  }
}

async function writeMetadata(storage: StorageAdapter, metadata: Record<string, MediaMetadata>, sha?: string, changes: StorageChange[] = []) {
  await storage.commitFiles([...changes, { path: metadataPath, content: JSON.stringify(metadata, null, 2) + "\n", expectedSha: sha ?? null }], "CampaignRepo: update media and metadata");
}

async function listMediaEntries(storage: StorageAdapter, dir = "wiki/media"): Promise<Array<{ name: string; path: string; sha: string; type: string; size?: number; downloadUrl?: string }>> {
  const entries = await storage.listDirectory(dir);
  const nested = await Promise.all(entries.map(async (entry) => {
    if (entry.type === "dir") return listMediaEntries(storage, entry.path);
    return [entry];
  }));
  return nested.flat();
}

function isEditableMediaPath(path: string) {
  return path.startsWith("wiki/media/") && !path.includes("..") && !path.endsWith("/.gitkeep") && path !== metadataPath;
}

function proxyMediaUrl(campaignId: number, path: string) {
  const mediaPath = path.replace(/^\/?wiki\/media\//, "");
  return `/campaign-media/${campaignId}/${mediaPath.split("/").map(encodeURIComponent).join("/")}`;
}

function toMedia(campaignId: number, entry: { name: string; path: string; sha: string; size?: number; downloadUrl?: string }, metadata: MediaMetadata = {}): CampaignMedia {
  const type = mediaType(entry.name);
  // Link markdown must carry the folder too — a file in wiki/media/maps/ links
  // as /wiki/media/maps/<file>, not /wiki/media/<file>.
  const relative = mediaNameFromPath(entry.path);
  return {
    name: entry.name,
    path: entry.path,
    sha: entry.sha,
    size: entry.size,
    downloadUrl: proxyMediaUrl(campaignId, entry.path),
    mediaType: type,
    alt: metadata.alt,
    caption: metadata.caption,
    playerVisible: metadata.playerVisible === true && metadata.publishedSha === entry.sha,
    tags: metadata.tags || [],
    markdown: markdownFor(relative, type, metadata.alt)
  };
}

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const campaign = getCampaign(user.id, Number(id));
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!canManageCampaign(user.id, campaign.id)) return NextResponse.json({error:"Forbidden"}, {status:403});
  const storage = getStorageAdapter(campaign);
  if (!storage) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const [entries, metadataFile] = await Promise.all([listMediaEntries(storage), readMetadata(storage)]);
  const media = entries
    .filter((entry) => entry.type === "file" && entry.name !== ".gitkeep" && entry.path !== metadataPath)
    .map((entry) => toMedia(campaign.id, entry, metadataFile.metadata[entry.path]));
  return NextResponse.json({ media });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const campaign = getCampaign(user.id, Number(id));
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!canManageCampaign(user.id, campaign.id)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const storage = getStorageAdapter(campaign, user.githubToken);
  if (!storage) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = uploadSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !await validUpload(parsed.data.fileName, parsed.data.base64)) {
    return NextResponse.json({error:"Invalid or unsupported media (8 MiB maximum)."}, {status:400});
  }
  const input = parsed.data;
  // Shrink at the door: raster uploads become capped WebP before the repo
  // ever sees them (media strategy rung 1).
  const optimized = await optimizeImageUpload(input.base64, cleanFileName(input.fileName));
  const name = cleanFileName(optimized.fileName);
  const type = mediaType(name, optimized.converted ? "image/webp" : input.mimeType);
  const path = mediaPathFor(name);

  const metadataFile = await readMetadata(storage);
  const metadata = { ...metadataFile.metadata, [path]: { alt: input.alt || name, caption: input.caption || "", tags: input.tags } };
  await writeMetadata(storage, metadata, metadataFile.sha, [{ path, content: optimized.base64, encoding: "base64", expectedSha: null }]);
  const uploaded = await storage.getContent(path);
  scheduleSearchIndexRebuild(campaign);
  return NextResponse.json({ media: { name, path, sha: uploaded.sha, downloadUrl: proxyMediaUrl(campaign.id, path), alt: input.alt || name, caption: input.caption || "", tags: input.tags, mediaType: type, markdown: markdownFor(name, type, input.alt) } });
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const campaign = getCampaign(user.id, Number(id));
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!canManageCampaign(user.id, campaign.id)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const storage = getStorageAdapter(campaign, user.githubToken);
  if (!storage) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const raw = await req.json();
  if (raw && typeof raw === "object" && (raw as { action?: unknown }).action === "bulk") {
    const input = bulkSchema.parse(raw);
    const metadataFile = await readMetadata(storage);
    const nextMetadata = { ...metadataFile.metadata };
    const updated: CampaignMedia[] = [];
    const changes: StorageChange[] = [];

    for (const path of input.paths) {
      if (!isEditableMediaPath(path)) return NextResponse.json({ error: "Only campaign media files can be updated." }, { status: 400 });
      const current = await storage.getContent(path);
      if (current.type !== "file") return NextResponse.json({ error: "Only files can be updated." }, { status: 400 });
      if (current.sha !== input.revisions[path]) return NextResponse.json({error:"Reload media."}, {status:409});
      const currentName = mediaNameFromPath(path).split("/").pop() || mediaNameFromPath(path);
      const nextPath = input.folder !== undefined ? mediaPathFor(currentName, input.folder) : path;
      const currentMeta = nextMetadata[path] || { alt: currentName, caption: "", tags: [] };
      const nextTags = input.tags
        ? (input.appendTags ? Array.from(new Set([...(currentMeta.tags || []), ...input.tags])) : input.tags)
        : (currentMeta.tags || []);
      const nextMeta = {
        ...currentMeta,
        alt: currentMeta.alt || currentName,
        caption: input.caption ?? currentMeta.caption ?? "",
        tags: nextTags
      };
      if (nextPath !== path) {
        try {
          await storage.getContent(nextPath);
          return NextResponse.json({ error: `A media file already exists at ${nextPath}.` }, { status: 409 });
        } catch (error) {
          if (!isNotFoundError(error)) throw error;
        }
        changes.push({path:nextPath, content:current.content, encoding:"base64", expectedSha:null}, {path, delete:true, expectedSha:current.sha});
        delete nextMetadata[path];
      }
      nextMetadata[nextPath] = nextMeta;
      const fresh = current;
      updated.push(toMedia(campaign.id, { name: mediaNameFromPath(nextPath), path: nextPath, sha: fresh.sha }, nextMeta));
    }

    await writeMetadata(storage, nextMetadata, metadataFile.sha, changes);
    scheduleSearchIndexRebuild(campaign);
    return NextResponse.json({ media: updated });
  }

  const input = renameSchema.parse(raw);
  if (!isEditableMediaPath(input.path)) return NextResponse.json({ error: "Only campaign media files can be updated." }, { status: 400 });
  const current = await storage.getContent(input.path);
  if (current.type !== "file") return NextResponse.json({ error: "Only files can be updated." }, { status: 400 });

  if (current.sha !== input.sha) return NextResponse.json({error:"Reload media."}, {status:409});
  if (!input.fileName) {
    const name = mediaNameFromPath(input.path);
    const metadataFile = await readMetadata(storage);
    const currentMeta = metadataFile.metadata[input.path] || {};
    const grant = input.playerVisible === undefined ? {} : {playerVisible: input.playerVisible, publishedSha: input.playerVisible ? current.sha : undefined};
    const nextMetadata = { ...metadataFile.metadata, [input.path]: { ...currentMeta, ...grant, alt: input.alt ?? currentMeta.alt ?? name, caption: input.caption ?? currentMeta.caption ?? "", tags: input.tags ?? currentMeta.tags ?? [] } };
    await writeMetadata(storage, nextMetadata, metadataFile.sha);
    scheduleSearchIndexRebuild(campaign);
    return NextResponse.json({ media: toMedia(campaign.id, { name, path: input.path, sha: current.sha }, nextMetadata[input.path]) });
  }

  const name = cleanFileName(input.fileName);
  if (name.split(".").pop() !== input.path.split(".").pop()?.toLowerCase()) return NextResponse.json({error:"Keep the original extension."}, {status:400});
  if (!name) return NextResponse.json({ error: "Choose a valid file name." }, { status: 400 });
  const nextPath = mediaPathFor(name, input.folder);
  if (nextPath === input.path) {
    const fresh = await storage.getContent(input.path);
    const metadataFile = await readMetadata(storage);
    return NextResponse.json({ media: toMedia(campaign.id, { name, path: nextPath, sha: fresh.sha }, metadataFile.metadata[nextPath]) });
  }
  try {
    await storage.getContent(nextPath);
    return NextResponse.json({ error: "A media file with that name already exists." }, { status: 409 });
  } catch (error) {
    if (!isNotFoundError(error)) throw error;
  }
  const move: StorageChange[] = [
    {path:nextPath, content:current.content, encoding:"base64", expectedSha:null},
    {path:input.path, delete:true, expectedSha:current.sha}
  ];
  const metadataFile = await readMetadata(storage);
  const nextMetadata = { ...metadataFile.metadata };
  nextMetadata[nextPath] = nextMetadata[input.path] || { alt: name, tags: [] };
  delete nextMetadata[input.path];
  await writeMetadata(storage, nextMetadata, metadataFile.sha, move);
  scheduleSearchIndexRebuild(campaign);
  const renamed = await storage.getContent(nextPath);
  return NextResponse.json({ media: toMedia(campaign.id, { name, path: nextPath, sha: renamed.sha }, nextMetadata[nextPath]) });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const campaign = getCampaign(user.id, Number(id));
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!canManageCampaign(user.id, campaign.id)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const storage = getStorageAdapter(campaign, user.githubToken);
  if (!storage) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const input = deleteSchema.parse(await req.json());
  if (!isEditableMediaPath(input.path)) return NextResponse.json({ error: "Only campaign media files can be deleted." }, { status: 400 });
  const file = await storage.getContent(input.path);
  if (file.type !== "file") return NextResponse.json({ error: "Only files can be deleted." }, { status: 400 });
  if (input.sha !== file.sha) return NextResponse.json({error:"Reload media."}, {status:409});
  const metadataFile = await readMetadata(storage);
  const metadata = { ...metadataFile.metadata };
  delete metadata[input.path];
  await writeMetadata(storage, metadata, metadataFile.sha, [{ path:input.path, delete:true, expectedSha:file.sha }]);
  scheduleSearchIndexRebuild(campaign);
  return NextResponse.json({ ok: true });
}
