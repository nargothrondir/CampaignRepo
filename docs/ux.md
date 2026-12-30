# UX01–UX06 · Interface foundation and investigation

UX01–UX04 keep the existing routes, server permissions, saves, APIs, campaign formats and game packs. The UX work adds no dependency or remote service. The [P0 acceptance gates](acceptance/private-group.md) still apply independently.

## UX01 · Walkthrough and priorities

Baseline at `d54a039`. Evidence comes from code inspection and a synthetic private group. Impact and effort are engineering estimates. There has been no user study.

| Evidence in the baseline | Impact | Severity / effort | Response |
| --- | --- | --- | --- |
| `app/layout.tsx` hard-coded English. Account screens, controls and category labels mixed prose with stored identifiers. | Russian speakers needed English to start. Translating identifiers would break existing references. | High / medium | UX02 separates display strings from data. |
| Root theme picker, floating refresh and independent genre colors in `app/theme-presets.css` | Controls competed for space above reading and graph surfaces. No consistent light or system choice. | Medium / medium | UX03 puts controls in the header and makes genre styles optional. |
| `app/campaigns/[id]/page.tsx` had 12 campaign destinations alongside the dashboard link. `mobile-tab-bar.tsx` offered both Wiki and Portal to players even though the former redirected to the latter. | Duplicated links and dead ends. Mobile users could miss GM tools. | High / medium | UX04 shares destinations across screen sizes and keyboard search. |
| The command palette derived choices from the URL. Graph details offered relationship edits to readers. | Users could attempt actions that the server refused. | High / small | Filter by live membership and check server denials separately. |
| `workspace-client.tsx` gated the demo prompt on browser history without checking the page inventory. Dashboard cards surfaced storage details. | Returning groups could see setup prompts and opaque identifiers. | Medium / small | Offer examples inline only after a successful empty or starter-only load. Show system and role on cards. |

## UX02 · Language

[Request preferences](../lib/ui-request.ts) resolve the explicit browser choice first, then supported RU/EN language ranges by quality, with English as fallback. The initial HTML language and appearance come from the server. [UiProvider](../app/components/ui-preferences.tsx) updates the page in place. The preferences use one-year, host-only SameSite=Lax cookies with Secure on HTTPS. They belong to the browser and are shared across its accounts. No private text is stored in them.

Use paired `t(en, ru)` for short labels and `formatCount` for counted nouns. Include accessible names, prompts and empty states. Keep URLs, slugs, role and category IDs, stored game names, templates, custom labels and authored text unchanged. Default [category labels](../lib/ui-category.ts) have a consistency test against the template packs. Never translate text by rewriting rendered HTML.

Covered surfaces include sign-in, forced password change, getting started, campaign selection and creation, the demo browser, common navigation, workspace tabs, the player library and core graph controls. Campaign page headers use the same provider. Legacy editors, account and GM administration, advanced graph and family controls, generated article labels, diagnostics and other specialist tools still contain English.

## UX03 · Appearance

[Foundation styles](../app/foundation.css) use CSS color-scheme and light-dark() to follow system changes without a script or extra request. Light and dark explicitly override the OS. Campaign mode uses a dark frame and opts the reading surface into the existing preset and custom variables. The per-browser genre override remains available under Settings in that mode. Theme choice never saves a campaign edit. Check text, borders, focus and disabled states in both palettes before adding new components. Legacy fixed colors and older browsers without light-dark() need separate checks.

## UX04 · Navigation and access

[CampaignFrame](../app/components/app-bar.tsx) receives the role resolved by each server page. The [navigation model](../lib/ui-navigation.ts) drives the desktop rail, bottom tabs up to 800 CSS pixels and command palette. The rail remembers its compact state. Ctrl/Cmd+K opens search, arrows change the selection, Enter opens it and Escape closes the dialog. Results are fetched on demand and dropped on close. The media destination is `?tab=media`.

| Membership | Campaign entry and tools |
| --- | --- |
| Player | Portal with lore and quests, published dossiers and the shared investigation board. No manager commands, export or raw repository link. |
| GM | Wiki, player portal, graph editing, the players’ board, sessions and other management tools. Owner-only export and setup remain restricted. |
| Owner | GM navigation plus owner operations in the workspace. Instance administration requires a separate global privilege. |
| Missing or unknown | No campaign destinations. Server access checks remain authoritative. |

The portal opened by a GM is **not a screen-sharing mode**. Global search and navigation use the signed-in account's rights in each campaign. Use a separate player account for a player view. Changing language retains local form state. Navigating away from a draft can still discard unsaved changes.

## UX05 · Dossiers and one shared investigation

