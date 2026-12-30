# Foundation standalone measurements · 2026-12-17

One production-mode integration build (Next build ID `QZqmqfZ08vwgryH3nIhkQ`, integrating through `44b0448` plus then-current local work). Recheck the final release artifact. The [discovery measurements](../performance.md) remain the upstream comparison. These are single-run observations on a shared workstation. A concurrent Docker build, runtime changes and differences in authorized work limit causal comparisons.

## Reproduce

Ryzen 5 5600H, x86-64 Linux 7.3.6-17-omarchy, about 15 GiB RAM, Node 24.24.0, Next 15.5.31, better-sqlite3 13.2.0 and SQLite 3.54.1, Python 3.14.10. No CPU pinning. The staged standalone files, synthetic campaigns and SQLite stores were on tmpfs. The [driver](../../scripts/discovery-baseline.py) starts its own loopback services. It generates a random bootstrap password, creates the campaign through HTTP, stops the service, seeds Markdown offline, restarts and authenticates the owner. Use a disposable checkout. On Linux with network namespaces and Node 24:

```sh
set -eu
export NEXT_TELEMETRY_DISABLED=1
npm ci --ignore-scripts --no-audit --no-fund
CAMPAIGNREPO_DB=:memory: npm run build
cp -r public .next/standalone/
cp -r .next/static .next/standalone/.next/
mkdir -p .next/standalone/node_modules/better-sqlite3/prebuilds
cp node_modules/better-sqlite3/prebuilds/linux-x64.node .next/standalone/node_modules/better-sqlite3/prebuilds/
unshare --user --map-root-user --net sh -c 'ip link set lo up && python3 -u scripts/discovery-baseline.py --foundation'
```

Use the same fixture mix and HTTP sampling as discovery. Each generated page has three wiki links, one typed link, tags and a GM paragraph. Three in five pages are NPCs. There is one session per ten pages. Read timings are p50 / p95, nearest rank, from twenty warm requests per path or eighty alternating detail and search requests across four clients. Other timings are single observations. CPU includes all server threads. Read latency excludes browser rendering.

| Owner workload | 50 pages | 500 pages | 2,500 pages |
| --- | ---: | ---: | ---: |
| Seeded server launch to login HTTP 200, ms | 1890 | 1791 | 1825 |
| RSS after 10 s idle, MiB | 219.2 | 219.0 | 210.8 |
| Idle CPU, % of one core | 3.5 | 2.0 | 2.4 |
| Index rebuild, ms | 172.86 | 300.4 | 1291.88 |
| Page detail API, ms | 8.94 / 12.68 | 4.39 / 5.95 | 4.45 / 6.18 |
| Search, ms | 11.1 / 13.19 | 5.55 / 7.91 | 6.15 / 10.26 |
| Editor HTML, ms | 28.67 / 53.95 | 13.57 / 18.11 | 17.7 / 21.7 |
| Session list, ms | 10.39 / 11.54 | 11.07 / 14.63 | 34.47 / 46.18 |
| Graph API, ms | 20.17 / 26.05 | 52.94 / 69.01 | 268.78 / 300.11 |
| Typed knows edges after reindex | 50 | 500 | 2500 |
| RSS after sequential reads, MiB | 268.2 | 357.7 | 645.4 |
| Mixed burst, ms | 26.73 / 47.9 | 17.25 / 32.18 | 16.82 / 29.53 |
| Mixed CPU, % of one core | 118.73 | 117.49 | 114.28 |
| Mixed RSS, MiB | 272.9 | 375.9 | 646.6 |
| Reviewed actor batches, ms | 90.65 | 232.33 | 1020.84 |
| ZIP, ms | 123.27 | 327.59 | 1542.15 |
| JSON, ms | 87.32 | 272.7 | 1294.3 |
| Process high water mark through export, MiB | 297.3 | 391.6 | 648.2 |
| RSS 5 s later, MiB | 275.6 | 390.6 | 456.9 |
| Live SQLite, WAL and SHM bytes | 1054536 | 8861192 | 34822800 |
| Files / logical bytes | 90 / 134889 | 765 / 1287799 | 3765 / 6477999 |
| Indexed documents after recovery | 61 | 601 | 3001 |

On the largest fixture the 90 s alternating stream with 100 ms pauses completed 834 reads, p50 / p95 7.36 / 12.12 ms. CPU averaged 9.57% of one core. RSS dropped from 646.6 to 338.3 MiB during the stream. Peak memory already reached 645.4 MiB by the end of sequential reads, before import or export. The high water mark covers the whole process.

All ZIPs opened with Python zipfile. Every README and wiki file matched the original bytes in both ZIP and JSON on all three fixtures. The derived root manifest was outside export scope. Separately, offline copies of the campaign tree and SQLite database passed integrity and foreign key checks. Each copy restarted under a new root and served expected page text and search results after reindexing. Encrypted backups, disk durability and damaged copies require separate checks.

## Interpretation

- All typed edges survived reindex. At 2,500 pages graph p95 rose from 34.46 ms to 300.11 ms. The upstream response had lost all typed edges. The [manager graph](../../lib/campaign-graph.ts) now requests a [full cache refresh](../../lib/page-cache.ts), reading source pages and writing SQLite. Measure how much a version-checked cache avoids on unchanged campaigns. Keep the role and edge tests in that comparison.
- At 2,500 pages detail p95 fell from 19.23 to 6.18 ms and mixed p95 from 62.22 to 29.53 ms. Detail now reads the individual cache row. Search p95 increased from 4.35 to 10.26 ms. The 50-page sample was slower than the 500-page sample on some paths. Repeat on quiet persistent storage before setting budgets.
- The new optional Foundry path previews and applies 10, 100 and 500 actors in batches of at most 50, creating private drafts and identity records. Timing includes preview and apply. The previous path created different content. Both runs exclude a delayed rebuild. Player search, large media, concurrent writes and a 24-hour soak still need dedicated measurements.

