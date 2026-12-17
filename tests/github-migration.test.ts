import { randomUUID } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { getDb } from "@/lib/db";
import { commitFiles, clearRepositoryTreeCacheForTests } from "@/lib/github";
import { POST } from "@/app/api/campaigns/[id]/migrate-to-github/route";

const actor = vi.hoisted(() => ({id:0, githubToken:"synthetic"}));
vi.mock("@/lib/auth", () => ({requireUser: async () => actor}));

const db = getDb();
const target = {owner:"owner", repo:"testing", branch:"main"};
let root: string;
let base: string;
let id: number;
const binary = Buffer.from([255, 255, 0, 44, 127]);
const state = {
  private:true, admin:true, corrupt:false, publish:false, ref:"base", drift:false,
  uploads: [] as Buffer[], writes: [] as string[]
};
const request = (body = {}) => POST(new Request("http://localhost/api", {
  method:"POST", body:JSON.stringify({...target, mode:"connect", ...body})
}), {params: Promise.resolve({id:String(id)})});
const row = () => db.prepare("SELECT storageBackend, localPath FROM campaigns WHERE id=?").get(id);
const json = (body: unknown) => Response.json(body);

beforeEach(() => {
  Object.assign(state, {private:true, admin:true, corrupt:false, publish:false, ref:"base", drift:false, uploads:[], writes:[]});
  clearRepositoryTreeCacheForTests();
  vi.stubEnv("CAMPAIGNREPO_GITHUB","1");
  root = mkdtempSync(join(tmpdir(),"migration-"));
  vi.stubEnv("CAMPAIGNREPO_ROOT", root);
  const uuid = randomUUID();
  base = join(root, uuid);
  mkdirSync(join(base,"wiki"), {recursive:true});
  writeFileSync(join(base,"README.md"), "Readme");
  writeFileSync(join(base,"wiki/campaign.yaml"), "name: Test");
  writeFileSync(join(base,"wiki/data.bin"), binary);
  writeFileSync(join(base,"wiki/.ai-config.json"), "secret");
  actor.id = Number(db.prepare("INSERT INTO users(email,name,passwordHash,githubToken) VALUES (?,?,?,?)")
    .run(uuid+"@example.org","tester","unused",actor.githubToken).lastInsertRowid);
  id = Number(db.prepare("INSERT INTO campaigns(userId,name,owner,repo,gameType,storageBackend,localPath) VALUES (?,?,?,?,'Custom','local',?)")
    .run(actor.id,"fixture","local",uuid,base).lastInsertRowid);
  db.prepare("INSERT INTO campaign_memberships(campaignId,userId,role) VALUES (?,?,'owner')").run(id,actor.id);
  vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit) => {
    const endpoint = input.replace("https://api.github.com/repos/owner/testing","");
    if (init.method) state.writes.push(endpoint);
    switch (endpoint) {
      case "": return json({id:123, private:state.private, visibility:"private", permissions:{admin:state.admin}, full_name:"owner/testing"});
      case "/branches/main": return json({commit:{sha:state.ref,commit:{tree:{sha:"root"}}}});
      case "/git/ref/heads/main": return json({object:{sha:state.ref}});
      case "/git/commits/base": return json({tree:{sha:"root"}});
      case "/git/trees/root?recursive=1": return json({truncated:false,tree:[{path:"README.md",mode:"100644",type:"blob",sha:"readme"}]});
      case "/git/blobs":
        state.uploads.push(Buffer.from(JSON.parse(String(init.body)).content, "base64"));
        return json({sha:"uploaded"});
      case "/git/trees": return json({sha:"newtree"});
      case "/git/commits":
        if (state.drift) state.ref = "moved";
        return json({sha:"staged"});
      case "/git/refs/heads/main":
        state.publish = true;
        state.ref = "staged";
        return json({object:{sha:state.ref}});
      case "/contents/README.md?ref=staged": return new Response("Readme");
      case "/contents/wiki/campaign.yaml?ref=staged": return new Response("name: Test");
      case "/contents/wiki/data.bin?ref=staged": return new Response(state.corrupt ? "different" : binary);
      default: throw new Error("Unexpected request");
    }
  }));
});

afterEach(() => {
  db.prepare("DELETE FROM campaign_memberships WHERE campaignId=?").run(id);
  db.prepare("DELETE FROM campaigns WHERE id=?").run(id);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(root, {recursive:true,force:true});
});

it("fails closed without opt-in and without ownership", async () => {
  vi.stubEnv("CAMPAIGNREPO_GITHUB", "0");
  expect((await request()).status).toBe(404);
  vi.stubEnv("CAMPAIGNREPO_GITHUB", "1");
  db.prepare("UPDATE campaign_memberships SET role='gm' WHERE campaignId=?").run(id);
  expect((await request()).status).toBe(403);
  expect(fetch).not.toHaveBeenCalled();
});

it.each(["private", "admin"] as const)("requires verified %s status before any writes", async attribute => {
  state[attribute] = false;
  expect((await request()).status).toBe(409);
  expect(state.writes).toEqual([]);
});

it("binds owner confirmation to the exact source bytes", async () => {
  const {digest} = await (await request()).json();
  writeFileSync(join(base,"wiki/data.bin"), "different");
  expect((await request({digest,confirm:true})).status).toBe(409);
  expect(state.writes).toEqual([]);
});

it.each(["drift", "corrupt"] as const)("keeps local storage and ref when detecting %s", async attribute => {
  state[attribute] = true;
  const {digest} = await (await request()).json();
  expect((await request({digest,confirm:true})).status).toBe(409);
  expect(state.publish).toBe(false);
  expect(row()).toEqual({localPath:base,storageBackend:"local"});
});

it("verifies binary content before switching and retains the local source", async () => {
  const {digest,inventory} = await (await request()).json();
  expect(inventory).toEqual(["README.md","wiki/campaign.yaml","wiki/data.bin"]);
  expect(state.writes).toEqual([]);
  const response = await request({digest,confirm:true});
  expect(response.status).toBe(200);
  expect(state.publish).toBe(true);
  expect(state.uploads).toEqual([Buffer.from("Readme"),Buffer.from("name: Test"),binary]);
  expect(row()).toEqual({localPath:base,storageBackend:"github"});
  expect(readFileSync(join(base,"wiki/data.bin"))).toEqual(binary);
});

it.each([null,"stale"])("compares expected blob revision %s against the chosen Git parent", async expectedSha => {
  await expect(commitFiles(actor.githubToken,target,[{path:"README.md",content:"edit",expectedSha}],"Edit"))
    .rejects.toMatchObject({status:409});
  expect(state.writes).toEqual([]);
});
