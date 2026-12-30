# CampaignRepo — Phased migration and rollback plan

**Historical plan.** The owner approved this ChatGPT Space document on 2026-12-20 at 08:49:32 UTC. See [SvelteKit Static](m5/kit-static.md) and [Skeleton](adr/0003-skeleton.md) for later refinements and [M5](m5/README.md) for proposed sequencing. The original text follows with only the private ADR link redirected to this repository.

---

**The owner approved phases M0–M8.** [ADR 0002](adr/0002-rust-svelte-vite-sqlite.md) sets the stack. Work starts only on an explicit request. Every gate requires recorded evidence. Use synthetic data and isolated copies until a separately approved cutover.

# M0 · Pin the fallback and scope

**Release lead and QA.** Start with codex/ux-foundation at 253e3e4 as the proposed reference. Verify its ancestry and compare against the actual deployed build and any later work. Record digests for the old image, configuration, dependencies, schema, storage roots and Git heads. Preserve an offline bootable build. The P0 build d54a039 alone cannot serve as a fallback for SQLite v2.

Inventory routes, jobs, feature flags, UI actions, integrations and file formats. Give each an owner, roles, success and denial fixtures, expected effects and a parity test. Include disabled features with their disabled defaults. Resolve any gap before retiring its old implementation.

**Exit.** Boot the pinned version on a clean local Docker host. Run the existing suite and reproduce UX06. Classify existing failures independently. Block on missing fallback artifacts or unknown authoritative data.

# M1 · Prove recovery before porting

**Storage and QA after M0.** Inventory schema v1 and v2, local folders, GitHub repositories, raw imports, media, hidden files, unknown fields, paths, configuration and keys. Rehearse v1 preparation only on a copy using a tested legacy path. Keep v1 originals and verify the result before using v2 as the shared format.

Use a consistent SQLite backup including committed WAL state. Pair it with a private snapshot of every file root and Git history at the recorded heads. Keep encryption keys separate. Hash the files and compare logical rows, revisions, memberships, grants, import IDs and event order. Never rely on a campaign ZIP as a complete backup.

Preserve campaign_page_cache dirty rows, editRevision, base SHA, conflicts, pending_jobs and write_operations. The cache may hold the sole copy of a page. Preserve investigation_events and detached archives. Check lib/sync-queue.ts, lib/migrations.ts, lib/investigation.ts and scripts/backup.mjs at the reference revision.

**Exit.** Restore twice to isolated paths with outgoing traffic blocked. Verify integrity, foreign keys, secrets, access, binary hashes, dirty edits, retry behavior and restart. Restoring through the current relocation path clears sessions and API tokens and revokes outstanding invitations. Rehearse login and controlled credential replacement. Do not undo revocations. Measure duration and disk requirements.

# M2 · Freeze contracts and rehearse read-only operation

**Security, API and QA after M0.** This can run alongside M1. Capture versioned requests, errors, cookies, revisions, URLs, redirects and exports for owners, GMs, players, outsiders and revoked users across two campaigns. Preserve safe behavior. Record security fixes separately from compatibility changes.

Define a server-enforced maintenance state. Reject mutations from UI, direct HTTP, MCP, imports and jobs. Drain in-flight writes once and fence restarts. Pause external edits by agreement or abort on Git head drift. Account for session refresh, cache fills and startup tasks that can write during reads. Keep permitted reading available with current authorization. Fail closed on uncertainty.

**Exit.** Demonstrate that a player can read an allowed alias while writes fail visibly without a false save. Preserve unsent editor text. Verify that neither a hidden portrait nor the real identity appears through links, search, history, assets, logs or caches. Test both directions and record the read-only duration.

# M3 · Build a read-only vertical slice

**Rust and Svelte leads after M1 and M2.** Use separate worktrees and a shared contract. One integrator reviews changes. Run both candidates against isolated fixtures. Disable outbound jobs and schema mutation. Start with login context, campaign selection, one dossier, restricted media, search and the shared board.

