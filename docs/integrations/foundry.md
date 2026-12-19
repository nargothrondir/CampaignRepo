# Foundry VTT integration proposal

Discovery at `83f5816`. No module or synchronized API was implemented. V13 and V14 are targets. The public APIs below were reviewed, but neither runtime was exercised. **First make manual JSON imports safe. Then pilot an optional GM-operated module that stages selected data directly in CampaignRepo over HTTPS.** The GM reviews and applies the changes in CampaignRepo. No Relay, background polling, Foundry credentials on the server or permanent connection is required.

## Dossiers and the shared investigation

Use [Foundry Actor JSON export](https://foundryvtt.com/article/actors/) as manual input to the reviewed envelope below. Foundry’s Import Data action overwrites the selected Actor. It cannot safely merge campaign knowledge or reconcile audiences.

Keep the world and source document IDs in the GM mapping. A player-facing name, portrait URL or public dossier ID is never a merge key. A reveal changes publication only. Preserve local edits, including masks, by stopping on a changed target. Keep evidence, recipients, revisions and activity history solely in CampaignRepo. A future outbound adapter should preview a separate, explicitly approved player handout with a field allowlist and verify Foundry document permissions before publishing. Never send an entire GM Actor or board to player clients. No reverse adapter ships with UX05.

## Phase 2 local JSON contract

The [version 1 endpoint](../../app/api/campaigns/[id]/imports/foundry/route.ts) requires CAMPAIGNREPO_IMPORTS=1, a local campaign and an authenticated owner or GM. POST to `/api/campaigns/{id}/imports/foundry` with the configured Origin, JSON body and a session cookie. Legacy import paths remain closed.

```json
{"version":1,"worldId":"city-01","kind":"Actor","documents":[{"_id":"agent01","name":"Ирина","type":"npc"}],"action":"preview"}
```

Review each returned item. Resubmit the same selection with action `apply` and the returned `review` hash. HTTP 409 requires a new preview and manual resolution. Stable source IDs use the supplied persistent world ID and Foundry document IDs. Keep that world ID unique and stable across exports. Supported kinds are Actor, Character and Journal. Journal text pages require _id, name, type text and text.content. The request limit is 2 MiB with up to 50 documents per batch. See the [input and merge rules](../../lib/foundry-stage.ts) and [interruption tests](../../tests/foundry-stage.test.ts).

Actor drafts contain identifying story information only. Journals use a limited text conversion. Raw source data is excluded. New pages remain private and unapproved until reviewed. Manual edits are protected on changed input. Test with synthetic exports only. No module, live synchronization or V13/V14 runtime compatibility certification is included.

## Discovery behavior and release risks at 83f5816

The [import UI](../../app/campaigns/[id]/tools/import/import-client.tsx) takes pasted JSON. All three routes use [session authentication](../../lib/auth.ts) and [owner or GM permissions](../../lib/db.ts). [Foundry documents Actor JSON export](https://foundryvtt.com/article/actors/). Keep that file path available to authorized users when browser connectivity is unavailable.

| Evidence from code review | Impact | Priority, severity and estimated work |
| --- | --- | --- |
| [Single character](../../app/api/campaigns/[id]/imports/characters/route.ts) stores raw JSON, a SHA-256 hash and an imports row. Even `unchanged` writes a name-derived page without an expected revision. [Local writes](../../lib/storage-local.ts) then replace existing content. | Manual edits can disappear. Raw exports persist in storage and potentially Git history. | P0 · high · medium. Skip identical imports, guard writes, minimize retained fields and restrict raw sources to trusted managers. |
| [Bulk actors](../../app/api/campaigns/[id]/imports/foundry-actors/route.ts) looks for `foundryId` in a [snapshot](../../lib/search.ts) whose builder omits it. Fallback uses the name. Preview compares file length to body length when content is available. | A rename can duplicate a character, a matching slug can replace unrelated content, and preview cannot reliably detect edits. | P0 · high · medium. Block unverified matches and compare normalized fields against stored revisions. |
| [Journals](../../app/api/campaigns/[id]/imports/journals/route.ts) flattens pages, skips image pages, drops source IDs and writes by slug with one visibility setting. [Foundry permissions](https://foundryvtt.com/article/journal/) can differ by page and secret block. | Same-name collisions and inadvertent publication of private passages when sharing the result. | P0 · high · medium. Keep page identities separate, exclude secrets, flag unsupported content and require publication review. |

In [local checks](../audit.md#local-acceptance-checks) an unchanged single-character reimport erased a manual note. Renaming a bulk actor with the same ID created a second page. Journal permission risks are based on code review. Existing GM defaults reduce accidental exposure but do not preserve the source permission model.

## Public API surface

Ship an optional [module manifest](https://foundryvtt.com/article/module-development/) with an ES module. Declare verified versions only after testing. Use a manual selection action after initialization. Avoid internal database files, private hooks and automatic write-back.

| Capability | V13 | V14 | Use |
| --- | --- | --- | --- |
| Client initialization | [ready](https://foundryvtt.com/api/v13/functions/hookEvents.ready.html) | [ready](https://foundryvtt.com/api/v14/functions/hookEvents.ready.html) | Enable the GM action after world data loads. |
| Identity | [fromUuid](https://foundryvtt.com/api/v13/functions/foundry.utils.fromUuid.html) | [fromUuid](https://foundryvtt.com/api/v14/functions/foundry.utils.fromUuid.html) | Read the document UUID, resolve again before sending and stop on missing documents. |
| PCs and NPCs | [Actor](https://foundryvtt.com/api/v13/classes/foundry.documents.Actor.html) | [Actor](https://foundryvtt.com/api/v14/classes/foundry.documents.Actor.html) | Check `testUserPermission` for the active user. Start with world actors, excluding synthetic token actors and compendia. |
| Journal text | [JournalEntryPage](https://foundryvtt.com/api/v13/classes/foundry.documents.JournalEntryPage.html) | [JournalEntryPage](https://foundryvtt.com/api/v14/classes/foundry.documents.JournalEntryPage.html) | Check both entry and page. Extract only selected text, omitting secrets and unresolved references. Reject ambiguous markup. |
| Locations | [Scene](https://foundryvtt.com/api/v13/classes/foundry.documents.Scene.html) | [Scene](https://foundryvtt.com/api/v14/classes/foundry.documents.Scene.html) | Create a draft from an explicitly chosen name or journal page. Exclude tokens, notes, walls, maps and hidden layers by default. |

## Proposed workflow and trust boundary

1. A CampaignRepo owner or GM binds a campaign to one specific Foundry world. Generate an opaque binding ID and record the expected Foundry origin, world ID, system ID and versions. Clones and restores require explicit confirmation of identity. A world name or source UUID alone cannot distinguish copies.
2. The manager creates a short-lived, single-use grant for staging one batch on this binding. Pass it explicitly to the module, in memory only. Use an Authorization header on a dedicated versioned endpoint, omit cookies, reject redirects and allow only the paired HTTPS origin and required preflight headers. No URL tokens, shared settings, document flags, socket broadcasts or account-wide [personal tokens](../../lib/db.ts). [CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS) governs browser access. Independently verify grant, expiry, binding, scope and current membership server-side as recommended by [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html). Other modules share the browser context. Use offline transfer if the world is untrusted.
3. A Foundry GM selects records and previews the outgoing fields. The module sends only a bounded, versioned batch of UUID, kind and allowed fields. Browser-supplied roles and content are untrusted. Enforce limits on bytes, depth, count and rate before expensive processing. Validate schemas, sanitize markup, forbid arbitrary URL fetches and use server-generated storage names. Expire staged data. Return an opaque batch receipt with one non-secret locator per submitted item, revealing no target status. The grant cannot read campaign data, apply changes or publish.
4. Recheck the manager's session, campaign rights and CSRF protection in CampaignRepo for review and commit. Show per-field changes. New content starts GM-only and unapproved. Publish a separately reviewed selection of NPC fields to permitted players. Never infer visibility from Foundry ownership. Keep source metadata, unapproved changes, private notes and hidden links out of all player responses, including search, graph, exports and MCP.
5. Offer a GM-only “Open in CampaignRepo” action using the item locator, resolved only after approval and authorization. Require normal login and fresh page authorization on every visit. Denied, missing and unlinked targets must be indistinguishable. Players can use their own campaigns and notes, including manual entry, without any Foundry installation or privileges.

## Identity, ownership and recovery

- Extend the existing imports mapping with a unique key on `(campaignId, bindingId, documentUuid)`, a stable target reference surviving page renames, the adapter version, the last accepted source hash and the applied target revision. Export mappings privately with the campaign. Never match by title. For legacy files without a verified world and UUID, require explicit matching or create a fresh draft. Block collisions.
- Foundry owns mechanics. Show selected stats as a source snapshot. CampaignRepo owns narrative, relationships, aliases, local notes and publication. Journal excerpts and actor biographies can seed drafts. Keep later source revisions separate from local prose. Use explicit system/version adapters and a generic descriptive fallback. The current D&D sheet heuristic provides no proof of Vampire compatibility. Validate each intended system package and edition with consented fixtures.
- Hash normalized allowed fields server-side. An unchanged source is a no-op. A changed source gets a preview. If the target also changed, require manual resolution. Check the expected target revision again on apply. Persist a recoverable per-item record across storage and SQLite writes. After a lost response require a fresh grant with the same binding, batch ID and payload hash. Return the prior receipt on a verified retry and reject a changed payload under that ID. Reconcile partial writes before retrying. Missing sources prompt review, never automatic deletion.
- Disable a binding to revoke grants and discard pending work while keeping accepted pages. Restore previous content from a protected snapshot if needed. Do not assume a Git revert removes disclosed secrets.

**Pilot acceptance.** On both V13 and V14, test a target Vampire system where available and an unrelated system. Record exact builds. Exercise equal IDs in separate worlds, repeated import, rename, equal-length edits, duplicate names, stale previews, mixed-permission journals, interrupted writes, grant replay, revoked membership, hidden NPC references and offline use. Require zero silent overwrites and zero unauthorized disclosures before wider use.
