# Local baseline · 2026-12-17

One completed production-mode run of `83f5816`. Earlier partial runs exposed invalid ZIP output. This is a reference for comparisons on this host, with no capacity guarantee. See [build results](audit.md) and [data risks](migration.md).

See the [Foundation measurements and follow-up](acceptance/foundation-performance.md) for the private-group branch.

## Reproduce

Ryzen 5 5600H, 6 cores / 12 threads, about 15 GiB RAM, x86-64 Linux 7.3.6-17-omarchy. Shared host, no CPU pinning. Build, files and DB on tmpfs. Node 22.23.5, npm 11.21.3, Python 3.14, better-sqlite3 11.10.0 with SQLite 3.49.2, Next standalone. Docker was measured separately. Use disposable **local** data only. The harness temporarily starts a fresh server with upstream bootstrap defaults. Run in an isolated environment with no external interfaces or untrusted users.

From the fork root with the discovery script present, on Linux with Node headers under /usr, Python, make, a C++ toolchain, unzip and permission to create a network namespace:

```sh
set -eu
work=$(mktemp -d)
git archive 83f5816 | tar -x -C "$work"
cp scripts/discovery-baseline.py "$work/scripts/"
cd "$work"
export NEXT_TELEMETRY_DISABLED=1
npm ci --ignore-scripts --no-audit --no-fund
node "$(npm root -g)/npm/node_modules/node-gyp/bin/node-gyp.js" rebuild -j 3 --directory node_modules/better-sqlite3 --nodedir=/usr
npm test
npm run typecheck
CAMPAIGNREPO_DB=:memory: npm run build
cp -r public .next/standalone/
cp -r .next/static .next/standalone/.next/
unshare --user --map-root-user --net sh -c 'ip link set lo up && python3 -u scripts/discovery-baseline.py'
```

Match Node and headers, and adjust the node-gyp location for the npm installation. The [script](../scripts/discovery-baseline.py) exits nonzero after all three runs on this revision because ZIP validation fails. It uses a private temporary directory per dataset. No database or campaign path is supplied by the operator.

## Measurements

Each fresh campaign has one starter page plus the indicated generated pages. Per five pages there are three NPCs, one location and one event. Each has three wiki links, one typed relationship, tags, repeated English prose and a GM block. One in four pages is GM-only. There are no uploaded assets. Import adds separate short NPCs after the read tests.

| Initial generated pages | 50 | 500 | 2,500 |
| --- | ---: | ---: | ---: |
| Generated NPCs / sessions | 30 / 5 | 300 / 50 | 1,500 / 250 |
| Process launch through HTTP 200 on login, ms | 1,602 | 1,621 | 1,601 |
| RSS after 10 s idle before index, MiB | 207.3 | 206.4 | 208.5 |
| First index rebuild, ms | 42.5 | 155.8 | 657.5 |
| Process peak through indexing and sequential reads, MiB | 246.4 | 272.3 | 399.9 |
| CPU during mixed burst, % of a core | 157.6 | 152.1 | 108.9 |
| Foundry actors imported / ms | 10 / 13 | 100 / 311 | 500 / 6,703 |
| ZIP response, ms (invalid archive) | 17 | 106 | 474 |
| JSON response, ms | 14 | 92 | 417 |
| Process peak through both exports, MiB | 250.8 | 294.6 | 820.9 |
| RSS 5 s after export, MiB | 250.8 | 288.2 | 479.6 |
| Live DB including WAL and shared memory, bytes | 959,776 | 3,959,136 | 27,723,992 |
| Campaign tree files / logical bytes | 80 / 136,059 | 665 / 1,299,499 | 3,265 / 6,536,499 |

CPU comes from process user + system ticks over wall time. Threads can exceed 100%. Idle CPU was 2.3% during the initial 10 s and 0.0% at tick resolution during the final 5 s on all three runs. These windows do not capture the delayed rebuild. RSS and lifetime high water mark are from Linux /proc. Peaks through all reads were 249.8, 276.2 and 421.7 MiB respectively. Only the last run included a paced read phase. The peak spans both import and export and cannot be attributed to either alone. Import timings exclude the queued rebuild. Single samples for writes, startup and export.

| Warm HTTP p50 / p95, ms | 50 | 500 | 2,500 |
| --- | ---: | ---: | ---: |
| Page detail API | 2.43 / 5.42 | 6.03 / 8.75 | 17.19 / 19.23 |
| Search | 3.27 / 3.77 | 3.77 / 4.60 | 3.87 / 4.35 |
| Editor HTML shell | 13.22 / 22.48 | 13.45 / 18.42 | 12.95 / 19.06 |
| Session list | 3.85 / 5.18 | 9.05 / 10.54 | 24.70 / 35.78 |
| Graph API | 2.86 / 4.40 | 9.32 / 11.85 | 31.18 / 34.46 |
| Mixed page/search, four clients | 8.91 / 18.00 | 19.48 / 29.91 | 37.98 / 62.22 |

Owner session, loopback, fresh HTTP connection through full response, warm-up then 20 sequential samples per row, nearest rank. Mixed burst uses 80 alternating requests across four threads. The same page and tag query are reused. Results are capped at 50. Graph responses omit typed edges after indexing, so timings understate the intended work. HTML includes server campaign, theme and category lookups. It excludes hydration and client-side article loading. The [browser check](audit.md#local-acceptance-checks) was separate.

The largest fixture then ran for 90 s with one alternating read stream and 100 ms pauses. All 814 requests returned 200, p50/p95 6.82/17.98 ms, CPU 10.03% of one core, RSS 398.2 → 421.7 MiB. This duration cannot establish a leak or 24/7 stability.

## Recovery and follow-up experiments

- **ZIP failed** on every size. Python zipfile rejected the extra field and unzip -t returned 3 on the second central entry. **JSON passed** on all three. It matched README and wiki paths byte for byte for these UTF-8 fixtures. The derived root manifest is outside that scope.
- **Offline recovery passed.** Stop Node, copy the entire campaign tree and compare every byte. Use Python SQLite backup, check integrity and foreign keys, change the path on the copied DB only, restart, log in, rebuild and verify search and content. Rebuilt counts were 61, 601 and 3,001. This did not restore from exported JSON or ZIP, test pending edits, simulate power failure or recover GitHub.
- **Isolated lookup experiment.** Recreate the 2,500-page fixture and stop after indexing. Open the DB read-only in better-sqlite3. Compare [the cache query](../lib/page-cache.ts#L22) ordered by slug with the same select restricted by campaignId and slug using the existing composite primary key. Prepare each call, decode pageJson and overlay sha. Find Entry-1 after decoding all rows in the first case. Assert deep equality, warm five times and time 50 iterations per variant with performance.now. Full decode p50/p95 was 14.69/15.64 ms versus 0.015/0.032 ms keyed. This measures a single warm query and JS decoding without authorization, error paths or HTTP. **Medium impact / S / P1**. Test a keyed read with parity checks before considering another backend.
- **Bulk import and graph scaling, high impact / M / P0.** The [actor importer](../app/api/campaigns/[id]/imports/foundry-actors/route.ts#L279) reads and parses the snapshot per actor. Index lookup by stable source identity, bound batches and measure memory by phase. Correct [graph fidelity](architecture.md) before tuning it. Repeat with multilingual text, large media, cold storage, concurrent writers, failed sync, a full-day soak and actual VPS or NAS hardware. No ARM, real Foundry, remote Git latency or equivalent Go/Rust runs were measured.
