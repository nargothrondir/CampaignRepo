import { getCampaign } from "@/lib/db";
import { aliasMapFromPages, resolveTarget } from "@/lib/links";
import { refreshPageCache } from "@/lib/page-cache";
import { loadPlayerPages } from "@/lib/player-pages";
import { getStorageAdapter } from "@/lib/storage";
import type { Campaign, CampaignFamilyTree, CampaignGraphEdge, CampaignGraphNode, CampaignTimelineItem, WikiPage } from "@/lib/types";

import { pagePortrait, portraitUrl } from "@/lib/portrait";

function lookupKey(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase();
}

async function loadFamilyTrees(campaignId: number, storage: ReturnType<typeof getStorageAdapter>, pages: WikiPage[]) {
  if (!storage) return [];
  const bySlug = new Map(pages.map((page) => [page.slug, page]));
  const byName = new Map<string, WikiPage>();
  for (const page of pages) {
    byName.set(lookupKey(page.frontmatter.name), page);
    for (const alias of page.frontmatter.aliases || []) byName.set(lookupKey(alias), page);
  }
  const files = await storage.listDirectoryTextFiles("wiki/family-trees", ".json").catch(() => []);
  const trees: CampaignFamilyTree[] = [];
  for (const file of files) {
    if (!file.text) continue;
    try {
      const raw = JSON.parse(file.text) as CampaignFamilyTree;
      const id = raw.id || file.name.replace(/\.json$/i, "");
      const nodes = Array.isArray(raw.nodes) ? raw.nodes : [];
      const edges = Array.isArray(raw.edges) ? raw.edges : [];
      trees.push({
        id,
        name: raw.name || id,
        source: raw.source || file.path,
        nodes: nodes.map((node) => {
          const page = (node.pageSlug ? bySlug.get(node.pageSlug) : undefined) || byName.get(lookupKey(node.name));
          return {
            id: String(node.id),
            name: String(node.name || node.id),
            pageSlug: page?.slug || node.pageSlug,
            image: portraitUrl(campaignId, node.image) || (page ? pagePortrait(campaignId, page) : undefined),
            category: page?.frontmatter.category || node.category || "character"
          };
        }),
        edges: edges
          .filter((edge) => edge?.source && edge?.target)
          .map((edge) => ({
            source: String(edge.source),
            target: String(edge.target),
            type: String(edge.type || "related-to"),
            label: edge.label
          }))
      });
    } catch {
      // Ignore malformed tree data rather than breaking the whole graph.
    }
  }
  return trees;
}

export function publishedNodes(campaignId: number, pages: WikiPage[]): CampaignGraphNode[] {
  return pages.map(page => ({
      slug: page.slug, name: page.frontmatter.name, category: page.frontmatter.category,
      summary: page.frontmatter.summary, tags: page.frontmatter.tags,
      image: pagePortrait(campaignId, page), visibility: "players", approvalStatus: "approved",
      keyLinks: [], outgoingLinks: [], backlinks: []
    }));
}

export async function campaignGraph(campaign: Campaign, userId: number, playerView = false) {
  if (playerView || campaign.role === "player") {
    const pages = await loadPlayerPages(campaign, userId);
    if (getCampaign(userId, campaign.id)?.role !== campaign.role) throw new Error("Access changed");
    const nodes = publishedNodes(campaign.id, pages);
    return { nodes, edges: [], familyTrees: [], timeline: [] };
  }
  const storage = getStorageAdapter(campaign);
  if (!storage) throw new Error("Storage unavailable");
  const manager = campaign.role === "gm" || campaign.role === "owner";
  // A lean index omits relationships, full markup and hidden flags.
  if (!manager) throw new Error("Access changed");
  const pages = (await refreshPageCache(storage, campaign)).pages;
  const visibleSlugs = new Set(pages.map((page) => page.slug));
  const aliases = aliasMapFromPages(pages);
  const backlinks = new Map<string, string[]>();
  const edges: CampaignGraphEdge[] = [];

  for (const page of pages) {
    for (const link of page.outgoingLinks) {
      const target = resolveTarget(aliases, link.target);
      const missing = !visibleSlugs.has(target);
      if (!missing) backlinks.set(target, [...(backlinks.get(target) || []), page.slug]);
      edges.push({ source: page.slug, target, label: link.label, missing });
    }
    for (const keyLink of page.frontmatter.keyLinks) {
      const target = resolveTarget(aliases, keyLink);
      const missing = !visibleSlugs.has(target);
      edges.push({ source: page.slug, target, label: "key link", missing });
    }
    for (const rel of page.frontmatter.relationships || []) {
      const target = resolveTarget(aliases, rel.target);
      const missing = !visibleSlugs.has(target);
      edges.push({ source: page.slug, target, label: rel.label || rel.type, missing, relType: rel.type, relEditable: true });
    }
    if (page.frontmatter.parent) {
      const target = resolveTarget(aliases, page.frontmatter.parent);
      const missing = !visibleSlugs.has(target);
      edges.push({ source: target, target: page.slug, label: "parent", missing, relType: "parent-of" });
    }
  }

  const nodes: CampaignGraphNode[] = pages.map((page) => ({
    slug: page.slug,
    name: page.frontmatter.name,
    category: page.frontmatter.category,
    summary: page.frontmatter.summary,
    image: pagePortrait(campaign.id, page),
    tags: page.frontmatter.tags,
    visibility: page.frontmatter.visibility,
    approvalStatus: page.frontmatter.approvalStatus,
    keyLinks: page.frontmatter.keyLinks,
    outgoingLinks: page.outgoingLinks.map((link) => resolveTarget(aliases, link.target)),
    backlinks: backlinks.get(page.slug) || []
  }));

  const timeline: CampaignTimelineItem[] = pages
    .filter((page) => page.frontmatter.category === "event")
    .map((page) => ({
      slug: page.slug,
      name: page.frontmatter.name,
      summary: page.frontmatter.summary,
      eventDate: page.frontmatter.eventDate || page.frontmatter.timelineDate,
      era: page.frontmatter.era,
      track: page.frontmatter.track,
      tags: page.frontmatter.tags,
      visibility: page.frontmatter.visibility,
      approvalStatus: page.frontmatter.approvalStatus
    }))
    .sort((a, b) => (a.eventDate || "9999").localeCompare(b.eventDate || "9999") || a.name.localeCompare(b.name));

  // Trees have no publication state. A detached node can disclose a hidden person.
  const familyTrees = manager ? await loadFamilyTrees(campaign.id, storage, pages) : [];
  if (getCampaign(userId, campaign.id)?.role !== campaign.role) throw new Error("Access changed");

  return { nodes, edges, timeline, familyTrees };
}
