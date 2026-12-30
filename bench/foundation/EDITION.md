# Edition on the existing M5.2 screens

## Approved implementation reference

Reuse the [workspace sources](https://github.com/nargothrondir/CampaignRepo/tree/1a7c822cb9fb263e0bbad2e2ffa1a5c332826cac/bench/patterns/workspace) from `bench/ux-patterns` at `1a7c822cb9fb263e0bbad2e2ffa1a5c332826cac` ([experiment](https://github.com/nargothrondir/CampaignRepo/actions/runs/52469924815)). Keep this reference independent of the candidate. Changing the approved reference requires owner acceptance.

Check the approved workspace against these criteria.

- Use Inter headings and Literata body text at 16, 18 or 20 px. Center the document in the available workspace as either side panel is resized. Both panels are adjustable.
- Keep one compact row on mobile. Place the GM eye for player preview on the left and reading settings on the right. The later theme decision replaces the menu with a click cycle through system, light and dark.
- Preserve browser Back and Forward. Use familiar Lucide icons with tooltips, visible keyboard focus and accessible names via text or ARIA. Keep Save, Cancel and destructive confirmations explicit in text.
- Only the GM can preview the player view. Players see no hints of restricted content. The server enforces live permissions.

Replace synthetic state with authorized application data. Compare identical fixtures, roles, viewports, locales, themes and interaction states. Review visual fidelity separately from functional behavior.

Use [UI Foundation](../../.github/workflows/foundation.yml) to reproduce the [paired comparison](pair.mjs) and [Rust rehearsal](check.mjs). The [run for `2c78736`](https://github.com/nargothrondir/CampaignRepo/actions/runs/52571227005) records verification, not owner acceptance.

## Rollout and safeguards

E0 references the synthetic workspace on 5079f0f (Kit run 52170565976). Its web tree matches 6bca18c (Foundation run 52169283699). E0 used a pinned synthetic Rust image. No shared writer or real volume.

The Edition palette and Inter headings supersede the original visual choices of ADR 0003. Skeleton remains the token and component foundation. E1 bundles Latin and Cyrillic Inter and Literata from locked packages in a local chunk since Rust only serves script and stylesheet assets. The build includes their notices. Only appearance, language, text size and bounded pane widths belong in browser preferences.

E2–E5 target existing routes. E7 covers only part of the remaining screens. Use the projected wiki for player references and the authenticated manager snapshot for authoring. A GM checking a saved player projection still has their own group membership and board privileges. The reference dialog must keep the original editor mounted. Validate focus, keyboard navigation, unsaved changes, resize, CSP, role changes and stale revisions before release.

E6 uses the revision-bound editor for visibility review. Parallel publication remains blocked while a draft is open. The existing write path can normalize content and change public identity fields (m3/server/src/wiki_write.rs). It cannot verify the exact prospective projection. Do not automatically approve or retry, or infer access from an eye icon.

## E8 acceptance

The owner accepted Edition at [PR #3](https://github.com/nargothrondir/CampaignRepo/pull/3) head `d056f14`, identical in content to merge `7ff63ed`. GM dossiers support browser Back and Forward with a draft guard. Mobile keeps a separate Catalog button and page actions. The approved exception uses an Edit icon without its text label at widths up to 420 px.

- Review covered [16 reference pairs](https://github.com/nargothrondir/CampaignRepo/actions/runs/52696542294) and the [Rust Preview](https://github.com/nargothrondir/CampaignRepo/actions/runs/52696542278) with `Findings []`.
- [Foundation on `7ff63ed`](https://github.com/nargothrondir/CampaignRepo/actions/runs/52704666649) passed the paired comparison, real amd64 Preview and Kit browser and rollback checks on amd64 and arm64. Independent review confirmed synthetic recovery.
- [Legacy](https://github.com/nargothrondir/CampaignRepo/actions/runs/52704674712) and [Kit](https://github.com/nargothrondir/CampaignRepo/actions/runs/52704674776) passed on PR #1’s synthetic merge `47e4615`. [Publication](https://github.com/nargothrondir/CampaignRepo/actions/runs/52704666442) was skipped.

Preview replacement requires separate approval. Production remains blocked. On rollback drain pending writes, switch back to the verified matching UI and server, then check current revisions and access. Never restore an older database to reverse a UI change.

## Source transfer and comparison

The document workspace reuses the approved layout and rules from
`bench/patterns/workspace` at `1a7c822`. The scoped stylesheet is
`m3/web/edition.css`. App and Wiki own the shell and catalog. Article mounts
Heading and Context against the active snapshot. The dashboard, campaign
index, board and administration remain separate screens.

For work branches, open an internal draft PR targeting `migration/kit-static`.
[Kit](../../.github/workflows/kit-static.yml) checks the PR head directly.
On migration pushes UI Foundation calls Kit unless Publish already does.
Match the artifact SHA and checkout to the current head before review.
The owner-triggered paired job and Kit produce separate evidence.

- Download `edition-pairs` for 16 Chromium pairs and `measurements.json`.
  The left side runs the pinned prototype. The right side runs the static
  client against read-only responses derived from the same synthetic people.
  Check both themes at 1200×675 and 390×844. Compare the GM reading, links
  and editing views and the player reading view. The player harness mounts
  Player directly with the public projection. These captures cannot establish
  server authorization or persistence. Geometry is diagnostic, not a pixel gate.
- Download `foundation-preview` for the separate Rust rehearsal. It uses the
  amd64 Preview built by Kit from the same revision, including its own static files and fresh synthetic seed. Check both roles,
  access boundaries, edits, revision conflicts, interrupted requests and CSP.
  The Kit workflow also checks both architectures and rollback.

The app edits the full Markdown source under the existing revision contract.
The prototype edits a private excerpt in memory. Never treat a whole document
as a private note based on its opening block. While drafting, rail eyes show
the saved snapshot only. They cannot trigger a second write. The GM reference
uses relationship labels when available. Player links come from the server's
projected documents. No fixture or prototype entry point ships with Preview.
