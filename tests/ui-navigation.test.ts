import { describe, expect, it } from "vitest";
import { playerRoute } from "../lib/permissions";
import { campaignNavigation } from "../lib/ui-navigation";

describe("campaign navigation", () => {
  it("only advertises active player destinations in both languages", () => {
    const en = campaignNavigation(9, "player", "/campaigns/9/pages/home", "en");
    const ru = campaignNavigation(9, "player", "/campaigns/9/graph", "ru");
    expect(en.map(link => link.href)).toEqual(["/campaigns/9/player", "/campaigns/9/graph"]);
    expect(ru.map(link => link.href)).toEqual(en.map(link => link.href));
    expect(ru.map(link => link.label)).toEqual(["Портал игрока", "Расследование"]);
    expect(en.every(link => link.tab && playerRoute(link.key, "GET", false))).toBe(true);
    expect(en.filter(link => link.active).map(link => link.key)).toEqual(["player"]);
    expect(ru.filter(link => link.active).map(link => link.key)).toEqual(["graph"]);
  });

  it.each(["gm", "owner"] as const)("retains all enabled manager destinations for %s", role => {
    const links = campaignNavigation(7, role, "/campaigns/7/sessions/abc", "en");
    expect(links.map(link => link.key)).toEqual([
      "wiki", "overview", "player", "graph", "family", "maps", "sessions", "calendar", "quests",
      "boards", "manuscripts", "lexicon", "generate", "organize", "health", "admin"
    ]);
    expect(links[0].href).toBe("/campaigns/7");
    expect(links.filter(link => link.active).map(link => link.key)).toEqual(["sessions"]);
    expect(links.filter(link => link.tab).map(link => link.key)).toEqual(["wiki", "graph", "sessions"]);
    expect(campaignNavigation(7, role, "/campaigns/7/pages/abc", "ru")[0].active).toBe(true);
    expect(campaignNavigation(7, role, "/campaigns/70", "en").some(link => link.active)).toBe(false);
  });

  it("does not infer manager access when membership or campaign identity is missing", () => {
    expect(campaignNavigation(1, undefined, "", "en")).toEqual([]);
    expect(campaignNavigation(0, "owner", "", "en")).toEqual([]);
  });
});
