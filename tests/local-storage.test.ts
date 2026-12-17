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
