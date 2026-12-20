import { isReadOnly } from "@/lib/maintenance";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { canManageCampaign, getCampaign } from "@/lib/db";
import { getStorageAdapter, isConflictError, isNotFoundError } from "@/lib/storage";
import { parsePage, serializePage } from "@/lib/markdown";
import { loadPlayerPages } from "@/lib/player-pages";
import { defaultFrontmatter, starterBody } from "@/lib/templates";
import { slugify } from "@/lib/slug";
import { scheduleSearchIndexRebuild } from "@/lib/search";
import { sweepPendingJobs } from "@/lib/jobs";
import { loadMutedTags } from "@/lib/muted-tags";
import { listDirtySlugs, listPageConflicts } from "@/lib/sync-queue";
import {
  isRemoteCheckFresh,
  readManifestPageSnapshot,
  readPageCache,
  readRemoteCheckState,
  readSearchIndexPageSnapshot,
  refreshPageCache,
  refreshPageCacheInBackground,
  stampRemoteCheck,
  upsertPageInCache,
  stampRemoteManifestPages,
  type PageCacheSnapshot
} from "@/lib/page-cache";
import {
  manifestPageFromWikiPage,
  readRepositoryManifestText,
  repositoryManifestPath,
  serializeRepositoryManifest,
  upsertManifestPage
} from "@/lib/repository-manifest";

export const dynamic = "force-dynamic";

/**
 * Local-first page lists: serve the SQLite cache with zero remote calls while
 * the last remote check is fresh (5 minutes). Once stale, one cheap HEAD
 * lookup decides everything — unchanged HEAD re-arms the window; a changed
 * HEAD serves the remote index and refreshes the cache in the background, so
 * edits made outside CampaignRepo appear within the window. Remote outages
 * degrade to the local copy instead of failing the list.
 */
async function remoteSnapshot(storage: import("@/lib/storage").StorageAdapter, campaignId: number): Promise<PageCacheSnapshot | null> {
  const snapshot = (await readManifestPageSnapshot(storage)) || (await readSearchIndexPageSnapshot(storage));
  // Remember how many pages the remote index lists, so a later read can notice
  // the local cache has fallen far below it (a poisoned/thin cache).
  if (snapshot) stampRemoteManifestPages(campaignId, snapshot.pages.length);
  return snapshot;
}

async function listSnapshotLocalFirst(storage: import("@/lib/storage").StorageAdapter, campaign: NonNullable<ReturnType<typeof getCampaign>>): Promise<PageCacheSnapshot> {
  const local = readPageCache(campaign.id);
  if (storage.isLocal) {
    // Local folders have no remote latency to hide; keep the index-first path.
    return (await remoteSnapshot(storage, campaign.id)) || local;
  }
  // Trust the local cache only if it isn't dramatically thinner than the last
  // remote index we saw. A cache swept to near-empty by a bad refresh must not
  // be served just because its 5-minute window is still fresh.
  const known = readRemoteCheckState(campaign.id);
  const knownPages = known.remoteManifestPages ?? 0;
  const cacheLooksThin = knownPages >= 10 && local.pages.length * 2 < knownPages;
  if (local.pages.length && !cacheLooksThin && isRemoteCheckFresh(campaign.id)) return local;
  if (local.pages.length && !cacheLooksThin) {
    try {
      const head = (await storage.listRecentCommits(1))[0]?.sha || "";
      stampRemoteCheck(campaign.id, head);
      if (head && head === known.remoteHeadSha) return local;
      refreshPageCacheInBackground(storage, campaign);
      return (await remoteSnapshot(storage, campaign.id)) || local;
    } catch {
      return local;
    }
  }
  // No cache, or a suspiciously thin one: rebuild from the remote index and
  // warm the cache so the local-first window can take over next time.
  const snapshot = await remoteSnapshot(storage, campaign.id);
  if (snapshot) {
    refreshPageCacheInBackground(storage, campaign);
    return snapshot;
  }
  return local;
}

