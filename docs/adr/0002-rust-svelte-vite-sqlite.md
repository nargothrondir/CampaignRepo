# ADR 0002 — Adopt Rust, Svelte, Vite and SQLite for CampaignRepo

**Historical decision.** The owner approved this ChatGPT Space document and the [M0–M8 plan](../migration-plan.md) on 2026-12-20 at 08:49:32 UTC. Later decisions refined the client with [SvelteKit Static](../m5/kit-static.md) and [Skeleton](0003-skeleton.md). The original text follows.

Local evidence can be read with `git show <revision>:<path>`. The former `codex/final-bench` branch is no longer needed to read its retained commit.

- `codex/paired` · `12a8e0f:benchmarks/paired/results.md`
- `codex/final-bench` · `380066b:benchmarks/final/boards.md`
- Later comparison on `bench/svelte-static` · `3e15d0f:docs/bench-static/README.md`

---

**Decision accepted by the owner.** Implementation and cutover require separate authorization. This decision supersedes the runtime and UI choice in ADR 0001. Keep its self-hosted modular monolith, campaign boundaries and single owner for writes.

# Decision

Use Rust for the server and Svelte with Vite for the browser. Keep SQLite on local disk. Keep the existing division between database state and campaign files. Ship the built client with the server. Preserve the original repository history, MIT license and copyright notices.

**Proposed implementation.** Use Tokio with a bounded pool of blocking rusqlite workers and serialize writes. Evaluate Axum against the tested Hyper baseline. Size the pool from measurements. Keep components in one process unless evidence warrants a split. Use TypeScript for the client. Keep accessible HTML cards and evaluate Canvas for dense threads.

# Evidence and alternatives

In codex/paired at 12a8e0f, benchmarks/paired/results.md records six pairs on one Ryzen 5 5600H. At eight paced clients, board p95 was 13.10 ms for Rust and 22.78 ms for Go. Median full-trial CPU was 4.38 versus 8.35 seconds. Both nearly doubled read throughput with a second CPU. Chromium directory readiness was similar at 67.15 versus 67.60 ms. At 50 stress clients, move p95 approached half a second for both.

Go remains a simpler fallback with comparable memory use. Keeping Next.js and React would reduce transition cost and retain mature workflows. The Node prototype tested better-sqlite3 without Next.js. Its results cannot estimate production savings. Rust with SQLx Any cost more CPU in the earlier workload. The tests compare complete implementations and cannot isolate language effects.

In codex/final-bench at 380066b, benchmarks/final/boards.md shows similar ordinary drag timing. Dense Svelte Canvas had shorter sustained draw intervals, while React SVG led pooled input p95. The browser measurements used synthetic workloads and emulated touch. Test real devices and accessibility before choosing a renderer.

# Consequences and reversal

Budget for Rust expertise, native builds, duplicate contract tests during transition and a temporary restriction on new data formats. SQLite still serializes writers. Do not add a cache service or a second database by default.

Keep one active writer. The owner accepts a short read-only period for both directions. Require lossless return after new edits before the first writable release. Reconsider the design if role isolation, data fidelity, recovery, maintainability or measured self-hosted operation fails. Keep the known-good application deployable against current data for at least 30 days of operation from enabling writes on the new version. Continue until stability is confirmed, recovery tests pass and the owner explicitly approves retirement. Elapsed time alone never ends rollback support.