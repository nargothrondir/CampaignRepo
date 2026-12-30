import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { getCampaign } from "@/lib/db";
import { readVersion } from "@/lib/local-write";
import { campaignDirectory } from "@/lib/local-path";
import { campaignGraph } from "@/lib/campaign-graph";

export const dynamic = "force-dynamic";

// A single bounded entry for an unchanged local manager view. The writer
// advances this process-local version on every attempted file transaction.
// External edits require a stopped server. Never cache a player projection.
let lastGraph: { key: string; body: string } | undefined;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const campaign = getCampaign(user.id, Number(id));
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const headers = { "Cache-Control": "private, no-store", "Content-Type": "application/json" };
    const playerView = new URL(req.url).searchParams.get("mode") === "player";
    const local = !playerView && campaign.storageBackend === "local" && (campaign.role === "owner" || campaign.role === "gm");
    const directory = local ? campaignDirectory(campaign.repo) : null;
    const version = directory ? readVersion(directory, campaign.id) : null;
    const key = JSON.stringify([directory, campaign.id, campaign.role, version]);
    if (directory && lastGraph?.key === key) return new Response(lastGraph.body, {headers});
    const body = JSON.stringify(await campaignGraph(campaign, user.id, playerView));
    if (directory && version === readVersion(directory, campaign.id) && Buffer.byteLength(body) <= 4 * 1024 * 1024) {
      lastGraph = {key, body};
    }
    return new Response(body, {headers});
  } catch {
    return NextResponse.json({ error: "Graph unavailable." }, { status: 503 });
  }
}
