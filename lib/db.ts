import { isReadOnly } from "@/lib/maintenance";
import { mayManageMember } from "@/lib/permissions";
import { migrate, schemaVersion } from "@/lib/migrations";
import Database from "better-sqlite3";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { slugify } from "@/lib/slug";
import type { AiConfig, ApiToken, Campaign, CampaignInvite, CampaignMembership, CampaignRole, SearchDocument, User } from "@/lib/types";

const dataDir = path.join(process.cwd(), "data");
// CAMPAIGNREPO_DB lets tests point at an in-memory (":memory:") database.
const dbPath = process.env.CAMPAIGNREPO_DB || path.join(dataDir, "campaignrepo.sqlite");

const reader = isReadOnly();
if (reader && dbPath === ":memory:") throw new Error("Maintenance requires an existing database.");
if (!reader && dbPath !== ":memory:" && fs.lstatSync(dbPath + ".maintenance", { throwIfNoEntry: false })) {
  throw new Error("Writer fenced for maintenance.");
}
if (!reader && dbPath !== ":memory:" && !process.env.CAMPAIGNREPO_DB) fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });

// Opening a WAL database even with SQLITE_OPEN_READONLY can create sidecars.
if (reader) {
  const fd = fs.openSync(dbPath, "r");
  try {
    const modes = Buffer.alloc(2);
    if (fs.readSync(fd, modes, 0, 2, 18) !== 2 || modes[0] !== 1 || modes[1] !== 1 ||
        ["-wal", "-shm", "-journal"].some(suffix => fs.lstatSync(dbPath + suffix, { throwIfNoEntry: false }))) {
      throw new Error("Use a clean rollback-journal maintenance snapshot.");
    }
  } finally {
    fs.closeSync(fd);
  }
}
const db = new Database(dbPath, { timeout: 10000, readonly: reader, fileMustExist: reader });
db.pragma("busy_timeout = 10000");

db.pragma("foreign_keys = ON");
if (reader) {
  db.pragma("query_only = ON");
  if (db.pragma("user_version", { simple: true }) !== schemaVersion) {
    throw new Error("Maintenance snapshot requires the current schema.");
  }
} else {
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = FULL");
  migrate(db);
}

export function getDb() {
  return db;
}

export function getAppSetting(key: string) {
  const row = db.prepare("SELECT value FROM app_settings WHERE key = ?").get(key) as { value: string } | undefined;
  return row?.value || "";
}

export function setAppSettings(settings: Record<string, string | undefined | null>) {
  const stmt = db.prepare(
    `INSERT INTO app_settings (key, value, updatedAt) VALUES (?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = CURRENT_TIMESTAMP`
  );
  const write = db.transaction((items: Array<[string, string]>) => {
    for (const [key, value] of items) stmt.run(key, value);
  });
  write(Object.entries(settings).map(([key, value]) => [key, value || ""]));
}

export function publicUser(row: any): User | null {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    githubToken: row.githubToken,
    googleId: row.googleId,
    githubId: row.githubId,
    avatarUrl: row.avatarUrl,
    authProvider: row.authProvider,
    mustChangePassword: Boolean(row.mustChangePassword),
    isAdmin: Boolean(row.isAdmin),
    disabled: Boolean(row.disabled),
    createdAt: row.createdAt
  };
}

export function getUserById(id: number) {
  return publicUser(db.prepare("SELECT * FROM users WHERE id = ?").get(id));
}

export function getUserIdByEmail(email: string): number | undefined {
  const row = db.prepare("SELECT id FROM users WHERE lower(email) = lower(?)").get(email) as { id: number } | undefined;
  return row?.id;
}

function hashApiToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/** Mint a personal access token for MCP/API use. Returns the plaintext once. */
export function createApiToken(userId: number, name: string, campaignId: number, scope: "read" | "write" = "read"): { id: number; name: string; token: string } {
  const role = getCampaignRole(userId, campaignId);
  if (!role || (scope === "write" && role === "player")) throw new Error("Forbidden");
  const label = name.trim() || "MCP token";
  const token = `crepo_${crypto.randomBytes(24).toString("hex")}`;
  const info = db.prepare("INSERT INTO api_tokens (userId,name,tokenHash,campaignId,scope,expiresAt) VALUES (?,?,?,?,?,datetime('now','+30 days'))").run(userId,label,hashApiToken(token),campaignId,scope);
  return { id: Number(info.lastInsertRowid), name: label, token };
}

export function listApiTokens(userId: number): ApiToken[] {
  return db.prepare("SELECT id, name, createdAt, lastUsedAt, campaignId, scope, expiresAt FROM api_tokens WHERE userId = ? ORDER BY createdAt DESC").all(userId) as ApiToken[];
}

export function revokeApiToken(userId: number, id: number) {
  db.prepare("DELETE FROM api_tokens WHERE id = ? AND userId = ?").run(id, userId);
}

export function getUserByApiToken(token: string) {
  const hash = hashApiToken(token);
  const row = db.prepare(`SELECT u.*, t.campaignId, t.scope FROM api_tokens t
    JOIN users u ON u.id=t.userId
    JOIN campaign_memberships m ON m.userId=u.id AND m.campaignId=t.campaignId
    WHERE t.tokenHash=? AND u.disabled=0 AND u.mustChangePassword=0 AND t.expiresAt>CURRENT_TIMESTAMP
      AND (t.scope='read' OR (t.scope='write' AND m.role IN ('gm','owner')))`).get(hash) as
    (User & { campaignId: number; scope: "read" | "write" }) | undefined;
  if (!row) return null;
  if (!reader) db.prepare("UPDATE api_tokens SET lastUsedAt=CURRENT_TIMESTAMP WHERE tokenHash=?").run(hash);
  return { ...publicUser(row)!, campaignId: row.campaignId, scope: row.scope };
}

