import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { getDb } from "@/lib/db";

const slug = z.string().min(1).max(255).regex(/^[^/\\\0]+$/);
const integer = z.number().int().positive();
const fields = {
  source: slug, target: slug.optional(),
  kind: z.enum(["note", "theory", "clue"]),
  text: z.string().trim().max(2000).default(""),
  tags: z.array(z.string().trim().min(1).max(32)).max(8),
  audience: z.enum(["all", "author", "selected"]),
  recipients: z.array(integer).max(100)
};
const create = z.strictObject(fields);
const remove = z.strictObject({id: z.uuid(), revision: integer});
const update = create.extend(remove.shape);
export const commands = { POST: create, PUT: update, DELETE: remove };

export type Command = z.infer<typeof create | typeof update | typeof remove>;
type Entry = z.infer<typeof update> & { authorId: number; author: string; updatedAt: string; updatedBy: string };
type Row = { action: "create" | "update" | "delete"; actor: string; actorId: number; snapshot: string };
type Member = { id: number; name: string; role: "owner" | "gm" | "player" };
type View = { campaignId: number; viewer: Member; members: Member[]; manager: boolean; publicId: Map<string, string>; sourceId: Map<string, string> };

export function boardView(campaignId: number, viewerId: number, publicId: Map<string, string>): View | undefined {
  const members = getDb().prepare(`
    SELECT u.id, u.name, m.role FROM campaign_memberships m JOIN users u ON u.id=m.userId
    WHERE m.campaignId=? AND u.disabled=0 AND m.role IN ('owner','gm','player')
    ORDER BY u.name, u.id
  `).all(campaignId) as Member[];
  const viewer = members.find(member => member.id === viewerId);
  if (!viewer) return;
  for (const member of members) {
    // The operator bootstrap may use an email address as the display name.
    member.name = member.name.includes("@") ? "#" + member.id : member.name.slice(0, 100);
  }
  const sourceId = new Map(Array.from(publicId, ([source, visible]) => [visible, source]));
  if (sourceId.size !== publicId.size) throw new Error("Ambiguous reference");
  return { campaignId, viewer, members, publicId, sourceId, manager: viewer.role === "gm" || viewer.role === "owner" };
}

// Never expose storage slugs. Both present and historical links follow the
// current audience projection after the GM changes a public identity.
function project(view: View, row: Row): Entry | undefined {
  const entry = JSON.parse(row.snapshot) as Entry;
  const source = view.publicId.get(entry.source);
  const target = entry.target && view.publicId.get(entry.target);
  if (!source || (entry.target && !target)) return;
  entry.updatedBy = row.actor;
  entry.source = source;
  entry.target = target;
  if (view.manager || entry.authorId === view.viewer.id) return entry;
  if (row.action === "delete") return;
  if (entry.audience === "all" || (entry.audience === "selected" && entry.recipients.includes(view.viewer.id))) {
    return { ...entry, recipients: [] };
  }
}

export function readBoard(view: View) {
  const db = getDb();
  const entries: Entry[] = [];
  const readable = new Set<string>();
  const current = db.prepare(`
    SELECT action, actor, actorId, snapshot FROM investigation_events
    WHERE seq IN (SELECT MAX(seq) FROM investigation_events WHERE campaignId=? GROUP BY entryId)
    ORDER BY seq DESC
  `);
  for (const row of current.iterate(view.campaignId) as Iterable<Row>) {
    const entry = project(view, row);
    if (!entry) continue;
    readable.add(entry.id);
    if (row.action !== "delete") entries.push(entry);
  }
  // Check both the live audience and each historical snapshot. Do not expose
  // sequential event IDs, counts or gaps for restricted changes.
  const history = [];
  const events = db.prepare(`
    SELECT action, actor, actorId, snapshot FROM investigation_events
    WHERE campaignId=? AND entryId IN (SELECT value FROM json_each(?)) ORDER BY seq DESC
  `);
  for (const row of events.iterate(view.campaignId, JSON.stringify([...readable])) as Iterable<Row>) {
    const entry = project(view, row);
    if (!entry) continue;
    history.push({id: entry.revision, entryId: entry.id, actor: row.actor, actorId: row.actorId, action: row.action, at: entry.updatedAt, entry});
    if (history.length === 100) break;
  }
  const members = view.members.filter(m => m.role === "player").map(({id, name}) => ({id, name}));
  return {viewerId: view.viewer.id, manager: view.manager, members, entries, history};
}

// Called inside BEGIN IMMEDIATE. Compare revisions before inserting the only
// durable record of this edit, so concurrent writers cannot lose an update.
export function changeBoard(view: View, command: Command): 200 | 400 | 404 | 409 {
  const db = getDb();
  const { viewer, campaignId } = view;
  let previous: Entry | undefined;
  if ("id" in command) {
    const row = db.prepare(`
      SELECT action, actor, actorId, snapshot FROM investigation_events
      WHERE campaignId=? AND entryId=? ORDER BY seq DESC LIMIT 1
    `).get(campaignId, command.id) as Row | undefined;
    if (!row || row.action === "delete") return 404;
    previous = project(view, row);
    if (!previous || (!view.manager && previous.authorId !== viewer.id)) return 404;
    if (previous.revision !== command.revision) return 409;
  }
  const authorId = previous?.authorId ?? viewer.id;
  const content = "source" in command ? command : previous;
  if (!content) return 404;
  if ("source" in command) {
    const {source, target, text, tags, recipients, audience} = command;
    if (target === source || !(text || tags.length || target)) return 400;
    if (new Set(tags).size !== tags.length || new Set(recipients).size !== recipients.length) return 400;
    if ((audience === "selected") !== (recipients.length > 0)) return 400;
    if (recipients.some(id => id === authorId || !view.members.some(m => m.id === id && m.role === "player"))) return 400;
  }
  const source = view.sourceId.get(content.source);
  const target = content.target && view.sourceId.get(content.target);
  if (!source || (content.target && !target)) return 400;
  const action = !previous ? "create" : "source" in command ? "update" : "delete";
  const entry: Entry = {
    ...content, source, target, id: previous?.id ?? randomUUID(), authorId, author: previous?.author ?? viewer.name,
    revision: randomBytes(6).readUIntBE(0, 6) + 1, updatedAt: new Date().toISOString(), updatedBy: viewer.name
  };
  db.prepare(`
    INSERT INTO investigation_events(campaignId,originalCampaignId,entryId,revision,actorId,actor,action,snapshot)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(campaignId, campaignId, entry.id, entry.revision, viewer.id, viewer.name, action, JSON.stringify(entry));
  return 200;
}
