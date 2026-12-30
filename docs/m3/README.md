# M3 · Isolated read-only slice

The [approved plan](../migration-plan.md) and [ADR 0002](../adr/0002-rust-svelte-vite-sqlite.md) guide this experiment. The reference is [M2](../m2/README.md) at 7867819. Production routes, schema, Docker inputs and writer ownership remain unchanged. Use synthetic data only.

## Scope

- [Rust reader](../../m3/server/src/main.rs) serves the [Svelte client](../../m3/web/App.svelte) and GET requests from one ephemeral loopback listener. Tokio and Hyper reuse the benchmark architecture. There are 32 connection permits and four blocking work permits. These are fixture limits. Pool sizing, Axum evaluation and performance qualification remain open.
- Each request checks an existing session, expiry, account state and campaign membership inside a read-only SQLite transaction. SQLite uses query_only. WAL headers and sidecars are refused. No migrations, session issuance, outgoing jobs, persistent indexing or campaign writes are present. The schema bootstrap and revocation in the harness are external to both servers. Search uses a disposable in-memory FTS5 index over the player projection.
- [Publication](../../m3/server/src/publication.rs) builds aliases before resolving links, removes hidden targets, denies stale media revisions and applies hidden portrait restrictions. [Board projection](../../m3/server/src/board.rs) maps durable identities to current player slugs and checks both historical and live audiences. Manager preview uses mode=player. A GM can still request an original asset directly under the [M2 access contract](../m2/permissions.md).
- The Svelte reader includes campaign selection, dossier links, search, board cards, threads represented by linked names, notes, tags, actor and timestamp. It accepts the legacy graph URL with board=1 and focus. Preferences persist in the browser. Denied refresh clears prior content. The UI uses Svelte with JavaScript in this prototype. Client typing, spatial rendering, history controls and the broader feature set remain open.

## Evidence

On Linux amd64 with Node 24.24.0, Rust 1.100.1 and Chromium 159, the [HTTP harness](../../scripts/m3-compare.mjs) matched **66 paired requests** on the rebuilt M2 standalone server and Rust. The comparison checks status against the expected result, MIME type, complete JSON structures including array order or raw asset bytes, no-store and absence of Set-Cookie. It stops on the first mismatch. The two databases start byte-identical and both readers use the same frozen synthetic campaign files. The controller hashes file names and contents before and after each phase and destroys the disposable stores even after failure.

The exercise includes two campaigns with different aliases, owner, GM, player, outsider, disabled and expired sessions, password rotation, nested GM content, targeted and private notes, moves, stale and hidden portraits, and nonmember responses. After deleting one membership on each disposable copy, the next board request with the same cookie returned 404. The dossier and asset were denied and search and campaign lists were empty. The browser exercise independently injects a denied refresh to test UI cleanup.

[Chromium checks](../../scripts/m3-browser.mjs) passed at 1440×960 and emulated touch 390×844. They cover keyboard selection and search, EN/RU, light/dark, persistent preferences, deep links, focus, draft-free reads and privacy markers. The original 431 tests passed in 61 files. TypeScript, Next production build and Vite production build passed. ESLint had 27 warnings and zero errors. Four Rust tests, formatting and Clippy with warnings denied passed. Independent review identified nested block handling, invalid privacy fields, WAL sidecars and legacy focus links. The integrated run includes the corrections.

rust-anything MCP found no local rules. Baseline analysis identified 135 units with 12 ready, 87 caution, 36 keep and no parse errors. The strict TypeScript self-test detected all 16 planted errors and accepted the valid control. This measures the checker. M3 compares separate HTTP processes. No in-place bridge, enablement, per-unit gate or whole-app migration is claimed.

## Reproduce

Use a clean checkout and isolated local storage. Install the locked dependencies after reviewing scripts. The following Linux commands require user and network namespaces, Chromium, Node 24 and Rust. The test never accepts an existing server URL or a user database.

```sh
export NEXT_TELEMETRY_DISABLED=1
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm run lint
npm test
CAMPAIGNREPO_DB=:memory: npm run build
cp -r public .next/standalone/
cp -r .next/static .next/standalone/.next/
mkdir -p .next/standalone/node_modules/better-sqlite3/prebuilds
cp node_modules/better-sqlite3/prebuilds/linux-x64.node .next/standalone/node_modules/better-sqlite3/prebuilds/
(cd m3/web && npm ci --ignore-scripts --no-audit --no-fund && npm run build)
(cd m3/server && cargo fmt --check && cargo test --locked && cargo clippy --locked --all-targets -- -D warnings && cargo build --locked)
unshare --user --map-root-user --net sh -ec '
  ip link set lo up
  CHROMIUM_PATH=/usr/bin/chromium node scripts/m3-compare.mjs'
```

## Limits and reversal

The evidence is specific to the fixture. The fixture uses JSON syntax inside YAML frontmatter, PNG grants and a narrow Markdown subset. Ordinary block YAML, group text, arbitrary imports, Git, external changes during publication, muted tags and mixed-locale search ordering require further work. SQLite ordering matches the fixture. It does not implement the full JavaScript locale comparator. Unsupported cases can be rejected or differ. Do not route real campaign traffic to this binary. Full sign-in, password changes and server-side logout stay with M2. The synthetic mode switch is an explicit opt-in, not a security boundary.

On a discrepancy stop both processes and discard their temporary copies. Keep M2 as the sole operational implementation. No data conversion or rollback command is needed. Writable experiments belong to M4 on fresh disposable clones only.