A campaign role applies only in that campaign. An authenticated member can create a separate campaign and become its owner. This grants no additional rights in the first campaign or instance administration.

1. **Prepare a dossier.** In the GM editor, set the player-facing name and description before approving a page for players. Publish the exact image revision separately. Preview the saved page with Player preview. The GM interface around it still has privileged navigation.
2. **Follow the evidence.** Players open Investigation under `/campaigns/{id}/graph`. Managers switch from the GM graph with `?board=1`. Select a pin and use Open card to reach its dossier, which links back to the same board focus. Only player-board records draw threads. Fullscreen preserves the active form and falls back to an in-page view. Escape exits.
3. **Choose the audience before saving.** A note, clue or theory can contain just a tag, just a link or any combination with text. Each entry has its own visibility button. All members is the initial choice. Select individual players or keep the entry with its author and managers. To keep commentary private on a shared connection, save the connection and commentary as two entries. The owner and GMs can read and moderate all audiences on currently published endpoints.
4. **Review activity.** History shows the latest 100 accessible changes with time, action, actor and version content. The author and last editor can differ. Entries refresh on save, manual refresh and tab return. Concurrent edits require review. There is no live push or offline draft guarantee.

[Publication](../lib/player-pages.ts) gives a masked page an opaque public address, a curated description, category and optionally a published portrait. Wiki links to it replace even custom labels. Removing the player name reveals the regular approved projection while preserving the public address and existing board links. Check other published prose, captions, media filenames and images manually. Prior disclosures cannot be recalled. Existing pages without an entity ID use a slug-based evidence key. Avoid repurposing those slugs for unrelated entities.

The [investigation endpoint](../app/api/campaigns/[id]/investigation/route.ts) resolves membership and projected cards on every operation. Writes require the current viewer ID header and updates and deletes require the last revision. The [event reader](../lib/investigation.ts) checks both current and historical audiences and both endpoints. Deleted records remain in history for authors and managers while endpoints stay visible. The SQLite v2 journal is outside campaign files, Git and ordinary wiki exports. Protect full offline backups as privileged data. The backup utility supports v1 and v2. Before upgrading, retain the matching v1 application and stores for rollback. Restoring them loses subsequent edits unless separately reconciled.

## UX06 · Shared positions and private views

- **Arrange.** Drag a pin with a mouse or finger, or focus it and use arrow keys. Shift increases the step. Moves are public to all campaign members with access to the card. Arranging two cards close together can suggest a connection even if the associated note is private.
- **Navigate.** Drag the background to pan. Pinch, scroll or use the zoom controls. Fit restores the overview. The card selector and center control locate a pin. Camera and filters stay in this browser view. Unmoved cards get [deterministic default positions](../lib/board-layout.ts) that can change with the published roster. Manually moved pins keep their saved coordinates.
- **Connect.** Select the first card, press Connect, then select a second card. Choose a thread color in the entry form. Old threads default to amber for notes, blue for clues and red for theories. The first tag labels a selected thread where there is room. The notebook lists all visible evidence, including parallel connections.
- **Tag.** Enter or comma confirms a tag. Paste a list, choose a suggestion or remove a chip. A pending final tag is included on save. Matching ignores an initial hash, case, repeated whitespace and Unicode composition. Board entries allow eight tags of 32 characters each. The page editor preserves existing array items, including imported tags with commas. Page tags belong to the GM publication, and entry tags inherit the entry audience. Filter by any of the selected tags to see matching published cards and the endpoints of matching entries. History uses its own visibility checks.
- **Conceal.** Under Portrait choose Hide portrait from players before publishing an unknown character. The GM retains the image. This blocks the current image file throughout the campaign, including other cards, active virtual portrait links and direct player requests. Changing the cover, deleting its page or lifting the restriction can restore an independent Media grant. Keep secret files unpublished in Media. Already downloaded copies cannot be recalled. A single entity retains a stable public identity across reveals. Two simultaneous independent identities for the same NPC would require separate publication rules.

The [board API](../app/api/campaigns/[id]/investigation/route.ts) returns `positions` as public source, x, y and revision. POST `{"action":"move","source":"card","x":120,"y":-90,"revision":0}` with the viewer header for the first move. Subsequent moves must supply the returned point revision. Integer coordinates are bounded to ±100,000. A stale move returns 409 and the client refreshes without replaying it. Each committed move appends one event to the existing v2 journal. History resolves identities and access at read time. A linked entry can specify `color` as red, amber, green, blue or violet. No separate tag catalog or position export is published.

Local boards check for updates after 15 seconds while visible and idle. Editing, saving and error states pause the timer. Manual refresh and tab return work on both local and remote storage. Avoid automatic polling of GitHub campaigns because publication can require remote reads per page. A protected image request also checks the live page set. Measure this cost on large campaigns before scaling up.

