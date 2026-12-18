import type { WikiPage } from "./types";

// Only resolve images on the current campaign's authenticated media route.
// The server must still authorize the exact revision when serving the bytes.
export function portraitPath(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 1024) return;
  let path: string;
  try { path = decodeURIComponent(value.trim().replace(/^\/?wiki\/media\//i, "")); }
  catch { return; }
  if (/[\\%?#:\x00-\x1f]/.test(path) || path.split("/").some(p => !p || p === "." || p === "..")) return;
  if (!/\.(?:png|gif|jpe?g|webp|avif)$/i.test(path) || /(?:^|\/)REPLACE\./i.test(path)) return;
  return path;
}

export function portraitUrl(campaignId: number, value: unknown) {
  if (!Number.isSafeInteger(campaignId) || campaignId < 1) return;
  const prefix = `/campaign-media/${campaignId}/`;
  const path = portraitPath(typeof value === "string" && value.startsWith(prefix) ? value.slice(prefix.length) : value);
  return path ? prefix + path.split("/").map(encodeURIComponent).join("/") : undefined;
}

export function pagePortrait(campaignId: number, page: WikiPage) {
  const fm = page.frontmatter as WikiPage["frontmatter"] & { portrait?: unknown; image?: unknown; logo?: unknown };
  if (fm.coverDisplay === "none") return;
  const explicit = fm.cover || fm.portrait || fm.image || fm.logo;
  if (explicit) return portraitUrl(campaignId, explicit);
  const first = page.content?.match(/!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/);
  return first ? portraitUrl(campaignId, first[1]) : undefined;
}
