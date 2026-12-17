import { describe, expect, it, vi } from "vitest";
import { loadPublicPages, loadPublicQuests } from "@/lib/public-site";
import type { Campaign } from "@/lib/types";

let questFiles: Array<{ name: string; text: string }> = [];
let storageMock: any;

vi.mock("@/lib/storage", () => ({
  getStorageAdapter: () => storageMock
}));

function makeCampaign(): Campaign {
  return {
    id: 1,
    userId: 1,
    name: "Public Test",
    owner: "",
    repo: "",
    branch: "main",
    gameType: "Traveller",
    storageBackend: "local",
    localPath: "mock",
    createdAt: new Date().toISOString()
  };
}

describe("public site quests", () => {
  it("ignores stale navigation snapshots when projecting public pages", async () => {
    storageMock = {
      getTextFile: vi.fn(async () => ({ text: "stale" })),
      listDirectoryTextFiles: vi.fn(async () => [
        { name: "private.md", text: "---\nvisibility: gm\n---\nHidden" },
        { name: "public.md", text: "---\nvisibility: players\napprovalStatus: approved\nparent: private\n---\nHello [[private]] :::gmHidden:::" }
      ])
    };
    const pages = await loadPublicPages(makeCampaign());
    expect(pages.map(page => page.slug)).toEqual(["public"]);
    expect(pages[0].content).toContain("Hello");
    expect(JSON.stringify(pages)).not.toMatch(/private|Hidden/);
    expect(storageMock.getTextFile).not.toHaveBeenCalled();
  });

  it("accepts metadata-only remote listings only with a matching file revision", async () => {
    storageMock = {
      isLocal: false,
      listDirectoryTextFiles: async () => [{ name: "a.md", path: "wiki/pages/a.md", text: null, sha: "1" }],
      getTextFile: vi.fn(async () => ({ sha: "1", text: "---\nvisibility: players\napprovalStatus: approved\n---\nHello" }))
    };
    expect((await loadPublicPages(makeCampaign()))[0].content).toBe("Hello");
    storageMock.getTextFile.mockResolvedValue({ sha: "2", text: "stale" });
    await expect(loadPublicPages(makeCampaign())).rejects.toThrow("Inconsistent");
  });

  it("does not fall back to the search index during an outage", async () => {
    storageMock = { listDirectoryTextFiles: vi.fn(async () => { throw new Error("offline"); }) };
    await expect(loadPublicPages(makeCampaign())).rejects.toThrow("offline");
  });

  it("loads only player-visible quests and strips GM blocks", async () => {
    storageMock = {
      listDirectoryTextFiles: vi.fn(async () => questFiles.map((file) => ({ ...file, path: `wiki/quests/${file.name}`, sha: file.name })))
    };
    questFiles = [
      {
        name: "public.md",
        text: `---
title: Public Hook
status: active
visibility: players
objectives:
  - text: Find the contact
    done: false
participants:
  - Annette
locations:
  - Old Harbor
clocks:
  - name: Heat
    segments: 6
    filled: 2
---

Visible briefing.

:::gm
Hidden twist.
:::
`
      },
      {
        name: "private.md",
        text: `---
title: Private Plot
status: active
visibility: gm
---

GM eyes only.
`
      }
    ];

    const quests = await loadPublicQuests(makeCampaign());

    expect(quests).toHaveLength(1);
    expect(quests[0].frontmatter.title).toBe("Public Hook");
    expect(quests[0].description).toContain("Visible briefing.");
    expect(quests[0].description).not.toContain("Hidden twist.");
  });
});
