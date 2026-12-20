import { isReadOnly } from "@/lib/maintenance";
import fs from "node:fs";
import path from "node:path";
import { schemaVersion } from "@/lib/migrations";
import { getDb } from "@/lib/db";
import { campaignRoot, campaignDirectory } from "@/lib/local-path";

export const dynamic = "force-dynamic";

export function GET() {
  try {
    const db = getDb();
    const writable = fs.constants.R_OK | (isReadOnly() ? 0 : fs.constants.W_OK);
    fs.accessSync(db.name, writable);
    fs.accessSync(path.dirname(db.name), writable);
    fs.accessSync(campaignRoot(), writable);
    for (const {repo} of db.prepare("SELECT repo FROM campaigns WHERE storageBackend='local'").all() as {repo:string}[]) {
      const dir = campaignDirectory(repo);
      if (fs.realpathSync(dir) !== dir || !fs.lstatSync(dir).isDirectory()) throw new Error();
      if (!fs.lstatSync(path.join(dir,"wiki")).isDirectory()) throw new Error();
      fs.accessSync(path.join(dir,"wiki"), writable);
    }
    if (db.pragma("user_version",{simple:true}) !== schemaVersion ||
        db.prepare("SELECT 1 FROM write_operations WHERE state<>'applied' LIMIT 1").get()) throw new Error();
    return Response.json({ ready: true });
  } catch {
    return Response.json({ ready: false }, {status:503});
  }
}
