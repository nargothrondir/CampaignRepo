import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { cleanTag, tagKey } from "@/lib/board-tags";

const slug = z.string().min(1).max(255).regex(/^[^/\\\0]+$/);
const integer = z.number().int().positive();
const coordinate = z.number().int().min(-100000).max(100000);
const move = z.strictObject({
  action: z.literal("move"), source: slug, x: coordinate, y: coordinate, revision: z.number().int().nonnegative()
});
const fields = {
  source: slug, target: slug.optional(),
  color: z.enum(["red", "amber", "green", "blue", "violet"]).optional(),
  kind: z.enum(["note", "theory", "clue"]),
  text: z.string().trim().max(2000).default(""),
  tags: z.array(z.string().transform(cleanTag).pipe(z.string().min(1).max(32).regex(/^[^,\x00-\x1f]+$/))).max(8),
  audience: z.enum(["all", "author", "selected"]),
  recipients: z.array(integer).max(100)
};
const create = z.strictObject(fields);
const remove = z.strictObject({id: z.uuid(), revision: integer});
const update = create.extend(remove.shape);
export const commands = { POST: z.union([create, move]), PUT: update, DELETE: remove };

export type Command = z.infer<typeof move | typeof create | typeof update | typeof remove>;
type Entry = z.infer<typeof update> & { authorId: number; author: string; updatedAt: string; updatedBy: string };
type Position = { source: string; x: number; y: number; revision: number };
type Placement = Pick<Position, "x" | "y"> & { updatedAt: string };
type Row = { entryId: string; revision: number; action: "create" | "update" | "delete"; actor: string; actorId: number; snapshot: string };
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

// Position records share the append-only v2 journal and its ordering. Their
// internal keys cannot collide with note UUIDs. Keep the storage key out of
// the payload and omit "source" there so older readers safely skip these rows.
const layoutPrefix = "layout:";
function activity(view: View, row: Row) {
  const meta = { id: row.revision, actor: row.actor, actorId: row.actorId };
  if (row.entryId.startsWith(layoutPrefix)) {
    const source = view.publicId.get(row.entryId.slice(layoutPrefix.length));
    if (!source) return;
    const { x, y, updatedAt } = JSON.parse(row.snapshot) as Placement;
    return { ...meta, action: "move" as const, at: updatedAt, entry: { source, x, y } };
  }
  const entry = project(view, row);
  if (entry) return { ...meta, entryId: entry.id, action: row.action, at: entry.updatedAt, entry };
}

export function readBoard(view: View) {
  const db = getDb();
  const entries: Entry[] = [];
  const positions: Position[] = [];
  const readable = new Set<string>();
  const current = db.prepare(`
    SELECT entryId, revision, action, actor, actorId, snapshot FROM investigation_events
    WHERE seq IN (SELECT MAX(seq) FROM investigation_events WHERE campaignId=? GROUP BY entryId)
    ORDER BY seq DESC
  `);
  for (const row of current.iterate(view.campaignId) as Iterable<Row>) {
    const event = activity(view, row);
    if (!event) continue;
    readable.add(row.entryId);
    if (event.action === "move") positions.push({ ...event.entry, revision: event.id });
    else if (event.action !== "delete") entries.push(event.entry);
  }
  // Check both the live audience and each historical snapshot. Do not expose
  // sequential event IDs, counts or gaps for restricted changes.
  const history = [];
  const events = db.prepare(`
    SELECT entryId, revision, action, actor, actorId, snapshot FROM investigation_events
    WHERE campaignId=? AND entryId IN (SELECT value FROM json_each(?)) ORDER BY seq DESC
  `);
  for (const row of events.iterate(view.campaignId, JSON.stringify([...readable])) as Iterable<Row>) {
    const event = activity(view, row);
    if (!event) continue;
    history.push(event);
    if (history.length === 100) break;
  }
  const members = view.members.filter(m => m.role === "player").map(({id, name}) => ({id, name}));
  return {viewerId: view.viewer.id, manager: view.manager, members, entries, positions, history};
}

function append(view: View, id: string, action: Row["action"], revision: number, snapshot: Entry | Placement) {
  const { campaignId, viewer } = view;
  getDb().prepare(`
    INSERT INTO investigation_events(campaignId,originalCampaignId,entryId,revision,actorId,actor,action,snapshot)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(campaignId, campaignId, id, revision, viewer.id, viewer.name, action, JSON.stringify(snapshot));
}

// Called inside BEGIN IMMEDIATE. Compare revisions before inserting the only
// durable record of this edit, so concurrent writers cannot lose an update.
export function changeBoard(view: View, command: Command): 200 | 400 | 404 | 409 {
  const db = getDb();
  const { viewer, campaignId } = view;
  const revision = randomBytes(6).readUIntBE(0, 6) + 1;
  const updatedAt = new Date().toISOString();
  if ("action" in command) {
    const source = view.sourceId.get(command.source);
    if (!source) return 400;
    const id = layoutPrefix + source;
    const last = db.prepare(`
      SELECT revision FROM investigation_events WHERE campaignId=? AND entryId=? ORDER BY seq DESC LIMIT 1
    `).get(campaignId, id) as { revision: number } | undefined;
    if ((last?.revision ?? 0) !== command.revision) return 409;
    append(view, id, last ? "update" : "create", revision, { x: command.x, y: command.y, updatedAt });
    return 200;
  }
  let previous: Entry | undefined;
  if ("id" in command) {
    const row = db.prepare(`
      SELECT entryId, revision, action, actor, actorId, snapshot FROM investigation_events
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
    if (target === source || (command.color && !target) || !(text || tags.length || target)) return 400;
    if (new Set(tags.map(tagKey)).size !== tags.length || new Set(recipients).size !== recipients.length) return 400;
    if ((audience === "selected") !== (recipients.length > 0)) return 400;
    if (recipients.some(id => id === authorId || !view.members.some(m => m.id === id && m.role === "player"))) return 400;
  }
  const source = view.sourceId.get(content.source);
  const target = content.target && view.sourceId.get(content.target);
  if (!source || (content.target && !target)) return 400;
  const action = !previous ? "create" : "source" in command ? "update" : "delete";
  const entry: Entry = {
    ...content, source, target, id: previous?.id ?? randomUUID(), authorId, author: previous?.author ?? viewer.name,
    revision, updatedAt, updatedBy: viewer.name
  };
  append(view, entry.id, action, revision, entry);
  return 200;
}
