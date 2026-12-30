import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { getCampaign } from "@/lib/db";
import { parsePage, serializePage } from "@/lib/markdown";
import { z } from "zod";
import { loadPlayerPages } from "@/lib/player-pages";
import { campaignGraph } from "@/lib/campaign-graph";
import { searchAuthorized } from "@/lib/authorized-search";
import { gameTypeFromTemplateDirName, templateDirName, categoryIds, defaultFrontmatter, starterBody } from "@/lib/templates";
import { slugify } from "@/lib/slug";
import { scheduleSearchIndexRebuild } from "@/lib/search";
import { upsertPageInCache } from "@/lib/page-cache";
import { getStorageAdapter, isConflictError, isNotFoundError, type StorageAdapter } from "@/lib/storage";
import type { Campaign, CampaignMedia, GameType, WikiTemplate } from "@/lib/types";

export const dynamic = "force-dynamic";

type RpcRequest = {
  jsonrpc?: "2.0";
  id?: string | number;
  method: string;
  params?: any;
};

function rpc(id: RpcRequest["id"], result: unknown) {
  return NextResponse.json({ jsonrpc: "2.0", id, result });
}

function rpcError(id: RpcRequest["id"], code: number, message: string, status = 400) {
  return NextResponse.json({ jsonrpc: "2.0", id, error: { code, message } }, { status });
}

// tools/call results must be MCP content blocks, not raw data.
function toolResult(id: RpcRequest["id"], data: unknown) {
  const text = typeof data === "string" ? data : JSON.stringify(data, null, 2);
  return NextResponse.json({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text }] } });
}

function mediaType(name: string): CampaignMedia["mediaType"] {
  const lower = name.toLowerCase();
  if (/\.(png|jpe?g|gif|webp|svg)$/.test(lower)) return "image";
  if (lower.endsWith(".pdf")) return "pdf";
  if (/\.(mp3|wav|ogg|m4a|flac)$/.test(lower)) return "audio";
  return "other";
}

async function readMediaMetadata(storage: StorageAdapter) {
  try {
    const file = await storage.getTextFile("wiki/media/media.json");
    return JSON.parse(file.text || "{}") as Record<string, { alt?: string; caption?: string; tags?: string[] }>;
  } catch (error) {
    if (isNotFoundError(error)) return {};
    throw error;
  }
}

async function listMcpTemplates(storage: StorageAdapter, campaign: Campaign): Promise<WikiTemplate[]> {
  const rootEntries = await storage.listDirectory("wiki/templates");
  const templates: WikiTemplate[] = [];
  for (const dir of rootEntries.filter((entry) => entry.type === "dir")) {
    const entries = await storage.listDirectory(dir.path);
    for (const entry of entries.filter((item) => item.type === "file" && item.name.endsWith(".md"))) {
      const file = await storage.getTextFile(entry.path);
      const slug = entry.name.replace(/\.md$/, "");
      const page = parsePage(slug, file.text, file.sha);
      templates.push({ slug, path: entry.path, sha: file.sha, gameType: gameTypeFromTemplateDirName(dir.name) as GameType, category: page.frontmatter.category, name: page.frontmatter.name, summary: page.frontmatter.summary, content: page.content });
    }
  }
  return templates.sort((a, b) => `${a.gameType}:${a.category}:${a.name}`.localeCompare(`${b.gameType}:${b.category}:${b.name}`));
}

async function listMcpMedia(storage: StorageAdapter): Promise<CampaignMedia[]> {
  const [entries, metadata] = await Promise.all([storage.listDirectory("wiki/media"), readMediaMetadata(storage)]);
  return entries
    .filter((entry) => entry.type === "file" && entry.name !== ".gitkeep" && entry.path !== "wiki/media/media.json")
    .map((entry) => {
      const type = mediaType(entry.name);
      const itemMetadata = metadata[entry.path] || {};
      return {
        name: entry.name,
        path: entry.path,
        sha: entry.sha,
        size: entry.size,
        mediaType: type,
        alt: itemMetadata.alt,
        caption: itemMetadata.caption,
        tags: itemMetadata.tags || [],
        markdown: type === "image" ? `![${itemMetadata.alt || entry.name}](/wiki/media/${entry.name})` : `[${itemMetadata.alt || entry.name}](/wiki/media/${entry.name})`
      };
    });
}

