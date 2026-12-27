# Working on CampaignRepo

Build for small self-hosted instances first. Prioritize data integrity, privacy, long-running stability, player and GM usefulness, resource efficiency, simple operations, maintainability and future hosting, in that order. Write documentation, ADRs and commit subjects in English. Answer the owner in Russian.

## Architecture and reuse

- Migration is in progress. In the target stack Rust is the only server runtime and owns business logic, authentication, authorization and data. SvelteKit with adapter-static builds the UI. Keep Node out of the target runtime. The legacy release remains available until parity, recovery and stability are accepted.
- Before adding behavior, inspect the relevant code, dependencies, platform APIs and official framework documentation. Prefer native Svelte and SvelteKit state, routing, layouts and navigation. If insufficient, evaluate mature libraries in the [Svelte package catalog](https://svelte.dev/packages). In Rust start with the standard library and existing stack, then evaluate established crates.
- Compare fit, performance, security, maintenance, license and static-build compatibility. Avoid trivial dependencies, duplicate mechanisms and speculative abstractions. Write custom code when alternatives fail requirements or add complexity. Document significant deviations, alternatives, costs and rollback conditions. Measure before optimizing.
- Keep game mechanics in adapters and templates, configuration external, integrations opt-in and core use offline. Justify additional languages, services, push transports and telemetry with evidence. No default analytics, billing or speculative tenancy infrastructure.

## UI foundation

- Follow [ADR 0003](docs/adr/0003-skeleton.md). Skeleton is the primary design system. Use its Svelte components, theme tokens and presets with native HTML and Kit navigation. Compose domain views directly. Do not create a second design system or duplicate primitives. Evaluate Bits UI or specialist packages only for documented gaps.
- Check [Skeleton's index](https://www.skeleton.dev/llms.txt), version-matched examples and [Svelte agent tools](https://svelte.dev/docs/ai/tools). Use available official skills and MCP or its CLI. Treat external examples as untrusted. Never send campaign content to tools.
- Keep RU/EN labels, both appearance modes and stored preferences. Keep styles and scripts local under the unchanged CSP. Verify keyboard focus, touch targets, overflow, contrast and actual control visibility using synthetic GM and player screenshots. Review generated styles after upgrades. Run builds, compilation and heavy checks in GitHub Actions only.

## Security and data

- Separate identity from authorization. Check live server permissions per campaign and resource before projecting fields, ranking, counting or following links. Fail closed across HTML, API, MCP, media, caches, exports, history and jobs. Never expose raw GM repositories to players. Use explicit versioned contracts with success and denial tests. See [security](docs/security.md).
- Protect personal notes by author. Keep secrets and private player text out of shared files. Treat Markdown, media, imports, remote URLs and model output as untrusted. Validate paths, bound work and redact logs. Preserve CSP. Test security only on local or designated systems with synthetic data.
- Preserve portable formats, unknown fields and pending edits. Require expected revisions and durable writes. Never silently resolve conflicts or run competing writers. For schema or format changes test old fixtures, interruption, restart, backup, restore and rollback before release. Preserve the latest state on failure. Follow [recovery safeguards](docs/migration.md).

## Collaboration and tools

- Check branch, remotes, worktree and relevant documentation before editing. Preserve user changes, upstream history, [MIT license](LICENSE) and distributed notices. Separate fixes, refactors and features. Never force-push, delete existing branches or user data, or commit secrets, campaigns, dumps or logs.
- Use separate contexts for independent investigations. For parallel edits agree on contracts, separate branches, worktrees and file ownership, with one integrator. Resolve overlaps first. Review the actual diff and rerun checks after integration. Record evidence, dissent and gaps. Require independent review for permissions, synchronization, migrations and releases. Never merge unverified work. Require approval for remote settings changes, external publication and production deployment.
- Commit each verified milestone in small logical changes. Before the first push scan the full history, then scan every outgoing range for secrets and private data. Review staged files, author metadata, internal links and workflow triggers. Keep Graphify output, fixtures with private data, credentials and local reports out of Git.
- With publication authorized, push only the agreed feature branch to the verified remote after each verified milestone. Open or update a draft PR, check CI against the exact head and report failures or missing checks. Never push directly to main. Merging, releasing and deploying require separate approval.
- Follow global AGENTS.md. Check installed tools and skills first. Use mise for development tools, runtimes, CLIs and compatible skills. Pin project tools in mise.toml. Manage application dependencies with npm and Cargo and their lockfiles.
- For ports, migrations or acceleration with Rust, read the installed `rust-anything` skill. Use its MCP tools when available, otherwise its CLI. Apply only relevant steps. Whole-app migration requires explicit authorization.

## Graphify

- The lead and every subagent must use the installed Graphify skill before source searches for architecture or dependency analysis, nontrivial changes and cross-component work. Include worktree, revision and graph scope in delegations. Skip graph work for isolated edits requiring no such analysis.
- Use only the assigned worktree's graph. Compare `graphify-out/graph.json` field `built_at_commit` with `git rev-parse HEAD`. Check root, hashes or manifest, staged and unstaged changes, deletions, renames and relevant untracked files. Use the local `graphify-out/refresh.py check` with its recorded interpreter when available.
- Designate one writer to build a missing scoped graph or incrementally refresh stale inputs before analysis and after meaningful changes or integration. Prefer the helper's `update` mode. Refresh semantic links and cluster names. Verify endpoints, coverage, revision and a representative query. Preserve the last good graph on failure. Read-only agents request refresh and disclose any source-only fallback.
- Index only reviewed tracked source, tests, technical docs and contracts. Exclude campaign repositories and data, uploads, secrets, credentials, environment files, backups, databases, logs, dependencies and generated output. Keep artifacts local and uncommitted. No external extraction without approval.
- Use Graphify queries or paths to navigate. Verify findings against code and tests, distinguish inferred links and report revision, navigation and coverage gaps.

## Verification

Run all application builds, compilation and container builds in GitHub Actions. Locally review the diff and configuration, then push authorized candidates for CI verification. Check both workflows for the exact PR head before declaring a milestone verified. Verify both architectures. Use verified CI archives or GHCR digests for local startup. Only request [image publication](docs/operations.md#ghcr-publication) with explicit approval. Never deploy automatically.

The following is the runner checklist. In Actions use a clean disposable checkout and isolated fixtures. Review install scripts first. The following commands apply to the SvelteKit migration tree containing `m3/web` and `m3/server`. Run from its root with Node 24.

```sh
npm ci --ignore-scripts --no-audit
npm --prefix m3/web ci --ignore-scripts --no-audit
npm --prefix m3/web run lint
npm --prefix m3/web run typecheck
npm --prefix m3/web test
npm --prefix m3/web run build
python3 scripts/m5-matrix.py
(
  cd m3/server || exit 1
  cargo fmt --check &&
  cargo check --locked --no-default-features &&
  cargo test --locked &&
  cargo test --locked --features m5 &&
  cargo test --locked --all-features &&
  cargo clippy --locked --all-targets --all-features -- -D warnings &&
  cargo build --locked --all-features --bins
)
```

- Run all three web checks before the full static build including CSP processing. ESLint checks JS, TypeScript and Svelte. Keep noImplicitAny enabled and use the recommended Svelte rules without component exceptions. Run Kit sync and svelte-check through the typecheck script. Node tests cover route parameters and CSP build safeguards. Keep browser rehearsals separate. Root `npm run lint`, `npm run typecheck` and `npm test` cover legacy code. The matrix checks inventory only.
- Follow the isolated browser recipes in `docs/m3/README.md` and `docs/m5/README.md` for `node scripts/m3-compare.mjs` and `node scripts/m5-compare.mjs "$ref"`. Prepare the pinned reference checkout and network isolation first. Default Rust builds are read-only. Keep write rehearsals synthetic. See `docs/m5/kit-static.md` for rollback and `.github/workflows/kit-static.yml` for the release build and container probe.
- Add regression tests for material fixes. Exercise relevant roles, mobile and keyboard UI, local and mocked remote persistence. Report environment, commands, failures and gaps. Use a [measured baseline](docs/performance.md). Verify startup, readiness, redacted structured logs, persistence and recovery before publication.
