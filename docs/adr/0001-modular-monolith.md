# ADR 0001 · Keep a self-hosted modular monolith

**Historical scope.** [ADR 0002](0002-rust-svelte-vite-sqlite.md) supersedes the runtime and UI choices in ADR 0001. Later decisions refined the client with [SvelteKit Static](../m5/kit-static.md) and [Skeleton](../adr/0003-skeleton.md).

**Accepted 2026-12-17.** The owner approved the [discovery comparison](../architecture.md). The original [audit](../audit.md) describes 83f5816 and remains a historical record.

Use one Node.js process with Next.js, React and TypeScript. Keep SQLite with FTS5 on a local disk. SQLite owns identity, access, operations, pending changes and rebuildable indexes. Files own committed content. Treat repository snapshots as derived and untrusted. Serialize mutations per campaign, check revisions and reconcile partial writes before accepting traffic. Keep the only writer stopped during manual backup and external file edits.

Start with a new Linux amd64 Compose installation behind HTTPS. Operators provision accounts. Any active user can create an isolated local campaign. Owners appoint GMs, export and control storage. GMs edit content and manage players. Players receive only explicitly authorized projections. An operator has no implicit in-app GM role. Protect host access and backups separately.

A private group must pass the [acceptance register](../acceptance/private-group.md). Optional features require separate qualification. No implicit remote publication, automatic backup promise or SaaS claim. Revisit service extraction only with equivalent workloads, measured constraints and tested rollback. The [migration safeguards](../migration.md) apply to upgrades and any future backend changes.
