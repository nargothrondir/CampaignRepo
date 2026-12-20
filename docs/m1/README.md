# M1 · Recovery before porting

**Scope.** Local Linux amd64 with isolated, disposable fixtures. The [M0 fallback](../m0/README.md) stays pinned at e6f4b78. Run its input verifier from that revision. M1 changes the offline CLI, so its hash intentionally differs. No user data, deployment credentials, running campaigns or live provider were used. This is evidence for continuing engineering work, not approval to cut over.

## Record of authority

| What to pin as one recovery set | Source and comparison |
|---|---|
| Application and configuration | Preserve the image ID, lockfile, schema, effective feature flags, paths and owner mappings. Keep private settings, provider credentials and proxy configuration encrypted outside Git. Verify the key separately. M0 records the local runtime and mount fingerprints |
| SQLite | Capture through the backup API with writers stopped. Include memberships, groups, grants, import IDs, conflicts, dirty page JSON, base SHA, edit revision, jobs, journal payloads and board events including disconnected archives. Never discard pending work to make startup succeed |
| Local storage | Record every UUID root, hidden manifests, raw imports, non-wiki files, binary media and empty directories. Compare paths, kinds, sizes and file hashes against a source inventory captured before the backup |
| External Git | Freeze external edits. Record symbolic HEAD, branches, tags and reachable objects per repository. Keep a separate encrypted history bundle. Recheck refs before enabling sync. A changed tip blocks release until reconciled |
| Rebuildable state | Search and navigation must use current rights. Rebuild only after content and audience checks. Never grant player access to raw history |

## Rehearsals and evidence

1. [Database and tree test](../../tests/m1-recovery.test.ts). Node 24.24.0, age 1.4.0. Both schema versions restored twice into empty, independent paths. v1 is a synthetic pre-board schema derived from v2. The fixture holds uncheckpointed WAL data. Compare every logical table before server startup. Only path relocation, clearing sessions and tokens, and revoking outstanding invitations may change rows. Check integrity, foreign keys, detached events and original source immutability. Migrate each copy twice. Replay an interrupted write twice, then exercise the persisted retry schedule against a stub while preserving the dirty edit and conflict. No live Git fetch occurs.
2. [Docker drill](../../scripts/m1-docker.py) and [HTTP checks](../../scripts/m1-http.cjs). The exact M0 server creates the original encrypted archive. The M1 CLI runs from stdin in the pinned runtime. Two clean volume pairs each pass offline checks, boot and container replacement. GitHub stays disabled. Only the local MCP interface is explicitly enabled for token tests on isolated loopback. Check old session and token denial, fresh login and token use, stale move rejection, export denial, hidden NPC, violet link, Cyrillic tag, author-only note, position and event history. Compare ordered board projections to the original for the owner and two players. The owner sees the author's private entry under existing manager policy. The other player cannot see the text or tag.
3. [Git drill](../../scripts/m1-git.py). A synthetic bare remote contains main, a GM branch, an annotated tag, a hidden manifest and a deleted binary. Each of two independent restores passes strict fsck and matches the recorded refs, 15 reachable objects and nine historical path entries. Advancing the original branch triggered the stop condition. Neither restore reset the advanced remote. Git and instance fixtures are separate. No joint production snapshot, hosted provider, LFS, submodules or unreachable objects were tested.

[Docker timings](docker.json) and [Git timings](git.json) are single small-fixture observations. Docker backup took 202 ms for 223,675 encrypted bytes. Verification took 183 and 139 ms, copying and validating took 158 and 136 ms, and first readiness took 2,610 and 2,230 ms. Source data and files used 564 and 60 KiB by du. Each restored pair used 236 and 60 KiB before boot. SQLite file layout and WAL sizes can differ. Compare logical content. Git backup took 36 ms and restore with verification took 56 and 57 ms. Git file sizes are logical bytes. These are not downtime targets. Allow extra disk for encrypted archives, private decrypted staging, unpacked files, snapshots, original and destination stores. The drill does not measure peak scratch usage.

## Findings and operator gates

- The M0 CLI changed the original timestamp on previously revoked invitations. M1 revokes only pending invitations. This preserves the audit timestamp in existing archives when restored with M1. It cannot reconstruct a timestamp already overwritten by a past restore.
- Two local campaigns could reference the same directory and pass archive verification even though startup rejects that state. M1 rejects duplicates during backup and verification. Preserve the entire source offline for manual reconciliation if this happens. Do not rename, merge or delete conflicting stores automatically.
- Wrong keys, truncated archives and occupied targets must fail. The original M0 image has the original CLI. For an existing archive qualify the corrected CLI separately. No new production image has been published.
- Before boot, keep ingress and outbound connections disabled. Verify the whole recovery set and disarm integrations. Startup can replay local writes and dispatch jobs even without a browser. Use a copy for startup. Keep the original snapshot and source frozen. After failure quarantine partial targets, then retry on new volumes.
- Recheck current access decisions against the snapshot. Old passwords and memberships may survive a restore. Reissue required grants individually after identity checks. Validate twice and record elapsed time on target hardware. Do not enable writes until reconciliation and operator approval. Rehearse real read-only fencing in M2.

## Repeat

Use a clean disposable checkout, Node 24 with the locked dependencies, Git, age and age-keygen 1.4.0, Python 3 and a local Docker Engine with the exact [fallback image](../m0/runtime.json) loaded. The Docker drill uses anonymous volumes and no host ports. It consumes only the generated archive. Identity and passwords are temporary. Never substitute a real identity.

```sh
set -eu
age --version
age-keygen --version
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm run lint
npm test
NEXT_TELEMETRY_DISABLED=1 CAMPAIGNREPO_DB=:memory: npm run build
python3 scripts/m1-git.py
python3 scripts/m1-docker.py
```

Require zero skipped backup tests. Use the standalone staging and Chromium smoke in [CI](../../.github/workflows/docker-image.yml). The reference run passed 409 tests in 58 files, typecheck, production build and HTTP, restart and mobile smoke. ESLint reported 27 existing warnings and no errors. Vitest warned about future config loading.
