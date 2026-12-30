# M5 · Functional parity

See [M5.2 local portal and wiki evidence](knowledge.md) for subsequent changes to the combined rehearsal.

[Plan](../migration-plan.md) · [Ownership and remaining cases](matrix.md) · [Surface inventory](matrix.tsv) · [Rollback baseline](../m0/README.md)

**In progress.** The first rehearsal covers parts of U01–U03 at 70ce39f, based on M4 at 24c6038. The legacy application remains the release path. Keep 253e3e465148e5fdc6500ef1ce312f216674a36b available until stability is accepted. The foundation branch uses an incompatible schema.

## What ran

| Scope | Evidence | Still open |
| --- | --- | --- |
| U01 · Identity | Pinned operator bootstrap and duplicate refusal. Rust login against the old hash, forced rotation, session replacement, logout, disabled account and token revocation. The old server authenticated the new password. Rust unit tests cover lockout timing and admin restrictions. | Native setup, deployment cookie policy, browser coverage of all admin actions against the real API and exhaustive validation equivalence. |
| U02 · Campaigns | An active account can create its own local campaign and gains ownership only there. A player sees a filtered list. Custom starter files compared across both writers using parsed Markdown front matter, exact bodies and hashes of other files. The GM guide remains hidden on the player board and page route. | Demo, other packs, remote provisioning, campaign deletion and interruption during directory preparation. |
| U03 · Sharing | Membership by email, invitation cancellation, one-time acceptance, groups, promotion, ownership transfer, removal by the fallback and continued denial after restoration. | Full combinations across roles, old clients, simultaneous requests, ambiguous retries and optional integrations. |

Independent review identified three cases. Invite preview now checks the issuer's live role and account before exposing the campaign name. Ownership cannot move to a disabled user. Svelte passes the original serialized groups as `expectedGroups` on edits. Rust compares it inside the transaction and returns 409 on a stale edit. This stricter request contract needs reconciliation with M2 before switching clients. The legacy handler lacks this check. Do not mix the two writers.

The [HTTP harness](../../scripts/m5-compare.mjs) also checks foreign origins, the maintenance fence and excessive request bodies. The [browser drill](../../scripts/m5-browser.mjs) uses Chromium with keyboard at 1440 × 960 in English/light and touch at 390 × 844 in Russian/dark. It signs in, creates a campaign, adds a player, reloads, signs out and revisits the protected page. The administrator controls received separate mocked UI checks.

## Rehearsal boundary

Only a build with feature `m5`, explicit synthetic flags, a matching disposable UUID and an existing canonical local v2 fixture under /tmp can issue sessions or accept writes. The default M3 build remains read-only. The loopback server uses exact Host and Origin, JSON up to 64 KiB, an immediate transaction for mutations, foreign keys and FULL synchronization. The optional bcrypt dependency preserves existing password hashes. The harness supplies the checked-in template catalog via [a build helper](../../scripts/m5-packs.cjs). It never takes campaign content as code. A private directory is synced before the campaign and ownership rows commit. Inspect orphan directories after ambiguous failures. Do not blindly replay a create.

The harness stops the sole writer, runs the [M2 fence and online backup API](../../scripts/maintenance.mjs) offline, checks SQLite integrity, foreign keys, schema and file hashes, and preserves the stopped files inside the temporary fixture. It restores the **latest** backup at identical absolute paths for each successor. The pinned Next.js standalone server reads the Rust state, transfers ownership back, removes access and creates another campaign. Rust reads those changes and writes again. All snapshots are disposable. No existing instance, saved recovery bundle or OCI image participates. Real cutover still requires the [M1 recovery set](../m1/README.md), [M2 drain](../m2/README.md) and exclusive writer ownership. Stop on any mismatch and preserve the newest state for reconciliation.

## Repeat

Prepare the clean pinned checkout and standalone build as in [M4](../m4/README.md), with `ref` pointing to that checkout. Use reviewed locked dependencies and an isolated Linux host with Chromium. Run from this checkout.

```sh
set -e
python3 scripts/m5-matrix.py
npm ci --ignore-scripts --no-audit --no-fund
(cd m3/web && npm ci --ignore-scripts --no-audit --no-fund && npm run build)
(
  cd m3/server
  cargo fmt --check
  cargo check --locked --no-default-features
  cargo test --locked --all-features
  cargo clippy --locked --all-targets --all-features -- -D warnings
  cargo build --locked --all-features --bins
)
unshare --user --map-root-user --net sh -ec '
  ip link set lo up
  CHROMIUM_PATH=/usr/bin/chromium node scripts/m5-compare.mjs "$1"
' sh "$ref"
```

Linux amd64, Node 24.24.0, Rust 1.100.1. The integrated run passed the round trip, nine Rust tests, formatting, Clippy, Vite, TypeScript checking and 431 Vitest tests across 61 files. M3 matched 66 HTTP checks plus browser and revocation checks. M4 passed three local interruption points and eight bidirectional mocked Git cases. The unchanged root dependencies and Next standalone builds were reused from the isolated M4 workspaces. The Svelte dependencies were installed offline from the lockfile.

