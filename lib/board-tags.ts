// Keep the author's spelling for display. Compare tags consistently across
// imports, suggestions, filters and edits without folding meaningful accents.
export function cleanTag(value: string) {
  return value.normalize("NFC").trim().replace(/^(?:#\s*)+/, "").replace(/\s+/g, " ");
}

export function tagKey(value: string) {
  return cleanTag(value).toLowerCase().normalize("NFC");
}

// Keep invalid lengths and counts visible so the caller can flag them before saving.
export function parseTags(value: string) {
  const tags = new Map<string, string>();
  for (const part of value.split(",")) {
    const tag = cleanTag(part);
    const key = tagKey(tag);
    if (tag && !tags.has(key)) tags.set(key, tag);
  }
  return [...tags.values()];
}
