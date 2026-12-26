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

## Graphify navigation and freshness

- The lead and every subagent must use the installed Graphify skill for codebase navigation, architecture, dependency and impact analysis. Start in the assigned worktree. Check the local graph before raw searches. Never substitute a graph from another checkout. Include the worktree, revision and this requirement in every delegation.
- Before relying on a graph, compare `graphify-out/graph.json` → `built_at_commit` with `git rev-parse HEAD`. Verify the recorded root, source hashes or manifest, staged and unstaged changes, deletions, renames and relevant untracked files. A matching commit alone is insufficient. Report coverage gaps and stale inputs. If the local helper exists, use `$(cat graphify-out/.graphify_python) graphify-out/refresh.py check`.
- The lead designates a single graph writer. If missing, build a scoped graph. If stale, update incrementally before analysis and again after meaningful source, test, contract or documentation changes and integration. Use the scoped helper's `update` mode when available, otherwise follow Graphify's incremental workflow with the same reviewed exclusions. Refresh affected semantic links and cluster names. Verify endpoint integrity, coverage, revision and a representative query. Keep the last good graph on failure. Read-only agents request a refresh from the writer and disclose any necessary source-only fallback.
- Index only reviewed tracked source, tests, technical documentation and contracts. Exclude campaign repositories and data, user uploads, credentials, secrets, environment files, backups, databases, logs, dependency trees and generated outputs. Keep graph artifacts local and out of commits. Never send repository content to an external extraction service without approval.
- Use `graphify query`, `path`, `def`, `callers` or `importers` as appropriate. Verify significant findings against the cited code and tests. Distinguish inferred links from explicit evidence. Return the graph revision, navigation used and relevant gaps to the integrator.