**Exit.** Compare allowed fields, counts, links, ordering and denial responses with the reference. Check RU/EN, themes, mobile, deep links and keyboard access. Revoke access during a session and verify the next request. Stop on any unexplained difference. Discard candidate copies on failure.

# M4 · Prove reversible writes

**Storage and security after M3.** Enable writes only on disposable clones. Hold the legacy schema and all persisted formats compatible throughout the rollback window. Preserve revision checks, transactions, actor and time, audience, retry IDs and external SHA checks. Avoid dual writes. Require a separate conversion and reversal proof for any incompatible format.

**Exit.** Move a card, add a tag and private note, hide a portrait, revoke access and create a pending edit while Git is unavailable. Interrupt the process between local commit, remote write and acknowledgement. Start the fallback against the latest isolated state and verify all edits, denials and exactly-once effects. Repeat from the fallback to Rust. Block if recovery requires discarding an acknowledged change.

# M5 · Complete functional parity

**Domain and UI teams after M3, with M4 required for writable acceptance.** Close the M0 matrix in slices. Cover setup, accounts, campaign creation policy, membership, sharing and administration. Then cover wiki editing, revisions, templates, PCs, NPCs, locations, factions, items, sessions, timeline, quests, graph and search. Include local and mocked remote storage, conflict resolution, imports, exports, attachments, backups, API and existing optional integrations.

Verify separate GM graph and shared player board, aliases and reveal, portrait controls, links, tags, private and targeted notes, history, common card positions, pan, zoom, filters and fullscreen. Preserve existing Foundry exchange where present. A new Foundry module stays outside this migration.

**Exit.** No unassigned features or unapproved losses. Run browser tests across languages, themes, roles, small screens and keyboard navigation. Require independent review for permissions, synchronization, migrations and release packaging.

# M6 · Qualify the release

**Release and independent QA after M5.** Build from locks on a clean host. Verify non-root container, persistent mounts, versioned health and readiness, redacted logs, offline use, license notices and restart. Compare resource use, search, edits, import, export and dense boards on matched data. Run a 24-hour soak on the owner’s Docker host with local disk. Verify storage pressure, interrupted saves and restart.

**Exit.** Independently reproduce forward and reverse drills including new changes and restored credentials. Record read-only duration, recovery time, remaining risks and signed-off exceptions. Confirm the operator responsible for the full rollback period, stop criteria and owner authorization before live work.

# M7 · Switch or return safely

**Operator and release lead after M6 and separate authorization.** Keep the current reader available. Block writes, stop workers, drain requests and record a consistency boundary. Snapshot current state, verify manifests and Git heads. Start the target read-only with no automatic migrations or jobs. Check roles and content. Route reads, fence the old process, grant write ownership once and then resume verified jobs. Reject stale browser clients safely.

**Before any new writes**, return routing to the old process after verifying that state is unchanged. **After new writes**, freeze again, snapshot the latest state, compare external heads and validate the pinned fallback on a copy. Use the latest verified state for return. Reconcile pending operations before resuming one writer. An old snapshot alone loses later edits.

On data mismatch, unauthorized visibility, failed integrity, duplicate effects or loss of write ownership, stop the switch. Isolate unsafe reads. Preserve both snapshots and journals. Stay read-only where safe until a lossless repair is verified. Never reset remote history or replay ambiguous writes blindly.

# M8 · Close the compatibility window

**Owner and release lead after M7.** Record when the new version opens for writes. Maintain full rollback support for at least 30 days of operation from that point and until stability is confirmed. Keep the fallback bootable and test it against fresh isolated copies after releases. Preserve format compatibility throughout this period.

**Exit.** Provide the operating dates, incident review, parity sign-off and a successful recovery drill on current data. Demonstrate that the fallback preserves accepted edits, private notes, revoked permissions and unsynced changes. Keep support active while any data or privacy defect remains unresolved, a check fails or evidence is missing.

**Separate owner decision.** Retirement requires explicit approval after all checks pass. Day 30 alone changes nothing. Schedule incompatible schema changes as a separate decision with its own recovery plan.