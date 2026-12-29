# Edition on the existing M5.2 screens

E0 references the synthetic workspace on 5079f0f (Kit run 52170565976). Its web tree matches 6bca18c (Foundation run 52169283699). The approved design reference is bench/ux-patterns at 1a7c822, Foundation experiment run 52469924815. Use the same synthetic Rust image pinned in foundation.yml. Compare matched viewport, locale, theme and actor only. No shared writer or real volume.

The Edition palette and Inter headings supersede the original visual choices of ADR 0003. Skeleton remains the token and component foundation. E1 bundles Latin and Cyrillic Inter and Literata from locked packages in a local chunk since Rust only serves script and stylesheet assets. The build includes their notices. Only appearance, language, text size and bounded pane widths belong in browser preferences.

E2–E5 and E7 target existing routes. Use the projected wiki for player references and the authenticated manager snapshot for authoring. A GM checking a saved player projection still has their own group membership and board privileges. The reference dialog must keep the original editor mounted. Validate focus, keyboard navigation, unsaved changes, resize, CSP, role changes and stale revisions before release.

E6 uses the revision-bound editor for visibility review. No quick write while drafting. The existing write path can normalize content and change public identity fields (m3/server/src/wiki_write.rs). It cannot verify the exact prospective projection. Do not automatically approve or retry, or infer access from an eye icon.

E8 requires independent review, the Foundation browser matrix, full Kit checks, recovery verification and owner approval before replacing Preview. On rollback drain pending writes, switch back to the verified matching UI and server, then check current revisions and access. Never restore an older database to reverse a UI change.
