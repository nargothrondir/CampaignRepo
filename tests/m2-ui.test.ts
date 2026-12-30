// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import PageEditor from "@/app/campaigns/[id]/pages/[slug]/page-editor";
import InvestigationBoard from "@/app/components/investigation-board";
import { UiProvider } from "@/app/components/ui-preferences";
import { defaultFrontmatter } from "@/lib/templates";
import type { Campaign } from "@/lib/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

let root: Root;
let host: HTMLDivElement;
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

function rejected() {
  return Response.json({ code: "READ_ONLY", error: "Read-only maintenance" },
    { status: 503, headers: { "X-CampaignRepo-Read-Only": "1" } });
}

async function edit(selector: string) {
  const field = host.querySelector<HTMLTextAreaElement>(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "Draft");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("keeps an open player draft when maintenance begins between load and submit", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({
    nodes: [{ slug: "north", name: "North", category: "npc" }],
    viewerId: 8, manager: false, members: [{ id: 8, name: "Anton" }], entries: [], history: []
  })).mockResolvedValueOnce(rejected()));
  await act(async () => root.render(createElement(UiProvider, {
    locale: "ru", appearance: "dark",
    children: createElement(InvestigationBoard, { campaignId: 1, focus: "north" })
  })));
  expect(host.querySelector(".maintenance-banner")).toBeNull();
  await act(async () => host.querySelector<HTMLButtonElement>(".case-create")!.click());
  await edit(".case-form textarea");
  await act(async () => host.querySelector<HTMLButtonElement>('.case-form button[type="submit"]')!.click());
  expect(host.querySelector(".case-form [role=alert]")?.textContent).toContain("Изменения не сохранены");
  expect(host.querySelector<HTMLTextAreaElement>(".case-form textarea")?.value).toBe("Draft");
});

it("shows maintenance, skips GM presence and keeps the page open after rejected save and exit", async () => {
  const page = { slug: "north", content: "Original", raw: "", outgoingLinks: [], backlinks: [],
    frontmatter: defaultFrontmatter("North", "npc", "players") };
  const request = vi.fn(async (path: string, options?: RequestInit) =>
    options?.method === "PUT" ? rejected() : Response.json(path.endsWith("/pages") ? { pages: [page] } : { page }));
  vi.stubGlobal("fetch", request);
  await act(async () => root.render(createElement(UiProvider, {
    locale: "en", appearance: "light", readOnly: true,
    children: createElement(PageEditor, { campaign: { id: 8, role: "gm" } as Campaign, slug: page.slug, categories: [] })
  })));
  expect(host.querySelector(".maintenance-banner")?.textContent).toContain("Read-only");
  const click = (label: string) => act(async () =>
    Array.from(host.querySelectorAll("button")).find(b => b.textContent?.includes(label))!.click());
  await click("Edit page");
  await edit('textarea[spellcheck="false"]');
  await click("Save and finish");
  expect(request.mock.calls.some(([url]) => url.includes("presence"))).toBe(false);
  expect(host.querySelector(".editor-toast")?.textContent).toContain("Changes were not saved");
  expect(host.querySelector<HTMLTextAreaElement>('textarea[spellcheck="false"]')?.value).toBe("Draft");
});
