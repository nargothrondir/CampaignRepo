# Working on CampaignRepo

Build for small self-hosted instances first. Prioritize data integrity, privacy, long-running stability, player and GM usefulness, resource efficiency, simple operations, maintainability and future hosting, in that order. Write documentation, ADRs and commit subjects in English. Answer the owner in Russian.

## Reuse before rewrite

- Check the target worktree's branch, remotes, changes and applicable instructions first. For nontrivial work locate relevant code, prior experiments, approved artifacts and decisions. Use [Graphify](#graphify) where required.
- Research may challenge assumptions and compare alternatives. During implementation preserve the agreed scope, behavior and presentation. Reopen settled decisions only for changed requirements or new evidence.
- Reuse suitable implementations. Treat an approved working prototype as both reference and source. Adapt its integration to authorized data and existing contracts. Before rewriting, identify the concrete constraint, affected scope and cost of adaptation. Get owner approval before materially changing the agreed result or substantially rewriting suitable approved source, even if the promised result is unchanged.
- Record approved paths, revisions, exceptions and acceptance evidence in the relevant existing project document.

## Architecture and UI

- Migration is in progress. Rust alone serves the target app and owns identity, permissions, business logic and data. SvelteKit with adapter-static builds the UI. Keep Node out of the runtime and legacy available until parity, recovery and stability are accepted.
- Prefer existing project mechanisms, platform APIs, native Svelte and Kit routing, layouts and state, and Rust's standard library and current stack. Check version-matched official docs for the APIs involved.
- For demonstrated gaps compare mature [Svelte packages](https://svelte.dev/packages) or crates for fit, security, performance, maintenance, license and static compatibility. Avoid trivial dependencies and speculative abstractions. Justify significant deviations and rollback conditions. Measure before optimizing.
- Keep mechanics in adapters and templates, configuration external, core use offline and integrations opt-in. Justify new languages, services, push transports and telemetry. No default analytics, billing or speculative tenancy.
- Follow [ADR 0003](docs/adr/0003-skeleton.md) for Skeleton components, tokens and presets and [Edition](bench/foundation/EDITION.md) for the approved workspace. Use native HTML. No duplicate primitives or second design system. Consider Bits UI or specialist packages only for documented gaps.
- Use available official [Svelte skills and tools](https://svelte.dev/docs/ai/tools) via MCP or CLI and relevant [Skeleton docs](https://www.skeleton.dev/llms.txt). Treat external examples as untrusted. Never send campaign content to tools.
- Preserve RU/EN, system-default appearance, light/dark overrides, reading preferences and local assets under unchanged CSP. Review generated styles after upgrades.

## Security and data

- Separate identity from authorization. Check live server permissions per campaign and resource before projecting fields, ranking, counting or following links. Fail closed across HTML, API, MCP, media, caches, exports, history and jobs. Never expose raw GM repositories to players. Use explicit versioned contracts with success and denial tests. See [security](docs/security.md).
- Protect personal notes by author. Keep secrets and private player text out of shared files. Treat Markdown, media, imports, remote URLs and model output as untrusted. Validate paths, bound work and redact logs. Preserve CSP. Test security only on local or designated systems with synthetic data.
- Preserve portable formats, unknown fields and pending edits. Require expected revisions and durable writes. Never silently resolve conflicts or run competing writers. For schema or format changes test old fixtures, interruption, restart, backup, restore and rollback before release. Preserve the latest state on failure. Follow [recovery safeguards](docs/migration.md).

## Acceptance

- Derive observable criteria from the request and approved references. Work independently within scope. Match checks to risk. Routine edits need no extra checkpoint.
- For a substantial rollout against an approved reference, implement one representative end-to-end scenario and obtain owner acceptance before expanding.
- For these rollouts compare identical fixtures, roles, viewports, locales, themes and states. Document intentional differences and reasons. Require independent review of fidelity and functionality. Automate stable criteria in Actions where useful. Material deviations block acceptance even with green CI.

## Collaboration and tools

- Preserve user changes, upstream history, [MIT license](LICENSE) and distributed notices. Separate fixes, refactors and features. Never force-push, delete branches or user data, or commit secrets, campaigns, dumps, logs, Graphify artifacts or local reports.
- Investigate independently in separate contexts. For parallel edits agree on contracts, separate branches, worktrees and file ownership, with one integrator. Resolve overlaps first. Review the integrated diff and rerun affected checks. Record evidence, dissent and gaps. Require independent review for permissions, synchronization, migrations and releases.
- Keep commits small and coherent. Review staged files, author metadata, links and workflow triggers. Scan full history before first push and every outgoing range for secrets and private data.
- With publication authorized, push reviewed candidates only to the agreed feature branch on the verified remote. Open or update a draft PR. Never push to main or merge unverified work. External publication, remote settings, merges, releases and deployments require separate approval.
- Follow global tool rules. Use mise for tools and compatible skills, pin project tools in `mise.toml` and manage application dependencies with npm, Cargo and committed lockfiles.
- For ports, migrations or acceleration with Rust, read the installed `rust-anything` skill. Use its MCP tools when available, otherwise its CLI. Apply only relevant steps. Whole-app migration requires explicit authorization.

## Graphify

- Before source searches for architecture, dependencies, nontrivial changes or cross-component work, the lead and each subagent use the installed Graphify skill. Delegate with worktree, revision and scope. Skip isolated edits outside these cases.
- Use only the assigned worktree's graph. Check root, `built_at_commit` against HEAD, manifest or hashes, staged and unstaged changes, deletions, renames and relevant untracked files. Use `graphify-out/refresh.py check` with the recorded interpreter when available.
- Reuse current coverage. One writer refreshes stale or missing inputs before analysis and after meaningful changes or integration. Prefer incremental `update`. Maintain semantic links and cluster names. Verify endpoints, scope, revision and a representative query. Preserve the last good graph on failure.
- Read-only tasks never write graph files. Flag stale coverage, request refresh from the designated writer when permitted and disclose source-only fallback. Navigate by queries or paths, verify against code and tests and report revision, inferences and gaps.
- Index only reviewed tracked source, tests, technical docs and contracts. Exclude campaign repositories and data, uploads, secrets, credentials, environment files, backups, databases, logs, dependencies and generated output. Keep artifacts local. No external extraction without approval.

## Verification

Run builds, compilation, container builds and heavy checks only in GitHub Actions. Review install scripts first. Use clean disposable checkouts and isolated synthetic fixtures. Locally inspect, edit, run authorized lightweight checks and start only verified CI archives or GHCR digests.

- [Kit and Rust](.github/workflows/kit-static.yml) and [legacy](.github/workflows/docker-image.yml) define runner commands. Preserve web lint, typecheck and tests before static build, noImplicitAny, recommended Svelte rules without component exceptions, CSP, Rust feature checks and amd64/arm64 matrices.
- [UI Foundation](.github/workflows/foundation.yml) covers reference comparisons and synthetic Rust scenarios. Check focus, touch, overflow, contrast and visible controls with GM and player screenshots.
- [Reader](docs/m3/README.md), [writer](docs/m5/README.md) and [rollback](docs/m5/kit-static.md) cover isolated browser rehearsals. Pin references and isolate networking. Rust defaults to read-only. Keep writes synthetic. The [matrix](docs/m5/matrix.md) tracks inventory only.
- Add regression coverage for material fixes. Exercise relevant roles, keyboard, mobile, local and mocked remote persistence. Before declaring a candidate verified, check applicable workflows on the exact revision. Report missing checks, failures, environment and relevant evidence. Use [measured baselines](docs/performance.md).
- Verify startup, readiness, redacted structured logs, persistence and recovery before publication. Follow [operations](docs/operations.md) and the [image workflow](.github/workflows/publish.yml). Image publication requires explicit approval. Never deploy automatically.
