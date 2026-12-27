# Static Kit client for M3 and M5

Decision on migration/kit-static, based on 359428f and comparison 3e15d0f. Adopt SvelteKit 3.7.0 with adapter-static 4.0.2. Keep Rust as the only runtime and authorization authority. The [M5 matrix](matrix.md) still tracks 35 legacy page surfaces. Only existing candidate workflows moved. No database, journal, account policy or release switch changed.

## Boundaries and verification

- [File routes](../../m3/web/src/routes) use a shared root layout, dynamic campaign and page parameters, a keyed campaign layout, and separate imports for portals and dossiers. The dashboard skips Markdown and sheet rendering code. App.svelte still handles the existing views and live API requests. Navigation aborts the previous scope. The route key resets even on a same-component parameter change.
- The [navigation guard](../../m3/web/App.svelte) confirms internal exits including history. Wiki retains its browser unload guard. Cancelling keeps the in-memory draft. Confirming discards it. No private text is serialized into history or browser storage. Successful login, rotation and logout invalidate other tabs through a same-origin BroadcastChannel without credentials. A session change clears drafts as well as private views. No guarantee of draft recovery after a crash. Role changes are rechecked on requests and re-entry, without server push.
- Rust serves the SPA fallback only on the existing UI allowlist. API failures keep their HTTP status. No external boot service or broad route fallback. The [build](../../m3/web/static-csp.mjs) moves the generated bootstrap to a same-origin file. The Vite transform moves the live-region style to application CSS. Header policy stays unchanged. Review both checks on Kit upgrades.
- Repeat the [M5 recipe](README.md) plus M3 browser tests. M5 now exercises real history, cancellation, reload, two campaigns, role downgrade, a shared browser session switching users, API denials and CSP. Independent review found the cross-tab gap and a brittle Kit transform. Both now have regression checks.
- Follow [CI](../../.github/workflows/kit-static.yml) for the native Linux amd64 and arm64 builds and [container smoke test](../../scripts/kit-container.sh). The scratch image contains a static reader, license and client files. The isolated read-only probe uses a synthetic SQLite fixture, UID 65532, no capabilities and no published ports. It preserves M3's loopback and synthetic gates. M5 write rehearsals run separately. The legacy Dockerfile and publication workflow remain the release path.

## Matched comparison

Compare the unchanged plain client at 359428f to the native routes at 2789027 before the session notification hardening. Use the 3e15d0f harness with [this patch](kit-comparison.patch) in a disposable checkout. Place the built plain dist under scratch/plain, build Kit in m3/web and follow M5 prerequisites. Run from the checkout root.

```sh
mkdir -p scratch
for file in prepare.py run.mjs; do
  git show "3e15d0f:docs/bench-static/$file" > "scratch/$file"
done
patch -p0 < docs/m5/kit-comparison.patch
python3 scratch/prepare.py
unshare --user --map-root-user --net sh -ec 'ip link set lo up; ROUNDS=5 node scripts/static-fixture.mjs' > scratch/bench.jsonl
python3 scratch/summary.py
```

Chromium 159 on AC, Ryzen 5 5600H, Node 24.24.0, Linux amd64. Same seeded Rust API and response hashes, 160 added NPCs, 164 player and 166 GM cards. Five pairs per cell after warmup, 80 measured runs. Alternating order. CDP latency in milliseconds without bandwidth throttling. Cold is a fresh browser context with no-store. Warm primes all three routes in a second page and allows private caching of hashed assets only. This is a controlled cache experiment. Rust still sends no-store. The shared loopback frontend uses uncompressed HTTP. DOM timings exclude paint and automation gaps. Host load varied. Use these small samples as directional evidence.

| Role | Delay | Cache | Dashboard plain / Kit ms | Sum of dashboard, portal and article intervals plain / Kit ms |
|---|---:|---|---:|---:|
| Player | 0 | cold | 96 / 109 | 559 / 522 |
| Player | 0 | warm | 96 / 100 | 534 / 548 |
| Player | 40 | cold | 242 / 347 | 988 / 977 |
| Player | 40 | warm | 194 / 219 | 818 / 766 |
| GM | 0 | cold | 101 / 107 | 274 / 265 |
| GM | 0 | warm | 107 / 101 | 275 / 249 |
| GM | 40 | cold | 236 / 356 | 555 / 629 |
| GM | 40 | warm | 197 / 217 | 466 / 453 |

Cold dashboard static traffic fell from 431,052 to 136,864 bytes but rose from 3 to 19 requests. The cold delayed GM path costs 74 ms more overall. Accept the measured tradeoff for native navigation and layout support. Investigate request waterfalls before expanding the route tree. No performance claim for actual remote devices or WAN hosting.

## Rollback

Stop the candidate, retain the latest data and rebuild both m3/web and m3/server together from 359428f with the same feature mode. Switch the pair atomically and reopen sessions. Verify direct URLs, access denials and current revisions. Never replace live files with a benchmark seed. For writer recovery or legacy rollback follow [M5](README.md) and the pinned M0 procedure. The frontend change requires no reverse data migration.
