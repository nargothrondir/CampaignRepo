# HTTP parity registry at 253e3e4

The unit of parity is the explicit method and path. Each row maps to `app<path>/route.ts`. The role column combines [middleware](../../middleware.ts), [playerRoute](../../lib/permissions.ts), [database checks](../../lib/db.ts) and the handler. Owner labels assign technical review responsibility. The cases below specify required differential tests for M2–M5. They are source findings and test designs, not a claim of executed parity.

## Fixture and assertion key

Use two disposable campaigns A and B with distinct private markers, repeated slugs, a published alias with hidden portrait, a published portrait, hidden endpoints, unpublished drafts, private and targeted notes and a pending edit. Include a local root and mocked GitHub. For each listed verb run the role fixture and the negative control below through the full HTTP stack. Read back the named effect after mutation. Compare status, headers, response fields, media, file and database changes, audit, queue and notifications between fallback and candidate. Normalize generated values while preserving identity and ordering. A denial must preserve business state, exclude private content and disclose no new information about inaccessible resources. Record existing failures separately and block unsafe parity.

| Fixture | Success case | Negative control |
|---|---|---|
| Public | No session, valid request | Unsupported method, no additional data. Test invalid credentials on login and readiness failure separately |
| U | Current enabled account, scope to self | Missing, expired or disabled session. Forced rotation permits password change only among protected endpoints |
| A | Global administrator | Ordinary account, including a campaign owner |
| O | Owner of A | GM and player of A |
| M | Owner and GM of A | Player of A |
| P | Members of A including two players with different visibility | Revoked member, B-only user and global admin without membership. Also compare player projections to manager data |
| P/M | P reads, M mutates | Player writes and P negative controls |
| U/O | U lists or creates, O disconnects | Anonymous, GM disconnect and owner with unresolved changes |
| X | Disabled even for eligible callers. Expect 404 and no effects | Repeat with otherwise valid input, optional flags and member session. Preserve denial even where a handler exists |
| G | CAMPAIGNREPO_GITHUB=1 plus indicated role with mocked provider | Default off, wrong callback state or inaccessible repository |
| F | CAMPAIGNREPO_IMPORTS=1 plus M on local storage | Default off, player or unsupported document. Other import paths remain X |
| T | CAMPAIGNREPO_MCP=1 with a scoped token for data methods | Default off, expired or revoked grant, other campaign or insufficient scope |
| T+U | MCP enabled, session for token management | Flag off, player write grant or foreign token ID |

For all campaign operations also repeat after membership removal and with a different campaign ID. For mutations check origin, content length and size boundaries in middleware. Bearer MCP may omit Origin. With a valid session, use an ineligible role to distinguish authorization from input rejection. Test implicit HEAD against GET visibility and OPTIONS separately. The registry excludes framework-generated methods, document pages and static assets.

## Route cases

