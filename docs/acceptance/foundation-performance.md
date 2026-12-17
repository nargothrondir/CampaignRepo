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