const schema = z.object({
  name: z.string().trim().min(1).max(180),
  category: z.string().min(1).max(40).regex(/^[a-z0-9_/-]+$/),
  visibility: z.enum(["gm", "players"]).default("gm"),
  templatePath: z.string().optional(),
  content: z.string().max(100_000).optional()
});

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  // Recover any rebuild/sync work a restart-dropped timer still owes (throttled).
  sweepPendingJobs();
  const { id } = await params;
  const campaign = getCampaign(user.id, Number(id));
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const storage = getStorageAdapter(campaign);
  if (!storage) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const url = new URL(req.url);
  // Check audience before any cache access, including failure paths.
  if (!canManageCampaign(user.id, campaign.id) || url.searchParams.get("mode") === "player") {
    try {
      const pages = await loadPlayerPages(campaign, user.id);
      return NextResponse.json({ pages, mutedTags: [], cache: { cached: false, source: "storage" } },
        { headers: { "Cache-Control": "private, no-store" } });
    } catch {
      return NextResponse.json({ error: "Pages unavailable." }, { status: 503 });
    }
  }
  const includeBodies = url.searchParams.get("body") === "1" || url.searchParams.get("full") === "1";
  const cached = isReadOnly() || includeBodies ? readPageCache(campaign.id) : await listSnapshotLocalFirst(storage, campaign);
  const waitForRefresh = isReadOnly() || cached.pages.length === 0 || url.searchParams.get("refresh") === "wait";
  let snapshot;
  try {
    snapshot = waitForRefresh ? await refreshPageCache(storage, campaign) : cached;
  } catch {
    if (!canManageCampaign(user.id, campaign.id)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    return NextResponse.json(
      { pages: cached.pages, error: "Could not refresh campaign pages." },
      { status: cached.pages.length ? 200 : 503 }
    );
  }
  if (includeBodies && !waitForRefresh) refreshPageCacheInBackground(storage, campaign);
  const pages = snapshot.pages;
  const sync = { dirty: listDirtySlugs(campaign.id), conflicts: listPageConflicts(campaign.id).map((conflict) => conflict.slug) };
  // Muted tags are advisory: every page is still returned, so the graph, bulk
  // tools, and repair keep seeing the full set. Only nav and search hide them.
  const mutedTags = await loadMutedTags(campaign, user.githubToken).catch(() => [] as string[]);
  if (!canManageCampaign(user.id, campaign.id)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return NextResponse.json({
    pages,
    mutedTags,
    sync,
    cache: {
      cached: !waitForRefresh,
      source: snapshot.source,
      refreshedAt: snapshot.refreshedAt,
      refreshError: snapshot.refreshError
    }
  });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const campaign = getCampaign(user.id, Number(id));
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!canManageCampaign(user.id, campaign.id)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const storage = getStorageAdapter(campaign, user.githubToken);
  if (!storage) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const input = schema.parse(await req.json());
    const slug = slugify(input.name);
    if (!slug) return NextResponse.json({ error: "Choose a name containing a letter or digit." }, { status: 400 });
    const pagePath = `wiki/pages/${slug}.md`;
    try {
      await storage.getTextFile(pagePath);
      return NextResponse.json(
        { error: `An entry named "${input.name}" already exists. Open the existing entry or choose a different name.`, slug },
        { status: 409 }
      );
    } catch (error) {
      if (!isNotFoundError(error)) throw error;
    }
    let frontmatter = defaultFrontmatter(input.name, input.category, input.visibility);
    let content = input.content?.trim() ? input.content : starterBody(input.name, input.category, campaign.gameType as any);
    if (input.templatePath?.startsWith("wiki/templates/") && input.templatePath.endsWith(".md")) {
      const template = await storage.getTextFile(input.templatePath);
      const parsedTemplate = parsePage(slug, template.text, template.sha);
      frontmatter = {
        ...parsedTemplate.frontmatter,
        name: input.name,
        category: input.category,
        type: input.category,
        visibility: input.visibility,
        approvalStatus: "approved",
        knownToPlayers: input.visibility === "players",
        sourceImport: undefined,
        lastEditedBy: user.name
      };
      content = parsedTemplate.content.replace(/^# .*/m, `# ${input.name}`);
    }
    // A deleted card and a new card with the same title have different evidence.
    frontmatter.entityId = randomUUID();
    delete frontmatter.playerId;
    delete frontmatter.playerName;
    delete frontmatter.playerDescription;
    const pageText = serializePage(frontmatter, content);
    const parsedPage = parsePage(slug, pageText);
    let manifest = null;
    let manifestSha: string | null = null;
    try {
      const existingManifest = await storage.getTextFile(repositoryManifestPath);
      manifest = readRepositoryManifestText(existingManifest.text);
      manifestSha = existingManifest.sha;
    } catch (error) {
      if (!isNotFoundError(error)) throw error;
    }
    const nextManifest = upsertManifestPage(manifest, manifestPageFromWikiPage(slug, pagePath, parsedPage));
    await storage.commitFiles(
      [
        { path: pagePath, content: pageText, expectedSha: null },
        { path: repositoryManifestPath, content: serializeRepositoryManifest(nextManifest), expectedSha: manifestSha }
      ],
      `CampaignRepo: create ${input.name}`
    );
    scheduleSearchIndexRebuild(campaign);
    // A batch commit identifies the tree, not the page revision. A missing
    // readback must never turn a successful create into a failed request.
    try {
      const current = await storage.getTextFile(pagePath);
      if (current.sha) upsertPageInCache(campaign.id, parsePage(slug, current.text, current.sha));
    } catch { /* A subsequent detail request reads the file directly. */ }
    return NextResponse.json({ slug });
  } catch (error) {
    if (isConflictError(error)) {
      return NextResponse.json(
        { error: "An entry with that name was created before this request completed. Open the existing entry or choose a different name." },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: "Could not create page." }, { status: error instanceof z.ZodError ? 400 : 503 });
  }
}
