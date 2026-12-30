import type Database from "better-sqlite3";
import bcrypt from "bcryptjs";

// Only internal schema constants are accepted as SQL identifiers and definitions.
function addColumns(db: Database.Database, table: string, columns: Record<string, string>) {
  const existing = db.pragma(`table_info(${table})`) as { name: string }[];
  for (const [column, definition] of Object.entries(columns)) {
    if (!existing.some(row => row.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function foundation(db: Database.Database) {
  db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    passwordHash TEXT NOT NULL,
    githubToken TEXT,
    googleId TEXT,
    githubId TEXT,
    avatarUrl TEXT,
    authProvider TEXT NOT NULL DEFAULT 'local',
    mustChangePassword INTEGER NOT NULL DEFAULT 0,
    isAdmin INTEGER NOT NULL DEFAULT 0,
    disabled INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    userId INTEGER NOT NULL,
    createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expiresAt TEXT NOT NULL,
    FOREIGN KEY (userId) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS campaigns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId INTEGER NOT NULL,
    name TEXT NOT NULL,
    owner TEXT NOT NULL,
    repo TEXT NOT NULL,
    branch TEXT NOT NULL DEFAULT 'main',
    gameType TEXT NOT NULL,
    createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(userId, owner, repo),
    FOREIGN KEY (userId) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS campaign_memberships (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaignId INTEGER NOT NULL,
    userId INTEGER NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('owner', 'gm', 'player')),
    createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(campaignId, userId),
    FOREIGN KEY (campaignId) REFERENCES campaigns(id),
    FOREIGN KEY (userId) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS campaign_invites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaignId INTEGER NOT NULL,
    token TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK(role IN ('gm', 'player')),
    createdBy INTEGER NOT NULL,
    revokedAt TEXT,
    acceptedAt TEXT,
    acceptedBy INTEGER,
    createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (campaignId) REFERENCES campaigns(id),
    FOREIGN KEY (createdBy) REFERENCES users(id),
    FOREIGN KEY (acceptedBy) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS imports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaignId INTEGER NOT NULL,
    source TEXT NOT NULL,
    sourceId TEXT NOT NULL,
    pageSlug TEXT NOT NULL,
    sourcePath TEXT,
    sourceHash TEXT,
    updatedAt TEXT,
    createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS api_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId INTEGER NOT NULL,
    name TEXT NOT NULL,
    tokenHash TEXT NOT NULL UNIQUE,
    createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    lastUsedAt TEXT,
    FOREIGN KEY (userId) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS user_ai_settings (
    userId INTEGER PRIMARY KEY,
    endpoint TEXT,
    model TEXT,
    apiKey TEXT,
    updatedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (userId) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updatedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS public_sites (
    campaignId INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    enabled INTEGER NOT NULL DEFAULT 1,
    createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (campaignId) REFERENCES campaigns(id)
  );
  CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(
    id UNINDEXED,
    campaignId UNINDEXED,
    campaignName,
    slug UNINDEXED,
    title,
    category,
    summary,
    tags,
    aliases,
    visibility UNINDEXED,
    approvalStatus UNINDEXED,
    text,
    playerText,
    links,
    backlinks,
    keyLinks,
    tokenize='porter'
  );
  CREATE TABLE IF NOT EXISTS campaign_page_cache (
    campaignId INTEGER NOT NULL,
    slug TEXT NOT NULL,
    sha TEXT NOT NULL,
    pageJson TEXT NOT NULL,
    updatedAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (campaignId, slug),
    FOREIGN KEY (campaignId) REFERENCES campaigns(id)
  );
  CREATE TABLE IF NOT EXISTS campaign_page_cache_state (
    campaignId INTEGER PRIMARY KEY,
    refreshedAt TEXT,
    refreshError TEXT,
    FOREIGN KEY (campaignId) REFERENCES campaigns(id)
  );
  `);

  addColumns(db, "users", {
    mustChangePassword: "INTEGER NOT NULL DEFAULT 0",
    isAdmin: "INTEGER NOT NULL DEFAULT 0",
    disabled: "INTEGER NOT NULL DEFAULT 0",
    googleId: "TEXT",
    githubId: "TEXT",
    avatarUrl: "TEXT",
    authProvider: "TEXT NOT NULL DEFAULT 'local'"
  });

  db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS users_google_id_idx ON users(googleId) WHERE googleId IS NOT NULL AND googleId != '';
  CREATE UNIQUE INDEX IF NOT EXISTS users_github_id_idx ON users(githubId) WHERE githubId IS NOT NULL AND githubId != '';
  `);

  addColumns(db, "campaign_page_cache", {
    dirty: "INTEGER NOT NULL DEFAULT 0",
    lastSyncedSha: "TEXT",
    lastSyncError: "TEXT"
  });

  db.exec(`
  CREATE TABLE IF NOT EXISTS pending_jobs (
    campaignId INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('rebuild', 'sync')),
    dueAt INTEGER NOT NULL,
    revision INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 0,
    lastError TEXT,
    PRIMARY KEY (campaignId, kind)
  );
  CREATE TABLE IF NOT EXISTS page_conflicts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaignId INTEGER NOT NULL,
    slug TEXT NOT NULL,
    baseSha TEXT,
    localRaw TEXT NOT NULL,
    remoteText TEXT NOT NULL,
    remoteSha TEXT NOT NULL,
    createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(campaignId, slug)
  );
  `);

  addColumns(db, "campaign_page_cache_state", {
    remoteCheckedAt: "TEXT",
    remoteHeadSha: "TEXT",
    remoteManifestPages: "INTEGER"
  });
  addColumns(db, "pending_jobs", {revision: "INTEGER NOT NULL DEFAULT 0", attempts: "INTEGER NOT NULL DEFAULT 0", lastError: "TEXT"});

  addColumns(db, "campaigns", {
    storageBackend: "TEXT NOT NULL DEFAULT 'github'",
    localPath: "TEXT"
  });

  addColumns(db, "public_sites", {
    clones: "INTEGER NOT NULL DEFAULT 0",
    description: "TEXT",
    tags: "TEXT NOT NULL DEFAULT '[]'",
    updatedAt: "TEXT",
    ratingTotal: "INTEGER NOT NULL DEFAULT 0",
    ratingCount: "INTEGER NOT NULL DEFAULT 0",
    communityKind: "TEXT NOT NULL DEFAULT 'campaign'",
    contributionGuidelines: "TEXT"
  });
  db.exec("UPDATE public_sites SET updatedAt = COALESCE(createdAt, CURRENT_TIMESTAMP) WHERE updatedAt IS NULL OR updatedAt = ''");

  db.exec(`
  INSERT OR IGNORE INTO campaign_memberships (campaignId, userId, role)
  SELECT id, userId, 'owner' FROM campaigns;
  `);

  // Notifications table
  db.exec(`
  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId INTEGER NOT NULL,
    campaignId INTEGER,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT,
    link TEXT,
    readAt TEXT,
    createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (userId) REFERENCES users(id)
  );
  `);

  // Page watches table
  db.exec(`
  CREATE TABLE IF NOT EXISTS page_watches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId INTEGER NOT NULL,
    campaignId INTEGER NOT NULL,
    slug TEXT NOT NULL,
    createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(userId, campaignId, slug),
    FOREIGN KEY (userId) REFERENCES users(id)
  );
  `);

  // Fork proposals table
  db.exec(`
  CREATE TABLE IF NOT EXISTS fork_proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fromCampaignId INTEGER NOT NULL,
    toPublicSlug TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    pages TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'pending',
    createdBy INTEGER NOT NULL,
    createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    respondedAt TEXT,
    FOREIGN KEY (fromCampaignId) REFERENCES campaigns(id),
    FOREIGN KEY (createdBy) REFERENCES users(id)
  );
  `);

  // Page share links table
  db.exec(`
  CREATE TABLE IF NOT EXISTS page_shares (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token TEXT NOT NULL UNIQUE,
    campaignId INTEGER NOT NULL,
    slug TEXT NOT NULL,
    createdBy INTEGER NOT NULL,
    expiresAt TEXT,
    createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (campaignId) REFERENCES campaigns(id),
    FOREIGN KEY (createdBy) REFERENCES users(id)
  );
  `);

  addColumns(db, "campaign_memberships", {groups:"TEXT NOT NULL DEFAULT '[]'"});
  addColumns(db, "page_shares", {kind:"TEXT NOT NULL DEFAULT 'page'"});
  addColumns(db, "campaigns", {forkOf:"TEXT"});
  addColumns(db, "imports", {sourcePath:"TEXT", sourceHash:"TEXT", updatedAt:"TEXT"});
  addColumns(db, "api_tokens", {campaignId:"INTEGER", scope:"TEXT", expiresAt:"TEXT"});
  addColumns(db, "campaign_page_cache", {editRevision:"INTEGER NOT NULL DEFAULT 0"});
  addColumns(db, "page_conflicts", {editRevision:"INTEGER NOT NULL DEFAULT 0"});
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_imports_source ON imports(campaignId, source, sourceId);
    CREATE TABLE write_operations (
      campaignId INTEGER NOT NULL REFERENCES campaigns(id),
      operationId TEXT NOT NULL,
      requestHash TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('pending','applied','conflict','failed')),
      payload TEXT,
      createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (campaignId, operationId)
    );
    CREATE UNIQUE INDEX one_active_write ON write_operations(campaignId) WHERE state <> 'applied';
  `);

  // A legacy instance may still have the original known bootstrap credential.
  const seed = db.prepare("SELECT id, passwordHash FROM users WHERE email = 'admin@example.local'").get() as {id:number; passwordHash:string} | undefined;
  if (seed && bcrypt.compareSync("admin", seed.passwordHash)) {
    db.prepare("UPDATE users SET disabled=1, mustChangePassword=1 WHERE id=?").run(seed.id);
    db.prepare("DELETE FROM sessions WHERE userId=?").run(seed.id);
    db.prepare("DELETE FROM api_tokens WHERE userId=?").run(seed.id);
  }
}

function investigations(db: Database.Database) {
  // Every mutation is one immutable snapshot. A disconnected campaign leaves
  // recoverable archives that cannot attach to a subsequent campaign.
  db.exec(`
    CREATE TABLE investigation_events (
      seq INTEGER PRIMARY KEY,
      campaignId INTEGER REFERENCES campaigns(id) ON DELETE SET NULL,
      originalCampaignId INTEGER NOT NULL,
      entryId TEXT NOT NULL,
      revision INTEGER NOT NULL UNIQUE,
      actorId INTEGER NOT NULL,
      actor TEXT NOT NULL,
      action TEXT NOT NULL CHECK(action IN ('create','update','delete')),
      snapshot TEXT NOT NULL CHECK(json_valid(snapshot))
    );
    CREATE INDEX investigation_entry ON investigation_events(campaignId, entryId, seq DESC);
    CREATE INDEX investigation_history ON investigation_events(campaignId, seq DESC);
  `);
}

const migrations = [foundation, investigations];
export const schemaVersion = migrations.length;

export function migrate(db: Database.Database) {
  db.transaction(() => {
    const version = db.pragma("user_version", { simple: true }) as number;
    if (version < 0 || version > migrations.length) throw new Error("Unsupported CampaignRepo schema version");
    if (version === migrations.length) return;
    for (let i = version; i < migrations.length; i++) {
      migrations[i](db);
      db.pragma(`user_version = ${i + 1}`);
    }
    const indexes = db.pragma("index_list(imports)") as { name: string; unique: number; partial: number }[];
    const columns = db.pragma("index_info(idx_imports_source)") as { name: string }[];
    if (!indexes.some(i => i.name === "idx_imports_source" && i.unique && !i.partial)
        || columns.map(c => c.name).join(",") !== "campaignId,source,sourceId") {
      throw new Error("Incorrect import identity index");
    }
    if (db.pragma("integrity_check", { simple: true }) !== "ok" || (db.pragma("foreign_key_check") as unknown[]).length) {
      throw new Error("Failed CampaignRepo database integrity checks");
    }
  }).immediate();
}
