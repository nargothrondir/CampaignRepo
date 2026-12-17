import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { getCampaign, getDb } from "@/lib/db";
import {
  commitFiles, createRepo, getBranchTreeSha, getRawFile, getRepositoryTreeEntries,
  getViewer, isGitHubAppConnection, requirePrivateRepo, validRepository, type CommitFile
} from "@/lib/github";
import { campaignDirectory, checkedPath } from "@/lib/local-path";
import { readVersion } from "@/lib/local-write";
import { parseRepoInput } from "@/lib/repo";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  mode: z.enum(["create", "connect"]),
  repo: z.string().min(1),
  owner: z.string().optional(),
  branch: z.string().default("main"),
  private: z.literal(true).optional(),
  confirm: z.boolean().default(false),
  digest: z.string().length(64).optional()
}).strict();

const failure = (error: string, status: number) => NextResponse.json({ error }, { status });

// Only the portable content tree and README leave the machine. Derived
// indexes are rebuilt against Git blob IDs. Do not follow links, skip
// unreadable files or silently reinterpret unknown bytes as UTF-8.
async function snapshot(base: string) {
  const files: CommitFile[] = [];
  const hashes = new Map<string, string>();
  let total = 0;
  const max = Number(process.env.CAMPAIGNREPO_MAX_MIGRATION_BYTES || 32 * 1024 * 1024);
  if (!Number.isSafeInteger(max) || max <= 0) throw new Error();
  async function visit(path: string) {
    const full = checkedPath(base, path);
    const stat = await fs.lstat(full);
    if (stat.isDirectory()) {
      for (const name of (await fs.readdir(full)).sort()) {
        if (name.toLowerCase() === ".ai-config.json" || (path === "wiki/search" && name === "index.json")) continue;
        if ((name.startsWith(".") && name !== ".gitkeep") ||
            /^(?:credentials|secrets?|id_rsa|id_ed25519)(?:\.|$)|\.(?:pem|key|sqlite|pfx|age)$/i.test(name)) throw new Error();
        await visit(path + "/" + name);
      }
      return;
    }
    total += stat.size;
    if (total > max || files.length >= 4096) throw new Error();
    const bytes = await fs.readFile(full);
    hashes.set(path, createHash("sha256").update(bytes).digest("hex"));
    files.push({path, content: bytes.toString("base64"), encoding: "base64", expectedSha: null});
  }
  await visit("README.md");
  await visit("wiki");
  if (!hashes.has("wiki/campaign.yaml")) throw new Error();
  return {files, hashes};
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (process.env.CAMPAIGNREPO_GITHUB !== "1") return failure("Not found", 404);
  const user = await requireUser();
  const id = Number((await params).id);
  const campaign = getCampaign(user.id, id);
  if (!campaign) return failure("Not found", 404);
  if (campaign.role !== "owner") return failure("Only the owner can move a campaign.", 403);
  if (campaign.storageBackend !== "local") return failure("Local campaign required.", 409);
  const token = user.githubToken;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!token || !parsed.success) return failure("Check private GitHub destination settings.", 400);
  const input = parsed.data;
  const create = input.mode === "create";
  if (create && isGitHubAppConnection(token)) return failure("Creating a repository requires a user token.", 400);
  try {
    const target = create
      ? {owner: (await getViewer(token)).login, repo: input.repo, branch: input.branch}
      : {...parseRepoInput(input.owner || "", input.repo), branch: input.branch};
    const {owner, repo, branch} = target;
    if (!validRepository(owner, repo, branch)) return failure("Invalid repository.", 400);
    const db = getDb();
    const base = campaignDirectory(campaign.repo);
    const version = readVersion(base, id);
    function checkSource() {
      if (readVersion(base, id) !== version || !db.prepare(`
        SELECT 1 FROM campaigns c JOIN campaign_memberships m ON m.campaignId=c.id
        JOIN users u ON u.id=m.userId
        WHERE c.id=? AND c.storageBackend='local' AND c.localPath=? AND m.role='owner'
          AND m.userId=? AND u.disabled=0 AND u.mustChangePassword=0 AND u.githubToken=?
          AND NOT EXISTS (SELECT 1 FROM campaign_page_cache WHERE campaignId=c.id AND dirty=1)
          AND NOT EXISTS (SELECT 1 FROM page_conflicts WHERE campaignId=c.id)
          AND NOT EXISTS (SELECT 1 FROM campaigns WHERE storageBackend='github'
                           AND lower(owner)=lower(?) AND lower(repo)=lower(?))
      `).get(id, base, user.id, token, owner, repo)) throw new Error();
    }
    checkSource();
    const {files, hashes} = await snapshot(base);
    const destination = `${owner}/${repo}@${branch}`;
    let remoteId = create ? null : await requirePrivateRepo(token, target);
    let head = create ? null : await getBranchTreeSha(token, target);
    const digest = createHash("sha256").update(JSON.stringify([id, input.mode, destination, remoteId, head, [...hashes]])).digest("hex");
    checkSource();
    if (!input.confirm) return NextResponse.json({destination, inventory: [...hashes.keys()], digest});
    if (digest !== input.digest) return failure("Source or destination changed. Preview again.", 409);

    if (create) {
      const created = await createRepo(token, repo, true);
      if (created.owner.login !== owner || created.name !== repo || created.default_branch !== branch) throw new Error();
      remoteId = await requirePrivateRepo(token, target);
      head = await getBranchTreeSha(token, target);
    }
    if (!head || !remoteId) throw new Error();
    // New auto-initialized repositories have a placeholder README. Never
    // combine two campaign histories or upload into a repository with workflows.
    const tree = await getRepositoryTreeEntries(token, target);
    if (tree.some(e => e.path !== "README.md" || e.type !== "blob" || e.mode !== "100644")) {
      return failure("Choose a private repository initialized only with a placeholder README.", 409);
    }
    files[0].expectedSha = tree[0]?.sha ?? null;
    checkSource();
    const result = await commitFiles(token, target, files, "CampaignRepo: migrate private campaign", {
      remoteId, base: head.commitSha,
      async verify(commit) {
        for (const [path, hash] of hashes) {
          const {bytes} = await getRawFile(token, {...target, branch: commit}, path);
          if (createHash("sha256").update(new Uint8Array(bytes)).digest("hex") !== hash) throw new Error();
        }
        if (await requirePrivateRepo(token, target) !== remoteId) throw new Error();
        checkSource();
      }
    });
    if (!result || await requirePrivateRepo(token, target) !== remoteId ||
        (await getBranchTreeSha(token, target)).commitSha !== result.commit) throw new Error();
    db.transaction(() => {
      checkSource();
      // Keep localPath and the complete on-disk source for offline rollback.
      db.prepare("UPDATE campaigns SET storageBackend='github', owner=?, repo=?, branch=? WHERE id=?").run(owner, repo, branch, id);
      db.prepare("DELETE FROM campaign_page_cache WHERE campaignId=? AND dirty=0").run(id);
      db.prepare("DELETE FROM campaign_page_cache_state WHERE campaignId=?").run(id);
      db.prepare(`INSERT INTO pending_jobs(campaignId,kind,dueAt,revision) VALUES (?,'rebuild',?,1)
                  ON CONFLICT(campaignId,kind) DO UPDATE SET revision=revision+1,dueAt=excluded.dueAt`).run(id,Date.now());
    }).immediate();
    return NextResponse.json({ok:true, ...target, pushed:result.files, skipped:0, errors:[]});
  } catch {
    return failure("Could not verify migration. Local storage retained. Inspect the destination before retrying.", 409);
  }
}
