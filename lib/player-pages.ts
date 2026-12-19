import { getCampaign, getDb, getMemberGroups } from "@/lib/db";
import { parsePage, parseWikiLinks, stripGmBlocks } from "@/lib/markdown";
import { hiddenPortraitPath, portraitPath } from "@/lib/portrait";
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

// The canonical key never enters a response, even via object spread, MCP or JSON.
const origins = new WeakMap<WikiPage, { slug: string; key: string }>();
export function playerBoardKey(page: WikiPage) {
  return origins.get(page)?.key ?? "slug:" + page.slug;
}
export function playerSourceSlug(page: WikiPage) {
  return origins.get(page)?.slug ?? page.slug;
}

export const publicIdentity = /^person-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const restricted = (fm: WikiPageFrontmatter) => Boolean(fm.playerName?.trim());

function hiddenPortraits(pages: WikiPage[]) {
  const blocked = new Set<string>();
  for (const page of pages) {
    const path = hiddenPortraitPath(page);
    if (path) blocked.add(path);
  }
  return blocked;
}

/** Mask the source before resolving links, building search documents or sorting results. */
export function projectPlayerPages(pages: WikiPage[], groups?: Set<string>, grants = new Set<string>(), blocked = hiddenPortraits(pages)): WikiPage[] {
  const media = new Set(grants);
  for (const path of blocked) media.delete(path);
  const visible = pages.filter(({ frontmatter: fm }) =>
    fm.visibility === "players" && fm.approvalStatus === "approved" &&
    (fm.playerName === undefined || typeof fm.playerName === "string") &&
    (!restricted(fm) || publicIdentity.test(fm.playerId ?? "")));
  const ids = new Set<string>();
  const replacements = new Map<string, string>();
  const projected = visible.map(page => {
    const fm = page.frontmatter;
    const slug = publicIdentity.test(fm.playerId ?? "") ? fm.playerId! : page.slug;
    if (ids.has(slug.toLowerCase())) throw new Error("Ambiguous published identity");
    ids.add(slug.toLowerCase());
    const masked = restricted(fm);
    const name = masked ? metadata(fm.playerName).trim() : metadata(fm.name);
    if (masked || slug !== page.slug) {
      for (const key of masked ? [slug, name, page.slug, fm.name, ...fm.aliases] : [page.slug]) {
        replacements.set(key.trim().toLowerCase(), slug);
      }
    }
    return { page, slug, name, masked };
  });
  const targets = new Map<string, string>();
  const labels = new Map<string, string>();
  for (const { page, slug, name, masked } of projected) {
    labels.set(slug, name);
    for (const key of [slug, name, ...(masked ? [] : page.frontmatter.aliases)]) {
      if (key) targets.set(key.trim().toLowerCase(), slug);
    }
  }
  for (const [key, value] of replacements) targets.set(key, value);
  // Replace the whole wiki reference, including a possibly identifying custom label.
  const clean = (text: string) => readerText(text, targets, groups, media)
    .replace(/!?\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, (markup, key: string) => {
      const id = replacements.get(key.trim().toLowerCase());
      return id ? `[[${id}|${labels.get(id)?.replace(/[\[\]|\r\n]/g, "") || id}]]` : markup;
    });
  const resolve = (name: unknown) => typeof name === "string" ? targets.get(name.trim().toLowerCase()) : undefined;
  return projected.map(({ page, slug, name, masked }) => {
    const fm = page.frontmatter;
    const content = masked ? "" : clean(page.content);
    const hidden = fm.hidePortraitFromPlayers !== undefined && fm.hidePortraitFromPlayers !== false;
    const cover = !hidden && fm.cover && approvedPath(fm.cover, media) ? fm.cover : undefined;
    const frontmatter: WikiPageFrontmatter = {
      name, category: metadata(fm.category) as WikiPageFrontmatter["category"], type: metadata(fm.category),
      visibility: "players", approvalStatus: "approved", knownToPlayers: true,
      summary: masked ? metadata(fm.playerDescription) : clean(fm.summary),
      cover: masked ? (portraitPath(cover) ? `~portrait/${slug}.jpg` : undefined) : cover,
      // Do not promote a different article image to portrait after stripping this one.
      coverDisplay: hidden ? "none" : fm.coverDisplay,
      aliases: masked ? [] : fm.aliases.map(metadata).filter(Boolean),
      tags: masked ? [] : fm.tags.map(metadata).filter(Boolean),
      keyLinks: masked ? [] : fm.keyLinks.flatMap(link => resolve(link) || []),
      parent: masked ? undefined : resolve(fm.parent),
      relationships: !masked && Array.isArray(fm.relationships) ? fm.relationships.flatMap(rel => {
        const target = resolve(rel?.target);
        if (!target || rel.hidden || !metadata(rel.type) || replacements.has(rel.target.trim().toLowerCase())) return [];
        return [{ target, type: metadata(rel.type), label: metadata(rel.label) || undefined }];
      }) : [],
      ...!masked && {
        eventDate: metadata(fm.eventDate) || undefined, timelineDate: metadata(fm.timelineDate) || undefined,
        era: metadata(fm.era) || undefined, track: metadata(fm.track) || undefined
      }
    };
    const result = { slug, frontmatter, content, raw: "", outgoingLinks: parseWikiLinks(content), backlinks: [] };
    const key = fm.entityId ? "entity:" + fm.entityId : "slug:" + page.slug;
    origins.set(result, { slug: page.slug, key });
    return result;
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
  const {pages, blocked} = await readPublicationSnapshot(storage, campaign.id);
  if (!getCampaign(userId, campaign.id)) return [];
  const projected = projectPlayerPages(pages, includeGroupText ? new Set(getMemberGroups(campaign.id, userId)) : undefined, media, blocked);
  for (const page of projected) {
    // The players build their own investigation. Manager-authored graph data is
    // separate from narrative links the GM explicitly published in the prose.
    page.frontmatter.relationships = [];
    page.frontmatter.keyLinks = [];
    delete page.frontmatter.parent;
  }
  return projected;
}

export async function readPublicationSource(storage: StorageAdapter, campaignId: number) {
  return (await readPublicationSnapshot(storage, campaignId)).pages;
}

// A page can veto a separately published file even when the page itself is GM-only.
// During synchronization respect both the saved and pending restrictions.
export async function readPublicationSnapshot(storage: StorageAdapter, campaignId: number) {
  const entries = await storage.listDirectoryTextFiles("wiki/pages");
  const pending = getDb().prepare(`
    SELECT slug, json_extract(pageJson, '$.raw') AS raw FROM campaign_page_cache WHERE campaignId = ? AND dirty = 1
    UNION ALL SELECT slug, localRaw FROM page_conflicts WHERE campaignId = ?
    UNION ALL SELECT slug, remoteText FROM page_conflicts WHERE campaignId = ?
  `).all(campaignId, campaignId, campaignId) as { slug: string; raw: string }[];
  const restricted = new Set(pending.map(row => row.slug));
  const blocked = hiddenPortraits(pending.map(({slug, raw}) => parsePage(slug, raw)));
  const pages: WikiPage[] = [];
  for (const entry of entries) {
    const slug = entry.name.replace(/\.md$/, "");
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
    const page = parsePage(slug, text, undefined, true);
    const path = hiddenPortraitPath(page);
    if (path) blocked.add(path);
    if (!restricted.has(slug)) pages.push(page);
  }
  // A GM may paste a virtual player portrait as a cover. Its restriction
  // must follow the backing file through either media route.
  for (const {frontmatter: fm} of pages) {
    if (!fm.playerId || !blocked.has(`wiki/media/~portrait/${fm.playerId}.jpg`)) continue;
    const cover = portraitPath(fm.cover);
    if (cover) blocked.add("wiki/media/" + cover);
  }
  return { pages, blocked };
}

export function projectPlayerQuests(all: Quest[], pages: WikiPage[]): Quest[] {
  const visible = new Set(pages.map(page => page.slug));
  const aliases = aliasMapFromPages(pages);
  const clean = (text: string) => readerText(text, aliases).replace(/!?\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, (markup, key: string) => {
    const target = aliases.get(key.trim().toLowerCase());
    return target && publicIdentity.test(target) ? `[[${target}|${pages.find(p => p.slug === target)?.frontmatter.name}]]` : markup;
  });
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
