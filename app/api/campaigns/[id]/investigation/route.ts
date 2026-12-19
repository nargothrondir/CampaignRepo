import { currentUser } from "@/lib/auth";
import { getCampaign, getDb } from "@/lib/db";
import { boardView, changeBoard, commands, readBoard, type Command } from "@/lib/investigation";
import { campaignDirectory } from "@/lib/local-path";
import { readVersion } from "@/lib/local-write";
import { publishedNodes } from "@/lib/campaign-graph";
import { loadPlayerPages, playerBoardKey } from "@/lib/player-pages";

export const dynamic = "force-dynamic";

function reply(status: number, body: unknown = { ok: status === 200 }) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function board(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const viewer = await currentUser();
    if (!viewer || viewer.mustChangePassword) return reply(403);
    const campaign = getCampaign(viewer.id, Number(id));
    if (!campaign) return reply(404);

    const method = req.method;
    let command: Command | undefined;
    if (method !== "GET" && method !== "HEAD") {
      if (method !== "POST" && method !== "PUT" && method !== "DELETE") return reply(405);
      // A draft from an old tab must never post as the next signed-in account.
      if (req.headers.get("X-Board-Viewer") !== String(viewer.id)) return reply(409);
      if (Number(req.headers.get("Content-Length")) > 32768) return reply(413);
      const parsed = commands[method].safeParse(await req.json().catch(() => null));
      if (!parsed.success) return reply(400);
      command = parsed.data;
    }

    // Even GMs use only the currently published IDs on the players' board.
    const directory = campaign.storageBackend === "local" ? campaignDirectory(campaign.repo) : null;
    const version = directory && readVersion(directory, campaign.id);
    const pages = await loadPlayerPages(campaign, viewer.id);
    const active = await currentUser();
    if (!active || active.id !== viewer.id || active.mustChangePassword) return reply(403);
    const publicId = new Map(pages.map(page => [playerBoardKey(page), page.slug]));
    if (publicId.size !== pages.length) return reply(503);
    const run = getDb().transaction(() => {
      if (directory && version !== readVersion(directory, campaign.id)) return reply(503);
      const view = boardView(campaign.id, viewer.id, publicId);
      if (!view) return reply(404);
      return command ? reply(changeBoard(view, command)) : reply(200, { ...readBoard(view), nodes: publishedNodes(campaign.id, pages) });
    });
    return command ? run.immediate() : run.deferred();
  } catch {
    return reply(503);
  }
}

export { board as GET, board as POST, board as PUT, board as DELETE };
