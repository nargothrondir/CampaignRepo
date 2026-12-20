import { isReadOnly } from "@/lib/maintenance";
import fs from "node:fs";
import path from "node:path";
import { StorageError } from "@/lib/storage";

export function campaignRoot() {
  const root = path.resolve(process.env.CAMPAIGNREPO_ROOT || path.join(process.cwd(), "campaigns"));
  if (!isReadOnly() && !process.env.CAMPAIGNREPO_ROOT) fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  if (!fs.lstatSync(root).isDirectory() || fs.realpathSync(root) !== root) {
    throw new StorageError("Invalid campaign storage root.", 503);
  }
  return root;
}

export function campaignDirectory(repo: string) {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(repo)) {
    throw new StorageError("This campaign needs operator-assisted relocation.", 503);
  }
  return path.join(campaignRoot(), repo);
}

// The operator may only edit the volume while the server is stopped. The
// application never creates links. Reject symlinks and hard-linked files alike.
export function checkedPath(base: string, relative: string) {
  const invalid = () => new StorageError("Unsafe campaign path.", 400);
  const parts = relative.split("/");
  if (relative.includes("\\") || relative.includes("\0") || parts.some(part =>
      !part || part === "." || part === ".." || part.startsWith(".campaignrepo-tmp-"))) throw invalid();
  let current = base;
  if (fs.realpathSync(base) !== base || !fs.lstatSync(base).isDirectory()) throw invalid();
  for (const [i, part] of parts.entries()) {
    current = path.join(current, part);
    const stat = fs.lstatSync(current, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory() && !(i === parts.length - 1 && stat.isFile() && stat.nlink === 1)) throw invalid();
  }
  return current;
}
