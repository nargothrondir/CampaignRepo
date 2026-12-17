import { LocalFolderAdapter } from "@/lib/storage-local";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { it, expect, vi } from "vitest";
import { getDb } from "@/lib/db";
import { GET } from "@/app/api/campaigns/[id]/export/route";

vi.mock("@/lib/storage", async original => ({
  ...await original<typeof import("@/lib/storage")>(),
  getStorageAdapter: (campaign: {repo:string; id:number}) => new LocalFolderAdapter(path.join(process.env.CAMPAIGNREPO_ROOT!,campaign.repo),campaign.id)
}));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({id:1}) }));

it("verifies ZIP with independent readers and preserves non-UTF8 data in JSON, refusing GM or dirty exports", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),"cr-export-"));
  vi.stubEnv("CAMPAIGNREPO_ROOT",tmp);
  try {
    const repo = randomUUID();
    const wiki = path.join(tmp,repo,"wiki");
    fs.mkdirSync(wiki,{recursive:true});
    fs.writeFileSync(path.join(wiki,".ai-config.json"),"private");
    fs.writeFileSync(path.join(wiki,"Тест.md"),"Карта");
    fs.writeFileSync(path.join(wiki,"bad.txt"),Buffer.from([255]));
    const db = getDb();
    db.exec("INSERT INTO users(name,email,passwordHash) VALUES('operator','a@test','x')");
    db.prepare("INSERT INTO campaigns(userId,name,owner,repo,gameType,storageBackend,localPath) VALUES(1,'Test','local',?,'Custom','local',?)").run(repo,path.join(tmp,repo));
    db.exec("INSERT INTO campaign_memberships(campaignId,userId,role) VALUES (1,1,'owner')");
    const run = (format:string) => GET(new Request("http://localhost/api/campaigns/1/export?format="+format), {params:Promise.resolve({id:"1"})});
    const zip = await run("zip");
    expect(zip.status).toBe(200);
    const filename = path.join(tmp,"backup.zip");
    fs.writeFileSync(filename,Buffer.from(await zip.arrayBuffer()));
    expect(spawnSync("unzip",["-t",filename]).status).toBe(0);
    const check = spawnSync("python3",["-c",`
import zipfile, sys, hashlib, json
z = zipfile.ZipFile(sys.argv[1])
assert z.testzip() is None
assert z.read("wiki/Тест.md").decode() == "Карта"
assert "wiki/.ai-config.json" not in z.namelist()
for f in json.loads(z.read("campaignrepo-export-manifest.json"))["files"]:
    assert hashlib.sha256(z.read(f["path"])).hexdigest() == f["sha256"]
`,filename],{encoding:"utf8"});
    expect(check.status, check.stderr).toBe(0);
    const bundle = await (await run("json")).json();
    expect(bundle.files).toContainEqual(expect.objectContaining({path:"wiki/bad.txt", encoding:"base64", content:"/w==",
      sha256:createHash("sha256").update(Buffer.from([255])).digest("hex")}));
    fs.writeFileSync(path.join(wiki,"large.bin"),"");
    fs.truncateSync(path.join(wiki,"large.bin"),64*1024*1024);
    expect((await run("zip")).status).toBe(413);
    db.exec("INSERT INTO campaign_page_cache(campaignId,slug,sha,pageJson,dirty) VALUES(1,'pending','abc','{}',1)");
    expect((await run("zip")).status).toBe(409);
    db.exec("UPDATE campaign_memberships SET role='gm'");
    expect((await run("zip")).status).toBe(403);
  } finally { vi.unstubAllEnvs(); fs.rmSync(tmp,{recursive:true,force:true}); }
});