export function getUserAiSettings(userId: number): AiConfig {
  const row = db.prepare("SELECT endpoint, model, apiKey FROM user_ai_settings WHERE userId = ?").get(userId) as AiConfig | undefined;
  return row || {};
}

export function setUserAiSettings(userId: number, config: AiConfig): AiConfig {
  const existing = getUserAiSettings(userId);
  const next = {
    endpoint: config.endpoint ?? existing.endpoint ?? "",
    model: config.model ?? existing.model ?? "",
    apiKey: config.apiKey !== undefined ? (config.apiKey.startsWith("••") ? (existing.apiKey || "") : config.apiKey) : (existing.apiKey || "")
  };
  db.prepare(
    `INSERT INTO user_ai_settings (userId, endpoint, model, apiKey, updatedAt)
     VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(userId) DO UPDATE SET
       endpoint = excluded.endpoint,
       model = excluded.model,
       apiKey = excluded.apiKey,
       updatedAt = CURRENT_TIMESTAMP`
  ).run(userId, next.endpoint, next.model, next.apiKey);
  return next;
}

export type PublicSiteRow = {
  campaignId: number;
  slug: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  clones: number;
  description: string | null;
  tags: string[];
  ratingTotal: number;
  ratingCount: number;
  ratingAverage: number;
  communityKind: string;
  contributionGuidelines: string | null;
};

function normalizePublicSlug(value?: string | null) {
  const clean = slugify(value || "").toLowerCase();
  // slugify() now yields "" for unusable input, so the old "untitled"
  // sentinel check is gone — a link genuinely named "untitled" is fine.
  if (!clean) return "";
  if (clean.length < 3) throw new Error("Public link name must be at least 3 characters.");
  if (clean === "site" || clean === "api" || clean === "dashboard" || clean === "campaigns") {
    throw new Error("That public link name is reserved.");
  }
  return clean;
}

function randomPublicSlug() {
  return `pub_${crypto.randomBytes(9).toString("hex")}`;
}

function assertPublicSlugAvailable(slug: string, campaignId: number) {
  const owner = db.prepare("SELECT campaignId FROM public_sites WHERE lower(slug) = lower(?)").get(slug) as { campaignId: number } | undefined;
  if (owner && owner.campaignId !== campaignId) throw new Error("That public link name is already taken.");
}

/** The published-site record for a campaign, if one has ever been created. */
export function getPublicSite(campaignId: number): PublicSiteRow | null {
  const row = db.prepare("SELECT * FROM public_sites WHERE campaignId = ?").get(campaignId) as
    | (Omit<PublicSiteRow, "enabled" | "tags" | "ratingAverage"> & { enabled: number; tags: string })
    | undefined;
  return row ? {
    ...row,
    updatedAt: row.updatedAt || row.createdAt,
    enabled: Boolean(row.enabled),
    tags: JSON.parse(row.tags || "[]") as string[],
    ratingAverage: row.ratingCount ? row.ratingTotal / row.ratingCount : 0
  } : null;
}

/** Resolve a public share slug to its campaign — only when the site is enabled. */
export function getPublicSlugForCampaign(campaignId: number): string | null {
  const row = db.prepare("SELECT slug FROM public_sites WHERE campaignId = ? AND enabled = 1").get(campaignId) as { slug: string } | undefined;
  return row?.slug ?? null;
}

export function getCampaignByIdPublic(campaignId: number): Campaign | null {
  return (db.prepare("SELECT * FROM campaigns WHERE id = ?").get(campaignId) as Campaign | undefined) || null;
}

export function getPublicSiteCampaign(slug: string): Campaign | null {
  return (
    (db
      .prepare(
        `SELECT campaigns.* FROM public_sites
         JOIN campaigns ON campaigns.id = public_sites.campaignId
         WHERE public_sites.slug = ? AND public_sites.enabled = 1`
      )
      .get(slug) as Campaign | undefined) || null
  );
}

/** Every enabled public campaign, for the public discovery gallery (no auth). */
export function listPublicSites(): {
  slug: string;
  name: string;
  gameType: string;
  clones: number;
  publishedAt: string;
  updatedAt: string;
  description: string | null;
  tags: string[];
  ratingAverage: number;
  ratingCount: number;
  communityKind: string;
  contributionGuidelines: string | null;
}[] {
  const rows = db
    .prepare(
      `SELECT public_sites.slug AS slug, campaigns.name AS name, campaigns.gameType AS gameType,
              public_sites.clones AS clones, public_sites.createdAt AS publishedAt,
              COALESCE(public_sites.updatedAt, public_sites.createdAt) AS updatedAt,
              public_sites.description AS description,
              public_sites.tags AS tags,
              public_sites.ratingTotal AS ratingTotal,
              public_sites.ratingCount AS ratingCount,
              public_sites.communityKind AS communityKind,
              public_sites.contributionGuidelines AS contributionGuidelines
       FROM public_sites
       JOIN campaigns ON campaigns.id = public_sites.campaignId
       WHERE public_sites.enabled = 1
       ORDER BY public_sites.updatedAt DESC, public_sites.clones DESC, campaigns.name COLLATE NOCASE`
    )
    .all() as {
      slug: string;
      name: string;
      gameType: string;
      clones: number;
      publishedAt: string;
      updatedAt: string;
      description: string | null;
      tags: string;
      ratingTotal: number;
      ratingCount: number;
      communityKind: string;
      contributionGuidelines: string | null;
    }[];
  return rows.map((r) => ({
    ...r,
    tags: JSON.parse(r.tags || "[]") as string[],
    ratingAverage: r.ratingCount ? r.ratingTotal / r.ratingCount : 0
  }));
}

