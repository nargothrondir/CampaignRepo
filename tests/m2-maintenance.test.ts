import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Campaign } from "@/lib/types";
import { runPendingJob, sweepPendingJobs } from "@/lib/jobs";
import { executePendingJob } from "@/lib/pending-jobs";
import { scheduleSearchIndexRebuild } from "@/lib/search";
import { scheduleCampaignSync } from "@/lib/sync-queue";
import { startRecovery } from "@/lib/recovery";
import { POST as logout } from "@/app/api/auth/logout/route";
import { middleware } from "@/middleware";

const probes = vi.hoisted(() => {
  vi.stubEnv("CAMPAIGNREPO_READ_ONLY", "1");
  vi.stubEnv("CAMPAIGNREPO_MCP", "1");
  vi.stubEnv("APP_URL", "http://localhost");
  return {
    getDb: vi.fn(() => ({ prepare: () => ({ get: () => ({ id: 1, mustChangePassword: 0, isAdmin: 0 }) }) })),
    getCampaignRowById: vi.fn(),
    campaignRoot: vi.fn(),
    getStorageAdapter: vi.fn()
  };
});

vi.mock("@/lib/db", () => ({ ...probes, getCampaignRole: () => "owner" }));
vi.mock("@/lib/local-path", () => ({ campaignRoot: probes.campaignRoot }));
vi.mock("@/lib/storage", () => ({ getStorageAdapter: probes.getStorageAdapter }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
afterAll(() => vi.unstubAllEnvs());

const campaign = { id: 1 } as Campaign;
const job = { campaignId: campaign.id, kind: "sync", dueAt: 0 } as const;
const work = vi.fn(async () => {});

it.each([
  ["index scheduling", () => scheduleSearchIndexRebuild(campaign)],
  ["sync scheduling", () => scheduleCampaignSync(campaign)],
  ["overdue sweep", sweepPendingJobs],
  ["direct dispatch", async () => { expect(await runPendingJob(job)).toBe(false); }],
  ["direct execution", async () => { expect(await executePendingJob(job, work)).toBe(false); }]
] as const)("keeps %s dormant", async (_, run) => {
  await run();
  expect(work).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
  for (const probe of Object.values(probes)) expect(probe).not.toHaveBeenCalled();
});

function request(path: string, method: string) {
  return new NextRequest("http://localhost" + path, { method, headers: {
    cookie: "campaignrepo_session=test", origin: "http://localhost", host: "localhost", "content-length": "0"
  } });
}

it.each([
  ["POST", "/api/auth/login"],
  ["POST", "/api/auth/logout"],
  ["POST", "/api/mcp"],
  ["POST", "/api/campaigns"],
  ["PUT", "/api/campaigns/1/investigation"],
  ["PATCH", "/api/campaigns/1/pages/alias"],
  ["DELETE", "/api/campaigns/1/investigation"]
])("returns a stable maintenance response for %s %s", async (method, path) => {
  const res = await middleware(request(path, method));
  expect(res.status).toBe(503);
  expect(res.headers.get("X-CampaignRepo-Read-Only")).toBe("1");
  expect(res.headers.get("Cache-Control")).toContain("no-store");
  expect(await res.json()).toEqual({ error: "Read-only maintenance", code: "READ_ONLY" });
});

it.each(["GET", "HEAD"])("keeps authorized board %s available", async method => {
  const res = await middleware(request("/api/campaigns/1/investigation", method));
  expect(res.headers.get("x-middleware-next")).toBe("1");
  expect(res.headers.get("X-CampaignRepo-Read-Only")).toBe("1");
  expect(res.headers.get("Cache-Control")).toContain("no-store");
});

it("validates the snapshot at startup without creating recovery work", async () => {
  const prepare = vi.fn(() => ({ all: () => [], get: () => undefined }));
  probes.getDb.mockReturnValueOnce({ prepare } as unknown as ReturnType<typeof probes.getDb>);
  await startRecovery();
  expect(probes.campaignRoot).toHaveBeenCalledOnce();
  expect(prepare).toHaveBeenCalled();
  for (const [sql] of prepare.mock.calls as unknown as [string][]) expect(sql).toMatch(/^SELECT /);
  expect(vi.getTimerCount()).toBe(0);
});

it("only expires the browser cookie for a same-origin HTML logout", async () => {
  const req = request("/api/auth/logout", "POST");
  req.headers.set("accept", "text/html");
  req.headers.set("origin", "https://other.invalid");
  expect(middleware(req).status).toBe(403);
  req.headers.set("origin", "http://localhost");
  expect(middleware(req).headers.get("x-middleware-next")).toBe("1");
  const response = await logout(req);
  expect(response.status).toBe(303);
  expect(response.headers.get("location")).toBe("/login");
  expect(response.headers.get("set-cookie")).toContain("campaignrepo_session=;");
  expect(probes.getDb).not.toHaveBeenCalled();
});
