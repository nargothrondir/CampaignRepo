# Campaign layout study

Only the local experiment uses these files. The CI job on bench/ux-patterns copies Kit tooling, route parameters and CSP checks to an empty lab directory. It does not package application routes, launch a writer or publish images. Tests serve the compiled static files with Playwright request interception and the existing self-only CSP. The portable HTML is a second build of the same component for file URLs, with SHA-256 script and style restrictions. It has no server, account, real authorization, persistent storage or remote assets. All records in both versions are synthetic. Do not enter campaign data.

A keeps the directory on wide screens and follows a relationship into the related dossier. B opens the dossier from a separate index and lets the user inspect related evidence alongside the draft. On narrow screens the supporting content follows the primary content. Switch A/B or roles with the lab toolbar. Reload to reset. See [Material](https://m3.material.io/foundations/layout/canonical-layouts), [NN/g](https://www.nngroup.com/articles/usability-heuristics-complex-applications/), [Fluent](https://fluent2.microsoft.design/design-principles) and [Carbon](https://www.carbondesignsystem.com/building-blocks/core/components/data-table/guidelines).

## Reading metrics.json

- find uses one focus click, a text entry, a programmatic select change and one click on the second result. The select change and keystrokes do not generate counted clicks.
- edit explicitly clicks the edit button, note and save. Auto-focus also permits skipping the note click. The test exercises user input in the component only.
- relation reveals the same GM fact in both layouts and returns to its trigger. full instead requires navigating into and out of the complete related record.
- preview opens and leaves the saved player view. draft-check attempts to follow a link during an edit. A must keep the draft when the confirmation is dismissed. B must show the fact without leaving the editor. The two draft-check outcomes differ and their clicks should not be ranked.
- pickSecond chooses the other record from the same filtered list. longRelation repeats the fact check after saving ten synthetic paragraphs. playerKeyboard uses Enter to follow a visible link and return. Preparation stages are excluded from comparisons.
- clicks are DOM click events including keyboard activations. px is cumulative absolute vertical movement sampled on scroll events in all document containers, including focus, scripted and automatic scroll. Neither measure predicts task time or physical gestures.
- Compare at fixed viewport and theme. Axe checks a WCAG 2.0/2.1 A/AA subset, not conformance. No virtual keyboard, hardware or human usability study is simulated. The layouts differ in styling and interaction together. Color preferences cannot be inferred from counts.
