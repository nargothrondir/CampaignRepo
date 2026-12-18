# Foundation acceptance register

**Private group release blocked.** The 24-hour exercise, target-host qualification and release checks remain open. This candidate is for isolated synthetic data. See [operations](../operations.md), [security findings](../security.md) and [data risks](../migration.md).

| Package | Owner | Dependencies | Required evidence |
| --- | --- | --- | --- |
| F01 · decision | Lead | Discovery | Accepted ADR and unchanged upstream history |
| F02 · fixtures | QA | F01 | On-disk and HTTP tests, two campaigns, roles, failure cases |
| F03 · runtime | Platform | F01 | Clean CI, dependency review, fixed SQLite D5 |
| F04 · deployment | Platform | F03 | Non-root, recreate with both stores intact S12–13 |
| F05 · migrations | Data | F02–03 | Old, clean, interrupted, second startup D4–5 |
| F06 · account admission | Identity | F05 | Bootstrap, revocation, CSRF S1, S9–10 |
| F07 · isolation | Data | F04–05 | Independent roots and denied path escapes S2 |
| F08 · authority | Identity | F06 | Role matrix and revocation S1–4 |
| F09 · persistence | Data | F07–08 | Conflict, retry, interruption, removal D2, D4, S12 |
| F10 · projections | Access | F08 | Hidden fields and endpoints absent S3–5, S14 |
| F11 · recovery | Lead | F09–10 | ZIP interoperability, encrypted restore, corrupt copy D1, S6, S12 |
| F12 · input | Access | F07–10 | Safe media and resource limits S5, S7, S10–11 |
| F13 · content | Lead | F09–10 | Unicode, typed graph, reindex parity |
| F14 · operations | Platform | F04–06, F09 | Readiness, privacy, browser, logs |
| F15 · group | QA | F01–14 | Independent review, recovery, 24-hour exercise |
| F16 · imports | Integration | F09–13 | Repeat, rename, conflicts, interrupted imports |
| F17 · GitHub | Data | F09, F11 | Verify destination, no partial cutover D2–3 |
| F18 · integrations | Access | F08–12 | Separate opt-ins and scope tests S5–10 |
| F19 · performance | QA | F13–16 | Compare same fixtures, measure actual disk and memory |
| F20 · release | Lead | F15–19 | Reviewed CI, scan, provenance and rollback S13 |

## Candidate abac9ad · 2026-12-17–18

Scope covers a new single-writer Linux amd64 instance with local storage. The results below apply to local checks. Remote Actions, existing production stores, public access, arm64, live provider accounts and hosted tenancy are outside this evidence.

| Package | Status and evidence |
| --- | --- |
| F01–02 | [Decision accepted](../adr/0001-modular-monolith.md). Git ancestry includes 83f5816 and LICENSE is unchanged. [HTTP and browser fixtures](../../scripts/group-smoke.mjs) use distinct accounts, campaign memberships and secret markers. |
| F03–04 | Clean standalone build and local scans passed. Remote CI remains unverified. The non-root image served a new campaign, then a fresh container read the same SQLite row and Cyrillic page on the original two volumes after a host restart. |
| F05–07 | [Migration](../../tests/migrations.test.ts), [identity](../../tests/auth.test.ts) and [storage](../../tests/local-storage.test.ts) tests cover empty and legacy databases, transactional rollback, reopen, disabled accounts, token revocation and path confinement. HTTP checks cover one-time operator provisioning, password rotation and cross-origin rejection. Legacy unmanaged roots require manual relocation. |
| F08–10 | Role changes, stale writes, restart, denied history and exports, cross-campaign access, hidden search hits, graph invalidation and GM demotion exercised. See [projection](../../tests/player-projection.test.ts), [cache](../../tests/page-cache.test.ts) and [sync](../../tests/sync-queue.test.ts) regressions. GitHub uses test doubles. |
| F11–12 | [Owner export](../../tests/export.test.ts) checked with unzip and Python zipfile. [Encrypted recovery](../../tests/backup.test.ts) includes binary media and pending rows, rejects a truncated archive and occupied restore target. Media grants were exercised across publication and revocation. Per-request limits still require operator controls on aggregate load. |
| F13–14 | All 2,500 typed edges survived reindex in the large fixture. Tested Unicode page creation, readiness, structured denial logs and keyboard navigation in mobile Chromium. Log checks cover the exercised requests only. |
| F15 | **Pending.** Independent review prompted fixes to credential revocation, write acknowledgements and local export limits. Regression checks and the short group rehearsal passed. The [24-hour Docker exercise](group-soak.md) started on the selected host on December 18. Completion and trend review remain outstanding. |
| F16 | [Local JSON tests](../../tests/foundry-stage.test.ts) cover preview, rename, duplicates, local edits, journal identities and interrupted mapping. Opt-in only. No live Foundry V13/V14 exercise or module. |
| F17 | [Migration tests](../../tests/github-migration.test.ts) exercise owner confirmation, exact bytes and retention of local source. Keep disabled pending private test-repository qualification and review of stored provider credentials. |
| F18 | [MCP tests](../../tests/mcp-route.test.ts) exercise scope, campaign, projection, stale revisions and private drafts. Disabled by default. OAuth, AI, public sharing and legacy imports remain closed. |
| F19 | [Measurements](foundation-performance.md) cover three fixture sizes and a bounded graph cache. Target hardware, large media and sustained concurrent writes remain open. |
| F20 | **Blocked.** [Read-only workflow](../../.github/workflows/docker-image.yml) prepared. No remote run, release provenance, target rollback rehearsal, publication or deployment. |

