// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UiProvider } from "@/app/components/ui-preferences";
import PageEditor from "@/app/campaigns/[id]/pages/[slug]/page-editor";
import type { Campaign, WikiPage } from "@/lib/types";
import { defaultFrontmatter } from "@/lib/templates";
import { prepareArticleHtml } from "@/lib/article";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const mask: WikiPage = {
  slug: "person-123",
  content: "", raw: "", outgoingLinks: [], backlinks: [],
  frontmatter: { ...defaultFrontmatter("Сущность во Тьме", "npc", "players"), summary: "Знает тайный ход.", cover: "wiki/media/stranger.jpg" }
};
const master: WikiPage = {
  ...mask, content: "Управляет городом.", slug: "albrecht",
  frontmatter: { ...mask.frontmatter, name: "Альбрехт", playerName: mask.frontmatter.name, tags: ["Носферату"] }
};

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function render(role: "player" | "gm", deny = false) {
  const load = vi.fn(async (path: string) => {
    const url = new URL(path, "https://sandbox.invalid");
    const safe = url.searchParams.get("mode") === "player";
    if (safe && deny) return Response.json({}, { status: 404 });
    const page = safe ? mask : master;
    return Response.json(url.pathname.endsWith("/pages") ? { pages: [page] } : { page });
  });
  vi.stubGlobal("fetch", load);
  await act(async () => root.render(createElement(UiProvider, {
    appearance: "dark", locale: "ru", children: createElement(PageEditor, {
      campaign: { id: 8, role } as Campaign, slug: role === "gm" ? master.slug : mask.slug, categories: []
    })
  })));
  return load;
}

async function click(text: string) {
  const button = Array.from(host.querySelectorAll("button")).find(b => b.textContent?.includes(text));
  expect(button).toBeDefined();
  await act(async () => button!.click());
}

describe("dossier", () => {
  it("requests only projected endpoints and links with the projected slug", async () => {
    const load = await render("player");
    expect(load.mock.calls.every(([path]) => path.endsWith("?mode=player"))).toBe(true);
    expect(host.textContent).toContain(mask.frontmatter.name);
    expect(host.textContent).not.toContain("Редактировать");
    expect(host.querySelector(".dossier-photo img")?.getAttribute("src")).toBe("/campaign-media/8/stranger.jpg");
    expect(host.querySelector(".dossier-board")?.getAttribute("href")).toBe("/campaigns/8/graph?board=1&focus=person-123");
    expect(host.innerHTML).not.toMatch(/albrecht|Носферату|Альбрехт/);
  });
  it("lets a GM hide the portrait while keeping it on the GM card", async () => {
    await render("gm");
    await click("Редактировать");
    const checkbox = host.querySelector<HTMLInputElement>('input[name="hidePortraitFromPlayers"]')!;
    expect(checkbox.checked).toBe(false);
    await act(async () => checkbox.click());
    expect(checkbox.checked).toBe(true);
    await click("Сохранить и выйти");
    expect(host.textContent).toContain("Скрыт от игроков");
    expect(host.querySelector(".dossier-photo img")?.getAttribute("src")).toBe("/campaign-media/8/stranger.jpg");
  });
  it("replaces the entire GM view with a projected version when previewing", async () => {
    await render("gm");
    expect(host.textContent).toContain("Альбрехт");
    await click("Игрок");
    expect(host.textContent).toContain(mask.frontmatter.name);
    expect(host.innerHTML).not.toMatch(/albrecht|Альбрехт|Носферату|Управляет городом/);
    await click("Раздатка");
    expect(host.querySelector(".dossier-board")).toBeNull();
    await click("Режим мастера");
    expect(host.textContent).toContain("Носферату");
  });
  it("never falls back to GM content when a player view is unavailable", async () => {
    await render("gm", true);
    await click("Игрок");
    expect(host.textContent).toContain("Страница недоступна");
    expect(host.innerHTML).not.toMatch(/albrecht|Носферату|Альбрехт/);
  });
  it("avoids duplicating the dossier title and portrait while retaining other images", () => {
    const html = prepareArticleHtml('<h1>Альбрехт</h1><img src="/portrait.jpg"><img src="/other.jpg">', master.frontmatter, undefined, { portrait: "/portrait.jpg" });
    expect(html).not.toMatch(/portrait.jpg|article-header|Альбрехт/);
    expect(html).toContain("other.jpg");
  });
});
