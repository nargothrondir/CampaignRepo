import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { canManageCampaign, getCampaign } from "@/lib/db";
import { foundryInput, stageFoundry } from "@/lib/foundry-stage";
import { scheduleSearchIndexRebuild } from "@/lib/search";
import { getStorageAdapter, StorageError } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (process.env.CAMPAIGNREPO_IMPORTS !== "1") return new Response(null, {status:404});
  const user = await requireUser();
  const campaign = getCampaign(user.id, Number((await params).id));
  if (!campaign) return Response.json({error:"Not found"}, {status:404});
  if (!canManageCampaign(user.id, campaign.id)) return Response.json({error:"Forbidden"}, {status:403});
  try {
    const storage = getStorageAdapter(campaign);
    if (!storage?.isLocal) return Response.json({error:"Local storage required"}, {status:409});
    const input = foundryInput.parse(await req.json().catch(() => null));
    const { review, items, changes } = await stageFoundry(storage, campaign.id, input);
    const live = await requireUser();
    if (live.id !== user.id || !canManageCampaign(live.id, campaign.id)) {
      return Response.json({error:"Forbidden"}, {status:403});
    }
    if (input.action === "preview") return Response.json({review, items, applied:false});
    if (!input.review || (changes.length && input.review !== review) || items.some(i => i.status === "conflict")) {
      return Response.json({error:"Resolve conflicts and review the current batch.", items, applied:false}, {status:409});
    }
    if (changes.length) {
      await storage.commitFiles(changes, "CampaignRepo: apply reviewed Foundry drafts");
      scheduleSearchIndexRebuild(campaign);
    }
    return Response.json({review, items, applied:true});
  } catch (error) {
    const status = error instanceof z.ZodError ? 400 : error instanceof StorageError ? error.status : 503;
    return Response.json({error:status === 400 ? "Invalid or unsupported Foundry document." : "Import unavailable. Preview again before retrying."}, {status});
  }
}
