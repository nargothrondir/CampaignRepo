# ADR 0003 — Skeleton as the primary SvelteKit design system

Accepted by the owner. Skeleton remains the component stack for the static client. The approved [Edition workspace](../../bench/foundation/EDITION.md) supersedes the original palette and typography below.

## Context

CampaignRepo needs consistent controls, readable dossiers and usable mobile navigation across dozens of planned screens. [Isolated widgets](../../bench/palette/README.md) showed little benefit from replacing working native interactions. In the [four-screen study](../../bench/screens/README.md), Skeleton needed 216 authored lines versus 261 for native Svelte, but 11,712 versus 10,907 bytes. Its compact directory occupied 1,421 versus 1,901 vertical pixels on a 390 px viewport. Native required the smallest favorites extension. The independent review favored native provisionally. No study established lower lifetime cost or faster development.

## Decision

Prioritize a maintained set of components and theme conventions for future screens. Adopt [Skeleton](https://www.skeleton.dev/docs/svelte/get-started/installation/sveltekit) with its Svelte package and Tailwind Vite plugin. Build static assets only. Rust remains the only application server and controls all data projection, permissions and writes.

Use Skeleton AppBar, cards, badges, form styles, presets and [theme tokens](https://www.skeleton.dev/docs/svelte/design/themes). The original native trial contributed paper surfaces, burgundy emphasis, the archive mark and serif headings. Preserve the existing light/dark preference and RU/EN contracts independently of the Skeleton theme name. Reuse native semantics and Kit navigation. Keep working specialized controls while their screens await migration. Do not build a parallel primitive library. For a demonstrated gap, evaluate Bits UI or a specialist package against the same CSP, accessibility, maintenance and license requirements.

## Consequences and checks

Accept Tailwind compilation and additional transitive packages. shadcn-svelte would also require maintaining local registry source. Review package notices and lock changes together. Before upgrading, build under the existing CSP, exercise both roles, keyboard and touch, inspect screenshots in both modes and check contrast and visible controls. Automated label activation alone previously missed an invisible switch. Reassess the decision after a cross-screen change using duplicated overrides, review effort and regressions.

Foundation changes the existing shell and shared surfaces only. It does not add M5.3 workflows. To roll back, restore the last verified pre-foundation static client with its matching lockfile and build configuration from 7177d53 via Actions. Keep the same backend, stored preferences and campaign data. No format conversion is required.
