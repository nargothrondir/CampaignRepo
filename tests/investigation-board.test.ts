// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import InvestigationBoard from "@/app/components/investigation-board";
import { UiProvider } from "@/app/components/ui-preferences";
import type { CampaignGraphNode } from "@/lib/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const nodes = ["north", "south"].map((slug, index) => ({
  slug, name: index ? "Ася" : "Лев", category: "npc", image: `/campaign-media/${index + 1}/card.jpg`
} as CampaignGraphNode));
const shared = {
  id: "one", author: "Маша", authorId: 9, source: "north", target: "south", text: "Подозрение",
  kind: "theory", tags: ["тайна"], revision: 2, updatedAt: "2026-01-01T11:00:00Z", audience: "all", recipients: []
};
const snapshot = {
  nodes,
  viewerId: 8, manager: false, members: [{ id: 8, name: "Антон" }, { id: 9, name: "Маша" }],
  entries: [shared], history: [{ id: 1, at: shared.updatedAt, entry: shared, actor: shared.author, action: "create" }]
};
async function render() {
  await act(async () => root.render(createElement(UiProvider, {
    locale: "ru", appearance: "dark",
    children: createElement(InvestigationBoard, { campaignId: 1, focus: "north" })
  })));
}
async function click(selector: string) {
  await act(async () => host.querySelector<HTMLButtonElement>(selector)!.click());
}

it("draws party connections, leaves others' records read-only and filters old and cross-campaign references", async () => {
  const inaccessible = { ...shared, id: "hidden", target: "unknown", text: "SecretCanary" };
  vi.stubGlobal("fetch", async () => Response.json({ ...snapshot, entries: [shared, inaccessible] }));
  await render();
  expect(host.querySelectorAll(".case-threads line")).toHaveLength(1);
  expect(host.querySelectorAll("img")).toHaveLength(1);
  expect(host.querySelector(".case-record footer button")).toBeNull();
  expect(host.textContent).not.toContain("SecretCanary");
  await click(".case-history");
  expect(host.querySelector(".case-record")?.textContent).toContain("Добавление");
  expect(host.querySelector("time")?.dateTime).toBe(shared.updatedAt);
  await click('.case-pin[data-pin="south"]');
  expect(host.querySelector(".case-center")?.getAttribute("href")).toBe("/campaigns/1/player#south");
});

it("binds the author session to mutations and preserves a selected audience draft after failure and refresh", async () => {
  const fetchBoard = vi.fn(async (_path: string, options: RequestInit) =>
    options.method === "POST" ? Response.json({}, { status: 409 }) : Response.json(snapshot));
  vi.stubGlobal("fetch", fetchBoard);
  await render();
  await click(".case-create");
  await click(".case-privacy");
  await click('input[value="selected"]');
  expect(host.querySelectorAll(".case-recipients input")).toHaveLength(1);
  await click('.case-recipients input');
  const text = host.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(text, "Черновик");
    text.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click('.case-form button[type="submit"]');
  const [, options] = fetchBoard.mock.calls[1];
  expect(options.headers).toHaveProperty("X-Board-Viewer", "8");
  expect(JSON.parse(String(options.body))).toMatchObject({ source: "north", text: "Черновик", audience: "selected", recipients: [9] });
  expect(host.querySelector('[role="alert"]')).toBeTruthy();
  await click(".case-tools button");
  expect(host.querySelector("textarea")?.value).toBe("Черновик");
  expect(host.querySelector(".case-board")?.getAttribute("data-dirty")).toBe("true");
});

it("replaces the visible directory alongside history and removes it on access loss", async () => {
  const fetchBoard = vi.fn().mockResolvedValueOnce(Response.json(snapshot))
    .mockResolvedValueOnce(Response.json({ ...snapshot, nodes: [nodes[1]], history: [], entries: [] }))
    .mockResolvedValueOnce(new Response(null, { status: 403 }));
  vi.stubGlobal("fetch", fetchBoard);
  await render();
  expect(host.textContent).toContain("Лев");
  await click(".case-tools button");
  expect(host.textContent).not.toContain("Лев");
  expect(host.textContent).not.toContain("Подозрение");
  expect(host.textContent).toContain("Ася");
  await click(".case-tools button");
  expect(host.textContent).not.toContain("Ася");
});

it("drops a delegated edit and tag suggestions when a GM becomes a player", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({...snapshot, manager: true}))
    .mockResolvedValueOnce(Response.json({...snapshot, entries: [], history: []})));
  await render();
  await click(".case-record footer button");
  expect(host.querySelector("textarea")?.value).toBe(shared.text);
  await click(".case-tools button");
  expect(host.querySelector("textarea")).toBeNull();
  expect(host.textContent).not.toContain(shared.tags[0]);
});

it("filters published card tags and evidence without a hidden tag index", async () => {
  const extra = {...nodes[0], slug:"west", name:"Запад", tags:["Встреча"]};
  vi.stubGlobal("fetch", async () => Response.json({...snapshot, nodes:[...nodes,extra]}));
  await render();
  await click(".case-filter");
  const tag = Array.from(host.querySelectorAll<HTMLButtonElement>(".case-filter-panel button")).find(b => b.textContent?.includes("тайна"));
  await act(async () => tag!.click());
  expect(host.querySelectorAll(".case-pin")).toHaveLength(2);
  expect(host.querySelectorAll(".case-threads line")).toHaveLength(1);
  expect(host.querySelector('[data-pin="west"]')).toBeNull();
  await act(async () => tag!.click());
  expect(host.querySelectorAll(".case-pin")).toHaveLength(3);
});
