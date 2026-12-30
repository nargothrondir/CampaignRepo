/**
 * Slugify a value, returning `fallback` (empty by default) when the input has
 * no usable characters.
 *
 * This used to hard-code an "untitled" fallback, which silently defeated every
 * `slugify(x) || myFallback` guard in the codebase — "untitled" is truthy, so
 * the caller's fallback never ran. That turned distinct untitled records into
 * one colliding slug and filed media uploads under a literal "untitled" folder.
 * Callers now state their own fallback, so the intent is visible at the call
 * site and unusable input can be detected with a plain falsy check.
 */
export function slugify(value: string, fallback = "") {
  const normalized = value.normalize("NFC")
    .trim()
    .replace(/['"]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  const chars = Array.from(normalized).slice(0, 90);
  while (new TextEncoder().encode(chars.join("")).length > 210) chars.pop();
  return chars.join("").replace(/-+$/, "") || fallback;
}

export function titleFromSlug(slug: string) {
  return slug.replace(/-/g, " ");
}
