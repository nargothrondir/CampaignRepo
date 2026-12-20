import { isReadOnly } from "@/lib/maintenance";
import { NextRequest, NextResponse } from "next/server";
import { getCampaignRole, getDb } from "@/lib/db";
import { playerRoute } from "@/lib/permissions";

export const config = { runtime: "nodejs", matcher: ["/((?!_next/static/|icon.png$|manifest.webmanifest$|sw.js$).*)"] };

function guard(req: NextRequest) {
  const { method, headers } = req;
  const raw = req.nextUrl.pathname;
  const deny = (status: number) => NextResponse.json({ error: status === 404 ? "Not found" : "Request denied" }, { status });
  if (/%(?:2f|5c|00|25)/i.test(raw)) return deny(400);
  let path: string;
  try { path = decodeURIComponent(raw).replace(/\/$/, "") || "/"; } catch { return deny(400); }
  // Browser-only sign-out. Never forward a mutation to a route during maintenance.
  if (isReadOnly() && path === "/api/auth/logout" && method === "POST" &&
      headers.get("accept")?.includes("text/html") && headers.get("sec-fetch-site") !== "cross-site" &&
      process.env.APP_URL && headers.get("origin") === new URL(process.env.APP_URL).origin) {
    const response = new NextResponse(null, { status: 303, headers: { Location: "/login", "Clear-Site-Data": '"cache"' } });
    response.cookies.delete("campaignrepo_session");
    return response;
  }
  if (isReadOnly() && (method !== "GET" && method !== "HEAD" ||
      /^\/api\/(?:github|mcp|tokens|auth\/oauth)(?:\/|$)/i.test(path))) {
    return NextResponse.json({ error: "Read-only maintenance", code: "READ_ONLY" },
      { status: 503, headers: { "Retry-After": "30" } });
  }
  if (path === "/api/health/live" || path === "/api/health/ready") return NextResponse.next();
  const api = path.startsWith("/api/");
  const mcp = path === "/api/mcp";
  const mutation = method !== "GET" && method !== "HEAD";
  if (/^\/(?:api\/)?(?:register|site|share|public-media|ai-settings|auth\/register|_next\/image)(?:\/|$)/i.test(path)
    || (/^\/api\/auth\/oauth\//i.test(path) && path !== "/api/auth/oauth/providers")
    || (/^\/api\/github\//i.test(path) && process.env.CAMPAIGNREPO_GITHUB !== "1")
    || (/^\/api\/(?:mcp|tokens)(?:\/|$)/i.test(path) && process.env.CAMPAIGNREPO_MCP !== "1")) return deny(404);
  if (mutation) {
    if (!api) return deny(405);
    const length = headers.get("content-length");
    if (headers.has("transfer-encoding") || (!length && method !== "DELETE")) return deny(411);
    const max = path.endsWith("/media") ? 12 * 1024 * 1024 : 2 * 1024 * 1024;
    if (length && (!/^\d+$/.test(length) || Number(length) > max)) return deny(413);
    if (!mcp || headers.has("origin")) {
      const host = headers.get("host") || "";
      const origin = process.env.APP_URL ? new URL(process.env.APP_URL).origin :
        /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) ? "http://" + host : "";
      if (!origin || headers.get("origin") !== origin || headers.get("sec-fetch-site") === "cross-site") return deny(403);
    }
  }
  if (mcp || ["/", "/login", "/api/auth/login", "/api/auth/logout", "/api/auth/oauth/providers"].includes(path)) return NextResponse.next();
  const campaign = /^\/(api\/)?(campaigns|campaign-media)\/([^/]+)(?:\/(.*))?$/i.exec(path);
  if (!api && !campaign && !/^\/(?:dashboard|admin|invite|change-password)(?:\/|$)/i.test(path)) return NextResponse.next();
  const session = req.cookies.get("campaignrepo_session")?.value;
  const user = session && getDb().prepare(`SELECT u.id,u.mustChangePassword,u.isAdmin FROM sessions s
    JOIN users u ON u.id=s.userId WHERE s.token=? AND s.expiresAt>CURRENT_TIMESTAMP AND u.disabled=0`)
    .get(session) as { id: number; mustChangePassword: number; isAdmin: number } | undefined;
  const data = api || campaign?.[2] === "campaign-media";
  const redirect = (to: string) => NextResponse.redirect(new URL(to, process.env.APP_URL || req.url));
  if (!user) return data ? deny(401) : redirect("/login");
  if (user.mustChangePassword && path !== "/change-password" && path !== "/api/auth/change-password") {
    return data ? deny(403) : redirect("/change-password");
  }
  if (/^\/(?:api\/)?admin(?:\/|$)/i.test(path) && !user.isAdmin) return deny(403);
  if (campaign) {
    const [, , kind, id, sub = ""] = campaign;
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return deny(404);
    const role = getCampaignRole(user.id, Number(id));
    if (!role || !["owner", "gm", "player"].includes(role)) return deny(404);
    if (kind === "campaign-media") return mutation ? deny(405) : NextResponse.next();
    const stagedImport = api && sub === "imports/foundry" && process.env.CAMPAIGNREPO_IMPORTS === "1";
    if (!stagedImport && /^(?:public|ai|ai-settings|ai-chat|fork-proposals|imports|tools\/import)(?:\/|$)|\/share$/i.test(sub)
      || (sub === "migrate-to-github" && process.env.CAMPAIGNREPO_GITHUB !== "1")) return deny(404);
    if (role === "player" && !playerRoute(sub, method, api)) return deny(403);
    if (role !== "owner" && /^(?:export|migrate-to-github|setup|repair)$/.test(sub)) return deny(403);
  }
  return NextResponse.next();
}

export function middleware(req: NextRequest) {
  const id = crypto.randomUUID();
  try {
    const response = guard(req);
    if (isReadOnly()) response.headers.set("X-CampaignRepo-Read-Only", "1");
    response.headers.set("X-Request-Id", id);
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Frame-Options", "DENY");
    if (!req.nextUrl.pathname.startsWith("/api/") && !req.nextUrl.pathname.startsWith("/campaign-media/")) {
      response.headers.set("Content-Security-Policy", "base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'");
    }
    if (response.status >= 400) console.warn(JSON.stringify({event:"request_denied",id,status:response.status}));
    return response;
  } catch {
    console.error(JSON.stringify({event:"request_guard_failed",id}));
    return new NextResponse(null, {status:503,headers:{"Cache-Control":"no-store"}});
  }
}
