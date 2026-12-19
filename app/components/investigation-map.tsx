"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { Focus, Maximize, Minus, Plus, Move, MapPin, Package, UserRound, Users, FileText } from "lucide-react";
import { layout, threadColor, type Placement, type Point, type Thread } from "@/lib/board-layout";
import type { CampaignGraphNode } from "@/lib/types";
import { categoryLabel } from "@/lib/ui-category";
import { usePreferences } from "./ui-preferences";

type Camera = Point & {zoom: number};
type Gesture = {start: Point; camera: Camera; pin?: Placement; distance?: number};
type Props = {
  campaignId: number; nodes: CampaignGraphNode[]; cards: CampaignGraphNode[];
  entries: (Thread & {id: string})[]; positions?: Placement[]; selected: string;
  locked: boolean; saving: boolean; connecting: boolean; locate?: {slug: string};
  select: (slug: string) => void; move: (placement: Placement) => Promise<void>;
};

const clamp = (n: number) => Math.max(-100000, Math.min(100000, Math.round(n)));
const scale = (n: number) => Math.max(.001, Math.min(2.4, n));
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const center = (a: Point, b: Point) => ({x: (a.x + b.x) / 2, y: (a.y + b.y) / 2});

function frame(points: Point[], width: number, height: number): Camera {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const {x, y} of points) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  const zoom = Math.min(1.15, width / (right - left + 206), height / (bottom - top + 208));
  return {x: (left + right) / 2, y: (top + bottom) / 2, zoom: scale(zoom)};
}

function Portrait({ node, campaignId }: { node: CampaignGraphNode; campaignId: number }) {
  const [failed, setFailed] = useState("");
  if (node.image?.startsWith("/campaign-media/" + campaignId + "/") && failed !== node.image) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img alt="" draggable={false} loading="lazy" src={node.image} onError={() => setFailed(node.image!)} />;
  }
  const Icon = node.category === "location" ? MapPin : node.category === "item" ? Package :
    ["npc", "character"].includes(node.category) ? UserRound : node.category === "faction" ? Users : FileText;
  return <span className="case-monogram" aria-hidden><Icon size={20} />{node.name.split(/\s+/).slice(0, 2).map(p => p[0]).join("")}</span>;
}

