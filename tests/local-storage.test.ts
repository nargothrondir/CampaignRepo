import { afterEach, beforeEach, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { LocalFolderAdapter } from "@/lib/storage-local";

let base: string;
let storage: LocalFolderAdapter;

beforeEach(() => {
  base = fs.mkdtempSync(path.join(tmpdir(), "cr-folder-"));
  fs.mkdirSync(path.join(base,"campaign"));
  storage = new LocalFolderAdapter(path.join(base,"campaign"));
});
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

it("refuses directory aliases, symbolic links, hard links and non-canonical paths", async () => {
  fs.mkdirSync(path.join(base,"campaign-b"));
  fs.writeFileSync(path.join(base,"campaign-b","file.md"), "private");
  fs.symlinkSync("../campaign-b", path.join(base,"campaign","alias"));
  fs.symlinkSync("../campaign-b/file.md", path.join(base,"campaign","link.md"));
  fs.linkSync(path.join(base,"campaign-b","file.md"), path.join(base,"campaign","shared.md"));
  for (const file of ["../campaign-b/file.md", "x/../file.md", "/absolute", "alias/file.md", "link.md", "shared.md"]) {
    await expect(storage.getTextFile(file)).rejects.toMatchObject({status:400});
    await expect(storage.putFile(file,"invalid","change")).rejects.toMatchObject({status:400});
  }
  expect(fs.readFileSync(path.join(base,"campaign-b","file.md"),"utf8")).toBe("private");
});

import { vi } from "vitest";
import { promises as io } from "node:fs";
import { getDb } from "@/lib/db";
import { recoverLocal } from "@/lib/local-write";

function fixture() {
  const db = getDb();
  const dir = path.join(base, "campaign");
  const uid = db.prepare("INSERT INTO users(email,name,passwordHash) VALUES(?, 'owner','x')").run(base).lastInsertRowid;
  const id = Number(db.prepare("INSERT INTO campaigns(userId,name,owner,repo,gameType,storageBackend,localPath) VALUES(?,'Campaign','local',?,'other','local',?)")
    .run(uid, path.basename(dir), dir).lastInsertRowid);
  const adapter = new LocalFolderAdapter(dir, id);
  return { db, dir, id, adapter };
}

it("serializes stale edits and deletes and rejects reuse of an id for other content", async () => {
  const { id, dir, adapter } = fixture();
  const peer = new LocalFolderAdapter(dir, id);
  const saved = await adapter.putFile("page.md", "v1", "create", undefined, "operation-1");
  await expect(peer.putFile("page.md", "v1", "create", undefined, "operation-1")).resolves.toEqual(saved);
  await expect(peer.putFile("page.md", "v2", "edit", saved.sha, "operation-1")).rejects.toMatchObject({ status: 409 });
  await expect(peer.putFile("page.md", "v2", "create")).rejects.toMatchObject({ status: 409 });
  const [edit, deletion] = await Promise.allSettled([
    adapter.putFile("page.md", "v2", "edit", saved.sha),
    peer.deleteFile("page.md", "delete", saved.sha)
  ]);
  expect(edit.status).toBe("fulfilled");
  expect(deletion).toMatchObject({ status: "rejected", reason: { status: 409 } });
  await expect(peer.putFile("page.md", "v1", "create", undefined, "operation-1")).rejects.toMatchObject({status:409});
  const latest = await peer.getTextFile("page.md");
  expect(latest.text).toBe("v2");
  await peer.deleteFile("page.md","delete",latest.sha,"operation-2");
  await peer.putFile("page.md","v3","recreate");
  await expect(peer.deleteFile("page.md","delete",latest.sha,"operation-2")).rejects.toMatchObject({status:409});
  expect((await peer.getTextFile("page.md")).text).toBe("v3");
});

it.each([false, true])("recovers an interrupted batch, respects external edit = %s", async (external) => {
  const { db, dir, id, adapter } = fixture();
  const files = ["one", "two"].map(name => ({ path: "wiki/pages/" + name + ".md", content: name }));
  const rename = io.rename.bind(io);
  const mocked = vi.spyOn(io, "rename").mockImplementationOnce(rename).mockRejectedValueOnce(new Error("power failure"));
  try {
    await expect(adapter.commitFiles(files, "batch", "batch")).rejects.toThrow("power failure");
  } finally {
    mocked.mockRestore();
  }
  await expect(adapter.listDirectoryTextFiles("wiki/pages")).rejects.toMatchObject({status:503});
  if (external) {
    fs.writeFileSync(path.join(dir, files[1].path), "operator");
    await expect(recoverLocal(dir, id)).rejects.toMatchObject({status:409});
    expect(fs.readFileSync(path.join(dir, files[1].path), "utf8")).toBe("operator");
    expect(db.prepare("SELECT state FROM write_operations WHERE campaignId=?").get(id)).toEqual({state:"conflict"});
  } else {
    await recoverLocal(dir, id);
    await recoverLocal(dir, id);
    expect((await adapter.listDirectoryTextFiles("wiki/pages")).map(f => f.text).sort()).toEqual(["one", "two"]);
    expect(db.prepare("SELECT state,payload FROM write_operations WHERE campaignId=?").get(id)).toEqual({state:"applied",payload:null});
    expect(db.prepare("SELECT kind FROM pending_jobs WHERE campaignId=?").get(id)).toEqual({kind:"rebuild"});
  }
});