## Verification and follow-up

Run the [project checks](../AGENTS.md) and [group smoke test](../scripts/group-smoke.mjs) with the standalone build, static assets and SQLite binding staged. The UI tests cover locale resolution, plural forms, browser preferences, categories and role navigation. Chromium exercises 390 × 844 and 1440-pixel layouts, language persistence, OS color changes, keyboard focus, private markers, graph search, owner drafts, empty versus populated campaigns, media and family layout. Mobile emulation cannot establish physical-device, screen reader or full WCAG conformance.

Independent review found that the full-screen family viewer covered the frame, graph search lost keyboard focus, graph initials lost contrast, media links missed their tab and the palette truncated the API result set. This branch addresses all five. Follow up with draft protection before deeper editor changes, localized detail screens, graph interaction and contrast checks across presets, then physical-device and assistive technology testing. Keep those changes separate from the ongoing [soak](acceptance/group-soak.md).

### Local verification · 2026-12-18

Application `e768e79`, Linux x86-64, Node 24.24.0 and system Chromium. The locked install with scripts disabled, TypeScript check, 329 tests across 51 suites, Next production build, standalone smoke and Docker build passed. ESLint reported 27 warnings and zero errors. The offline Docker build missed the Go dependency cache for age. The regular local Docker build succeeded. No offline reproducibility claim is made.

On a synthetic eight-page chronicle the manager list with bodies included both a private NPC and an embedded GM note for the owner and GM. The player list returned six pages and neither marker. At 1440 × 960 the original force layout placed only one of eight node circles entirely inside the canvas. Fitting the initial and settled positions showed eight of eight for both management roles on the same data. A manual pan, zoom or search takes precedence during settling. The mobile smoke also checks node bounds. These checks cover the small fixture only.

### UX05 verification · 2026-12-19

Linux x86-64, Node 24.24.0, Chromium and a local Docker image built from `4dc4108`. Typecheck, production build, standalone restart smoke and Docker readiness passed. A single combined demo-rendering test exceeded five seconds under default parallelism, and passed with four workers. Splitting it by game retained all assertions and the original timeout. The standard run then passed 388 tests across 54 files. ESLint reported 27 warnings and no errors.

With six synthetic pages and three players, six entries were visible to the author, GM and owner, five to one recipient and four to the remaining player. History matched. After another player narrowed a new link, the excluded player lost both snapshots. Chromium checked a mobile light board at 390 × 844 and a dark desktop board at 1440 × 960, two GM graph portraits, a masked Cyrillic preview and navigation to the dossier. The standalone smoke also checks reveal, identity continuity, draft preservation and access removal. No physical device or Foundry server was used.

### UX06 verification · 2026-12-19

Application `46dbb9a`, Node 24.24.0 and Chromium on Linux amd64. Typecheck, 407 tests across 57 files, standalone production build, HTTP and mobile smoke, Docker build and readiness passed. ESLint had 27 warnings and no errors. The smoke test compares a drag with another account's displayed placement and verifies persistence after a server restart. The independent 24-hour P0 workload uses a different build.

On a separate local synthetic campaign, two browser sessions confirmed automatic position refresh. Emulated touch drag, pinch zoom and keyboard movement worked after a restart. A GM hid and restored a portrait, both player URLs returned 404 while hidden and the GM retained access. A private tag stayed out of another player's filter list. These checks do not establish physical-device compatibility or performance for large graphs.

## Edition UI backlog

Keep the [accepted Edition workspace](../bench/foundation/EDITION.md#e8-acceptance) and existing controls. These requests are pending implementation.

- **Appearance.** Keep System, Light and Dark independent of the campaign accent palette, for example green or burgundy. Check text, controls and focus contrast for each palette in both modes, including changes to the system theme. Who chooses the campaign default and whether personal overrides are allowed remain open.
- **Mobile toolbar.** Let users move the single toolbar with Back, panel controls, theme and menu to the top or bottom. Remember their choice. Respect safe areas and the on-screen keyboard, keeping focused controls and edits visible. Desktop keeps the toolbar at the top.
- **Fullscreen.** Offer the Fullscreen API through a menu item or icon on an explicit user gesture. Provide a visible exit and respect browser exit controls. Preserve scroll position and adjust the viewport on entry and exit. Keep the ordinary view usable when unsupported or denied. No PWA requirement or forced hiding of browser controls.
- **Diagnostics for discussion.** Opt in to sanitized UI events and errors correlated with API requests by opaque request ID. Exclude passwords, tokens, cookies, private content and raw request or response bodies. Keep production audit logging a separate decision.
