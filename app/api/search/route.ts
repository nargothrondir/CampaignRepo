import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { searchAuthorized } from "@/lib/authorized-search";
import { getCampaign } from "@/lib/db";
import { isMutedPage, loadMutedTags } from "@/lib/muted-tags";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await requireUser();
  const url = new URL(req.url);
  const q = url.searchParams.get("q") || "";
  const campaignId = url.searchParams.get("campaignId");
  const mode = url.searchParams.get("mode") === "player" ? "player" : "gm";
  const includeMuted = url.searchParams.get("includeMuted") === "1";
  const id = campaignId === null ? undefined : Number(campaignId);
  if (id !== undefined && (!Number.isSafeInteger(id) || id < 1)) {
    return NextResponse.json({ error: "Invalid campaign." }, { status: 400 });
  }
  // A muted tag is a display preference, never authorization.
  const campaign = id === undefined ? null : getCampaign(user.id, id);
  const muted = campaign && !includeMuted
    ? await loadMutedTags(campaign, user.githubToken).catch(() => [] as string[]) : [];
  try {
    const results = await searchAuthorized(user.id, q, id, mode);
    const visible = results.filter(row => !isMutedPage(row.tags.split(/\s+/), row.category, muted));
    return NextResponse.json({ results: visible, mutedHidden: results.length - visible.length },
      { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Search unavailable." }, { status: 503 });
  }
}
