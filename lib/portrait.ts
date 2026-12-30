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

function portraitReference(page: WikiPage) {
  const fm = page.frontmatter as WikiPage["frontmatter"] & { portrait?: unknown; image?: unknown; logo?: unknown };
  const explicit = fm.cover || fm.portrait || fm.image || fm.logo;
  if (explicit) return explicit;
  const first = page.content?.match(/!\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/);
  return first?.[1];
}

export function pagePortrait(campaignId: number, page: WikiPage) {
  if (page.frontmatter.coverDisplay === "none") return;
  return portraitUrl(campaignId, portraitReference(page));
}

// Apply the same resolution rules even when the GM hides the image in their layout.
// A malformed restriction in an imported file must never grant access.
export function hiddenPortraitPath(page: WikiPage) {
  const hidden = page.frontmatter.hidePortraitFromPlayers;
  if (hidden === undefined || hidden === false) return;
  const value = portraitReference(page);
  const path = portraitPath(typeof value === "string" ? value.replace(/^\/campaign-media\/\d+\//, "") : value);
  return path ? "wiki/media/" + path : undefined;
}