async function listMcpReviewPages(storage: StorageAdapter) {
  const files = await storage.listDirectoryTextFiles("wiki/pages");
  const pages = files.map((file) => parsePage(file.name.replace(/\.md$/, ""), file.text ?? "", file.sha));
  return pages.filter((page) => page.frontmatter.approvalStatus !== "approved").map((page) => ({
    slug: page.slug,
    name: page.frontmatter.name,
    category: page.frontmatter.category,
    visibility: page.frontmatter.visibility,
    approvalStatus: page.frontmatter.approvalStatus,
    summary: page.frontmatter.summary,
    lastEditedBy: page.frontmatter.lastEditedBy
  }));
}

type Principal = Awaited<ReturnType<typeof requireApiUser>>;

function allowedTools(user: Principal, campaign: Campaign) {
  const tools = new Set(["search_campaign", "search_all_repos", "get_page", "get_campaign_graph"]);
  if (campaign.role === "owner" || campaign.role === "gm") {
    for (const name of ["list_templates", "list_media", "list_review_queue", "get_repo_setup_instructions"]) tools.add(name);
    // A write token may submit private drafts. Approval remains a separate human action.
    if (user.scope === "write") {
      for (const name of ["create_page", "create_pages", "propose_page_update"]) tools.add(name);
    }
  }
  return tools;
}

const draft = z.object({
  name: z.string().trim().min(1).max(180),
  content: z.string().max(100_000).optional(),
  category: z.string().refine(c => categoryIds.some(id => id === c)).default("npc")
});

export async function GET(req: Request) {
  if (process.env.CAMPAIGNREPO_MCP !== "1") return new NextResponse(null, { status: 404 });
  const user = await requireApiUser(req).catch(() => null);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const campaign = getCampaign(user.id, user.campaignId);
  if (!campaign) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return NextResponse.json({
    name: "CampaignRepo MCP",
    resources: [`campaignrepo://campaign/${campaign.id}/pages`],
    tools: [...allowedTools(user, campaign)]
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: Request) {
  if (process.env.CAMPAIGNREPO_MCP !== "1") return new NextResponse(null, { status: 404 });
  // Bound chunked requests too, before parsing an unauthenticated handshake.
  const reader = req.body?.getReader();
  if (!reader) return rpcError(undefined, -32600, "Invalid request");
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > 1024 * 1024) {
      await reader.cancel();
      return rpcError(undefined, -32600, "Request too large", 413);
    }
    chunks.push(value);
  }
  let body: RpcRequest | null;
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { return rpcError(undefined, -32700, "Invalid JSON"); }
  if (!body || typeof body.method !== "string" || (body.id != null && !["number", "string"].includes(typeof body.id))) return rpcError(undefined, -32600, "Invalid request");
  try {
    const response = await dispatch(req, body);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    if (error instanceof z.ZodError) return rpcError(body.id, -32602, "Invalid arguments");
    if (isNotFoundError(error)) return rpcError(body.id, -32004, "Not found", 404);
    if (isConflictError(error)) return rpcError(body.id, -32009, "Revision conflict", 409);
    return rpcError(body.id, -32003, "Operation unavailable", 503);
  }
}

