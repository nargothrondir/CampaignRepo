import fs, { promises as io } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LocalFolderAdapter } from "@/lib/storage-local";
import { recoverLocal } from "@/lib/local-write";
import { getDb } from "@/lib/db";
import { POST } from "@/app/api/campaigns/[id]/imports/foundry/route";

let root: string;
let adapter: LocalFolderAdapter;
let campaignId: number;
let userId: number;
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({id:userId}) }));
vi.mock("@/lib/search", () => ({ scheduleSearchIndexRebuild: vi.fn() }));
vi.mock("@/lib/storage", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/storage")>(), getStorageAdapter: () => adapter
}));

beforeEach(() => {
  vi.stubEnv("CAMPAIGNREPO_IMPORTS", "1");
  root = fs.mkdtempSync(path.join(os.tmpdir(), "foundry-stage-"));
  const db = getDb();
  userId = Number(db.prepare("INSERT INTO users(email,name,passwordHash) VALUES (?, 'GM', 'x')").run(root).lastInsertRowid);
  campaignId = Number(db.prepare("INSERT INTO campaigns(userId,name,owner,repo,gameType,storageBackend,localPath) VALUES (?, 'C', 'local', ?, 'other','local', ?)")
    .run(userId, path.basename(root), root).lastInsertRowid);
  db.prepare("INSERT INTO campaign_memberships(userId,campaignId,role) VALUES (?,?,'gm')").run(userId,campaignId);
  adapter = new LocalFolderAdapter(root,campaignId);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive:true, force:true });
});

const actor = { _id:"A", name:"Иван", type:"character", flags:{ secret:"Ignored" } };
function send(fields: object = {}) {
  return POST(new Request("http://localhost/api", {method:"POST",body:JSON.stringify({
    version:1, worldId:"moscow", kind:"Actor", documents:[actor], action:"preview", ...fields
  })}), {params:Promise.resolve({id:String(campaignId)})});
}

it("requires opt-in, live manager rights, stable IDs and current review", async () => {
  vi.stubEnv("CAMPAIGNREPO_IMPORTS", undefined);
  expect((await send()).status).toBe(404);
  vi.stubEnv("CAMPAIGNREPO_IMPORTS", "1");
  expect((await send({documents:[actor,actor]})).status).toBe(409);
  expect((await send({documents:[{name:"Untitled"}]})).status).toBe(400);
  expect((await send({action:"apply"})).status).toBe(409);
  const preview = await (await send()).json();
  expect((await send({action:"apply", review:preview.review, worldId:"other"})).status).toBe(409);
  getDb().prepare("UPDATE campaign_memberships SET role='player' WHERE campaignId=?").run(campaignId);
  expect((await send({action:"apply", review:preview.review})).status).toBe(403);
  expect(fs.readdirSync(root)).toEqual([]);
});

it("deduplicates Actor and Character, preserves identity on rename, rejects local edit conflicts", async () => {
  const preview = await (await send()).json();
  const slug = preview.items[0].slug;
  expect((await send({action:"apply",review:preview.review})).status).toBe(200);
  const target = path.join(root,"wiki/pages",slug+".md");
  const text = fs.readFileSync(target,"utf8");
  expect(text).toContain("visibility: gm");
  expect(text).toContain("approvalStatus: unapproved");
  expect(text).not.toContain("Ignored");
  const [same] = (await (await send({kind:"Character"})).json()).items;
  expect(same.status).toBe("unchanged");
  expect((await (await send({worldId:"other"})).json()).items[0].slug).not.toBe(slug);
  const documents = [{...actor,name:"Пётр"}];
  const update = await (await send({documents})).json();
  expect(update.items[0]).toMatchObject({slug,status:"update"});
  fs.appendFileSync(target, "local notes");
  expect((await send({documents,action:"apply",review:update.review})).status).toBe(409);
  expect((await send({action:"apply",review:preview.review})).status).toBe(200);
  expect(fs.readFileSync(target,"utf8")).toBe(text+"local notes");
});

it("isolates journal page identities and rejects unsupported secret markup", async () => {
  const page = {_id:"p", name:"I", type:"text", text:{content:"<p>Scene</p>"}};
  const journal = {kind:"Journal", documents:[{_id:"j",name:"Log",pages:[page,{...page,_id:"q"}]}]};
  const preview = await (await send(journal)).json();
  expect(preview.items[0].content).toBe("Scene");
  expect(preview.items[0].slug).not.toBe(preview.items[1].slug);
  page.text.content = '<section class="secret">Secret</section>';
  expect((await send(journal)).status).toBe(400);
  expect(fs.readdirSync(root)).toEqual([]);
});

it("recovers an interrupted page plus mapping and retries without a duplicate", async () => {
  const {review} = await (await send()).json();
  const rename = io.rename.bind(io);
  const fault = vi.spyOn(io, "rename").mockImplementationOnce(rename).mockRejectedValueOnce(new Error("interruption"));
  expect((await send({action:"apply",review})).status).toBe(503);
  fault.mockRestore();
  await recoverLocal(root,campaignId);
  expect((await (await send({action:"apply",review})).json()).items[0].status).toBe("unchanged");
  expect(fs.readdirSync(path.join(root,"wiki/pages"))).toHaveLength(1);
  expect(fs.readdirSync(path.join(root,"wiki/imports/foundry"))).toHaveLength(1);
});