export function getPublicSiteBySlug(slug: string): PublicSiteRow | null {
  const row = db.prepare("SELECT * FROM public_sites WHERE slug = ? AND enabled = 1").get(slug) as
    | (Omit<PublicSiteRow, "enabled" | "tags" | "ratingAverage"> & { enabled: number; tags: string })
    | undefined;
  return row ? {
    ...row,
    updatedAt: row.updatedAt || row.createdAt,
    enabled: Boolean(row.enabled),
    tags: JSON.parse(row.tags || "[]") as string[],
    ratingAverage: row.ratingCount ? row.ratingTotal / row.ratingCount : 0
  } : null;
}

export function updatePublicSiteDescription(userId: number, campaignId: number, description: string | null) {
  if (!canManageCampaign(userId, campaignId)) throw new Error("Forbidden");
  db.prepare("UPDATE public_sites SET description = ?, updatedAt = CURRENT_TIMESTAMP WHERE campaignId = ?").run(description || null, campaignId);
}

export function updatePublicSiteTags(userId: number, campaignId: number, tags: string[]) {
  if (!canManageCampaign(userId, campaignId)) throw new Error("Forbidden");
  const clean = tags.map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 10);
  db.prepare("UPDATE public_sites SET tags = ?, updatedAt = CURRENT_TIMESTAMP WHERE campaignId = ?").run(JSON.stringify(clean), campaignId);
}

export function updatePublicSiteCommunity(userId: number, campaignId: number, communityKind: string, contributionGuidelines: string | null) {
  if (!canManageCampaign(userId, campaignId)) throw new Error("Forbidden");
  const allowed = new Set(["campaign", "template", "starter", "system-pack"]);
  const kind = allowed.has(communityKind) ? communityKind : "campaign";
  db.prepare("UPDATE public_sites SET communityKind = ?, contributionGuidelines = ?, updatedAt = CURRENT_TIMESTAMP WHERE campaignId = ?")
    .run(kind, contributionGuidelines || null, campaignId);
}

export function ratePublicSite(slug: string, rating: number): PublicSiteRow | null {
  const clean = Math.max(1, Math.min(5, Math.round(rating)));
  db.prepare("UPDATE public_sites SET ratingTotal = ratingTotal + ?, ratingCount = ratingCount + 1 WHERE slug = ? AND enabled = 1").run(clean, slug);
  return getPublicSiteBySlug(slug);
}

/** Bump a published world's clone counter (drives most-cloned discovery). */
export function incrementCloneCount(campaignId: number) {
  db.prepare("UPDATE public_sites SET clones = clones + 1, updatedAt = CURRENT_TIMESTAMP WHERE campaignId = ?").run(campaignId);
}

/** Publish (or re-enable) a campaign's public site. Mints a stable random slug on first publish unless a custom slug is requested. */
export function publishCampaign(userId: number, campaignId: number, requestedSlug?: string | null): PublicSiteRow {
  if (!canManageCampaign(userId, campaignId)) throw new Error("Forbidden");
  const existing = getPublicSite(campaignId);
  const slug = normalizePublicSlug(requestedSlug);
  if (slug) assertPublicSlugAvailable(slug, campaignId);
  if (existing) {
    db.prepare("UPDATE public_sites SET slug = ?, enabled = 1, updatedAt = CURRENT_TIMESTAMP WHERE campaignId = ?").run(slug || existing.slug, campaignId);
    return getPublicSite(campaignId)!;
  }
  db.prepare("INSERT INTO public_sites (campaignId, slug, enabled, updatedAt) VALUES (?, ?, 1, CURRENT_TIMESTAMP)").run(campaignId, slug || randomPublicSlug());
  return getPublicSite(campaignId)!;
}

/** Take a campaign's public site offline without discarding its slug. */
export function unpublishCampaign(userId: number, campaignId: number) {
  if (!canManageCampaign(userId, campaignId)) throw new Error("Forbidden");
  db.prepare("UPDATE public_sites SET enabled = 0, updatedAt = CURRENT_TIMESTAMP WHERE campaignId = ?").run(campaignId);
}

/** Rotate the share slug, invalidating any previously shared public URL. */
export function rotatePublicSlug(userId: number, campaignId: number, requestedSlug?: string | null): PublicSiteRow {
  if (!canManageCampaign(userId, campaignId)) throw new Error("Forbidden");
  const slug = normalizePublicSlug(requestedSlug) || randomPublicSlug();
  assertPublicSlugAvailable(slug, campaignId);
  const existing = getPublicSite(campaignId);
  if (!existing) return publishCampaign(userId, campaignId, slug);
  db.prepare("UPDATE public_sites SET slug = ?, updatedAt = CURRENT_TIMESTAMP WHERE campaignId = ?").run(slug, campaignId);
  return getPublicSite(campaignId)!;
}

