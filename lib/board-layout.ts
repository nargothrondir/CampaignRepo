import { cleanTag, tagKey } from "./board-tags";

export type Point = { x: number; y: number };
export type Placement = Point & { source: string; revision: number };
export const threadColors = ["red", "amber", "green", "blue", "violet"] as const;
export type Thread = {
  source: string; target?: string; tags: string[];
  color?: typeof threadColors[number]; kind: "note" | "theory" | "clue";
};

export function threadColor(entry: Thread) {
  return entry.color ?? ({ note: "amber", theory: "red", clue: "blue" } as const)[entry.kind];
}

// Coordinates are card centers in board space, independent of the viewport,
// locale, private entries, filtering and selection. Keep unplaced cards off saved pins.
export function layout(slugs: string[], positions: Placement[]): Map<string, Placement> {
  const saved = new Map(positions.map(p => [p.source, p]));
  const sorted = [...slugs].sort();
  const result = new Map<string, Placement>();
  const occupied = new Map<string, Point[]>();
  function slot(i: number): Point {
    if (sorted.length === 1 && i === 0) return {x: 0, y: 0};
    if (sorted.length === 2 && i < 2) return {x: i * 240 - 120, y: 0};
    if (sorted.length === 5 && i < 5) return i === 0 ? {x: 0, y: 0}
      : {x: i % 2 ? -212 : 212, y: i < 3 ? -173 : 173};
    const columns = Math.ceil(Math.sqrt(sorted.length));
    return {x: (i % columns) * 240, y: Math.floor(i / columns) * 218 + (sorted.length === 5 ? 220 : 0)};
  }
  function cells({x, y}: Point) {
    return [Math.floor(x / 165), Math.floor(y / 168)];
  }
  function reserve(p: Point) {
    const [x, y] = cells(p);
    const key = x + "/" + y;
    const points = occupied.get(key) ?? [];
    points.push(p);
    occupied.set(key, points);
  }
  function free(p: Point) {
    const [x, y] = cells(p);
    for (let i = x - 1; i <= x + 1; i++) for (let j = y - 1; j <= y + 1; j++) {
      if (occupied.get(i + "/" + j)?.some(q => Math.abs(p.x - q.x) < 165 && Math.abs(p.y - q.y) < 168)) return false;
    }
    return true;
  }
  for (const source of sorted) {
    const p = saved.get(source);
    if (p) { result.set(source, p); reserve(p); }
  }
  let extra = sorted.length;
  sorted.forEach((source, i) => {
    if (result.has(source)) return;
    let point = slot(i);
    while (!free(point)) point = slot(extra++);
    result.set(source, { ...point, source, revision: 0 });
  });
  return result;
}

type TaggedCard = {slug: string; tags?: string[]};
export function tagOptions(nodes: TaggedCard[], entries: Thread[]) {
  const names = new Map<string, string>();
  for (const item of [...nodes, ...entries]) for (const tag of item.tags ?? []) {
    const key = tagKey(tag);
    if (key && !names.has(key)) names.set(key, cleanTag(tag));
  }
  return names;
}

// A filter is the union of matching cards and both endpoints of matching evidence.
// A tag on a card does not imply that every connection on it carries the same tag.
export function filterBoard<N extends TaggedCard, E extends Thread>(nodes: N[], entries: E[], keys: string[]) {
  const known = new Set(nodes.map(n => n.slug));
  const matches = (item: TaggedCard | E) => !keys.length || item.tags?.some(tag => keys.includes(tagKey(tag)));
  const visible = new Set(nodes.filter(matches).map(n => n.slug));
  const records = entries.filter(e => known.has(e.source) && (!e.target || known.has(e.target)) && matches(e));
  for (const e of records) {
    visible.add(e.source);
    if (e.target) visible.add(e.target);
  }
  return { cards: nodes.filter(n => visible.has(n.slug)), records };
}
