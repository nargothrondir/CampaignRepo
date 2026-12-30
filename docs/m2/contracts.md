# HTTP compatibility contract v1

The [v1 signatures](contracts-v1.tsv) freeze the explicit methods at `c92114d` on the existing URLs. The version belongs to the fixture. Clients keep their current paths. Preserve this file during migration. Record an incompatible change as a new fixture version with rationale, client transition, fallback tests and owner review. Treat a security correction as an explicit deviation from observed behavior.

## Reading the fixture

- One row per method and route template. Match the [M0 registry](../m0/routes.md) for the effects to observe and the positive and negative identities. Combined roles are split by method. `X` has no supported payload and returns 404 to an otherwise eligible caller. GitHub (G), Foundry (F) and MCP (T) use the flag and credential conditions in that registry.
- Request lists top-level JSON field names, query names prefixed with `?` and headers prefixed with `@`. Slash separates groups. A handler can require several groups together. Fields span optional values and discriminated variants. Never send every field by default. For the exact validator follow `app<path>/route.ts` at the reference revision.
- Success lists top-level JSON keys, with slash separating possible shapes. Status defaults to 200 unless prefixed. Special values are `bytes`, `zip`, `html`, `redirect` and `empty`. Optional keys can disappear on serialization. Errors lists selected handler HTTP statuses. A dash means no specific expectation in that column. Shared guards, storage errors, framework errors and automatic HEAD/OPTIONS are outside these rows.
- Run `python3 scripts/m2-contract.py` against the fallback tree. It checks complete method coverage, unique keys, role mapping, closed routes, syntax and the presence of field names in route or helper sources. A name in a different branch can pass. This check cannot establish runtime parity, nested types, authorization or side effects. Retain the fallback checkout for source checks after routing moves to Rust.

## Shared wire behavior

[Middleware](../../middleware.ts) uses the current enabled account and live campaign membership. A missing or expired session gives 401 for protected data. Forced password rotation gives 403 except for the password change path among protected APIs. Protected HTML redirects to login or password change. Invalid campaign IDs and missing membership give 404. Disallowed player writes normally give 403. Match on status and structured fields, independent of translated error text. Middleware normally emits JSON with an `error` string, private no-store caching, a request ID, nosniff, no-referrer and DENY framing. Some handlers return empty errors.

Use the configured origin for browser mutations. Cross-site writes fail with 403. MCP can omit Origin. Transfer encoding or missing length (except absent length on DELETE) gives 411. Invalid or oversized lengths give 413. Maximum request sizes are 2 MiB generally and 12 MiB for paths ending in `/media`. Transport can reject malformed input first.

During read-only maintenance expect the `X-CampaignRepo-Read-Only: 1` marker on guarded responses. Blocked writes and fenced integration requests return 503 with `{"error":"Read-only maintenance","code":"READ_ONLY"}`. Preserve client drafts, reload current rights and revisions after maintenance, and require reconciliation before resubmitting. A successful GET must leave jobs, sessions, caches and persistent data unchanged in this mode.

## Required differential cases

Exercise these cases with disposable identities and data on both implementations. Compare the projected values and durable effects as well as envelope keys. Preserve equality across repeated identifiers while normalizing clocks and random IDs. Never retain real session cookies or tokens in fixtures.

| Case | Inputs and observable result in normal operation |
|---|---|
| Availability | GET live returns `{live:true}`. Ready returns `{ready:true}` or 503 with `{ready:false}` for an unusable store. |
| Session | POST login takes nonempty login and password strings. Check 400 malformed, 401 invalid, 429 throttled with Retry-After, or 200 with `ok` and boolean `mustChangePassword`. The [session cookie](../../lib/auth.ts) is `campaignrepo_session`, HttpOnly, SameSite=Lax, path /, 30 days, Secure on configured HTTPS or explicit secure cookies. Logout clears the session and returns JSON or 303 to /login for HTML. Replay must fail. |
| Scope | Create a local campaign with mode local, trimmed name and supported gameType. Membership in another campaign confers no rights here. Check [client projections](../../lib/permissions.ts) for omitted credentials and blank player repository coordinates. Compare revoked, disabled, owner, GM and player views after warming caches. |
| Discovery | For pages, graph, quests and search compare player accounts with manager preview using mode=player. Search accepts q, optional campaignId and includeMuted=1. Check results and mutedHidden against visible data only. Use both media paths. A hidden portrait must fail even when addressed directly. No hidden names, endpoints or GM graph edges may leak through [player projections](../../lib/player-pages.ts). |
| Page changes | POST requires name and category, defaults visibility to gm. PUT requires frontmatter object, content string and nonempty sha. DELETE requires If-Match (428 if missing). Pass Idempotency-Key on retries. Verify stale writes yield 409 and do not overwrite newer content. A successful PUT returns a new sha or syncPending=true with a message. Preserve the latter edit across restart and block conflicting saves until resolved. Confirm deletion and the alreadyMissing variant by readback. |
| Export and import | Owner export defaults to ZIP or accepts format=json. Check 409 with pending writes or changed snapshot, 429 while busy. For local Foundry use [v1 preview](../../lib/foundry-stage.ts) with worldId, kind and 1–50 documents. Apply the reviewed batch, reject conflicts with 409 and replay unchanged data without duplicate drafts. |
| MCP | With the flag on, check initialize and 202 notifications separately from authenticated data methods. Compare JSON-RPC id, result or error.code. Require campaign-scoped authorization for tool calls. Verify wrong scope and changed expectedSha cannot update a draft. |

## Shared investigation board

GET returns viewerId, manager, members, entries, positions, history and published nodes. Use the public source IDs from that response even as a manager. Every mutation requires `X-Board-Viewer` equal to the current viewer ID (409 otherwise) and at most 32,768 body bytes. [Strict commands](../../lib/investigation.ts) reject unknown fields.

- POST an entry with source, kind (note, theory or clue), tags, audience and recipients. Text defaults to empty and has a 2,000 character limit. Include text, a tag or a distinct target. Thread color requires a target. Use at most eight tags of 1–32 characters after cleaning. Only selected audience takes nonempty recipients, up to 100 other player IDs. All and author take empty arrays. Managers can see author-only notes.
- PUT the full entry command plus UUID id and positive integer revision. DELETE takes only id and revision. Other players cannot edit an entry even when visible (404). Managers and authors can edit. Recheck projected history after narrowing visibility.
- POST a position with action move, source, integer x and y in [-100000,100000] and revision zero on first placement. Use the latest returned position revision thereafter. Revisions are opaque. Never increment them client-side.
- Expect `{ok:true}` on success. Fetch again as another eligible viewer to confirm shared positions and attribution. Repeat with a stale revision (409), invalid command (400) and inaccessible entry (404). Handler denials use `{ok:false}`. Confirm no extra event was appended and hidden endpoints are absent from history.