export function listUsers() {
  const users = db
    .prepare(
      `SELECT users.id, users.email, users.name, users.mustChangePassword, users.isAdmin, users.disabled, users.createdAt,
        COUNT(DISTINCT campaign_memberships.campaignId) AS campaignCount
       FROM users
       LEFT JOIN campaign_memberships ON campaign_memberships.userId = users.id
       GROUP BY users.id
       ORDER BY users.createdAt DESC`
    )
    .all() as Array<User & { campaignCount: number }>;
  const campaigns = db
    .prepare(
      `SELECT campaign_memberships.userId, campaign_memberships.role, campaigns.id, campaigns.name, campaigns.owner, campaigns.repo
       FROM campaign_memberships
       JOIN campaigns ON campaigns.id = campaign_memberships.campaignId
       ORDER BY campaigns.name`
    )
    .all() as Array<{ userId: number; role: CampaignRole; id: number; name: string; owner: string; repo: string }>;
  const byUser = new Map<number, Array<{ id: number; name: string; owner: string; repo: string; role: CampaignRole }>>();
  for (const campaign of campaigns) {
    const list = byUser.get(campaign.userId) || [];
    list.push({ id: campaign.id, name: campaign.name, owner: campaign.owner, repo: campaign.repo, role: campaign.role });
    byUser.set(campaign.userId, list);
  }
  return users.map((user) => ({ ...user, campaigns: byUser.get(user.id) || [] }));
}

export function createManualUser(email: string, name: string, passwordHash: string, isAdmin = false) {
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = name.trim();
  if (!cleanEmail || !cleanName) throw new Error("Name and email are required.");
  const existing = db.prepare("SELECT id FROM users WHERE lower(email) = ?").get(cleanEmail) as { id: number } | undefined;
  if (existing) throw new Error("An account with that email already exists.");
  const info = db
    .prepare("INSERT INTO users (email, name, passwordHash, mustChangePassword, isAdmin, disabled) VALUES (?, ?, ?, 1, ?, 0)")
    .run(cleanEmail, cleanName, passwordHash, isAdmin ? 1 : 0);
  return Number(info.lastInsertRowid);
}

export function listAllCampaignsForAdmin() {
  return db
    .prepare("SELECT id, name, owner, repo, gameType, createdAt FROM campaigns ORDER BY name, owner, repo")
    .all() as Array<Pick<Campaign, "id" | "name" | "owner" | "repo" | "gameType" | "createdAt">>;
}

export function setUserDisabled(adminUserId: number, userId: number, disabled: boolean) {
  if (adminUserId === userId && disabled) throw new Error("You cannot disable your own account.");
  db.transaction(() => {
    db.prepare("UPDATE users SET disabled = ? WHERE id = ?").run(disabled ? 1 : 0, userId);
    if (disabled) revokeCredentials(userId);
  }).immediate();
}

function revokeCredentials(userId: number) {
  db.prepare("DELETE FROM sessions WHERE userId = ?").run(userId);
  db.prepare("DELETE FROM api_tokens WHERE userId = ?").run(userId);
}

export function setUserAdmin(adminUserId: number, userId: number, isAdmin: boolean) {
  if (adminUserId === userId && !isAdmin) throw new Error("You cannot remove your own global admin access.");
  db.prepare("UPDATE users SET isAdmin = ? WHERE id = ?").run(isAdmin ? 1 : 0, userId);
}

export function updateUserIdentity(userId: number, email: string, name: string) {
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = name.trim();
  if (!cleanEmail || !cleanName) throw new Error("Name and email are required.");
  const existing = db.prepare("SELECT id FROM users WHERE lower(email) = ? AND id != ?").get(cleanEmail, userId) as { id: number } | undefined;
  if (existing) throw new Error("Another user already has that email.");
  const info = db.prepare("UPDATE users SET email = ?, name = ? WHERE id = ?").run(cleanEmail, cleanName, userId);
  if (info.changes === 0) throw new Error("User not found.");
}

export type OAuthProvider = "google" | "github";