| Path | Methods | Owner | Fixture | Expected effect or disabled capability |
|---|---|---|---|---|
| `/api/admin/users` | GET POST PATCH | Identity | A | List, provision and change operator accounts, reset credentials, protect final admin |
| `/api/ai-settings/models` | GET | AI | X | Model list |
| `/api/ai-settings` | GET PUT | AI | X | User AI configuration |
| `/api/auth/change-password` | POST | Identity | U | Change own password, include mandatory rotation and reject wrong current credentials |
| `/api/auth/login` | POST | Identity | Public | Create session, reject disabled account or wrong password and check throttling |
| `/api/auth/logout` | POST | Identity | Public | Clear cookie and session, repeat without session |
| `/api/auth/oauth/[provider]/callback` | GET | Identity | X | OAuth callback |
| `/api/auth/oauth/[provider]/start` | GET | Identity | X | OAuth start |
| `/api/auth/oauth/providers` | GET | Identity | Public | Return both providers and registration disabled |
| `/api/auth/register` | POST | Identity | X | Self-registration |
| `/api/campaigns/[id]/activity` | GET | Wiki | M | Activity scoped to the campaign |
| `/api/campaigns/[id]/admin/invites` | GET POST DELETE | Identity | M | List, issue and revoke invitations, only owner grants GM |
| `/api/campaigns/[id]/admin/members` | GET POST PATCH DELETE | Identity | M | List, add existing user, update groups or role and remove. Only owner transfers ownership. GM cannot manage GM peers |
| `/api/campaigns/[id]/admin/reviews` | GET PATCH | Wiki | M | List review items and apply review decisions |
| `/api/campaigns/[id]/ai-chat` | POST | AI | X | Chat |
| `/api/campaigns/[id]/ai-settings` | GET PUT | AI | X | Campaign AI configuration |
| `/api/campaigns/[id]/boards` | GET PUT DELETE | World | M | List, save and delete legacy boards separately from investigation |
| `/api/campaigns/[id]/calendar` | GET PUT | World | M | Read and update calendar, compare displayed date |
| `/api/campaigns/[id]/categories` | GET PUT | Wiki | M | Read and change categories |
| `/api/campaigns/[id]/category-properties` | GET PUT | Wiki | M | Read and change category fields |
| `/api/campaigns/[id]/dashboard` | GET PUT | World | M | Read and update dashboard |
| `/api/campaigns/[id]/demo` | GET POST DELETE | World | M | Inspect, install and remove demo content on a disposable instance |
| `/api/campaigns/[id]/export` | GET | Storage | O | Compare archive bytes and filenames to source inventory and test size limits |
| `/api/campaigns/[id]/family-trees` | POST PUT | World | M | Create and update family tree |
| `/api/campaigns/[id]/fork-proposals` | GET POST PATCH | Wiki | X | Fork proposal workflow |
| `/api/campaigns/[id]/generate` | POST | World | M | Generate from random tables, refuse AI mode |
| `/api/campaigns/[id]/graph` | GET | World | P | Compare role-specific graph nodes, edges and timeline, exclude hidden endpoints |
| `/api/campaigns/[id]/groups` | GET PUT | Identity | M | List and update groups |
| `/api/campaigns/[id]/health` | GET | Storage | M | Inspect campaign health |
| `/api/campaigns/[id]/imports/characters/diff` | POST | Import | X | Character diff |
| `/api/campaigns/[id]/imports/characters` | POST | Import | X | Character import |
| `/api/campaigns/[id]/imports/csv` | POST | Import | X | CSV import |
| `/api/campaigns/[id]/imports/foundry` | POST | Import | F | Preview without writing then apply reviewed local drafts. Reject stale reviews, conflicts and remote storage |
| `/api/campaigns/[id]/imports/foundry-actors` | POST | Import | X | Legacy Foundry actor import |
| `/api/campaigns/[id]/imports/google-docs` | POST | Import | X | Google Docs import |
| `/api/campaigns/[id]/imports/journals` | POST | Import | X | Journals import |
| `/api/campaigns/[id]/imports/legendkeeper` | POST | Import | X | LegendKeeper import |
| `/api/campaigns/[id]/imports/notion` | POST | Import | X | Notion import |
| `/api/campaigns/[id]/imports/obsidian` | POST | Import | X | Obsidian import |
| `/api/campaigns/[id]/imports/onenote` | POST | Import | X | OneNote import |
| `/api/campaigns/[id]/imports/roll20` | POST | Import | X | Roll20 import |
| `/api/campaigns/[id]/imports/worldanvil` | POST | Import | X | World Anvil import |
| `/api/campaigns/[id]/investigation` | GET POST PUT DELETE | Board | P | Read, add, revise, remove entries and move cards. Verify actor, audience, event order, expected revision and viewer ID |
| `/api/campaigns/[id]/lexicon` | GET PUT | World | M | Read and save lexicon |
| `/api/campaigns/[id]/manuscripts/[slug]` | GET PUT DELETE | World | M | Read, update and delete manuscript |
| `/api/campaigns/[id]/manuscripts` | GET POST | World | M | List and create manuscripts |
| `/api/campaigns/[id]/maps` | GET PUT DELETE | World | M | Read, update and delete maps |
| `/api/campaigns/[id]/media/[...path]` | GET | Media | P | Read permitted bytes. Verify masked portrait, grant SHA and revocation |
| `/api/campaigns/[id]/media` | GET POST PATCH DELETE | Media | M | List, upload, edit metadata and delete media |
| `/api/campaigns/[id]/migrate-to-github` | POST | Storage | G+O | Move local campaign to verified private repository. Abort on byte mismatch or changed target |
| `/api/campaigns/[id]/muted-tags` | GET PUT | Wiki | M | Load and save muted tags |
| `/api/campaigns/[id]/pages/[slug]/history` | GET | Storage | G+M | Read history and versions, check token and backend |
| `/api/campaigns/[id]/pages/[slug]/presence` | GET POST | Wiki | M | Read editor presence and announce start or end |
| `/api/campaigns/[id]/pages/[slug]/relationships` | POST DELETE | Wiki | M | Add or remove links, verify both endpoints |
| `/api/campaigns/[id]/pages/[slug]` | GET PUT DELETE | Wiki | P/M | Project page by role, manager edits and deletes, preserve dirty revisions |
| `/api/campaigns/[id]/pages/[slug]/share` | GET POST DELETE | Wiki | X | Share links for pages |
| `/api/campaigns/[id]/pages/[slug]/watch` | GET POST | Wiki | M | Read and toggle own watch |
| `/api/campaigns/[id]/pages/bulk` | PATCH DELETE | Wiki | M | Bulk page edits and deletion, check partial failures |
| `/api/campaigns/[id]/pages` | GET POST | Wiki | P/M | List projected pages, manager creates page |
| `/api/campaigns/[id]/public` | GET POST DELETE | Wiki | X | Public publication control |
| `/api/campaigns/[id]/quests/[slug]` | GET PUT DELETE | World | M | Read, update and delete quest |
| `/api/campaigns/[id]/quests/[slug]/share` | GET POST DELETE | World | X | Quest shares |
| `/api/campaigns/[id]/quests` | GET POST | World | P/M | Player GET requires mode=player and filtered references, manager lists or creates quests |
| `/api/campaigns/[id]/repair` | POST | Storage | O | Repair disposable repository, preserve pending edits |
| `/api/campaigns/[id]/search-index` | POST | Wiki | M | Trigger search reindex |
| `/api/campaigns/[id]/sessions/[slug]` | GET PUT DELETE | World | M | Read, update and delete session |
| `/api/campaigns/[id]/sessions` | GET POST | World | M | List and create sessions |
| `/api/campaigns/[id]/setup` | GET | Storage | O | Get setup information |
| `/api/campaigns/[id]/suggestions` | POST | Wiki | M | Submit suggestion, verify review state and notifications |
| `/api/campaigns/[id]/sync` | GET POST PATCH | Storage | M | Inspect queue, flush and resolve conflicts, verify stale revisions remain pending |
| `/api/campaigns/[id]/templates` | GET POST | Wiki | M | List and create templates |
| `/api/campaigns/[id]/theme` | GET PUT | World | M | Read and update campaign theme |
| `/api/campaigns/[id]/validation` | GET POST | Storage | M | Inspect repository, initialize missing structure then validate |
| `/api/campaigns` | GET DELETE POST | Storage | U/O | List own memberships, create local campaign as owner, G for remote create or connect. Owner disconnect only with no unresolved work |
| `/api/github/app/callback` | GET | GitHub | G+U | Process app installation callback with state check |
| `/api/github/app/manifest/callback` | GET | GitHub | G+A | Complete app registration |
| `/api/github/app/manifest/start` | GET | GitHub | G+A | Prepare app registration |
| `/api/github/app/start` | GET | GitHub | G+U | Start app installation |
| `/api/github/connect` | POST | GitHub | G+U | Connect personal access credential without echoing it |
| `/api/health/live` | GET | Release | Public | Liveness response without sensitive details |
| `/api/health/ready` | GET | Release | Public | Readiness, return 503 on dependency failure |
| `/api/invites/[token]` | GET POST | Identity | U | Inspect and accept active invitation, refuse revoked or reused token |
| `/api/mcp` | GET POST | MCP | T | Discover authorized resources and tools, dispatch scoped calls |
| `/api/me` | GET | Identity | U | Return own sanitized profile |
| `/api/notifications/[id]` | POST | Identity | U | Mark own notification read |
| `/api/notifications` | GET POST | Identity | U | List own notifications and mark read |
| `/api/reviews` | GET | Wiki | U | Aggregate managed campaign reviews only |
| `/api/search` | GET | Wiki | U | Search only authorized content across memberships |
| `/api/site/[slug]/clone` | POST | Wiki | X | Public site clone |
| `/api/site/[slug]/rating` | POST | Wiki | X | Public site rating |
| `/api/tokens` | GET POST DELETE | MCP | T+U | List own tokens, mint for a campaign, revoke own. Players may request read scope only |
| `/campaign-media/[id]/[...path]` | GET | Media | P | Same handler as API media bytes, test both URLs |
| `/public-media/[slug]/[...path]` | GET | Media | X | Public site assets |
| `/share/[token]/media/[...path]` | GET | Media | X | Shared page assets |