## Reproduction and observations

Use a disposable archive of the candidate with Node 24.24.0, Next 15.5.31, better-sqlite3 13.2.0 and SQLite 3.54.1. Provide age and age-keygen for the recovery test, which skips when unavailable. Use unzip and Python 3 for the independent readers. From the archive root run the following commands with the locked dependencies available.

```sh
export NEXT_TELEMETRY_DISABLED=1
npm ci --ignore-scripts --no-fund --no-audit
npm audit
npm audit --omit=dev
npm run typecheck
npm run lint -- middleware.ts
npm test -- --maxWorkers=4 --testTimeout=25000
CAMPAIGNREPO_DB=:memory: npm run build
```

The local offline install added 254 packages. Both audits reported zero known findings at check time. TypeScript passed and ESLint reported 30 warnings and zero errors. Vitest passed 309 tests in 48 files. Standalone build `Ls0wxTXS5OsTGZ-FeRUWK` passed the group suite with Chromium 159 at 390 × 844. Stage standalone assets and the SQLite binding as in the [benchmark instructions](foundation-performance.md#reproduce), then run with the local Chromium executable.

```sh
CHROMIUM_PATH=/usr/bin/chromium unshare --user --map-root-user --net sh -ec \
  'ip link set lo up && node scripts/group-smoke.mjs'
```

The tested Docker image ID was `sha256:b344188e58c43b7851fd32f1428ae1a13362f49a12696678e401c20acd0d2e59` (398,145,728 bytes per Docker inspect, UID 1000). The workflow's pinned Trivy scanner found no HIGH or CRITICAL vulnerabilities in the saved image. It warned that its end-of-life table lacked Alpine 3.25. Recheck distribution support and rescan the exact release artifact. No general security guarantee follows from this scan.

On December 18 a new container with networking disabled returned 200 for readiness and 403 for a foreign Origin. After shutdown, age 1.4.0 backup, verification and restore ran in a separate disposable container. The restored database pointed to the new directory, SQLite integrity returned ok and the expected text survived in `Проверка.md`. See the [recovery procedure](../operations.md#backup-verify-and-restore).

## Remaining release work in order

1. QA and Platform should stage the same candidate on the intended storage. Record filesystem, image identity and available space. For a sustained owner-read baseline use the benchmark setup with TMPDIR on that disk and `python3 -u scripts/discovery-baseline.py --foundation --sizes 2500 --paced-seconds 86400`.
2. QA and Access should exercise a separate synthetic group instance for 24 hours. Include simultaneous reads and edits, changing roles, media replacement, a restart with pending work and subsequent replay. Sample RSS, CPU, storage growth, error counts and latency throughout. Require zero unauthorized canaries, lost acknowledged writes, silent conflicts or unexplained restarts. Investigate sustained resource growth before acceptance.
3. Data and Platform should restore a verified snapshot to empty target volumes and rehearse rollback with a matched prior build and stores. Compare file hashes, pending work, indexes, memberships and revoked credentials. Retain both copies until all checks pass.
4. The release lead should review CI output, target evidence, dependency and image scans, build provenance and rollback with an independent reviewer. Require separate authorization for publication and deployment. Optional features stay off until individually qualified.
