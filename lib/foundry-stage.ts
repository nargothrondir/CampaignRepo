import { createHash } from "node:crypto";
import { z } from "zod";
import { serializePage } from "@/lib/markdown";
import { defaultFrontmatter } from "@/lib/templates";
import { isNotFoundError, StorageError, type StorageAdapter, type StorageChange } from "@/lib/storage";

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const name = z.string().trim().min(1).max(180).regex(/^[^\r\n<>\[\]{}\u0000]+$/);
const actor = z.object({ _id: id, name, type: z.string().max(80).optional() });
const journal = z.object({
  _id: id, name,
  pages: z.array(z.object({
    _id: id, name, type: z.literal("text"), text: z.object({ content: z.string().max(50_000) })
  })).min(1).max(50)
});

export const foundryInput = z.object({
  version: z.literal(1),
  worldId: id,
  kind: z.enum(["Actor", "Character", "Journal"]),
  documents: z.array(z.unknown()).min(1).max(50),
  action: z.enum(["preview", "apply"]),
  review: z.string().regex(/^[a-f0-9]{64}$/).optional()
}).strict();

type Input = z.infer<typeof foundryInput>;
type Item = { sourceId: string; name: string; category: string; content: string };
const digest = (text: string) => createHash("sha256").update(text).digest("hex");

// Accept a small, explicit text subset. Reject the entire batch on secret
// sections, rich markup, unresolved Foundry references or wiki directives.
function excerpt(input: string) {
  const text = input.replace(/<\/?(?:p|br|div|em|strong|b|i)\s*\/?>/gi,
    tag => /^<(?:br|\/p|\/div)/i.test(tag) ? "\n" : "").trim();
  if (/[<>\u0000]|&(?:#|lt;|gt;)|\[\[|:::|@\w+\[|!\[|\]\(|https?:/i.test(text)) {
    throw new StorageError("Choose plain journal text without secrets or references.", 400);
  }
  return text;
}

function normalize(input: Input): Item[] {
  const items: Item[] = [];
  for (const record of input.documents) {
    if (input.kind === "Journal") {
      const entry = journal.parse(record);
      for (const page of entry.pages) {
        items.push({
          sourceId: input.worldId + ":JournalEntry." + entry._id + ".JournalEntryPage." + page._id,
          category: "lore", name: entry.name + " — " + page.name, content: excerpt(page.text.content)
        });
      }
    } else {
      // Character exports and bulk Actors reference the same world document.
      // System mechanics, biographies, flags and ownership are not imported.
      const doc = actor.parse(record);
      const pc = input.kind === "Character" || doc.type === "character" || doc.type === "pc";
      items.push({ sourceId: input.worldId + ":Actor." + doc._id, name: doc.name, category: pc ? "character" : "npc", content: "" });
    }
    if (items.length > 50) throw new StorageError("Too many documents.", 413);
  }
  if (new Set(items.map(item => item.sourceId)).size !== items.length) {
    throw new StorageError("Duplicate source identity.", 409);
  }
  return items;
}

async function optional(storage: StorageAdapter, path: string) {
  try { return await storage.getTextFile(path); }
  catch (error) {
    if (isNotFoundError(error)) return null;
    throw error;
  }
}

const mapping = z.object({
  version: z.literal(1), sourceId: z.string(), sourceHash: z.string(), targetHash: z.string(), slug: z.string()
}).strict();

// This local-only importer journals the identity map and page together. Only
// previously generated, unedited drafts may be replaced after explicit review.
export async function stageFoundry(storage: StorageAdapter, campaignId: number, input: Input) {
  if (!storage.isLocal) throw new StorageError("Local storage required.", 409);
  const changes: StorageChange[] = [];
  const items = [];
  for (const item of normalize(input)) {
    const key = digest(item.sourceId);
    const slug = "foundry-" + key.slice(0, 32);
    const pagePath = "wiki/pages/" + slug + ".md";
    const sourcePath = "wiki/imports/foundry/" + key + ".json";
    const [page, record] = await Promise.all([optional(storage, pagePath), optional(storage, sourcePath)]);
    const prior = record && mapping.parse(JSON.parse(record.text));
    const sourceHash = digest(JSON.stringify(item));
    let status: "conflict" | "create" | "update" | "unchanged" = "conflict";
    if (!page && !record) status = "create";
    if (page && prior?.sourceId === item.sourceId && prior.slug === slug) {
      if (sourceHash === prior.sourceHash) status = "unchanged";
      else if (digest(page.text) === prior.targetHash) status = "update";
    }
    items.push({ ...item, slug, status, revision: page?.sha ?? null });
    if (status !== "create" && status !== "update") continue;
    const text = serializePage({
      ...defaultFrontmatter(item.name, item.category, "gm"),
      sourceImport: sourcePath, approvalStatus: "unapproved", lastEditedBy: "Foundry JSON"
    }, item.content);
    const next = { version: 1, sourceId: item.sourceId, sourceHash, slug, targetHash: digest(text) };
    changes.push(
      { path: pagePath, content: text, expectedSha: page?.sha ?? null },
      { path: sourcePath, content: JSON.stringify(next) + "\n", expectedSha: record?.sha ?? null }
    );
  }
  const review = digest(JSON.stringify({ version: 1, campaignId, items, changes }));
  return { review, items, changes };
}
