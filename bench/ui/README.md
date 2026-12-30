# Wiki UI comparison · decision pending

[Run 52094401015](https://github.com/nargothrondir/CampaignRepo/actions/runs/52094401015) at `171820b` tested the same [Preview](https://github.com/nargothrondir/CampaignRepo/actions/runs/52092682424) on fresh Ubuntu 24.04 amd64 runners. The only changed application code lives in disposable runner checkouts. No prototype is packaged or deployed. Svelte 5.62.0, Kit 3.7.0, adapter-static 4.0.2, TypeScript 6.0.3, Vite 8.4.4, Node 24. See [workflow](../../.github/workflows/ui-audit.yml), [version pins and transformations](prepare.mjs) and [browser protocol](check.mjs). Each run archives its resulting lockfiles, screenshots and JSON for seven days. Transitive versions can drift across runs.

## Results

All static files, bytes before compression and gzip level 9 per file. Dependency deltas count additional lockfile entries, including tooling and optional binaries. Timings are medians of three desktop trials in milliseconds for portal readiness after cache clearing and template disclosure. Different runners and small samples preclude a speed ranking. Responses use no-store. These are neither cache-hit measurements nor network payloads.

| Variant | JS | CSS | JS + CSS gzip | Delta gzip | Lock delta | Ready / disclose |
|---|---:|---:|---:|---:|---:|---:|
| Native details + checkbox | 483539 | 6990 | 159094 | 0 | 0 | 84 / 6 |
| Bits UI 2.24.3 | 517258 | 7313 | 169964 | 10870 | 15 | 68 / 5 |
| shadcn-svelte bca34ee | 548292 | 15221 | 181552 | 22458 | 43 | 73 / 8 |
| Skeleton 5.0.7 | 532501 | 43898 | 180669 | 21575 | 87 | 76 / 7 |
| Flowbite Svelte 1.33.1 | 708778 | 282070 | 241466 | 82372 | 54 | 86 / 8 |

Each variant passed lint, strict type checking, client tests, static CSP processing and npm audit. Chromium exercised GM and player at 1440×960 EN/light and 390×844 RU/dark touch. The manager searched, opened templates, toggled portrait visibility, saved, reloaded and restored the original value with server readback. The player received the masked alias without private controls. No observed application CSP events, script errors, overflow or additional axe-core 4.14.1 violations. The [first run](https://github.com/nargothrondir/CampaignRepo/actions/runs/52094125226) exposed Flowbite desktop overflow. The retest scopes its hidden input and activates a local Skeleton theme. Full distribution scanning increases Flowbite CSS. Other configurations may cost less.

All variants share one serious axe finding in [App.svelte](../../m3/web/App.svelte#L265). Include the visible RU or EN in the accessible name of the language button. Only this exact finding is treated as baseline. Verify manually with screen readers before acceptance. No conclusions on Firefox, WebKit, arbitrary floating content, advanced tables, rich text or graph rendering follow from this slice.

## Selection criteria and adoption

All four direct projects use MIT licenses. Review transitive notices separately. Compatibility here means a working pinned integration, not a promise about future versions.

- [Native HTML and Svelte](https://svelte.dev/docs/kit/adapter-static) preserve the current CSS and have the lowest marginal cost. Keep them for ordinary forms, tables, disclosure, links and document layout.
- [Bits UI](https://www.bits-ui.com/docs/introduction) is a headless package with focus and keyboard primitives. It keeps styling local and has the smallest library delta. Allow a focused trial for a [dialog](https://www.bits-ui.com/docs/components/dialog) or combobox when a real requirement exceeds native behavior. Style and test focus, portals, positioning and CSP per component.
- [shadcn-svelte](https://shadcn-svelte.com/docs/components/collapsible) supplies editable source over Bits. This trial used four pinned registry files, local class merging and project switch styling. It offers [data table recipes](https://shadcn-svelte.com/docs/components/data-table), but upstream fixes require manual reconciliation. Tailwind introduces a separate styling pipeline.
- [Skeleton](https://www.skeleton.dev/docs/svelte/framework-components/accordion) provides styled components, themes and Zag interactions. Its [combobox](https://www.skeleton.dev/docs/svelte/framework-components/combobox) and tags are relevant to editors. Theme mapping and coordinated framework upgrades cost more than the two tested controls warrant.
- [Flowbite Svelte](https://flowbite-svelte.com/docs/pages/introduction) has broad [table](https://flowbite-svelte.com/docs/components/table), navigation and form coverage. It adds a Tailwind theme and overlaps existing global controls. The tested configuration has the largest CSS cost.

Proposal for owner review: retain native controls and existing tokens, allow selective Bits UI for complex interactions without default Tailwind adoption. First reconcile language labels, focus indicators and theme tokens. Then test one real complex interaction against its native alternative, including accessibility and CSP, before accepting a dependency. Keep Markdown sanitization, dossiers, table semantics and board manipulation in their existing domains. Reuse tested presentation patterns across settings and wiki before widening scope. No M5.3 screen or application dependency is authorized by this comparison.