The rust-anything MCP scan of the membership and invite routes with auth, permissions and database helpers classified four units as caution. Its strict tool self-test is separate from the application evidence. No unit gate or whole-app certification is claimed. The [matrix check](../../scripts/m5-matrix.py) accounts for all 34 workflows, 35 pages and 160 explicit HTTP methods. Assignment does not establish behavioral parity. Keep U04–U34 open, including full editing, the board, imports, backups, remote storage and integration parity. No M6 switch or release approval follows from this run.

## Scope after M5.2

The owner accepted [Edition E8](../../bench/foundation/EDITION.md#e8-acceptance) and authorized M5.3 on isolated synthetic data only. The [matrix](matrix.md) still tracks outstanding functional parity. M5.4–M5.9 remain proposed within the approved M0–M8 plan.

- M5.3 · P0 · Wiki, dossier, editor, media and access
- M5.4 · P0 · Shared board and GM graph
- M5.5 · P1 · Sessions, timeline, quests and arcs
- M5.6 · P1 · Maps, manuscripts and lexicon
- M5.7 · P0 · Storage, jobs, backup and recovery in parallel
- M5.8 · P1 · Git, Foundry and MCP
- M5.9 · P0 · Parity and audit

## Instance and campaign access · M5 backlog

**Owner-confirmed requirements for [M5](../migration-plan.md#m5--complete-functional-parity), U01–U03.** Resolve these gaps before M6 qualification. The earlier rehearsal and [M2 permissions](../m2/permissions.md) describe the baseline. This section records the target only.

| Scope | Required authority |
| --- | --- |
| Instance Owner | Administer all accounts, grant and revoke rights, and access and manage every campaign without joining it. This is distinct from the current campaign `owner` role. |
| Campaign creation | Outside the instance Owner, only a GM with an explicit creation grant may create a campaign. Check the grant independently of existing memberships. It gives no access to anyone else's campaigns. |
| Campaign membership | A GM manages content and players only in campaigns they created or were explicitly authorized to manage. The same account may be a GM in several campaigns and a player in others. Players see only assigned campaigns and published content authorized for their audience. |

Resolve the active account and check live rights on the server for each action, campaign and resource. Apply the same boundaries to lists, direct reads and writes, search, links, media, history, exports and enabled integrations. Filter before ranking, counting or following links. Hidden resources must leave no identifiers, titles, counts, snippets, thumbnails, repository metadata or existence signals. Deny on errors. Keep [author-only personal notes](../security.md) protected. Resolve any conflict with full Owner access explicitly before changing that privacy rule.

### Differences from the baseline

- [ADR 0001](../adr/0001-modular-monolith.md) and M2 allow active accounts to create campaigns. Both the [legacy endpoint](../../app/api/campaigns/route.ts) and [Rust handler](../../m3/server/src/access.rs) lack a separate creation check. The [creation form](../../m3/web/Access.svelte) needs to reflect the server decision.
- M2 grants no implicit campaign membership to an administrator. Rust [account administration](../../m3/server/src/accounts.rs) uses `isAdmin`, while [campaign reads](../../m3/server/src/main.rs) depend on membership. Do not silently promote existing admins to instance Owner. The [legacy admin contract](../../app/api/admin/users/route.ts) also accepts campaign role changes that the Rust admin handler lacks.
- **Open decisions.** How should existing accounts map to Owner and creation grants? Who can appoint or remove additional GMs, transfer ownership, delete campaigns or accounts, or elevate privileges? Reconcile the current [membership and transfer rules](../../m3/server/src/members.rs) before changing them. Preserve v1 and follow the [contract change procedure](../m2/contracts.md) with independent permissions review and fallback tests.

### Proposed isolation checks

Use synthetic campaigns A and C created by GM1, and B created by GM2. Give each campaign distinct published and hidden records, media and links. Exercise the UI and direct server requests with the same identities.

| Account | Must succeed | Must be denied |
| --- | --- | --- |
| Instance Owner, no memberships | List, read and manage A, B and C. Grant and revoke creation rights. | A disabled account or expired session cannot exercise Owner rights. |
| GM1, player in B | Manage A and C and their players. Read B as a player. | Edit B, manage its members, read GM content there or elevate self. |
| GM2, no other membership | Manage B. Create a campaign while granted. | Discover A or C. Create after revocation, including through a direct POST. |
| Player 1, assigned A and B | Read permitted records in A and B. | Discover C, hidden content or source history. Create a campaign or manage members. |
| Player 2, assigned C only | Read permitted records in C. | Reuse Player 1's links, media URLs or export requests for A or B. |

Warm caches, revoke Player 1 in A and repeat without signing out. A must disappear on the next request while B remains available. Compare inaccessible and absent targets. Verify denied mutations leave no new campaign, files, grants or queued writes. Repeat after restart and fallback using the latest accepted state. Extend the [M2 matrix tests](../../tests/m2-permissions.test.ts) and [M5 HTTP drill](../../scripts/m5-compare.mjs) when implementation is authorized.
