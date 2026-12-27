# Building a four-screen chronicle

**Recommendation pending approval.** Keep native Svelte and a small shared set of visual tokens and components. Try Skeleton first if a future feature needs several coordinated controls. Its design was denser and took fewer nonblank lines. The evidence for reduced maintenance across a whole application is insufficient to justify a global dependency or replacing existing screens.

## Design and measurements

Three independent same-model agents in separate worktrees started at 7321a62 with one brief, nominal 4k generation targets, one implementation pass each and no local builds. They shared six synthetic records, state, translation helper and preference persistence. They independently composed a searchable directory with statistics, dossier with a related contact, and settings. After [freezing those screens](https://github.com/nargothrondir/CampaignRepo/commit/cf71b6d), each received the same 1.5k target to add a favorites list, navigation, opening a dossier, removal and an empty state. All delivered in one further pass without extra dependencies. Token usage, elapsed human effort and long-term upgrade hours were unavailable. Initial agent quota failures preceded implementation and are excluded.

[Extension diff](https://github.com/nargothrondir/CampaignRepo/compare/cf71b6d...f581bfb) before integration corrections. [Measured run](https://github.com/nargothrondir/CampaignRepo/actions/runs/52129232777) on 19983c5. All sizes in bytes. Nonblank lines and UTF-8 bytes count project-authored components, routes and CSS. Common fixtures, CI glue and tooling are excluded. The isolated screen build does not include the rest of the app.

| Metric | Native | Skeleton 5.0.7 | shadcn-svelte CLI 1.8.2 |
|---|---:|---:|---:|
| Original three screens, lines / bytes | 224 / 9238 | 176 / 9196 | 176 / 8999 |
| Initial extension including navigation, net bytes | 1656 | 2155 | 2169 |
| Initial layout diff, added / removed lines | 1 / 0 | 4 / 1 | 2 / 1 |
| Reviewed four screens, lines / bytes | 261 / 10907 | 216 / 11712 | 221 / 11455 |
| Reviewed favorites route alone, lines / bytes | 36 / 1496 | 37 / 1885 | 43 / 2045 |
| Additional registry source and theme, lines / bytes | 0 | 0 | 521 / 18758 |
| Extra lock entries including tools and optional binaries | 0 | 87 | 51 |
| JS / CSS gzip level 9 per file | 44845 / 2159 | 64154 / 14078 | 81560 / 6913 |
| RU dark compact directory height at 390 px | 1901 | 1421 | 1639 |

Of the shadcn total outside the authored screens, 403 lines / 14530 bytes are CLI output and 118 / 4228 are the [official manual theme](https://shadcn-svelte.com/docs/installation/manual) with Tailwind scanning scoped to src. See [notice](registry/LICENSE.md). Local registry code can be edited but upstream changes must be reconciled. The size of dependencies installed outside application source is excluded from line counts. Utility classes can put substantial styling on one line. None of these figures measures developer time or network transfer.

## What changed during integration

[Workflow](../../.github/workflows/screens.yml) and [browser protocol](check.mjs). Six screen study submissions up to the measured run, including failures. No framework gets credit for shared harness corrections.

- [First](https://github.com/nargothrondir/CampaignRepo/actions/runs/52128125225) and [second](https://github.com/nargothrondir/CampaignRepo/actions/runs/52128254509) exposed original components still typechecked against the trial routes, Kit 3 library alias configuration, two native class directive warnings and two missing shadcn link resolve calls. Native and shadcn each had one subsequent navigation or language review pass.
- [Third](https://github.com/nargothrondir/CampaignRepo/actions/runs/52128411609), [fourth](https://github.com/nargothrondir/CampaignRepo/actions/runs/52128643573) and [fifth](https://github.com/nargothrondir/CampaignRepo/actions/runs/52128980942) exposed registry prompt and theme automation friction. The [CLI](https://shadcn-svelte.com/docs/cli) requires a preset and CSS confirmation in this setup. Check generated imports and theme contents before use. Skeleton needed three correction rounds for switch targeting and contrast, missing [framework CSS](https://www.skeleton.dev/docs/svelte/get-started/installation/sveltekit) and avatar contrast. A clickable label alone passed while a switch was invisible. A visibility assertion now covers it.
- The sixth screen study passed all variants. Legacy typecheck separately picked up the Svelte fixture, now staged as a template and copied into the disposable Kit tree only. These are observed integration issues, not intrinsic framework defect rates.

Agents used official text indexes, component documentation and the [registry skill](https://github.com/huntabyte/shadcn-svelte/blob/main/skills/shadcn-svelte/SKILL.md) as applicable. No connected Svelte MCP server was available. The [official MCP CLI](https://svelte.dev/docs/ai/cli) autofixer returned no issues or suggestions on the three final favorites pages. It cannot replace browser and visual checks. See also [tool inventory](../palette/README.md).

## Results and limits

Chromium ran against the same isolated Rust Preview, with GM desktop EN/light and player touch RU/dark compact. Each profile exercised settings, persistence across reload at root, search, opening a record, following a relationship, pinning two records, opening the first, removal and empty state. Both variants of settings are captured. All six profiles completed with no reported page errors, application CSP events, unexpected requests, horizontal overflow or axe A/AA findings in sampled states. Axe output was reviewed separately. No screen reader, full keyboard, other engine or crossed locale/viewport matrix. Neither UI preference nor WCAG conformance follows from these checks.

The forms use public synthetic data only. Favorites are in memory. The study does not exercise write permissions, persistence of campaign data or direct reloads at prototype-only paths. No Rust routes were added. The standard PR workflows verify the actual application separately. The benchmark uses Svelte 5.62, Kit 3.7, adapter-static 4.0.2 and Vite 8.4.4 on Ubuntu amd64. Registry output and transitive dependencies may drift. Inspect lockfiles, audit results, licenses and generated changes before considering adoption. Actions retains JSON, lockfiles and screenshots for seven days.

An independent reviewer checked methodology, metrics and screenshots. Native gives readable numbered dossiers and reusable seals and tags. Its compact directory wastes vertical space. Skeleton reuses Identity, Tags and data-driven switches with a compact list, but uses small tags and controls. shadcn reuses Profile, Card and Button with clear section hierarchy and extra local ownership. Align terminology and avoid emoji arrows. Differences reflect these designs, not mandatory library behavior.

Borrow the horizontal identity layout and compact row actions. Standardize typography, color and focus tokens, identity, tag lists and settings rows where reused. Keep native semantics for simple controls. Before revisiting a design system, compare an actual cross-screen change such as adjusting density and focus treatment, measure touched files, duplicated overrides and review time. The current exercise tested one additive change. Do not extrapolate line counts to dozens of screens.
