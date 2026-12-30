# M5.2b · Parity ledger

Reviewed against `3e9172f` on migration/kit-static. The [legacy run](https://github.com/nargothrondir/CampaignRepo/actions/runs/52046734699) and [Kit and Rust run](https://github.com/nargothrondir/CampaignRepo/actions/runs/52046734710) cover that PR revision. The [publication run](https://github.com/nargothrondir/CampaignRepo/actions/runs/52046730074) tested the branch commit. See [M5 access](README.md), [M5.2 knowledge](knowledge.md) and [Kit](kit-static.md) for conditions. `253e3e4` remains the rollback authority. Retain all [M0 workflows](../m0/features.md), [pages](../m0/pages.tsv) and [route policies](../m0/routes.md).

The [surface ledger](matrix.tsv) assigns a primary case to each of 35 pages and 160 explicit method and path pairs. A page inherits its workflow team. HTTP owners come from the route registry. The fixture column uses [M2 contract](../m2/contracts.md) codes. X requires denial even when optional flags are enabled. Test G, F and T families both disabled and enabled with isolated adapters. Jobs and persistence cases also apply across surfaces.

Each [surface](matrix.tsv) lists comma-separated evidence tags. A tag identifies the most specific kind of evidence credited from that slice. It does not guarantee complete compatibility. **open** means no credited evidence for that surface. Mocked UI and direct unit tests alone do not establish HTTP or browser coverage.

- **M3-read** records partial [HTTP evidence](../../scripts/m3-compare.mjs) on the isolated reader. **M3-denial** covers only a negative response, including rejection of writes in maintenance.
- **M3-browser** records partial [browser evidence](../../scripts/m3-browser.mjs) for the dashboard, board focus and dossier. See [M3 limits](../m3/README.md).
- **M5-browser** and **M52-browser** credit partial page checks in the [access browser drill](../../scripts/m5-browser.mjs) and [portal browser drill](../../scripts/m52-browser.mjs). The graph route opens a player board. The player portal at the campaign root does not close the legacy `/player` route.
- **M5-http** credits selected successful requests in the [local access drill](../../scripts/m5-compare.mjs) or its browser run. **M5-denial** credits HTTP rejection only. For example, admin list success has a [unit test](../../m3/server/src/accounts.rs) but the HTTP exercise checks denial. Member DELETE in the rollback drill runs on M0.
- **M52-http** credits selected successes in the [wiki](../../scripts/m52-check.mjs), [settings](../../scripts/m52-settings.mjs), [portal browser](../../scripts/m52-browser.mjs) and [combined](../../scripts/m5-compare.mjs) drills. **M52-denial** records rejection only, including the page list with pending writes.
- **M5-code** identifies native implementations awaiting a credited drill. Inspect [access](../../m3/server/src/access.rs), [members](../../m3/server/src/members.rs), [account UI](../../m3/web/Access.svelte) and [wiki](../../m3/server/src/wiki.rs).
- Native-only routes including `/api/m5/session`, campaign `/wiki`, template detail PUT and watch DELETE do not expand the M2 denominator or cover unrelated legacy routes such as `/api/me`.

M4 covers [offline writes](../../scripts/m4-local.mjs) and [mocked Git](../../scripts/m4-git.cjs). It contributes workflow evidence only. Neither a CLI check nor a read-only denial demonstrates an HTTP mutation. The [M4 recovery drill](../m4/README.md) still depends on the pinned server.

## Coverage snapshot

- 34 workflows. 25 have partial evidence and 9 are open. None is accepted as equivalent.
- 35 pages. 6 have partial browser checks, 3 have code only and 26 are open.
- 160 HTTP method and path pairs. 37 have a successful request, 5 have only a denial, 1 has code only and 117 are open.

A successful request means at least one native success in the cited fixture. It does not cover every role, payload, persistence effect or error. Source-only counts are conservative. The Preview container is a delivery mechanism for existing local M5 behavior and does not by itself establish more coverage.

## Workflow gaps

**Partial** means some relevant evidence exists. **Open** means none is credited. Every workflow still requires acceptance. The final column gives the next comparison in addition to the M0 requirements. Repeat after restart and revoked access. Exercise two campaigns, RU/EN, light/dark, keyboard, desktop and small touch layouts. Require review of authorization, synchronization, migration and packaging before changing fallback coverage.

| Case | Owner | Status and evidence | Remaining comparison |
|---|---|---|---|
| U01 | Identity | Partial · M5 login, rotation, logout, disablement and session revocation. Bootstrap still uses the pinned CLI | Native setup, deployment cookies, complete admin and rotation UI, throttle and validation equivalence |
| U02 | Campaigns | Partial · M5 Custom starter files, local creation, owner assignment and filtered list | Other packs, demo, remote provisioning, deletion and interrupted directory preparation |
| U03 | Identity | Partial · M5 invites, groups, role and ownership changes. M0 removes access before Rust rechecks | Native HTTP removal, concurrent edits, retry ambiguity and expectedGroups compatibility with M2 |
| U04 | UI | Partial · M3 preferences and M5.2 palette, keyboard, history and account switch | Full navigation, browser negotiation and campaign appearance |
| U05 | Knowledge | Partial · M5.2 scoped portal, settings revisions and templates through rollback | All catalogs, custom fields, visual branding, widgets and muted feeds |
| U06 | Knowledge | Partial · M5.2 create, edit, delete, watch, preview, stale draft and rollback | Sheets, dice, full Markdown, durable drafts, history and remote edits |
| U07 | Editorial | Open | Draft review, selective deletion and bulk mutations with mixed revisions |
| U08 | Media | Partial · M3 PNG grants, M4 portrait metadata and M5.2 hidden portrait check | Upload, optimization, grant lifecycle, unhide, file reuse and other attachments |
| U09 | Play | Partial · M3 reader dossier and M5.2 scoped portal, aliases and withdrawal | Dedicated player route, quest visibility, reveal and full reference preservation |
| U10 | Play | Partial · M3 board focus via graph URL, M5.2 exclusion of private relationships | Editable GM graph and family trees, navigation and thread separation |
| U11 | Investigation | Partial · M3 journal read, M4 offline private note and M5.2 group exclusion | HTTP mutations, moderation, audience changes and historical visibility |
| U12 | Investigation | Partial · M4 offline position changes only | Interactive drag, keyboard, pan, zoom, fit, tags, filters, fullscreen and second viewer |
| U13 | Play | Open | Sessions, notes, readiness, tasks, timeline, quests and player boundaries |
| U14 | World | Open | Maps, boards, lexicon, manuscripts, offline generation and promotion |
| U15 | Storage | Partial · M3 export denial | Setup, health, repair, conflict choices, ZIP and JSON validation, protected disconnect |
| U16 | Collaboration | Partial · M5.2 watches, notification unit tests and two-tab session change | Presence, activity feed, notification delivery across interruption and review queue |
| U17 | UI | Open | Service worker cache cleanup and offline denial without protected HTML |
| I01 | Storage | Partial · M4 bare Git | Mocked private provider, repository and branch authorization, history, drift and migration caps |
| I02 | Imports | Open | Staged Foundry v1 preview, apply, replay and conflict checks while retaining closed adapters |
| I03 | API | Open | MCP scopes, revocation, restricted tools and draft-only writes |
| I04 | Identity | Open | Provider discovery, disabled open registration and OAuth deep links |
| I05 | Publishing | Open | Keep dormant data and verify gallery, fork, quest and media denials |
| I06 | Integrations | Open | Disabled AI, no outbound calls, preserve settings and local random generation |
| I07 | Platform | Partial · M5 foreign origin, maintenance and request size denials | Production origins, cookie flags, trusted proxies and request limits |
| I08 | Storage | Partial · M4 clone fences and M5 disposable path checks | Production mounts, relocation rejection, configurable free space and write budgets |
| J01 | Storage | Partial · M5.2 blocks pending edits. M0 completes interrupted create and deletion | Native startup replay, repeat recovery and wrong-root denial |
| J02 | Sync | Partial · M4 one-page replay | Worker restart, sweep, backoff, deletion and concurrent newer revisions |
| J03 | Search | Partial · M3 transient FTS and M5.2 rebuild scheduling | Native rebuild worker, restart, ordering and stale-index privacy |
| J04 | UI | Partial · M3 denied refresh and M5.2 role refresh, draft navigation and account changes | Board polling, idle and edit behavior, second viewer and remote suppression |
| D01 | Identity and storage | Partial · M4 integrity and M5 latest stopped snapshot across both writers | Full encrypted recovery, WAL, credential rotation, tokens and invitation invalidation |
| D02 | Investigation | Partial · M4 event comparison | Archived events, deleted endpoints, audiences and ordinary export exclusion |
| D03 | Knowledge | Partial · M4 metadata and M5.2 SHA, identities, unknown fields, templates and alias round trip | Full Markdown and YAML inventory, comments, Unicode and dirty revisions |
| D04 | World and media | Partial · M4 PNG checks | Binary inventory, grants, import mappings, hidden records and secret exclusion |
| D05 | Storage | Partial · M4 ref checks and M5.2 manifest and unchanged-file comparisons | All refs, non-wiki files, path bindings, keys and manifest before rebuild |

## Verification

Run `python3 scripts/m5-matrix.py` from the complete checkout with the legacy tree present. The checker runs M2 validation, reconciles the page and route sets, verifies owners and detects missing, extra and duplicate keys. A green inventory check only establishes assignment. Before accepting a slice record both allowed and denied requests, visibility, counts, actual persisted effects, restart, reversal and review against the [permissions matrix](../m2/permissions.md). Leave unsupported behavior with the fallback and block cutover on any unexplained difference.
