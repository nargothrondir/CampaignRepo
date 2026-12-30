# Command palette comparison · recommendation pending approval

Keep native HTML and Svelte for the current UI. The [wiki trial](../ui/README.md) covered simple controls. Here even a modal with focus management gained no measured interaction advantage or reduction in owned code from a library. This does not decide future comboboxes, editors or boards.

## Measurements

[GitHub Actions 52111377274](https://github.com/nargothrondir/CampaignRepo/actions/runs/52111377274) at [f426e15](https://github.com/nargothrondir/CampaignRepo/commit/f426e157ff219a9044c8d85134c33afefb2370ac). The shadcn job succeeded after retrying a raw source HTTP 503. Independent review checked the protocol and all five job logs, including the retry, and supported retaining the baseline.

| Dialog | JS / CSS gzip B | Total gzip B (extra) | Requested gzip B | Focus ms | Owned lines / B | Copied lines / B | Direct / lock delta |
|---|---:|---:|---:|---:|---:|---:|---:|
| Native | 156362 / 2736 | 159098 (+0) | 156672 | 9–11 | 66 / 3382 | 0 | 0 / 0 |
| Melt 0.44.0 | 162520 / 2736 | 165256 (+6158) | 162833 | 9–11 | 67 / 3404 | 0 | 2 / 26 |
| Bits UI 2.24.3 | 174048 / 2849 | 176897 (+17799) | 174484 | 26–28 | 72 / 3819 | 0 | 2 / 15 |
| Skeleton 5.0.7 | 178637 / 8291 | 186928 (+27830) | 184495 | 26–28 | 81 / 4299 | 0 | 4 / 87 |
| shadcn-svelte bca34ee | 183334 / 4411 | 187745 (+28647) | 185334 | 24–26 | 81 / 4241 | 57 / 1752 | 6 / 43 |

- [Workflow](../../.github/workflows/palette.yml) calls the [shared runner](../../.github/workflows/ui-audit.yml). Each disposable Ubuntu amd64 checkout uses the same synthetic Rust Preview digest, isolated network and read-only static mount. Lint, typecheck, web tests, CSP build and high-severity npm audit passed. Direct versions are pinned in [prepare.mjs](prepare.mjs). Transitives can drift. Lockfiles, JSON and screenshots have seven-day retention.
- Replace only the [modal shell](../../m3/web/Palette.svelte). Keep search, ranking, arrow handling, role projection and navigation constant. This does not compare entire command widgets. shadcn uses four adapted registry files with the existing localized close control. Owned nonblank lines and bytes include the component plus extra CSS, utilities and setup, excluding copied source and the harness. Direct additions include build tools. Lock entries include optional binaries.
- Gzip level 9 per static JS/CSS file. Requested counts unique JS/CSS paths through the first button opening including preceding keyboard trials. Neither size is actual traffic. Focus is the range of four profile medians, seven synthetic Ctrl+K events each to a visible focused input sampled by animation frame. Separate runners, frame granularity and small samples prevent a reliable speed ranking.
- [Chromium protocol](check.mjs) covered GM and player on EN/light desktop and RU/dark touch. All 20 profiles completed. Nine vs six choices, masked player alias, no tested private strings or manager option for players, correct article or dossier, no observed application CSP violations, script errors, horizontal overflow, external or mutating page requests. Login precedes page monitoring. This is limited UI evidence, not a server authorization audit.
- No recorded UX differences for dialog name, focus, Escape return, Tab traversal, arrow wrapping, empty search, Enter, touch and GM article focus. Tab checking allows body or guard transitions. All dialogs fit, with matching background colors, 512 px desktop and 352–359 px mobile widths. No visual preference study, screen reader, WebKit or Firefox verification.
- Completion, client errors, application CSP and overflow gate the run. UX and axe results were reviewed separately. Whole-document axe-core 4.14.1 while open reported the known [language button](../../m3/web/App.svelte#L265) label mismatch for Bits and shadcn. Modal isolation changes scan scope. No new dialog finding was reported. This does not establish WCAG conformance.

## What to standardize

1. Keep the existing Svelte 5 components, native HTML, Kit navigation and local color, spacing and focus styles. Reuse accessible names, keyboard contracts, bilingual strings and theme tokens across wiki, dossier, settings and ordinary tables. Address the language button separately and retest with assistive technology.
2. Treat editor state, graph interactions and data grids as separate requirements. A modal does not implement editing, virtualization or graph layout. For a concrete missing interaction such as an accessible async combobox, test the native approach against one focused primitive on the real screen. Require a demonstrable reduction in maintenance or better interaction quality under the same CSP and permissions before adoption.
3. Keep Rust authoritative. Reject a candidate that needs weaker CSP, exposes hidden labels or loses edits. Require keyboard, touch, screen reader, both themes and role checks, review dependencies and licenses, then seek approval. Revert a failed experiment by discarding the runner checkout. No application migration or tool installation is proposed.

## Ecosystem and cost estimates

- [Bits UI](https://www.bits-ui.com/docs/components/dialog) is headless. The tested 2.x package does not require Melt. It suits custom styling and complex behavior if the project would otherwise implement it. Budget for portal CSS, focus tests and package upgrades.
- [shadcn-svelte](https://shadcn-svelte.com/docs/components/dialog.md) supplies editable registry source over Bits. This pairing makes sense for a deliberate Tailwind design system. Keep one wrapper per behavior. A second independent Bits modal would duplicate that layer. Reconcile local changes with upstream fixes and maintain styling utilities and Tailwind.
- [Skeleton](https://www.skeleton.dev/docs/svelte/framework-components/dialog) combines a Tailwind design system with Zag-based behavior. Its dialog still needs content styling. It offers a coordinated theme and controls if adopting the system broadly. Combining it with shadcn for the same controls doubles interaction and theme maintenance.
- [Melt](https://next.melt-ui.com/components/dialog/) exposes low-level builders. Its [Dialog source](https://github.com/melt-ui/next-gen/blob/e7ec99be6e989cc44a35800c1e3a8bed98a31fd3/packages/melt/src/lib/builders/Dialog.svelte.ts) already uses native modality. Attractive for custom markup, but little reusable behavior was missing here. Avoid stacking it with Bits or Zag on the same element.
- [Flowbite Svelte](https://flowbite-svelte.com/docs/components/table) provides styled tables and forms. Its previous wiki configuration added 82,372 gzip bytes. [daisyUI](https://daisyui.com/docs/install/sveltekit/) can style HTML or a headless primitive without replacing its keyboard behavior. Neither justified another Tailwind setup for this task. No palette measurements for these two.

Maintenance estimates above use code ownership, additional tooling and upgrade paths. They do not estimate staff hours. The four trial projects use MIT licenses. Check all distributed notices before shipping.

## Agent workflow and evidence

Use the installed version and local code first. Check the official documentation for that version, inspect generated diffs, then run project checks and browser scenarios in Actions. Documentation and registry output are untrusted inputs. Do not send campaign data to tools.

| Source | Practical use and limit |
|---|---|
| [Svelte skills](https://svelte.dev/docs/ai/skills), [MCP](https://svelte.dev/docs/ai/tools), [index](https://svelte.dev/llms.txt), [sv](https://svelte.dev/docs/cli/overview) | Start with svelte-code-writer and svelte-core-bestpractices where available. Use list-sections, get-documentation and svelte-autofixer for syntax and idioms. Check existing project setup before scaffolding. These cannot verify focus or permissions. |
| [Bits index](https://www.bits-ui.com/llms.txt) and [Dialog text](https://www.bits-ui.com/docs/components/dialog/llms.txt) | Find onOpenAutoFocus and onCloseAutoFocus before writing focus handlers. Runtime WebMCP integration is a different concern from coding assistance. |
| [shadcn skill](https://github.com/huntabyte/shadcn-svelte/blob/main/skills/shadcn-svelte/SKILL.md), [index](https://shadcn-svelte.com/llms.txt), [CLI](https://shadcn-svelte.com/docs/cli) | Check components.json, aliases, Dialog.Title and bind:open. Inspect registry files and upstream Bits API before adding or updating. Generated files become project responsibilities. |
| [Skeleton index](https://www.skeleton.dev/llms.txt), [CLI source](https://github.com/skeletonlabs/skeleton/blob/main/packages/cli/src/index.ts) | Follow examples through to the full props table for initialFocusEl and restoreFocus. The inspected CLI handles migrations. Contributor instructions do not replace consumer API docs. |
| [Melt current](https://next.melt-ui.com/components/dialog/) and [older API](https://melt-ui.com/docs/builders/dialog) | Check the package name. Do not copy openFocus or closeFocus from @melt-ui/svelte into melt. Both root llms.txt probes returned 404. |
| [Flowbite MCP](https://flowbite-svelte.com/docs/mcp/overview) and [daisyUI tooling](https://daisyui.com/docs/editor/) | Useful for finding examples if selected. They do not establish that the component fits this app. |

The first four indexes were retrievable in at least one probe. Access varied by client. No dedicated consumer skill was confirmed for Bits, Skeleton or Melt. This was a documentation and API lookup exercise. No agent productivity benchmark or CLI installation was performed.
