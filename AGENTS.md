# Working on CampaignRepo

Build for a small self-hosted instance first. In descending priority protect data, privacy, long-running stability, player and GM usefulness, resource efficiency, simple operations, maintainability and future hosting options. The [discovery recommendation](docs/architecture.md) was approved for Phase 2. Do not begin a rewrite, Foundry module or service split during discovery.

## Working agreements

- Read [the roadmap](ROADMAP.md), the relevant evidence in [the audit](docs/audit.md) and the code before changing behavior. Use English for project documentation, ADRs and commit subjects. Answer the owner in Russian.
- Check the branch, remotes and working tree first. Preserve user changes, upstream history, [MIT license](LICENSE) and notices in source and distributed artifacts. Keep changes reviewable. Separate fixes, refactors and features. Never force-push, remove existing branches or user data, or commit credentials, private campaigns, dumps or logs.
- Assign independent investigations to separate contexts. For parallel implementation, agree on contracts, give each agent a separate Git worktree, branch and file scope, and name one integrator. Resolve overlaps before editing. Review the actual diff and rerun checks after integration. Record dissent, evidence and unknowns. No unverified merge, remote settings change, external publication or production deployment without appropriate approval.
- Favor the smallest change that meets the need. Reuse existing boundaries. Justify new dependencies, languages, services, push transports and telemetry with evidence. Keep optional integrations opt-in, configuration external and the base application usable offline. No default analytics, billing or speculative tenancy infrastructure.

## Required invariants

- Resolve identity separately from authorization. Scope every action to a campaign and resource. Check live rights on the server before projecting fields, ranking, counting or traversing links. Deny by default on errors. Apply this to HTML, API, MCP, media, caches, exports, history and jobs. Never give players raw GM repositories. See [security tests](docs/security.md).
- Protect personal notes by author. Do not put secrets or private player text in shared files. Treat Markdown, media, imports, remote URLs and model output as untrusted. Bound work and validate paths. Redact logs. Test security only on local or explicitly designated systems with synthetic data.
- Preserve portable formats and unknown fields. Require expected revisions and durable writes. A pending edit can be the only copy. For schema or format changes test old fixtures, interruption, restart, backup, restore and rollback before release. Never silently resolve conflicting writes. See [migration safeguards](docs/migration.md).
- Keep game mechanics in adapters and templates. Use explicit versioned API contracts with tests for success and denial. Record significant decisions, alternatives, cost and reversal conditions. Measure before optimizing.

## Verification

Use a clean disposable checkout, supported Node LTS, the lockfile and isolated data. Review install scripts before running them. Use `npm ci`, `npm run typecheck`, `npm test` and `NEXT_TELEMETRY_DISABLED=1 CAMPAIGNREPO_DB=:memory: npm run build`. The database override is for builds and isolated tests only. Use the noninteractive ESLint check in CI.

Add a regression test for material fixes. Exercise changed workflows under each relevant role, mobile and keyboard navigation for UI work, and local plus mocked remote storage for persistence. Use [the baseline](docs/performance.md) for performance claims. Report environment, commands, failures and gaps. Require independent review for permissions, synchronization, migrations and releases. Check container startup, readiness, redacted structured logs, persistence and recovery before publishing.

## Rust migrations

For any task that ports, migrates, or accelerates existing code with Rust, read and follow
`rust-anything`.
Use the available `rust-anything` MCP tools when present. Otherwise use its CLI.
Apply only the workflow steps relevant to the requested scope. Do not start a whole-app
migration unless explicitly requested.
