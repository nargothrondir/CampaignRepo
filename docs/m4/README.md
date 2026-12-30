# M4 · Reversible writes on disposable clones

Approved plan · [Fallback identity](../m0/README.md) · [Recovery set](../m1/README.md) · [Maintenance](../m2/README.md) · [Reader scope](../m3/README.md)

**Result.** The local and Git drills passed both directions on synthetic fixtures. No acknowledged edit had to be discarded. The pinned Next.js application was rebuilt from 253e3e465148e5fdc6500ef1ce312f216674a36b. Its M0 input inventory digest matched 2df6ef8bd12ed8e0b2067c7f6c57a1d8a257fb501440593f57636764fe96e623. This was a standalone rebuild, not the saved OCI image. Never use the schema-v1 foundation branch for this rollback.

## What crossed the boundary

The [offline writer](../../m3/server/src/bin/m4_local.rs) and [board journal](../../m3/server/src/journal.rs) use SQLite v2 without a schema change. Only the explicit Cargo feature `m4` builds the two experimental commands. The HTTP server stays read-only. The local command takes an existing synthetic session, rechecks identity and live membership under BEGIN IMMEDIATE and rejects an active maintenance marker, pending operation, conflict or dirty page. The harness serializes writer ownership. The disposable directory and nonce checks are safeguards for this harness, not an authorization mechanism for deployment.

- A move uses the current public identity and expected layout revision. A stale retry is refused. Private notes store the author, time, audience, normalized tags and immutable event revision. A repeated create with the same UUID and same content returns its original receipt. A conflicting reuse fails. The old HTTP create route does not deduplicate client retries. Never blindly replay an ambiguous POST to it.
- Portrait changes preserve the body, entity identity and JSON-compatible unknown metadata. The v2 operation hash uses the exact legacy field order. The writer persists intent, syncs a temporary file, renames it, syncs the directory and acknowledges with cache invalidation and a queued rebuild. M0 replays pending intent on startup. M4 adds block YAML reading because an ordinary M0 page save emits block YAML. Unsupported YAML types, arbitrary imports, notifications for watched pages and multi-file changes remain outside the proof.
- Revocation requires the expected player membership ID and removes campaign grants, watches and notifications and revokes invitations in one transaction. A scoped retry marker uses an existing applied operation. The same session loses access. The proof includes another player who must never receive the private notes, and a GM who may read them under the existing contract.

## Local drill

[The harness](../../scripts/m4-local.mjs) copies the seed before mutation. It kills the writer during an uncommitted note transaction, after commit before receipt and during a revocation transaction. Each of three fresh runs also stops Rust at one portrait checkpoint. The pinned server then starts on **the latest clone**, including the operation journal. It verifies the first edits and denials, restarts, moves the card again, creates a second private tagged note, saves a second portrait restriction and removes a second member over HTTP.

After stopping M0, the controller fences the source with the M2 tool and takes a current SQLite backup in DELETE journal mode for the Rust HTTP reader. It compares complete board JSON for three viewers and checks denials, both original media paths, the virtual alias and the reader database digest. The controller stops the reader, removes only its own test marker and resumes Rust writes on the original latest clone. A final move is verified by booting M0 again. No archived seed is restored. Only one server or offline writer owns the clone at a time.

| SIGKILL point | M0 launch to ready, ms | Rust verification, ms |
| --- | ---: | ---: |
| Durable intent, before replacement | 1110 | 139 |
| Replacement synced, before acknowledgement | 1120 | 157 |
| Acknowledgement committed, before reply | 1091 | 154 |

Rust verification includes snapshot creation, HTTP readback, shutdown and CLI checks. These are single-run local observations on small test data. The two columns measure different operations. Each run preserved the expected five events, both note bodies and their visibility, revisions, media, metadata and schema. SQLite integrity and foreign-key checks passed. The source database digest stayed unchanged.

## Git drill

[The Git harness](../../scripts/m4-git.cjs) runs the [Rust worker](../../m3/server/src/bin/m4_git.rs) and the exact pinned TypeScript queue in separate child processes. An isolated bare repository uses a checked blob SHA and compare-and-swap on the branch head. The parent supplies transport and the pinned parser. Background search and cache refresh are stubbed. Every run starts offline with one new pending page.

| Failure or intervention | Rust to M0 | M0 to Rust | Required effect |
| --- | --- | --- | --- |
| Process killed after local persistence while offline | Pass | Pass | Retain working copy and job, commit once after reconnection |
| Killed after ref update before reply | Pass | Pass | Match existing remote content, avoid a second commit |
| Killed after acknowledgement before job cleanup | Pass | Pass | Keep acknowledged revision, clear obsolete job |
| Remote edit before retry | Pass | Pass | Preserve both versions and base SHA for explicit resolution |

The successful retries left exactly one new commit even after another replay. Conflict runs retained the external commit without overwriting it. All runs checked Git fsck, SQLite integrity and foreign keys. This proves the observed effects for one page, one edit revision and a local transport. It does not qualify a live provider, concurrent writers or a combined production restore.

## Reproduce

Use a clean Linux checkout with the pinned commit reachable, Node 24, Rust, Git, age and Chromium. The reference path must be a fresh checkout. Review scripts before installing. Keep the server builds and tests away from live storage. The scripts create and discard synthetic stores. No remote Git credentials are needed.

```sh
export NEXT_TELEMETRY_DISABLED=1
ref=$(mktemp -d)/fallback
git worktree add --detach "$ref" 253e3e465148e5fdc6500ef1ce312f216674a36b
manifest="$PWD/docs/m0/inputs.sha256"
(
  set -e
  cd "$ref"
  sha256sum -c "$manifest"
  npm ci --ignore-scripts --no-audit --no-fund
  CAMPAIGNREPO_DB=:memory: npm run build
  cp -r public .next/standalone/
  cp -r .next/static .next/standalone/.next/
  mkdir -p .next/standalone/node_modules/better-sqlite3/prebuilds
  cp node_modules/better-sqlite3/prebuilds/linux-x64.node .next/standalone/node_modules/better-sqlite3/prebuilds/
)
npm ci --ignore-scripts --no-audit --no-fund
(
  set -e
  cd m3/server
  cargo fmt --check
  cargo build --locked --features m4 --bins
  cargo test --locked --features m4
  cargo clippy --locked --all-targets --features m4 -- -D warnings
)
unshare --user --map-root-user --net sh -ec '
  ip link set lo up
  node scripts/m4-local.mjs "$1"
  node scripts/m4-git.cjs
' sh "$ref"
```

Run the [M3 checks](../m3/README.md) separately for the Svelte browser regression. Linux amd64, Node 24.24.0, Rust 1.100.1. Six Rust and 431 Vitest tests passed, including both encrypted recovery fixtures. M3 matched 66 HTTP cases and passed Chromium checks. TypeScript, Next.js, Vite, formatting and Clippy passed. ESLint reported 27 warnings and zero errors. The static registry still accounts for 160 methods. Independent review called out the WAL boundary, the old POST retry limitation and the need to verify legacy YAML and permission changes after restart. The rust-anything MCP scan classified the four related TypeScript inputs together as caution. Strict self-test caught 16 planted errors and accepted its valid control. This is separate from application tests. No bindings, unit gate, live deployment or production cutover were attempted.

Stop on any mismatch. Keep the latest state fenced, preserve the operation and external heads, and reconcile before switching. Never discard acknowledged changes to make an older version start. M4 does not supersede the M1 recovery procedure or M2 drain requirements.
