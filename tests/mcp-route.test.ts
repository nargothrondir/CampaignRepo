import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

// Keep storage and the search rebuild out of the test; the route only needs to
// reach its auth/role logic and the unapproved-status write path.
vi.mock("@/lib/storage", () => ({
  isConflictError: () => false,
  isNotFoundError: () => false,
  getStorageAdapter: vi.fn(() => ({
  getTextFile: vi.fn(async (path: string) => path.endsWith("media.json") ? { text: "{}" } : ({ sha: "sha", text: "---\nname: Existing\n---\nbody" })),
  putFile: vi.fn(async () => {}),
    listDirectoryTextFiles: vi.fn(async () => [
      { name: "Public.md", text: '---\nname: Safe\nvisibility: players\napprovalStatus: approved\n---\nCandle [[Undisclosed]]. :::gmUndisclosed:::' },
      { name: "Undisclosed.md", text: '---\nvisibility: gm\n---\nUndisclosed' }
    ]),
    commitFiles: vi.fn(async () => ({ commit: "commit", files: 0 }))
  }))
}));
vi.mock("@/lib/search", () => ({ scheduleSearchIndexRebuild: vi.fn() }));

import { POST } from "@/app/api/mcp/route";
import { getDb, createApiToken } from "@/lib/db";

let campaignId: number;
let gmToken: string;
let readToken: string;
let other: number;
let playerToken: string;

function call(body: unknown, token?: string) {
  return POST(
    new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: JSON.stringify(body)
    })
  );
}

afterAll(() => vi.unstubAllEnvs());
beforeAll(() => {
  vi.stubEnv("CAMPAIGNREPO_MCP", "1");
  const db = getDb();
  const gmId = Number(db.prepare("INSERT INTO users (email, name, passwordHash, githubToken) VALUES (?, ?, ?, ?)").run("gm@mcp", "GM", "x", "ghp_test").lastInsertRowid);
  const playerId = Number(db.prepare("INSERT INTO users (email, name, passwordHash, githubToken) VALUES (?, ?, ?, ?)").run("player@mcp", "Player", "x", "ghp_test").lastInsertRowid);
  campaignId = Number(db.prepare("INSERT INTO campaigns (userId, name, owner, repo, gameType) VALUES (?, ?, ?, ?, ?)").run(gmId, "C", "o", "r", "Sword Chronicle").lastInsertRowid);
  db.prepare("INSERT INTO campaign_memberships (campaignId, userId, role) VALUES (?, ?, ?)").run(campaignId, gmId, "owner");
  db.prepare("INSERT INTO campaign_memberships (campaignId, userId, role) VALUES (?, ?, ?)").run(campaignId, playerId, "player");
  other = Number(db.prepare("INSERT INTO campaigns (userId, name, owner, repo, gameType) VALUES (?, ?, ?, ?, ?)").run(gmId, "Private campaign", "o", "second", "Sword Chronicle").lastInsertRowid);
  db.prepare("INSERT INTO campaign_memberships (campaignId, userId, role) VALUES (?, ?, ?)").run(other, gmId, "owner");
  readToken = createApiToken(gmId, "read", campaignId).token;
  gmToken = createApiToken(gmId, "gm", campaignId, "write").token;
  playerToken = createApiToken(playerId, "player", campaignId).token;
});

describe("MCP route", () => {
  it("completes the initialize handshake without auth", async () => {
    const res = await call({ jsonrpc: "2.0", id: 0, method: "initialize", params: {} });
    const json = await res.json();
    expect(json.result.serverInfo.name).toContain("CampaignRepo");
    expect(json.result.protocolVersion).toBeTruthy();
  });

  it("creates AI pages as unapproved", async () => {
    const res = await call(
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "create_page", arguments: { campaignId, name: "New NPC" } } },
      gmToken
    );
    const json = await res.json();
    const payload = JSON.parse(json.result.content[0].text);
    expect(payload.approvalStatus).toBe("unapproved");
    expect(payload.slug).toBe("New-NPC");
  });

  it("blocks access when disabled", async () => {
    vi.stubEnv("CAMPAIGNREPO_MCP", undefined);
    try {
      expect((await call({ method: "resources/list" }, gmToken)).status).toBe(404);
    } finally { vi.stubEnv("CAMPAIGNREPO_MCP", "1"); }
  });

  it("bounds unauthenticated input", async () => {
    expect((await call({ method: "initialize", params: "x".repeat(1024 * 1024) })).status).toBe(413);
  });

  it("restricts resources, discovery and calls to one campaign, scope and role", async () => {
    const resources = await (await call({ method: "resources/list" }, gmToken)).json();
    expect(resources.result.resources).toEqual([{ uri: `campaignrepo://campaign/${campaignId}/pages`, name: "C" }]);
    for (const token of [readToken, playerToken]) {
      const tools = await (await call({ method: "tools/list" }, token)).json();
      expect(JSON.stringify(tools)).not.toContain("create_page");
      expect((await call({ method: "tools/call", params: { name: "create_page", arguments: { campaignId, name: "Sneaky" } } }, token)).status).toBe(403);
    }
    for (const [name, id] of [["review_page", campaignId], ["get_page", other], ["search_all_repos", other]]) {
      expect((await call({ method: "tools/call", params: { name, arguments: { campaignId: id } } }, gmToken)).status).toBe(403);
    }
  });

  it("allows only projected pages, matches and edges", async () => {
    const invoke = (name: string, args: object) => call({ method: "tools/call", params: { name, arguments: { campaignId, ...args } } }, playerToken);
    for (const name of ["get_page", "search_campaign", "search_all_repos", "get_campaign_graph"]) {
      const response = await invoke(name, { slug: "Public", query: "Candle" });
      expect(response.status).toBe(200);
      const text = await response.text();
      expect(text).toContain("Safe");
      expect(text).not.toContain("Undisclosed");
    }
    expect((await invoke("get_page", { slug: "Undisclosed" })).status).toBe(404);
    const hidden = await (await invoke("search_campaign", { query: "Undisclosed" })).json();
    expect(hidden.result.content[0].text).toBe("[]");
  });

  it("rejects stale updates, duplicate creates and invalid slugs", async () => {
    const invoke = (name: string, args: object) => call({ method: "tools/call", params: { name, arguments: { campaignId, ...args } } }, gmToken);
    expect((await invoke("propose_page_update", { slug: "Public", expectedSha: "stale" })).status).toBe(409);
    expect((await invoke("propose_page_update", { slug: "Public", expectedSha: "sha" })).status).toBe(403);
    expect((await invoke("create_pages", { pages: [{ name: "A B" }, { name: "A-B" }] })).status).toBe(400);
    expect((await invoke("get_page", { slug: "../outside" })).status).toBe(400);
  });

  it("rejects data calls with no credentials", async () => {
    const res = await call({ jsonrpc: "2.0", id: 3, method: "resources/list", params: {} });
    const json = await res.json();
    expect(res.status).toBe(401);
    expect(json.error.message).toBe("Unauthorized");
  });
});