## Follow-up experiment on the largest fixture

The slow manager graph prompted a scoped change at `02bd3e6`. The HTTP handler retains one serialized local owner or GM response up to 4 MiB. Each request still checks current membership. The key includes the directory, campaign, role and writer version. An in-flight or unfinished write blocks reuse. Player views bypass this optimization. Restart clears the entry, so the offline editing rule matters. The local storage adapter now limits directory reads to eight at a time.

Build `KM1yEKVeokpPmWT7FqZ2A` came from a clean archive of that revision. The run used the same driver with `--foundation --sizes 2500 --paced-seconds 0` and the same shared machine during an image build. It measured the warmed, unchanged campaign. Cold, alternating campaigns and player projections remain separate workloads.

| Observation | Before | After |
| --- | ---: | ---: |
| Warm graph p50 / p95, ms | 268.78 / 300.11 | 9.25 / 10.94 |
| Typed edges | 2,500 | 2,500 |
| Graph response bytes | 1,646,511 | 1,646,511 |
| RSS after sequential reads, MiB | 645.4 | 417.4 |
| Process peak through export, MiB | 648.2 | 497.6 |
| Mixed p50 / p95, ms | 16.82 / 29.53 | 14.93 / 28.34 |
| Index rebuild, ms | 1,291.88 | 2,656.27 |

The slower index build warrants a controlled repeat. Two changes and competing workloads prevent attributing the difference to a single cause. The follow-up also verified the 3,765 exported files and 3,001 restored documents. The [HTTP suite](../../scripts/group-smoke.mjs) warmed the graph, changed a summary, checked the new response and verified revocation after GM demotion.

## Local disk repeat · 2026-12-18

Candidate `abac9ad`, standalone build `RgmnGTyltKG8LgIFdzfL4`, same workstation and application versions, Linux 7.3.8-1-omarchy. Staged build on tmpfs, database and campaign files on local Btrfs. Follow the reproduction steps above with TMPDIR set to a private temporary directory on the filesystem under test before starting the driver. The default 90-second paced phase ran only on the largest fixture. The npm wrapper initially used Node 26 for the offline install and warned about the engine version. A second clean install with Node 24 yielded an identical node_modules tree. The build and benchmark ran under Node 24.24.0.

| Owner workload | 50 pages | 500 pages | 2,500 pages |
| --- | ---: | ---: | ---: |
| Seeded launch to login HTTP 200, ms | 1,294 | 1,290 | 1,297 |
| Idle RSS, MiB | 215.1 | 205.9 | 214.5 |
| Idle CPU, % of one core | 1.6 | 1.6 | 1.5 |
| Index rebuild, ms | 107.79 | 297.09 | 1,110.13 |
| Page detail p50 / p95, ms | 2.80 / 4.17 | 2.69 / 3.82 | 2.56 / 4.05 |
| Search p50 / p95, ms | 3.59 / 4.77 | 3.63 / 5.38 | 3.97 / 4.81 |
| Editor HTML p50 / p95, ms | 10.49 / 14.22 | 10.92 / 13.24 | 10.37 / 15.37 |
| Sessions p50 / p95, ms | 3.09 / 4.63 | 8.46 / 9.20 | 28.40 / 35.34 |
| Warm graph p50 / p95, ms | 2.26 / 2.96 | 2.49 / 3.32 | 4.45 / 4.98 |
| Typed edges | 50 | 500 | 2,500 |
| RSS after sequential reads, MiB | 254.2 | 272.8 | 427.5 |
| Mixed p50 / p95, ms | 9.29 / 16.57 | 12.79 / 19.47 | 12.08 / 16.94 |
| Mixed CPU, % of one core | 124.99 | 168.14 | 112.77 |
| Mixed RSS, MiB | 266.6 | 290.0 | 404.7 |
| Reviewed import of 10 / 100 / 500 actors, ms | 287.18 | 2,433.00 | 12,259.18 |
| ZIP, ms | 41.11 | 222.41 | 1,104.28 |
| JSON, ms | 29.27 | 194.93 | 910.37 |
| Peak server RSS through export, MiB | 292.9 | 308.1 | 436.1 |
| Live SQLite, WAL and SHM bytes | 840,296 | 8,861,192 | 31,646,280 |
| Files / logical bytes | 90 / 134,889 | 765 / 1,287,799 | 3,765 / 6,477,999 |
| Reindexed after offline copy and restart | 61 | 601 | 3,001 |

The 90-second phase completed 866 alternating reads, p50 / p95 3.99 / 5.21 ms, averaging 5.06% of one core. RSS at the end was 304.2 MiB. All three fixtures passed ZIP and JSON byte comparisons within export scope, SQLite integrity and foreign key checks, and search and detail checks after restore. The encrypted recovery exercise is recorded separately in the [register](private-group.md).

The slower index rebuild from the previous run did not recur. The 500-actor reviewed import took 12.26 seconds, compared with 1.02 seconds in the earlier tmpfs run. Profile the [durable write path](../../lib/local-write.ts) on the target disk before considering changes to batching. Preserve revision checks, file and directory synchronization, and crash recovery. Storage, kernel, build and host load differed, so these runs cannot isolate one cause. No 24-hour or multi-user capacity claim follows.
