import { NextResponse } from "next/server";
import { readPublicationSource, publicIdentity } from "@/lib/player-pages";
import { portraitPath } from "@/lib/portrait";
import { requireUser } from "@/lib/auth";
import { getCampaign } from "@/lib/db";
import { getStorageAdapter, isNotFoundError } from "@/lib/storage";
import { mediaResponseHeaders } from "@/lib/media-response";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ id: string; path: string[] }> }) {
  const user = await requireUser();
  const { id, path } = await params;
  const campaign = getCampaign(user.id, Number(id));
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const storage = getStorageAdapter(campaign);
  if (!storage) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const cleanParts = path.filter(Boolean);
  if (!cleanParts.length || cleanParts.some((part) => part === "." || part === ".." || part.includes("/") || part.includes("\\"))) {
    return NextResponse.json({ error: "Invalid media path" }, { status: 400 });
  }
  try {
    const masked = cleanParts[0] === "~portrait";
    if (masked) {
      const identity = cleanParts[1]?.replace(/\.jpg$/, "");
      if (cleanParts.length !== 2 || !identity || !publicIdentity.test(identity)) return new NextResponse(null, {status:404});
      const matches = (await readPublicationSource(storage, campaign.id)).filter(({frontmatter: fm}) =>
        fm.playerId === identity && fm.playerName && fm.visibility === "players" && fm.approvalStatus === "approved");
      const cover = matches.length === 1 && portraitPath(matches[0].frontmatter.cover);
      if (!cover) return new NextResponse(null, {status:404});
      cleanParts.splice(0, cleanParts.length, ...cover.split("/"));
    }
    const fileName = cleanParts[cleanParts.length - 1];
    const mediaPath = `wiki/media/${cleanParts.join("/")}`;
    if (masked || campaign.role === "player") {
      const grants = JSON.parse((await storage.getTextFile("wiki/media/media.json")).text);
      const grant = grants[mediaPath];
      if (mediaPath === "wiki/media/media.json" || grant?.playerVisible !== true || !grant.publishedSha) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
      }
      const current = await storage.getContent(mediaPath);
      if (!current.sha || grant.publishedSha !== current.sha || !getCampaign(user.id, Number(id))) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
      }
      return new NextResponse(Uint8Array.from(Buffer.from(current.content, "base64")), {
        headers: mediaResponseHeaders(fileName, undefined, "private, no-store")
      });
    }
    const file = await storage.getRawFile(mediaPath);
    if (getCampaign(user.id, Number(id))?.role !== campaign.role) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return new NextResponse(file.bytes, { headers: mediaResponseHeaders(fileName, file.contentType, "private, no-store") });
  } catch (error) {
    if (isNotFoundError(error)) return NextResponse.json({ error: "Not found" }, { status: 404 });
    throw error;
  }
}
