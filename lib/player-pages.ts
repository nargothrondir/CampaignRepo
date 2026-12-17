import { getCampaign, getDb, getMemberGroups } from "@/lib/db";
import { parsePage, parseWikiLinks, stripGmBlocks } from "@/lib/markdown";
import { playerMediaPaths } from "@/lib/media-access";
import { getStorageAdapter, type StorageAdapter } from "@/lib/storage";
import { aliasMapFromPages } from "@/lib/links";
import type { Quest } from "@/lib/quests";
import type { Campaign, WikiPage, WikiPageFrontmatter } from "@/lib/types";

/** Resolve references against the reader's approved pages only. Treat hidden and unknown alike. */
function approvedPath(path: string, allowed: Set<string>) {
  try {
    const key = decodeURIComponent(path.trim().replace(/^\/?wiki\/media\//i, ""));
    return allowed.has("wiki/media/" + key);
  } catch {
    return false;
  }
}

function readerText(text: string, targets: Map<string, string>, groups?: Set<string>, media = new Set<string>()) {
  return stripGmBlocks(text, groups)
    .replace(/!?\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g,
      (markup, name: string) => targets.has(name.trim().toLowerCase()) ? markup : "")
    .replace(/:::gallery\s*([\s\S]*?)(?::::|$)/gi, (_, body: string) => {
      const lines = body.split("\n").filter(line => approvedPath(line.split("|")[0], media));
      return lines.length ? ":::gallery\n" + lines.join("\n") + "\n:::" : "";
    })
    .replace(/!?\[[^\]\n]*\]\(([^)\n]*)\)/g, (markup, target: string) => {
      if (approvedPath(target, media)) return markup;
      if (!markup.startsWith("!") && /^https?:\/\//i.test(target)) return markup;
      return "";
    })
    .replace(/\/?(?:wiki\/media|campaign-media\/\d+)\/[^\s"'<>\)]+/gi,
      path => approvedPath(path, media) ? path : "");
}

function metadata(value: unknown) {
  return typeof value === "string" ? readerText(value, new Map()) : "";
}

/** Build an allowlist, never a shallow copy of source frontmatter or a cache record. */
export function projectPlayerPages(pages: WikiPage[], groups?: Set<string>, media = new Set<string>()): WikiPage[] {
  const visible = pages.filter(({ frontmatter: fm }) =>
    fm.visibility === "players" && fm.approvalStatus === "approved");
  const targets = aliasMapFromPages(visible);
  const resolve = (name: unknown) => typeof name === "string" ? targets.get(name.trim().toLowerCase()) : undefined;
  return visible.map(({ slug, frontmatter: fm, content: body }) => {
    const content = readerText(body, targets, groups, media);
    const frontmatter: WikiPageFrontmatter = {
      name: metadata(fm.name), category: metadata(fm.category) as WikiPageFrontmatter["category"], type: metadata(fm.category),
      visibility: "players", approvalStatus: "approved", knownToPlayers: true,
      summary: readerText(fm.summary, targets, groups, media),
      cover: fm.cover && approvedPath(fm.cover, media) ? fm.cover : undefined,
      coverDisplay: fm.coverDisplay,
      aliases: fm.aliases.map(metadata).filter(Boolean),
      tags: fm.tags.map(metadata).filter(Boolean),
      keyLinks: fm.keyLinks.flatMap(link => resolve(link) || []),
      parent: resolve(fm.parent),
      relationships: Array.isArray(fm.relationships) ? fm.relationships.flatMap(rel => {
        const target = resolve(rel?.target);
        if (!target || rel.hidden || !metadata(rel.type)) return [];
        return [{ target, type: metadata(rel.type), label: metadata(rel.label) || undefined }];
      }) : [],
      eventDate: metadata(fm.eventDate) || undefined, timelineDate: metadata(fm.timelineDate) || undefined,
      era: metadata(fm.era) || undefined, track: metadata(fm.track) || undefined
    };
    return { slug, frontmatter, content, raw: "", outgoingLinks: parseWikiLinks(content), backlinks: [] };
  });
}

/**
 * The navigation manifest, search snapshot and warm cache can outlive a visibility change.
 * Read authoritative content and fail closed on a partial read. Pending and conflicted
 * revisions need manager review before they can be disclosed.
 */
export async function loadPlayerPages(campaign: Campaign, userId: number, includeGroupText = true): Promise<WikiPage[]> {
  const active = getCampaign(userId, campaign.id);
  if (!active) return [];
  const storage = getStorageAdapter(active);
  if (!storage) throw new Error("Campaign storage unavailable");
  const media = await playerMediaPaths(storage);
  const pages = await readPublicationSource(storage, campaign.id);
  if (!getCampaign(userId, campaign.id)) return [];
  return projectPlayerPages(pages, includeGroupText ? new Set(getMemberGroups(campaign.id, userId)) : undefined, media);
}

export async function readPublicationSource(storage: StorageAdapter, campaignId: number) {
  const entries = await storage.listDirectoryTextFiles("wiki/pages");
  const restricted = new Set((getDb().prepare(`
    SELECT slug FROM campaign_page_cache WHERE campaignId = ? AND dirty = 1
    UNION SELECT slug FROM page_conflicts WHERE campaignId = ?
  `).all(campaignId, campaignId) as { slug: string }[]).map(row => row.slug));
  const pages: WikiPage[] = [];
  for (const entry of entries) {
    const slug = entry.name.replace(/\.md$/, "");
    if (restricted.has(slug)) continue;
    let text = entry.text;
    if (text == null) {
      // GitHub directory responses can omit bodies. Resolve one revision at a
      // time and reject mixed snapshots rather than serving a stale document.
      if (storage.isLocal || !entry.sha || entry.path !== "wiki/pages/" + entry.name || /[/\\]/.test(entry.name)) {
        throw new Error("Incomplete page read");
      }
      const file = await storage.getTextFile(entry.path);
      if (file.sha !== entry.sha) throw new Error("Inconsistent page revision");
      text = file.text;
    }
    pages.push(parsePage(slug, text, undefined, true));
  }
  return pages;
}

export function projectPlayerQuests(all: Quest[], pages: WikiPage[]): Quest[] {
  const visible = new Set(pages.map(page => page.slug));
  const aliases = aliasMapFromPages(pages);
  const clean = (text: string) => readerText(text, aliases);
  return all.filter(q => q.frontmatter.visibility === "players").map(({ slug, description, frontmatter: fm }) => ({
    slug, description: clean(description),
    frontmatter: {
      ...fm, title: clean(fm.title), reward: clean(fm.reward || ""), arc: clean(fm.arc || ""),
      objectives: fm.objectives.map(o => ({ ...o, text: clean(o.text) })),
      clocks: fm.clocks.map(c => ({ ...c, name: clean(c.name) })),
      participants: fm.participants.filter(key => visible.has(key)),
      locations: fm.locations.filter(key => visible.has(key))
    }
  }));
}