export default function InvestigationMap({ campaignId, nodes, cards, entries, positions, selected, locked, saving, connecting, locate, select, move }: Props) {
  const { t, locale } = usePreferences();
  const surface = useRef<HTMLDivElement>(null);
  const touches = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const suppress = useRef(false);
  const [size, setSize] = useState({width: 680, height: 560});
  const [view, setView] = useState<Camera>();
  const [moving, setMoving] = useState<Placement>();
  const pins = useMemo(() => layout(nodes.map(n => n.slug), positions ?? []), [nodes, positions]);
  const camera = view ?? frame(cards.map(n => pins.get(n.slug)!), size.width, size.height);
  const pin = (source: string) => moving?.source === source ? moving : pins.get(source)!;

  useEffect(() => {
    const el = surface.current!;
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setSize({width: el.clientWidth, height: el.clientHeight}));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Keep local camera state when the server sends a new snapshot.
  const lastLocate = useRef<Props["locate"]>(undefined);
  useEffect(() => {
    if (!locate || lastLocate.current === locate) return;
    lastLocate.current = locate;
    const target = pins.get(locate.slug);
    if (target) setView({x: target.x, y: target.y, zoom: 1});
  }, [locate, pins]);

  useEffect(() => {
    const el = surface.current!;
    function wheel(e: WheelEvent) {
      if (!e.cancelable) return;
      e.preventDefault();
      const box = el.getBoundingClientRect();
      const zoom = scale(camera.zoom * Math.exp(-e.deltaY * (e.deltaMode ? .04 : .0018)));
      const factor = 1 / camera.zoom - 1 / zoom;
      setView({zoom, x: camera.x + (e.clientX - box.left - box.width / 2) * factor,
        y: camera.y + (e.clientY - box.top - box.height / 2) * factor});
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [camera]);

  function local(event: PointerEvent) {
    const box = surface.current!.getBoundingClientRect();
    return {x: event.clientX - box.left - box.width / 2, y: event.clientY - box.top - box.height / 2};
  }
  function down(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || touches.current.size >= 2 || moving && !gesture.current) return;
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-pin]");
    const point = local(event);
    (button ?? event.currentTarget).setPointerCapture(event.pointerId);
    touches.current.set(event.pointerId, point);
    if (touches.current.size === 2) {
      const [a, b] = Array.from(touches.current.values());
      suppress.current = true;
      setMoving(undefined);
      gesture.current = {start: center(a, b), camera, distance: Math.max(1, distance(a, b))};
    } else {
      suppress.current = false;
      gesture.current = {start: point, camera, pin: button && !locked && !connecting ? pins.get(button.dataset.pin!) : undefined};
    }
  }

  function drag(event: PointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || !touches.current.has(event.pointerId)) return;
    const point = local(event);
    touches.current.set(event.pointerId, point);
    const [a, b] = Array.from(touches.current.values());
    const c = g.camera;
    if (g.distance && b) {
      const zoom = scale(c.zoom * distance(a, b) / g.distance);
      const mid = center(a, b);
      setView({ zoom, x: c.x + g.start.x / c.zoom - mid.x / zoom, y: c.y + g.start.y / c.zoom - mid.y / zoom });
      return;
    }
    if (!suppress.current && distance(point, g.start) < 5) return;
    suppress.current = true;
    const dx = (point.x - g.start.x) / c.zoom, dy = (point.y - g.start.y) / c.zoom;
    if (g.pin) {
      setView(c);
      setMoving({...g.pin, x: clamp(g.pin.x + dx), y: clamp(g.pin.y + dy)});
    } else setView({x: c.x - dx, y: c.y - dy, zoom: c.zoom});
  }

  async function place(next: Placement) {
    if (locked || !pins.has(next.source)) { setMoving(undefined); return; }
    setMoving(next);
    try { await move(next); } finally { setMoving(undefined); }
  }

  function end(event: PointerEvent<HTMLDivElement>) {
    if (!touches.current.delete(event.pointerId)) return;
    const g = gesture.current;
    gesture.current = null;
    if (event.type === "pointerup" && g?.pin && moving && suppress.current) {
      void place(moving);
    } else setMoving(undefined);
  }

  const pairs = new Map<string, number>();
  const links = entries.filter(e => e.target);
  // Annotate only the selected card's threads. Use the latest visible label
  // on parallel threads and keep the other records available in the notebook.
  const captions = new Map<string, Thread>();
  if (camera.zoom >= .8) for (const e of links) {
    const other = e.source === selected ? e.target : e.target === selected ? e.source : undefined;
    if (other && e.tags.length && !captions.has(other)) captions.set(other, e);
  }
  const zoomIn = t("Zoom in", "Приблизить"), zoomOut = t("Zoom out", "Отдалить");
  const fit = t("Fit cards", "Уместить карточки"), focus = t("Center selected card", "В центр выбранную карточку");
  const hint = t("Drag a card or use arrow keys to move it for everyone. Drag the background to pan.",
    "Перетащите карточку или сдвиньте стрелками для всех игроков. Чтобы переместить обзор, потяните за фон.");
  return <div className="case-field">
    <div ref={surface} className="case-map" role="group" aria-label={hint} data-zoom={camera.zoom}
      onPointerDown={down} onPointerMove={drag} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onClickCapture={e => { if (suppress.current && e.detail) { e.stopPropagation(); e.preventDefault(); } }}>
      <div className="case-world" style={{ transform: "scale(" + camera.zoom + ") translate(" + -camera.x + "px," + -camera.y + "px)" }}>
        <svg width="1" height="1" aria-hidden className="case-threads">
          {links.map(e => {
            const a = pin(e.source), b = pin(e.target!);
            const key = [e.source, e.target].sort().join("/");
            const index = pairs.get(key) ?? 0;
            pairs.set(key, index + 1);
            const offset = (index % 2 ? 1 : -1) * Math.ceil(index / 2) * 6 * (e.source > e.target! ? 1 : -1);
            const ratio = offset / (distance(a, b) || 1);
            const dx = (a.y - b.y) * ratio, dy = (b.x - a.x) * ratio;
            return <line key={e.id} data-thread={threadColor(e)} x1={a.x+dx} y1={a.y+dy} x2={b.x+dx} y2={b.y+dy} />;
          })}
        </svg>
        {Array.from(captions, ([other, entry]) => {
          const a = pin(selected), b = pin(other);
          const mid = center(a, b);
          const gap = Math.max(Math.abs(a.x-b.x), Math.abs(a.y-b.y));
          if (gap < 205) return null;
          const angle = Math.atan2(b.y-a.y, b.x-a.x) * 180 / Math.PI;
          const tilt = (angle + 270) % 180 - 90;
          return <span key={other} className="case-caption" aria-hidden data-thread={threadColor(entry)}
            style={{left:mid.x,top:mid.y,transform:"translate(-50%, -50%) rotate(" + tilt + "deg)"}}>
            {entry.tags[0]}
          </span>;
        })}
        {cards.map(n => {
          const p = pin(n.slug);
          const active = selected === n.slug;
          return <button key={n.slug} type="button" className="case-pin" data-pin={n.slug} data-moving={moving?.source === n.slug}
            style={{left:p.x, top:p.y}} aria-pressed={active} title={n.name + " · " + hint}
            onFocus={e => {
              if (e.currentTarget.matches(":focus-visible") && !touches.current.size &&
                (Math.abs(p.x-camera.x)*camera.zoom > size.width/2 - 75 || Math.abs(p.y-camera.y)*camera.zoom > size.height/2 - 75))
                setView({x:p.x,y:p.y,zoom:camera.zoom});
            }}
            onKeyDown={e => {
              const delta = ({ ArrowUp: [0,-1], ArrowDown: [0,1], ArrowLeft: [-1,0], ArrowRight: [1,0] } as Record<string, number[]>)[e.key];
              if (!delta || locked || connecting) return;
              e.preventDefault();
              if (e.repeat) return;
              const amount = e.shiftKey ? 64 : 16;
              setView(camera);
              void place({...p, x:clamp(p.x+amount*delta[0]), y:clamp(p.y+amount*delta[1])});
            }}
            onClick={() => select(n.slug)}>
            <Portrait node={n} campaignId={campaignId} />
            <strong>{n.name}</strong>
            <small>{categoryLabel(n.category, locale)}</small>
          </button>;
        })}
      </div>
    </div>
    <div className="case-pager">
      <span title={hint} role="status"><Move size={15}/>{saving ? t("Saving…","Сохранение…") : t("Shared layout", "Общая раскладка")}</span>
      <button type="button" title={zoomOut} aria-label={zoomOut} onClick={() => setView({...camera,zoom:scale(camera.zoom/1.25)})}><Minus size={16}/></button>
      <output>{camera.zoom < .01 ? "<1" : Math.round(camera.zoom * 100)}%</output>
      <button type="button" title={zoomIn} aria-label={zoomIn} onClick={() => setView({...camera,zoom:scale(camera.zoom*1.25)})}><Plus size={16}/></button>
      <button type="button" title={focus} aria-label={focus} onClick={() => {const p = pin(selected); setView({x:p.x,y:p.y,zoom:1});}}><Focus size={16}/></button>
      <button type="button" title={fit} aria-label={fit} onClick={() => setView(undefined)}><Maximize size={16}/></button>
    </div>
  </div>;
}