## Cases that cross boundaries

- **Campaign creation.** A player in A can create a separate local campaign and becomes its owner. This confers no new rights in A. A product policy change needs separate approval. Global administrator status alone does not grant campaign access.
- **Investigation.** Repeat move, connection, color, tag, note, audience narrowing and delete with an author, a selected viewer, another player and a manager. Compare history and latest positions after restart. A manager or the author may modify an existing visible entry. Reject another player’s edits, stale revisions and mismatched X-Board-Viewer. Verify filtered graph and both media paths after unpublishing. See [board logic](../../lib/investigation.ts).
- **MCP.** When enabled, initialize and lifecycle notifications can run before authentication. Compare resource discovery, tool listing and actual tool calls. Any live member token can search its one campaign through both search tools, get a projected page and read the permitted graph. Managers also list templates, media, review queue and setup instructions. Manager write scope adds single and batch draft creation and revision of private unapproved drafts. Reject approval, cross-campaign arguments, downgraded scope and stale revisions. See [dispatch](../../app/api/mcp/route.ts).
- **Maintenance.** Some GETs can mutate state, including GitHub callbacks and cache refresh. Include these, auth cookies and side effects of failed requests in the read-only drill. Separate delivery of authorized reads from mutating work.

## Evidence and gaps

Run `python3 scripts/m0-routes.py` from the root. This source check detects route and method drift, including named re-exports. Review new export syntax and middleware changes manually. A matching count does not establish access or payload compatibility.

Existing anchors in [tests](../../tests) include auth, login-throttle, campaign-route, pages-route, page-detail-route, pages-bulk-route, reviews-route, validation-route, player-projection, investigation-board, portrait-privacy, media-response, mcp-route, export, github-migration and foundry-stage. Use [group smoke](../../scripts/group-smoke.mjs) for integrated checks. Handler-only tests can bypass middleware. Treat every method without a recorded full-stack positive and negative transcript as open for differential testing. In particular, verify disabled imports, publishing, AI and OAuth over HTTP, callback state changes with mocks, manager-only world tools and the two read/write paths for investigation and page edits before removing any handler.
