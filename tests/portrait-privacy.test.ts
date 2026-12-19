import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET } from "@/app/campaign-media/[id]/[...path]/route";
import { getCampaign, getDb } from "@/lib/db";
import { parsePage } from "@/lib/markdown";
import { loadPlayerPages, projectPlayerPages, readPublicationSnapshot } from "@/lib/player-pages";
import { pagePortrait } from "@/lib/portrait";
import { LocalFolderAdapter } from "@/lib/storage-local";
import { contentHash } from "@/lib/local-write";

const viewer = vi.hoisted(() => ({ id: 1 }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => viewer }));
// Use a real local adapter without requiring Next's lazy-loaded module resolver.
vi.mock("@/lib/storage", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/storage")>(),
  getStorageAdapter: () => new LocalFolderAdapter(join(root, repo), 1)
}));

const repo = randomUUID();
const id = "person-" + randomUUID();
const real = "portraits/face.webp";
const alias = "~portrait/" + id + ".jpg";
const file = "wiki/media/" + real;
const photo = "synthetic portrait";
const page = (hidden: boolean) => [
  "---", "name: Albert", "visibility: players", "approvalStatus: approved",
  "cover: wiki/media/portraits/%66ace.webp", "playerName: Stranger", "playerId: " + id,
  "hidePortraitFromPlayers: " + hidden, "---", "GM only."
].join("\n");
let root: string;
const put = (path: string, data: string) => writeFileSync(join(root, repo, path), data);
const read = (path: string) => GET(new Request("http://localhost"), {
  params: Promise.resolve({id: "1", path: path.split("/")})
});
const project = () => loadPlayerPages(getCampaign(viewer.id, 1)!, viewer.id);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "portrait-test-"));
  vi.stubEnv("CAMPAIGNREPO_ROOT", root);
  viewer.id = 1;
  mkdirSync(join(root, repo, "wiki/pages"), { recursive: true });
  mkdirSync(join(root, repo, "wiki/media/portraits"), { recursive: true });
  put(file, photo);
  put("wiki/media/media.json", JSON.stringify({ [file]: {playerVisible: true, publishedSha: contentHash(photo)} }));
  put("wiki/pages/albert.md", page(false));
  getDb().exec(`
    DELETE FROM campaign_page_cache;
    DELETE FROM campaign_memberships;
    DELETE FROM campaigns;
    DELETE FROM users;
    INSERT INTO users(id, name, email, passwordHash) VALUES (1,'P','p@test','x'),(2,'GM','g@test','x');
    INSERT INTO campaigns(id,userId,name,owner,repo,gameType,storageBackend) VALUES (1,2,'A','X','${repo}','Custom','local');
    INSERT INTO campaign_memberships(campaignId,userId,role) VALUES (1,1,'player'),(1,2,'gm');
  `);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

it("revokes both URLs, projected covers and reused images, keeping GM originals and revision checks", async () => {
  expect((await read(real)).status).toBe(200);
  expect((await read(alias)).headers.get("content-type")).toBe("image/webp");
  expect((await project())[0].frontmatter.cover).toBe(alias);
  put("wiki/pages/albert.md", page(true));
  put("wiki/pages/club.md", [
    "---", "visibility: players", "approvalStatus: approved", "cover: " + file, "---",
    "![SecretCaption](/" + file + ")", ":::gallery", file, ":::"
  ].join("\n"));
  for (const path of [real, alias]) expect((await read(path)).status).toBe(404);
  for (viewer.id of [1, 2]) {
    const pages = await project();
    expect(pages).toHaveLength(2);
    expect(JSON.stringify(pages)).not.toMatch(/face|~portrait|SecretCaption|Albert|hidePortraitFromPlayers/);
    expect(pages.every(p => !pagePortrait(1, p))).toBe(true);
  }
  expect(await (await read(real)).text()).toBe(photo);
  expect((await read(alias)).status).toBe(404);
  viewer.id = 1;
  put("wiki/pages/albert.md", page(false));
  expect((await read(alias)).status).toBe(200);
  put(file, "new revision");
  expect((await read(alias)).status).toBe(404);
  expect((await read(real)).status).toBe(404);
});

it("protects an unmasked article portrait without promoting the next image", () => {
  const article = parsePage("person", [
    "---", "visibility: players", "approvalStatus: approved", "hidePortraitFromPlayers: true", "---",
    "![Photo](/" + file + ")", "![Map](/wiki/media/map.jpg)"
  ].join("\n"));
  const [safe] = projectPlayerPages([article], undefined, new Set([file, "wiki/media/map.jpg"]));
  expect(pagePortrait(1, article)).toBe("/campaign-media/1/" + real);
  expect(pagePortrait(1, safe)).toBeUndefined();
  expect(safe.content).toContain("map.jpg");
  expect(safe.content).not.toContain("face.webp");
});

it("honors pending restrictions and fails closed for an incomplete privacy check", async () => {
  getDb().prepare("INSERT INTO campaign_page_cache(campaignId,slug,sha,pageJson,dirty) VALUES(1,'albert','a',?,1)")
    .run(JSON.stringify(parsePage("albert", page(true))));
  expect((await read(real)).status).toBe(404);
  expect(await project()).toEqual([]);
  put("wiki/pages/broken.md", "---\ninvalid");
  expect((await read(real)).status).toBe(503);
});

it("loads omitted remote bodies by revision before allowing player images", async () => {
  const storage = {
    isLocal: false,
    listDirectoryTextFiles: async () => [{ name:"a.md", path:"wiki/pages/a.md", sha:"saved", text:null }],
    getTextFile: vi.fn(async () => ({sha:"saved", text:page(true)}))
  } as unknown as import("@/lib/storage").StorageAdapter;
  expect((await readPublicationSnapshot(storage, 1)).blocked.has(file)).toBe(true);
  vi.mocked(storage.getTextFile).mockResolvedValueOnce({sha:"changed", text:page(false)});
  await expect(readPublicationSnapshot(storage, 1)).rejects.toThrow("Inconsistent");
});

it("resolves a hidden portrait pasted from a virtual player link", async () => {
  put("wiki/pages/rumor.md", [
    "---", "name: Rumor", "cover: /campaign-media/1/" + alias, "hidePortraitFromPlayers: true", "---"
  ].join("\n"));
  expect((await read(alias)).status).toBe(404);
  expect((await read(real)).status).toBe(404);
  expect((await project())[0].frontmatter.cover).toBeUndefined();
});