async function dispatch(req: Request, body: RpcRequest) {
  const params = body.params || {};

  // MCP lifecycle: initialize advertises capabilities; the initialized
  // notification needs no response. Both run before auth so a client can
  // complete the handshake, but every data method below requires a user.
  if (body.method === "initialize") {
    return rpc(body.id, {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {}, resources: {} },
      serverInfo: { name: "CampaignRepo MCP", version: "1.0.0" }
    });
  }
  if (body.method === "notifications/initialized" || body.method === "notifications/cancelled") {
    return new NextResponse(null, { status: 202 });
  }

  let user: Awaited<ReturnType<typeof requireApiUser>>;
  try {
    user = await requireApiUser(req);
  } catch {
    return rpcError(body.id, -32001, "Unauthorized", 401);
  }

  const campaign = getCampaign(user.id, user.campaignId);
  if (!campaign) return rpcError(body.id, -32002, "Forbidden", 403);
  const allowed = allowedTools(user, campaign);
  if (body.method === "resources/list") {
    return rpc(body.id, {
      resources: [{ uri: `campaignrepo://campaign/${campaign.id}/pages`, name: campaign.name }]
    });
  }

  if (body.method === "tools/list") {
    const campaignId = { type: "number", description: "Numeric campaign id (the number in the campaign URL)." };
    const obj = (properties: Record<string, unknown>, required: string[]) => ({ type: "object", properties, required });
    return rpc(body.id, {
      tools: [
        { name: "search_campaign", description: "Search one campaign repo.", inputSchema: obj({ campaignId, query: { type: "string" } }, ["campaignId", "query"]) },
        { name: "search_all_repos", description: "Search the campaign authorized by this token.", inputSchema: obj({ query: { type: "string" } }, ["query"]) },
        { name: "get_page", description: "Read a wiki page by slug.", inputSchema: obj({ campaignId, slug: { type: "string" } }, ["campaignId", "slug"]) },
        { name: "create_page", description: "Create a wiki page (lands as unapproved for GM review).", inputSchema: obj({ campaignId, name: { type: "string" }, category: { type: "string", enum: [...categoryIds] }, content: { type: "string", description: "Markdown body. :::gm blocks are GM-only." } }, ["campaignId", "name"]) },
        { name: "create_pages", description: "Create up to 50 unapproved drafts in a single commit.", inputSchema: obj({ campaignId, pages: { type: "array", description: "Pages to create.", items: { type: "object", properties: { name: { type: "string" }, category: { type: "string", enum: [...categoryIds] }, content: { type: "string", description: "Markdown body. :::gm blocks are GM-only." } }, required: ["name"] } } }, ["campaignId", "pages"]) },
        { name: "propose_page_update", description: "Revise a private, unapproved draft using its current revision.", inputSchema: obj({ campaignId, slug: { type: "string" }, expectedSha: { type: "string" }, content: { type: "string" }, frontmatter: { type: "object", additionalProperties: true } }, ["campaignId", "slug", "expectedSha"]) },
        { name: "list_templates", description: "List campaign templates grouped by game type.", inputSchema: obj({ campaignId }, ["campaignId"]) },
        { name: "list_media", description: "List uploaded campaign media and Markdown links.", inputSchema: obj({ campaignId }, ["campaignId"]) },
        { name: "get_campaign_graph", description: "Return relationship graph and timeline data.", inputSchema: obj({ campaignId }, ["campaignId"]) },
        { name: "list_review_queue", description: "List unapproved or rejected pages awaiting GM review.", inputSchema: obj({ campaignId }, ["campaignId"]) },
        { name: "get_repo_setup_instructions", description: "Return instructions for building or repairing a campaign repo.", inputSchema: obj({ campaignId }, ["campaignId"]) }
      ].filter(tool => allowed.has(tool.name))
    });
  }

  if (body.method === "tools/call") {
    const name = params.name;
    const args = params.arguments || {};
    const globalSearch = name === "search_all_repos" && args.campaignId === undefined;
    if (!allowed.has(name) || (!globalSearch && args.campaignId !== campaign.id)) {
      return rpcError(body.id, -32002, "Forbidden", 403);
    }
    if (name === "search_campaign" || name === "search_all_repos") {
      const query = z.string().max(512).parse(args.query);
      return toolResult(body.id, await searchAuthorized(user.id, query, campaign.id));
    }
    if (name === "get_campaign_graph") return toolResult(body.id, await campaignGraph(campaign, user.id));
    const storage = getStorageAdapter(campaign, user.githubToken);
    if (!storage) throw new Error("Storage unavailable");
    if (name === "get_page" || name === "propose_page_update") {
      const slug = z.string().min(1).max(180).regex(/^[\p{L}\p{M}\p{N}_ -]+$/u).parse(args.slug);
      if (campaign.role !== "gm" && campaign.role !== "owner") {
        const page = (await loadPlayerPages(campaign, user.id)).find(p => p.slug === slug);
        if (!page) return rpcError(body.id, -32004, "Not found", 404);
        return toolResult(body.id, page);
      }
      const path = `wiki/pages/${slug}.md`;
      const current = await storage.getTextFile(path);
      if (getCampaign(user.id, campaign.id)?.role !== campaign.role) return rpcError(body.id, -32002, "Forbidden", 403);
      const page = parsePage(slug, current.text, current.sha);
      if (name === "get_page") return toolResult(body.id, page);
      if (!current.sha || args.expectedSha !== current.sha) return rpcError(body.id, -32009, "Revision conflict", 409);
      if (page.frontmatter.visibility !== "gm" || page.frontmatter.approvalStatus !== "unapproved") {
        return rpcError(body.id, -32002, "Only private, unapproved drafts can be revised", 403);
      }
      const content = z.string().max(100_000).optional().parse(args.content) ?? page.content;
      const patch = z.object({
        name: z.string().trim().min(1).max(180).optional(), summary: z.string().max(2000).optional(),
        tags: z.array(z.string().max(100)).max(100).optional(), category: draft.shape.category.optional()
      }).strict().optional().parse(args.frontmatter);
      const fm = { ...page.frontmatter, ...patch, visibility: "gm" as const,
        approvalStatus: "unapproved" as const, lastEditedBy: "AI via MCP" };
      const pageText = serializePage(fm, content);
      const saved = await storage.putFile(path, pageText, "CampaignRepo MCP: propose update", current.sha);
      upsertPageInCache(campaign.id, parsePage(slug, pageText, saved.sha));
      scheduleSearchIndexRebuild(campaign);
      return toolResult(body.id, { ok: true, approvalStatus: "unapproved" });
    }
    if (name === "create_page" || name === "create_pages") {
      const input = z.array(draft).min(1).max(50).parse(name === "create_page" ? [args] : args.pages);
      const slugs = input.map(p => slugify(p.name));
      if (slugs.includes("") || new Set(slugs).size !== input.length) return rpcError(body.id, -32602, "Invalid or duplicate slug");
      const files = input.map((item, index) => {
        const fm = { ...defaultFrontmatter(item.name, item.category, "gm"), approvalStatus: "unapproved" as const, lastEditedBy: "AI via MCP" };
        const content = item.content ?? starterBody(item.name, fm.category, campaign.gameType);
        return { path: `wiki/pages/${slugs[index]}.md`, content: serializePage(fm, content), expectedSha: null };
      });
      const result = await storage.commitFiles(files, "CampaignRepo MCP: create unapproved drafts");
      scheduleSearchIndexRebuild(campaign);
      return toolResult(body.id, name === "create_page" ? { slug: slugs[0], approvalStatus: "unapproved" }
        : { created: files.length, slugs, commit: result?.commit, approvalStatus: "unapproved" });
    }
    if (name === "list_templates") return toolResult(body.id, await listMcpTemplates(storage, campaign));
    if (name === "list_media") return toolResult(body.id, await listMcpMedia(storage));
    if (name === "list_review_queue") return toolResult(body.id, await listMcpReviewPages(storage));
    if (name === "get_repo_setup_instructions") {
      return toolResult(body.id, `Required folders: wiki/pages, wiki/media, wiki/templates/${templateDirName(campaign.gameType)}, wiki/imports/characters, wiki/search/index.json, wiki/campaign.yaml.`);
    }
  }

  return NextResponse.json({ jsonrpc: "2.0", id: body.id, error: { code: -32601, message: "Method not found" } }, { status: 404 });
}
