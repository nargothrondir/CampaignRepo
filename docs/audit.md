# CampaignRepo technical discovery · 2026-12-17

**Historical baseline at 83f5816.** The [architecture decision](adr/0001-modular-monolith.md) was accepted. See the [Foundation register](acceptance/private-group.md) for current verification. **Do not expose the discovery revision to real campaigns or untrusted players.** A normal invited player received GM text, the default ZIP was unreadable and repeat import lost a local edit. See [security](security.md), [recovery](migration.md), [measurements](performance.md), [architecture](architecture.md), [Foundry](integrations/foundry.md) and [priorities](../ROADMAP.md).

## Provenance and scope

The workspace was empty. GitHub reported [nargothrondir/CampaignRepo](https://github.com/nargothrondir/CampaignRepo) as a public fork of [avorial/CampaignRepo](https://github.com/avorial/CampaignRepo). Full clone, clean main tracking origin/main, matching [upstream tip](https://github.com/avorial/CampaignRepo/commit/83f5816015476c07d99934caf32368da012395a7), 361 reachable commits from abdc099 (June 17) through 83f5816 (October 14), no fetched tags. [MIT, copyright 2026 Patric Thomas](../LICENSE) retained. Early commits added roles, review and game content. Recent work covers bulk approval, cloning, privacy, repository refresh and persistent retries. Package version 1.0.0 and roadmap labels alone do not identify a reproducible release.

All application runs used disposable copies from git archive. No remote changes, production access, real tokens, player data or live third-party integrations. Independent architecture and security reviews preceded cross-checks by the integration reviewer. Findings below distinguish running behavior from source inspection. Application code and dependencies were left unchanged.

## Feature inventory

| Area | Implemented in source | Limits for the intended product |
| --- | --- | --- |
| Worlds and identity | [Multiple campaigns](../app/api/campaigns/route.ts), local and GitHub storage, passwords, OAuth, invitations, memberships, groups, admin, review, watches and notifications | Campaign is the current container. No independent world hierarchy or verified tenant isolation. Local folders work without GitHub. |
| Knowledge | [Editor](../app/campaigns/[id]/pages/[slug]/page-editor.tsx), Markdown, YAML metadata, aliases, backlinks, includes, templates, NPCs, PCs, locations, factions, tags, bulk edits, [sheets](../lib/markdown.ts), dice | [Vampire templates](../lib/templates.ts) and WoD types exist. No verified sixth-edition compatibility. Validate multilingual names and search. |
| Campaign play | [Sessions](../lib/sessions.ts), [quests](../lib/quests.ts), agenda, clocks, calendars, timeline, [typed relations](../lib/relationships.ts), family trees, maps, boards, lexicon, manuscripts | Repair projection fidelity. Clues can use links and properties. A complete evidence lifecycle with per-player beliefs, verification and reveal history was not identified. |
| Players and publishing | [Portal](../app/campaigns/[id]/player), GM and group blocks, approved pages, handouts, quest shares, public sites, gallery, ratings, clones and proposals | A player can own a separate campaign. Shared material and personal notes within another GM's campaign need distinct ownership and export. No dedicated author-private notebook found. |
| Portability and automation | [Imports](../app/api/campaigns/[id]/imports) for characters, actors, journals, CSV, Obsidian, Notion, OneNote, Google Docs, LegendKeeper, Roll20 and World Anvil. Export, refresh, repair, Git history, [MCP](../app/api/mcp/route.ts), optional AI and generators | Routes exist with varying fidelity. No complete instance restore command found. Remote GitHub, AI, OAuth and native Foundry runtimes were not exercised. |

## Local acceptance checks

Extra checks used the [baseline seed](../scripts/discovery-baseline.py) with 50 entries, a fresh local Vampire campaign, its owner and an invited player. All traffic stayed in an isolated loopback namespace.

| Check | Observed result | Decision |
| --- | --- | --- |
| Search tagged player-visible pages with a private GM paragraph | All 5 HTTP rows contained the private marker. An independent local run also returned the marker in 5/5 MCP search results using a player session. | Critical P0 / L, [S3](security.md). Require negative field and ranking tests before sharing. |
| Count typed knows edges before and after rebuilding | Owner had 51 nodes and 50 typed edges, then 51 and 0. Player had 0 nodes after rebuild despite visible pages. This is a projection failure. No deletion from source files was demonstrated. | High P0 / M, [unify graph inputs](architecture.md). |
| Create Виктор then Александр | First slug was untitled. Second request returned 409. | High P0 / M, preserve existing paths, use collision-safe Unicode identities across UI, MCP and import. |
| Import a bulk actor, rebuild, rename with same ID and repeat | Both imports reported creation. Separately, appending a note to a single-character file then importing identical JSON returned unchanged and removed the note. | High P0 / M, [stable mappings and guarded writes](integrations/foundry.md). |
| Export and restore on three sizes | ZIP failed both readers in every run. JSON matched its intended file subset. Separate offline copies restarted and reindexed. | Critical P0 / M, [D1](migration.md). |

**Positive controls.** In a second run, seed two local campaigns in distinct folders with identical slugs and invite a player to the first only. Listing and cross-campaign search returned only the first campaign. Its allowed page detail omitted the GM marker. The player received HTTP 403 for the GM-only page, history and export and 404 for the other campaign’s page. These controls do not cover overlapping storage roots, permission changes, public links, cached failure paths or all MCP tools.

**Browser smoke.** Chromium 159.0.8154.58, fresh contexts at 1366×900 and 390×844. Logged in with test sessions, navigated directly to dashboard, workspace, editor and graph, plus player portal and workspace on mobile. Inspected screenshots after 1.3 s. No document-wide horizontal overflow on these views. The role previews and lore/quests tabs are useful. At 390 px the 200 px graph filter pane left roughly 154 px for nodes. Floating refresh and theme buttons obscured portal text. Review was visible to the player. Both dashboard visits logged [React 418](https://react.dev/errors/418), a hydration mismatch. Root cause unconfirmed. Navigation load events for the owner editor were 103/75 ms respectively and 107 ms for the mobile portal, one sample per view. No interaction, accessibility or real mobile performance claim.

## Build, tests and operations

| Check | Result on the discovery snapshot |
| --- | --- |
| [Locked stack](../package-lock.json) | Next.js 15.5.19 App Router, React / DOM 19.2.7, TypeScript 5.9.3, better-sqlite3 11.10.0, SQLite 3.49.2 WAL + FTS5, sharp 0.35.3, marked 18.0.5, Zod 3.25.76, Vitest 4.1.9. |
| Native host | [Reproduction commands](performance.md). Node 22.23.5, npm 11.21.3, 512 packages installed with lifecycle scripts off. Compiled better-sqlite3 against local headers. Production build 53.92 s wall, including trace collection. Installed tree 761,209,293 bytes, standalone with public/static 153,173,196 bytes by du -sb. |
| Tests | npm test passed all 271 tests in 40 files in 8.44 s. npm run typecheck passed in 10.30 s. npm run lint exited 1 at the configuration prompt. |
| OCI | Fresh Linux amd64 build on Docker 29.10.1 with only NEXT_TELEMETRY_DISABLED=1 added to the builder, normal npm ci. Image inspect size 505,610,048 bytes, not registry transfer size. Local container with no network, read-only root and temporary data served login HTTP 200. Node 20.20.2, SQLite 3.49.2, UID 0, /app/LICENSE absent. No push, arm64 build, base OS vulnerability scan or byte-identical rebuild. |

[Vitest](../vitest.config.ts) defaults to an in-memory database. Existing suites cover parsing, sheets, filtering, role checks, mocked routes, caching, repair, job migrations and retry conflicts. Seven distinct API handlers are directly imported from tests out of 87 routes by source inspection. This is a coupling count. No line or branch coverage measurement was configured. Add on-disk upgrade and interruption fixtures, actual HTTP permission tests, backup interoperability and browser workflows. A passing unit suite did not predict the failures above.

### Dependencies and release risks

npm audit on the locked tree reported 29 affected packages (4 critical, 13 high, 12 moderate). With --omit=dev it reported 19 (3 critical, 12 high, 4 moderate). These are package classifications as of the run, not a count of reachable attacks. The critical production entries were next, cross-spawn and proxy-addr. The Windows-specific [cross-spawn](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) and [proxy address handling](https://github.com/advisories/GHSA-jqcg-44mw-7w3h) need platform and usage review. Next advisories include [AVIF](https://github.com/advisories/GHSA-2xp9-vwfh-vxw4) and [SVG](https://github.com/advisories/GHSA-2464-fhr4-w9xw) image processing. No exploitation was attempted.

npm outdated listed 20 direct packages including development tools. In-range candidates included Next 15.5.31, React 19.3.1, sharp 0.35.6 and MCP SDK 1.32.2. Direct high findings included sharp, Zod and MCP SDK. npm proposed a Zod major change. No import of the SDK or MiniSearch was found in app, lib or tests. MCP implements its own dispatch. Verify removal candidates by building and testing. Review transitive DOMPurify and js-yaml as well. The direct yaml package appears in outdated, separately from the js-yaml advisory. Re-run both audits and check the final image after updates.

| Risk · severity / effort / priority | Action |
| --- | --- |
| Runtime and package findings · critical / M / P0. [Node 20 is EOL](https://nodejs.org/en/about/previous-releases) in both image stages. | Choose a supported LTS with tested native modules, upgrade to a patched [supported Next line](https://nextjs.org/support-policy), verify embedded SQLite per D5. Separate major upgrades and retest contracts. |
| [Publish-only workflow](../.github/workflows/docker-image.yml) and missing distribution notice · high / M / P0. Mutable upstream image, base tags and actions hinder repeatability. | Apply S13. Include LICENSE and dependency notices, inventory bundled assets before distribution. Gate fork-owned GHCR releases on tests, standalone smoke, image scan and restore. Stage Renovate updates through review. Verify amd64 first and qualify arm64 separately. |
| Test and operator gaps · high / M / P0. Interactive lint and no general readiness probe. [Campaign health](../app/api/campaigns/[id]/health/route.ts) reads private files. | Configure noninteractive ESLint, exercise failure cases above, expose minimal readiness without campaign data and add redacted structured logs. |
| Browser regressions · medium / M / P1. Text obstruction and hydration errors. | Check dashboard render parity, reserve space for controls and collapse filters. Test keyboard and phone tasks for both roles. |
| [Getting started](../GETTING_STARTED.md) implies GitHub is required and public signup available · medium / S / P1. | Align setup and in-app guidance with local storage, invitation defaults, private repositories and tested recovery. |

**Checkpoint.** No target has been approved. Resolve intended hosting constraints, private-note and public publication rules, recovery objectives and the first Foundry system package before detailed planning.