export function upsertOAuthUser(input: {
  provider: OAuthProvider;
  providerId: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
  githubToken?: string | null;
}) {
  const email = input.email.trim().toLowerCase();
  const name = input.name.trim() || email.split("@")[0] || "CampaignRepo user";
  if (!email || !input.providerId.trim()) throw new Error("OAuth provider did not return a usable account.");
  const providerColumn = input.provider === "google" ? "googleId" : "githubId";
  const existingByProvider = db.prepare(`SELECT * FROM users WHERE ${providerColumn} = ?`).get(input.providerId) as any;
  const existingByEmail = db.prepare("SELECT * FROM users WHERE lower(email) = lower(?)").get(email) as any;
  const existing = existingByProvider || existingByEmail;
  if (existing?.disabled) throw new Error("This account is disabled.");

  if (existing) {
    db.prepare(
      `UPDATE users SET
         ${providerColumn} = ?,
         name = COALESCE(NULLIF(?, ''), name),
         avatarUrl = COALESCE(?, avatarUrl),
         authProvider = CASE WHEN authProvider = 'local' THEN ? ELSE authProvider END,
         githubToken = COALESCE(?, githubToken)
       WHERE id = ?`
    ).run(
      input.providerId,
      name,
      input.avatarUrl || null,
      input.provider,
      input.githubToken || null,
      existing.id
    );
    return publicUser(db.prepare("SELECT * FROM users WHERE id = ?").get(existing.id))!;
  }

  const passwordHash = bcrypt.hashSync(crypto.randomBytes(32).toString("hex"), 12);
  const info = db.prepare(
    `INSERT INTO users (email, name, passwordHash, githubToken, googleId, githubId, avatarUrl, authProvider, mustChangePassword)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
  ).run(
    email,
    name,
    passwordHash,
    input.githubToken || null,
    input.provider === "google" ? input.providerId : null,
    input.provider === "github" ? input.providerId : null,
    input.avatarUrl || null,
    input.provider
  );
  return publicUser(db.prepare("SELECT * FROM users WHERE id = ?").get(info.lastInsertRowid))!;
}

export function resetUserPassword(userId: number, passwordHash: string) {
  db.transaction(() => {
    db.prepare("UPDATE users SET passwordHash = ?, mustChangePassword = 1 WHERE id = ?").run(passwordHash, userId);
    revokeCredentials(userId);
  }).immediate();
}

export function getCampaign(userId: number, campaignId: number): Campaign | null {
  return (
    db
      .prepare(
        `SELECT campaigns.id, campaigns.userId, campaigns.name, campaigns.owner, campaigns.repo, campaigns.branch,
                campaigns.gameType, campaigns.storageBackend, campaigns.forkOf, campaigns.createdAt, campaign_memberships.role
         FROM campaigns
         JOIN campaign_memberships ON campaign_memberships.campaignId = campaigns.id
         WHERE campaign_memberships.userId = ? AND campaigns.id = ?`
      )
      .get(userId, campaignId) as Campaign | undefined
  ) || null;
}

/** Campaign row without a user context — for background jobs (sync/rebuild sweeps). */
export function getCampaignRowById(campaignId: number): Campaign | null {
  return ((db.prepare("SELECT * FROM campaigns WHERE id = ?").get(campaignId) as Campaign | undefined) || null);
}

export function getCampaignRepositoryToken(campaignId: number) {
  const row = db
    .prepare(
      `SELECT users.githubToken
       FROM campaigns
       JOIN campaign_memberships ON campaign_memberships.campaignId = campaigns.id
       JOIN users ON users.id = campaign_memberships.userId
       WHERE campaigns.id = ?
         AND users.disabled = 0 AND users.mustChangePassword = 0
         AND users.githubToken IS NOT NULL AND users.githubToken != ''
         AND campaign_memberships.role = 'owner'
       LIMIT 1`
    )
    .get(campaignId) as { githubToken?: string | null } | undefined;
  return row?.githubToken || null;
}

export function listCampaigns(userId: number): Campaign[] {
  return db
    .prepare(
      `SELECT campaigns.id, campaigns.userId, campaigns.name, campaigns.owner, campaigns.repo, campaigns.branch,
                campaigns.gameType, campaigns.storageBackend, campaigns.forkOf, campaigns.createdAt, campaign_memberships.role
       FROM campaigns
       JOIN campaign_memberships ON campaign_memberships.campaignId = campaigns.id
       WHERE campaign_memberships.userId = ?
       ORDER BY campaigns.createdAt DESC`
    )
    .all(userId) as Campaign[];
}

export function getCampaignRole(userId: number, campaignId: number): CampaignRole | null {
  const row = db.prepare("SELECT role FROM campaign_memberships WHERE userId = ? AND campaignId = ?").get(userId, campaignId) as { role: CampaignRole } | undefined;
  return row?.role || null;
}

export function canManageCampaign(userId: number, campaignId: number) {
  const role = getCampaignRole(userId, campaignId);
  return role === "owner" || role === "gm";
}

/** Disconnect a campaign from CampaignRepo (owner only). The GitHub repo is untouched. */
export function removeCampaign(userId: number, campaignId: number) {
  if (getCampaignRole(userId, campaignId) !== "owner") throw new Error("Only the campaign owner can remove it.");
  const tx = db.transaction(() => {
    if (db.prepare("SELECT 1 FROM campaign_page_cache WHERE campaignId=? AND dirty=1").get(campaignId)
        || db.prepare("SELECT 1 FROM page_conflicts WHERE campaignId=?").get(campaignId)
        || db.prepare("SELECT 1 FROM write_operations WHERE campaignId=? AND state <> 'applied'").get(campaignId)) {
      throw new Error("Resolve pending edits and conflicts before disconnecting.");
    }
    db.prepare("DELETE FROM write_operations WHERE campaignId=?").run(campaignId);
    db.prepare("DELETE FROM pending_jobs WHERE campaignId=?").run(campaignId);
    db.prepare("DELETE FROM api_tokens WHERE campaignId=?").run(campaignId);
    db.prepare("DELETE FROM page_shares WHERE campaignId=?").run(campaignId);
    db.prepare("DELETE FROM page_watches WHERE campaignId=?").run(campaignId);
    db.prepare("DELETE FROM notifications WHERE campaignId=?").run(campaignId);
    db.prepare("DELETE FROM campaign_page_cache WHERE campaignId = ?").run(campaignId);
    db.prepare("DELETE FROM campaign_page_cache_state WHERE campaignId = ?").run(campaignId);
    db.prepare("DELETE FROM search_index WHERE campaignId = ?").run(campaignId);
    db.prepare("DELETE FROM campaign_memberships WHERE campaignId = ?").run(campaignId);
    db.prepare("DELETE FROM imports WHERE campaignId = ?").run(campaignId);
    db.prepare("DELETE FROM campaign_invites WHERE campaignId = ?").run(campaignId);
    db.prepare("DELETE FROM public_sites WHERE campaignId = ?").run(campaignId);
    db.prepare("DELETE FROM campaigns WHERE id = ?").run(campaignId);
  });
  tx();
}

export function listCampaignMembers(userId: number, campaignId: number): CampaignMembership[] {
  if (!canManageCampaign(userId, campaignId)) return [];
  return db
    .prepare(
      `SELECT campaign_memberships.*, users.email, users.name
       FROM campaign_memberships
       JOIN users ON users.id = campaign_memberships.userId
       WHERE campaign_memberships.campaignId = ?
       ORDER BY CASE campaign_memberships.role WHEN 'owner' THEN 0 WHEN 'gm' THEN 1 ELSE 2 END, users.name`
    )
    .all(campaignId) as CampaignMembership[];
}

function requireMemberPermission(actorId: number, campaignId: number, targetId: number, next?: CampaignRole) {
  if (!mayManageMember(getCampaignRole(actorId, campaignId), getCampaignRole(targetId, campaignId), next)) {
    throw new Error("Forbidden");
  }
}

export function addCampaignMember(actorId: number, campaignId: number, email: string, role: CampaignRole) {
  if (!canManageCampaign(actorId, campaignId)) throw new Error("Forbidden");
  const user = db.prepare("SELECT id FROM users WHERE lower(email)=lower(?) AND disabled=0").get(email) as { id: number } | undefined;
  if (!user) throw new Error("No active account exists for that email.");
  requireMemberPermission(actorId, campaignId, user.id, role);
  if (getCampaignRole(user.id, campaignId)) throw new Error("Already a member");
  db.prepare("INSERT INTO campaign_memberships (campaignId,userId,role) VALUES (?,?,?)").run(campaignId,user.id,role);
}

export function updateCampaignMember(actorId: number, campaignId: number, targetId: number, role: CampaignRole) {
  requireMemberPermission(actorId, campaignId, targetId, role);
  db.prepare("UPDATE campaign_memberships SET role=? WHERE campaignId=? AND userId=?").run(role,campaignId,targetId);
}

export function removeCampaignMember(actorId: number, campaignId: number, targetId: number) {
  requireMemberPermission(actorId, campaignId, targetId);
  db.transaction(() => {
    for (const table of ["api_tokens", "notifications", "page_watches", "campaign_memberships"]) {
      db.prepare(`DELETE FROM ${table} WHERE campaignId=? AND userId=?`).run(campaignId,targetId);
    }
    db.prepare("UPDATE campaign_invites SET revokedAt=CURRENT_TIMESTAMP WHERE campaignId=? AND createdBy=?").run(campaignId,targetId);
  })();
}

export function getMemberGroups(campaignId: number, userId: number): string[] {
  const row = db.prepare("SELECT groups FROM campaign_memberships WHERE campaignId = ? AND userId = ?").get(campaignId, userId) as { groups?: string } | undefined;
  try { return JSON.parse(row?.groups || "[]"); } catch { return []; }
}

export function setMemberGroups(adminUserId: number, campaignId: number, memberUserId: number, groups: string[]) {
  requireMemberPermission(adminUserId, campaignId, memberUserId);
  db.prepare("UPDATE campaign_memberships SET groups = ? WHERE campaignId = ? AND userId = ?").run(JSON.stringify(groups), campaignId, memberUserId);
}

/**
 * Single-owner transfer: make `newOwnerUserId` the campaign owner and demote any
 * current owner to GM. Authorization (current owner) is enforced
 * by the caller — never expose this to a plain GM. The new owner must already be
 * a member of the campaign.
 */
export function transferCampaignOwnership(campaignId: number, newOwnerUserId: number) {
  if (!getCampaignRole(newOwnerUserId, campaignId)) {
    throw new Error("The new owner must already be a member of the campaign.");
  }
  const run = db.transaction(() => {
    db.prepare("UPDATE campaign_memberships SET role = 'gm' WHERE campaignId = ? AND role = 'owner'").run(campaignId);
    db.prepare("UPDATE campaign_memberships SET role = 'owner' WHERE campaignId = ? AND userId = ?").run(campaignId, newOwnerUserId);
    db.prepare("UPDATE campaigns SET userId = ? WHERE id = ?").run(newOwnerUserId, campaignId);
  });
  run();
}

export function createCampaignInvite(adminUserId: number, campaignId: number, role: Exclude<CampaignRole, "owner">) {
  if (!mayManageMember(getCampaignRole(adminUserId,campaignId), null, role)) throw new Error("Forbidden");
  const token = `invite_${crypto.randomBytes(24).toString("hex")}`;
  const info = db
    .prepare("INSERT INTO campaign_invites (campaignId, token, role, createdBy) VALUES (?, ?, ?, ?)")
    .run(campaignId, token, role, adminUserId);
  return db.prepare("SELECT * FROM campaign_invites WHERE id = ?").get(info.lastInsertRowid) as CampaignInvite;
}

export function listCampaignInvites(adminUserId: number, campaignId: number): CampaignInvite[] {
  if (!canManageCampaign(adminUserId, campaignId)) return [];
  return db
    .prepare(
      `SELECT campaign_invites.*, users.name AS createdByName
       FROM campaign_invites
       JOIN users ON users.id = campaign_invites.createdBy
       WHERE campaign_invites.campaignId = ? AND (campaign_invites.role='player' OR ?='owner')
       ORDER BY campaign_invites.createdAt DESC`
    )
    .all(campaignId, getCampaignRole(adminUserId, campaignId)) as CampaignInvite[];
}

export function revokeCampaignInvite(adminUserId: number, campaignId: number, inviteId: number) {
  if (!canManageCampaign(adminUserId, campaignId)) throw new Error("Forbidden");
  db.prepare("UPDATE campaign_invites SET revokedAt = CURRENT_TIMESTAMP WHERE id = ? AND campaignId = ? AND acceptedAt IS NULL AND (role='player' OR ?='owner')").run(inviteId, campaignId, getCampaignRole(adminUserId, campaignId));
}

export function getCampaignInvite(token: string) {
  return (
    db
      .prepare(
        `SELECT campaign_invites.*, campaigns.name AS campaignName, campaigns.owner, campaigns.repo, campaigns.gameType
         FROM campaign_invites
         JOIN campaigns ON campaigns.id = campaign_invites.campaignId
         WHERE campaign_invites.token = ?`
      )
      .get(token) as
      | (CampaignInvite & { campaignName: string; owner: string; repo: string; gameType: string })
      | undefined
  );
}

export function acceptCampaignInvite(userId: number, token: string) {
  const invite = getCampaignInvite(token);
  if (!invite || invite.revokedAt || invite.acceptedAt) throw new Error("Invite is no longer active.");
  const tx = db.transaction(() => {
    if (!db.prepare("SELECT 1 FROM users WHERE id=? AND disabled=0 AND mustChangePassword=0").get(invite.createdBy)) throw new Error("Invite is no longer active.");
    requireMemberPermission(invite.createdBy, invite.campaignId, userId, invite.role);
    if (getCampaignRole(userId, invite.campaignId)) throw new Error("Already a member");
    db.prepare("INSERT INTO campaign_memberships (campaignId,userId,role) VALUES (?,?,?)").run(invite.campaignId,userId,invite.role);
    db.prepare("UPDATE campaign_invites SET acceptedAt = CURRENT_TIMESTAMP, acceptedBy = ? WHERE id = ?").run(userId, invite.id);
  });
  tx();
  return invite;
}

export function upsertSearchDocuments(campaignId: number, docs: SearchDocument[]) {
  const deleteStmt = db.prepare("DELETE FROM search_index WHERE campaignId = ?");
  const insertStmt = db.prepare(`
    INSERT INTO search_index (
      id, campaignId, campaignName, slug, title, category, summary, tags, aliases,
      visibility, approvalStatus, text, playerText, links, backlinks, keyLinks
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const tx = db.transaction(() => {
    deleteStmt.run(campaignId);
    for (const doc of docs) {
      insertStmt.run(
        doc.id,
        doc.campaignId,
        doc.campaignName,
        doc.slug,
        doc.title,
        doc.category,
        doc.summary,
        doc.tags.join(" "),
        doc.aliases.join(" "),
        doc.visibility,
        doc.approvalStatus,
        doc.text,
        doc.playerText,
        doc.links.join(" "),
        doc.backlinks.join(" "),
        doc.keyLinks.join(" ")
      );
    }
  });
  tx();
}

export function deleteSearchDocument(campaignId: number, slug: string) {
  db.prepare("DELETE FROM search_index WHERE campaignId = ? AND slug = ?").run(campaignId, slug);
}

export type Notification = {
  id: number;
  userId: number;
  campaignId: number | null;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
};

export function createNotifications(userIds: number[], campaignId: number | null, type: string, title: string, body: string, link: string) {
  const insert = db.prepare("INSERT INTO notifications (userId, campaignId, type, title, body, link) VALUES (?, ?, ?, ?, ?, ?)");
  const tx = db.transaction((ids: number[]) => {
    for (const uid of ids) insert.run(uid, campaignId, type, title, body, link);
  });
  tx(userIds);
}

export function listNotifications(userId: number, limit = 30): Notification[] {
  return db.prepare("SELECT * FROM notifications WHERE userId = ? AND EXISTS (SELECT 1 FROM campaign_memberships m WHERE m.userId=notifications.userId AND m.campaignId=notifications.campaignId AND m.role IN ('owner','gm')) ORDER BY createdAt DESC LIMIT ?").all(userId, limit) as Notification[];
}

export function countUnreadNotifications(userId: number): number {
  const row = db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE userId = ? AND readAt IS NULL AND EXISTS (SELECT 1 FROM campaign_memberships m WHERE m.userId=notifications.userId AND m.campaignId=notifications.campaignId AND m.role IN ('owner','gm'))").get(userId) as { n: number };
  return row.n;
}

export function markNotificationRead(userId: number, notificationId: number) {
  db.prepare("UPDATE notifications SET readAt = CURRENT_TIMESTAMP WHERE id = ? AND userId = ?").run(notificationId, userId);
}

export function markAllNotificationsRead(userId: number, campaignId?: number) {
  if (campaignId !== undefined) {
    db.prepare("UPDATE notifications SET readAt = CURRENT_TIMESTAMP WHERE userId = ? AND campaignId = ? AND readAt IS NULL").run(userId, campaignId);
  } else {
    db.prepare("UPDATE notifications SET readAt = CURRENT_TIMESTAMP WHERE userId = ? AND readAt IS NULL").run(userId);
  }
}

export function getCampaignGmUserIds(campaignId: number): number[] {
  const rows = db.prepare("SELECT userId FROM campaign_memberships WHERE campaignId = ? AND role IN ('owner', 'gm')").all(campaignId) as { userId: number }[];
  return rows.map((r) => r.userId);
}

export function getCampaignMemberUsers(campaignId: number): { id: number; name: string; email: string }[] {
  return db.prepare(
    `SELECT users.id, users.name, users.email
     FROM campaign_memberships
     JOIN users ON users.id = campaign_memberships.userId
     WHERE campaign_memberships.campaignId = ?`
  ).all(campaignId) as { id: number; name: string; email: string }[];
}

export function isWatchingPage(userId: number, campaignId: number, slug: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM page_watches WHERE userId = ? AND campaignId = ? AND slug = ?").get(userId, campaignId, slug));
}

export function togglePageWatch(userId: number, campaignId: number, slug: string): boolean {
  const existing = db.prepare("SELECT 1 FROM page_watches WHERE userId = ? AND campaignId = ? AND slug = ?").get(userId, campaignId, slug);
  if (existing) {
    db.prepare("DELETE FROM page_watches WHERE userId = ? AND campaignId = ? AND slug = ?").run(userId, campaignId, slug);
    return false;
  }
  db.prepare("INSERT OR IGNORE INTO page_watches (userId, campaignId, slug) VALUES (?, ?, ?)").run(userId, campaignId, slug);
  return true;
}

export function getPageWatcherUserIds(campaignId: number, slug: string): number[] {
  const rows = db.prepare("SELECT userId FROM page_watches WHERE campaignId = ? AND slug = ?").all(campaignId, slug) as { userId: number }[];
  return rows.map((r) => r.userId);
}

export type ForkProposal = {
  id: number;
  fromCampaignId: number;
  fromCampaignName?: string;
  toPublicSlug: string;
  title: string;
  description: string | null;
  pages: string[];
  status: "pending" | "accepted" | "rejected";
  createdBy: number;
  createdByName?: string;
  createdAt: string;
  respondedAt: string | null;
};

export function createForkProposal(
  fromCampaignId: number, toPublicSlug: string, title: string, description: string | null, pages: string[], createdBy: number
): number {
  const result = db.prepare(
    "INSERT INTO fork_proposals (fromCampaignId, toPublicSlug, title, description, pages, createdBy) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(fromCampaignId, toPublicSlug, title, description, JSON.stringify(pages), createdBy);
  return result.lastInsertRowid as number;
}

export function getForkProposalsForSource(toPublicSlug: string): ForkProposal[] {
  const rows = db.prepare(
    `SELECT fp.*, c.name AS fromCampaignName, u.name AS createdByName
     FROM fork_proposals fp
     LEFT JOIN campaigns c ON c.id = fp.fromCampaignId
     LEFT JOIN users u ON u.id = fp.createdBy
     WHERE fp.toPublicSlug = ?
     ORDER BY fp.createdAt DESC`
  ).all(toPublicSlug) as Array<ForkProposal & { fromCampaignName: string; createdByName: string }>;
  return rows.map((r) => ({ ...r, pages: JSON.parse(r.pages as unknown as string) }));
}

export function getForkProposalsFromCampaign(fromCampaignId: number): ForkProposal[] {
  const rows = db.prepare(
    "SELECT * FROM fork_proposals WHERE fromCampaignId = ? ORDER BY createdAt DESC"
  ).all(fromCampaignId) as ForkProposal[];
  return rows.map((r) => ({ ...r, pages: JSON.parse(r.pages as unknown as string) }));
}

export function updateForkProposalStatus(id: number, status: "accepted" | "rejected"): void {
  db.prepare("UPDATE fork_proposals SET status = ?, respondedAt = CURRENT_TIMESTAMP WHERE id = ?").run(status, id);
}

export type SearchHit = {
  id: string; campaignId: number; campaignName: string; slug: string; title: string;
  category: string; summary: string; tags: string; aliases: string; visibility: string; approvalStatus: string;
};

// Search plain terms only. Never accept user-provided FTS column selectors or expressions.
export function searchTerms(input: string) {
  return input.slice(0, 512).trim().split(/\s+/).filter(Boolean).slice(0, 32)
    .map(term => '"' + term.replace(/"/g, '""') + '"').join(" ");
}

/** The persisted FTS corpus includes GM material. Only managers may query it. */
export function searchDocs(userId: number, query: string, campaignId?: number, mode: "gm" | "player" = "gm"): SearchHit[] {
  if (mode === "player") return [];
  const ids = listCampaigns(userId)
    .filter(c => (campaignId === undefined || c.id === campaignId) && (c.role === "owner" || c.role === "gm"))
    .map(c => c.id);
  if (!ids.length) return [];
  const terms = searchTerms(query);
  const table = terms ? "search_index(?)" : "search_index";
  // FTS5 rank depends on the entire corpus, including other campaigns.
  return db.prepare(`SELECT id, campaignId, campaignName, slug, title, category, summary, tags, aliases, visibility, approvalStatus
    FROM ${table} WHERE campaignId IN (${ids.map(() => "?").join(",")})
    ORDER BY title, campaignId, slug LIMIT 50`).all(...(terms ? [terms] : []), ...ids) as SearchHit[];
}

// === Page share links ===

export type ShareKind = "page" | "quest";
export type PageShare = { id: number; token: string; campaignId: number; slug: string; kind: ShareKind; createdBy: number; expiresAt: string | null; createdAt: string };

export function createPageShare(userId: number, campaignId: number, slug: string, expiresAt?: string | null, kind: ShareKind = "page"): PageShare {
  if (!canManageCampaign(userId, campaignId)) throw new Error("Forbidden");
  const token = crypto.randomBytes(18).toString("base64url");
  db.prepare(
    "INSERT INTO page_shares (token, campaignId, slug, kind, createdBy, expiresAt) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(token, campaignId, slug, kind, userId, expiresAt ?? null);
  return db.prepare("SELECT * FROM page_shares WHERE token = ?").get(token) as PageShare;
}

export function getPageShare(token: string): PageShare | null {
  const row = db.prepare("SELECT * FROM page_shares WHERE token = ?").get(token) as PageShare | undefined;
  if (!row) return null;
  if (row.expiresAt && new Date(row.expiresAt) < new Date()) return null;
  return row;
}

export function listPageShares(userId: number, campaignId: number, slug: string, kind: ShareKind = "page"): PageShare[] {
  if (!canManageCampaign(userId, campaignId)) return [];
  return db.prepare("SELECT * FROM page_shares WHERE campaignId = ? AND slug = ? AND kind = ? ORDER BY createdAt DESC").all(campaignId, slug, kind) as PageShare[];
}

export function revokePageShare(userId: number, token: string): void {
  const row = db.prepare("SELECT * FROM page_shares WHERE token = ?").get(token) as PageShare | undefined;
  if (!row) return;
  if (!canManageCampaign(userId, row.campaignId)) throw new Error("Forbidden");
  db.prepare("DELETE FROM page_shares WHERE token = ?").run(token);
}

