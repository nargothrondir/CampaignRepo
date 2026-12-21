# M2 · HTTP compatibility and read-only rehearsal

The [v1 HTTP inventory](contracts.md) and [access matrix](permissions.md) pin normal behavior before migration. See [M1](../m1/README.md) for the recovery set. No schema, URL or storage migration is required. Only the local campaign backend is eligible for this rehearsal. No live Git or provider access was used.

## Maintenance contract and security changes

- Select the mode at process start. Unset or `0` permits normal operation, `1` selects the reader. Invalid configuration, a missing or incompatible snapshot, WAL headers or journal sidecars, pending writes, dirty pages, conflicts, nonlocal stores and unsafe paths abort startup. Startup failure terminates the process because standalone Next can continue listening after an instrumentation error. Use readiness before admitting traffic.
- On middleware-covered routes the reader sends `X-CampaignRepo-Read-Only: 1` and private no-store responses. Mutations, MCP, GitHub, token and OAuth requests return 503 with `{"error":"Read-only maintenance","code":"READ_ONLY"}` and Retry-After 30. Login and server-side logout cannot update sessions. Same-origin HTML logout with APP_URL configured clears the browser cookie and redirects to login (303). A copied credential remains valid until it expires or is revoked on the writer.
- Existing sessions remain subject to expiry, account, campaign and audience checks against the frozen snapshot. There is no live revocation feed. If permissions or credentials must change, immediately stop serving the reader, reconcile on the authoritative writer and create a fresh snapshot. Keep the window short.
- The reader opens SQLite read-only with query_only, skips migrations, recovery writes, job dispatch, timers and persistent cache refresh. Manager page refresh reads storage into memory. Player reads still use the published projection. UI notices are localized. Unsent page and board text lives only in the open tab. Keep it open until writes resume and review any revision conflict before retrying.

## Operator procedure

1. Verify the M1 recovery set. Announce the window, pause all external editing, stop new ingress and wait for active requests and saves to finish. Disable automatic restarts, stop the single writer gracefully and confirm process exit and absence of other writers, CLI jobs and host edits. Abort on forced shutdown, missing evidence of drain, drift or uncertain permissions. A marker cannot stop a running writer. Older builds ignore it. For a Git-backed instance abort before switching.
2. With the stopped writer's environment and a **fresh private directory** outside the served tree, run `node scripts/maintenance.mjs /secure/reader/campaignrepo.sqlite`. This places a sibling .maintenance file on the source and destination, checks for unfinished work and verifies a SQLite backup in DELETE journal mode. Keep both markers. The snapshot contains live sessions and secrets. On failure keep ingress closed, inspect any markers and partial files, recover using M1 and retry with a fresh destination. Never reuse a reader from a prior window.
3. Mount that directory at /app/data and the unchanged campaign tree at its original absolute path /app/campaigns, both read-only. Use the same image, user, APP_URL and paths, with CAMPAIGNREPO_READ_ONLY=1 and integrations disabled. Do not mount the writer database. The Docker entrypoint checks both read-only mount flags. Outside Docker set CAMPAIGNREPO_DB to the snapshot, preserve CAMPAIGNREPO_ROOT and enforce equivalent filesystem restrictions. Verify readiness, maintenance header, authorized and denied reads, visible 503 and no new jobs before routing users.
4. Close ingress, stop the reader and disable its restart. Compare campaign tree and reader hashes and confirm no external changes. Quarantine discrepancies and pause on uncertainty. Remove only the verified source .maintenance marker after reconciliation. Resume the original writer on its original volumes, check readiness, jobs, membership, revisions and a controlled write, then restore routing. Never copy a reader database back. Retire the snapshot securely under the same policy as backups.

## Reproduction

Use Node 24, the locked packages, Chromium and a disposable checkout. Stage the standalone assets and native SQLite binding as for group smoke. Run inside a private Linux mount and network namespace with only loopback enabled.

```sh
python3 scripts/m2-contract.py
npm run typecheck
npm test
npm run lint
NEXT_TELEMETRY_DISABLED=1 CAMPAIGNREPO_DB=:memory: npm run build
cp -r public .next/standalone/
cp -r .next/static .next/standalone/.next/
mkdir -p .next/standalone/node_modules/better-sqlite3/prebuilds
cp node_modules/better-sqlite3/prebuilds/linux-x64.node .next/standalone/node_modules/better-sqlite3/prebuilds/
unshare --user --map-root-user --mount --net sh -ec '
  ip link set lo up
  M2_SMOKE=1 M2_BIND_RO=1 CHROMIUM_PATH=/usr/bin/chromium node scripts/group-smoke.mjs'
```

Only set M2_BIND_RO in a private mount namespace. The harness creates synthetic accounts, sessions, stores and an ephemeral loopback server. It hashes file names and bytes, excluding filesystem metadata. Timings include validation work, one reader restart and an artificial overdue job.

## Evidence and limits

- Linux x86-64, Node 24.24.0, Next 15.5.31 and Vitest 5.1.2. The static v1 checker accounts for 160 methods in 94 route files. The [matrix](../../tests/m2-permissions.test.ts), [worker tests](../../tests/m2-maintenance.test.ts) and [UI tests](../../tests/m2-ui.test.ts) ran with the full suite. 431 tests in 61 files passed. TypeScript and standalone production build passed. ESLint reported 27 warnings and no errors. Vite warns about loading the current config as CommonJS.
- Independent review flagged WAL sidecars on read-only mounts, CLI access to the fenced writer, occupied destinations and logout on shared computers. The reader now requires a clean snapshot. Offline commands check the marker. HTML logout passes through the normal origin checks and uses the route handler to preserve the browser's origin.
- The Docker entry script was exercised separately with temporary paths in a private mount namespace. It rejected missing and writable mounts for the reader, accepted two read-only mounts and rejected them for the writer. The full OCI image and a live reverse proxy were not exercised in M2.
- rust-anything 6.3.0 strict TypeScript self-test caught all 16 built-in mutations and accepted the correct example. MCP analysis reported 135 units, 12 ready, 87 caution, 36 keep, zero blocked and no parse errors. The tool classifies code and checks its own comparison machinery. Rust parity remains untested. No bridge, port or cutover was started.
- During the first return to writable service, the board returned 503 immediately after readiness while a forced overdue rebuild was eligible to run. The [board handler](../../app/api/campaigns/[id]/investigation/route.ts) rejects reads across a changing publication revision and also returns 503 on other errors. The exact exception was not recorded. Keep ingress closed until the scheduled rebuild completes and the board matches the pre-switch projection. The rehearsal explicitly checks both without retrying a failed board request.

Two consecutive isolated standalone runs passed with fresh data and read-only bind mounts. The timings are elapsed wall time in milliseconds. They include test setup inside the switch, including negative startup probes. The reader interval includes deliberate restart downtime. These figures are not a production availability target.

| Run | Stop writer to reader ready | Reader checks through stop | Return through job and board check |
| --- | ---: | ---: | ---: |
| 1 | 3157 | 2596 | 1744 |
| 2 | 2912 | 2594 | 1753 |

Both runs preserved the open draft after a visible 503, displayed the alias, denied both portrait paths and history, checked projection and log markers, rejected a fenced writer restart, preserved the reader database and campaign tree hashes, resumed the queued job and accepted a subsequent revision-checked edit. The [smoke test](../../scripts/group-smoke.mjs) also covers revocation, role changes, ZIP and JSON exports and mobile navigation. This qualifies the local rehearsal only. The contract inventory does not imply network replay of all 160 methods.
