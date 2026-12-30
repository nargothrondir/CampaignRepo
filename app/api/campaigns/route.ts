import fs from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { campaignDirectory } from "@/lib/local-path";
import { LocalFolderAdapter } from "@/lib/storage-local";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { clientCampaign } from "@/lib/permissions";
import { getCampaign, getDb, listCampaigns, removeCampaign } from "@/lib/db";
import { createRepo, initializeRepo, isGitHubAppConnection, requirePrivateRepo } from "@/lib/github";
import { parseRepoInput } from "@/lib/repo";
import { gameTypes } from "@/lib/templates";

import type { Campaign } from "@/lib/types";

export const dynamic = "force-dynamic";

const createSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("create"),
    name: z.string().min(1),
    repo: z.string().optional(),
    private: z.literal(true).default(true),
    branch: z.string().default("main"),
    gameType: z.enum(gameTypes as [string, ...string[]])
  }),
  z.object({
    mode: z.literal("connect"),
    name: z.string().min(1),
    owner: z.string().optional(),
    repo: z.string().optional(),
    branch: z.string().default("main"),
    gameType: z.enum(gameTypes as [string, ...string[]])
  }),
  z.object({
    mode: z.literal("local"),
    name: z.string().trim().min(1).max(200),
    gameType: z.enum(gameTypes as [string, ...string[]])
  }).strict()
]);

const deleteSchema = z.object({ id: z.number().int().positive() });

export async function GET() {
  const user = await requireUser();
  return NextResponse.json({ campaigns: listCampaigns(user.id).map(clientCampaign) });
}

export async function DELETE(req: Request) {
  const user = await requireUser();
  const { id } = deleteSchema.parse(await req.json());
  try {
    removeCampaign(user.id, id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not remove campaign." }, { status: 400 });
  }
}

export async function POST(req: Request) {
  const user = await requireUser();
  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid campaign settings." }, { status: 400 });
  const input = parsed.data;

  if (input.mode === "local") {
    const repo = randomUUID();
    const directory = campaignDirectory(repo);
    const db = getDb();
    try {
      await fs.mkdir(directory, { mode: 0o700 });
      // Prepare privately before publishing the campaign and its owner together.
      await new LocalFolderAdapter(directory).initializeRepo({
        id: 0, userId: user.id, name: input.name, gameType: input.gameType as Campaign["gameType"],
        owner: "local", repo, branch: "local", storageBackend: "local", createdAt: new Date().toISOString()
      });
      const campaign = db.transaction(() => {
        const result = db.prepare(`
          INSERT INTO campaigns (userId, name, owner, repo, branch, gameType, storageBackend, localPath)
          VALUES (?, ?, 'local', ?, 'local', ?, 'local', ?)
        `).run(user.id, input.name, repo, input.gameType, directory);
        db.prepare("INSERT INTO campaign_memberships (campaignId, userId, role) VALUES (?, ?, 'owner')").run(result.lastInsertRowid, user.id);
        return getCampaign(user.id, Number(result.lastInsertRowid));
      }).immediate();
      return NextResponse.json({ campaign });
    } catch {
      // Leave the private directory for operator inspection on ambiguous I/O errors.
      return NextResponse.json({ error: "Could not initialize campaign storage." }, { status: 503 });
    }
  }

  if (process.env.CAMPAIGNREPO_GITHUB !== "1") return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!user.githubToken) return NextResponse.json({ error: "Connect GitHub first." }, { status: 400 });
  let { owner, repo } = parseRepoInput((input as any).owner || "", (input as any).repo || "");
  let branch = (input as any).branch || "main";
  try {
    if (input.mode === "create") {
      if (isGitHubAppConnection(user.githubToken)) {
        return NextResponse.json({ error: "GitHub App access can connect existing repos. To create repos from CampaignRepo, connect a manual GitHub token fallback." }, { status: 400 });
      }
      const created = await createRepo(user.githubToken, (input as any).repo || input.name, (input as any).private ?? true);
      owner = created.owner.login;
      repo = created.name;
      branch = created.default_branch || "main";
    }
    if (!owner || !repo) return NextResponse.json({ error: "Owner and repo are required." }, { status: 400 });
    const target = {owner, repo, branch};
    const remoteId = await requirePrivateRepo(user.githubToken, target);
    const db = getDb();
    function checkUnassigned() {
      if (db.prepare("SELECT 1 FROM campaigns WHERE storageBackend='github' AND lower(owner)=lower(?) AND lower(repo)=lower(?)")
        .get(owner, repo)) throw new Error();
    }
    checkUnassigned();
    await initializeRepo(user.githubToken, { ...target, name:input.name, gameType:input.gameType as Campaign["gameType"],
      storageBackend:"github", userId:user.id, id:0, createdAt:new Date().toISOString() });
    if (await requirePrivateRepo(user.githubToken, target) !== remoteId) throw new Error();
    const campaign = db.transaction(() => {
      checkUnassigned();
      const result = db.prepare("INSERT INTO campaigns (userId,name,owner,repo,branch,gameType,storageBackend) VALUES (?,?,?,?,?,?,'github')")
        .run(user.id,input.name,owner,repo,branch,input.gameType);
      db.prepare("INSERT INTO campaign_memberships (campaignId,userId,role) VALUES (?,?,'owner')").run(result.lastInsertRowid,user.id);
      return getCampaign(user.id, Number(result.lastInsertRowid));
    }).immediate();
    return NextResponse.json({ campaign });
  } catch {
    return NextResponse.json({error:"Could not verify or initialize private GitHub repository."}, {status:400});
  }
}
