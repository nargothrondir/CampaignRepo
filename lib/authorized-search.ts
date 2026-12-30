import Database from "better-sqlite3";
import { getCampaign, listCampaigns, searchDocs, searchTerms, type SearchHit } from "@/lib/db";
import { loadPlayerPages } from "@/lib/player-pages";

/**
 * Player matches come from current approved projections. No persisted GM index,
 * stale search document, private block or backlink participates in those matches.
 * Keep the transient FTS connection private to this request, including across awaits.
 */
export async function searchAuthorized(userId: number, query: string, campaignId?: number, mode: "gm" | "player" = "gm") {
  const campaigns = listCampaigns(userId).filter(c =>
    (campaignId === undefined || c.id === campaignId) && (mode === "player" || c.role === "player"));
  if (!campaigns.length) return searchDocs(userId, query, campaignId, mode);
  const db = new Database(":memory:");
  try {
    db.exec(`CREATE VIRTUAL TABLE visible USING fts5(id UNINDEXED, campaignId UNINDEXED,
      campaignName, slug UNINDEXED, title, category, summary, tags, aliases, body)`);
    const insert = db.prepare("INSERT INTO visible VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    for (const campaign of campaigns) {
      // Group text is shown on authorized pages, never placed in a shared search surface.
      const pages = await loadPlayerPages(campaign, userId, false);
      db.transaction(() => {
        for (const { slug, frontmatter: fm, content } of pages) {
          insert.run(`${campaign.id}:${slug}`, campaign.id, campaign.name, slug, fm.name,
            fm.category, fm.summary, fm.tags.join(" "), fm.aliases.join(" "), content);
        }
      })();
    }
    for (const campaign of campaigns) {
      if (getCampaign(userId, campaign.id)?.role !== campaign.role) throw new Error("Access changed");
    }
    const terms = searchTerms(query);
    const rows = db.prepare(`SELECT id, campaignId, campaignName, slug, title, category, summary, tags,
      aliases, 'players' AS visibility, 'approved' AS approvalStatus
      FROM visible${terms ? "(?)" : ""} ORDER BY title, campaignId, slug LIMIT 50`)
      .all(...(terms ? [terms] : [])) as SearchHit[];
    const hits = rows.concat(searchDocs(userId, query, campaignId, mode));
    return hits.sort((a, b) => a.title.localeCompare(b.title) || a.campaignId - b.campaignId || a.slug.localeCompare(b.slug)).slice(0, 50);
  } finally {
    db.close();
  }
}
