# M0 · UX06 fallback and functional baseline

**M0 closed · 2026-12-20 · Linux amd64.** UX06 passed two offline cold boots on fresh Docker engines in separate KVM guests on the owner's laptop. Both runs reproduced the pinned runtime and preserved the synthetic board across container recreation. This establishes fallback availability. Recovery of actual campaign state belongs to M1.

[Approved plan](../migration-plan.md) · [ADR 0002](../adr/0002-rust-svelte-vite-sqlite.md) · [Workflow cases](features.md) · [Page mapping](pages.tsv) · [HTTP registry](routes.md)

## Which revision can return to service?

- The original checkout was clean at work/p0-foundation d54a039. Its schema v1 rejects v2. Keep it out of the return path. The [local heads](heads.txt) record the application repository before M0. No upstream fetch or publication.
- Use codex/ux-foundation 253e3e465148e5fdc6500ef1ce312f216674a36b, tree c6e43bc96f27d85356ec4e8159946e5c15ff8d49. It descends from d54a039 and demo revision 46dbb9a29eef45bd21b5b19c55f377d084e1b29f. Only ROADMAP.md, docs/ux.md and scripts/group-smoke.mjs changed since that demo. The latter checks shared positions from another account and after a restart.
- codex/paired 12a8e0f descends from UX06 with only benchmark changes. The non-ancestor UX hub, library and nav branches and three P0 component branches have no unique patches according to git cherry. The running local demo used cr-ux-preview:46dbb9a, with the same image ID as the saved artifact. No changes under /app appeared in docker diff. Source equality and tag comparison are evidence of compatibility, not a reproducible build attestation.
- For each of 46dbb9a, 253e3e4 and 12a8e0f, the following Git inventory of 329 inputs gives SHA-256 2df6ef8bd12ed8e0b2067c7f6c57a1d8a257fb501440593f57636764fe96e623. See also [individual inputs](inputs.sha256), including the lockfile and both Compose definitions.

```sh
git ls-tree -r 253e3e4 -- Dockerfile .dockerignore package.json package-lock.json next.config.ts instrumentation.ts middleware.ts next-env.d.ts tsconfig.json eslint.config.mjs LICENSE lib/ app/ public/ scripts/operator.mjs scripts/backup.mjs | sha256sum
```

## Authority and recovery boundary

The demo used a read-only container, UID and GID 1000, writable Docker volumes at /app/data and /app/campaigns, and no optional integration flags. The config and storage identifiers below fingerprint the observed deployment. They exclude campaign contents and do not substitute for a backup.

| SHA-256 input, including final newline | Digest |
|---|---|
| Docker inspect JSON .Config | d55a831f54f5722bbc5119c1df8999a4b340fa0c1719b812e7b88b58a8408617 |
| Docker inspect JSON .HostConfig | a382a86f195774cfa00e3bd89aac126f9d8bd5b648dccbc0d8e383d95fef6cd7 |
| Sorted mount destination and volume name pairs separated by one space | e047e45868d93d0f12cd30e6ec5c944b6d19d5655677f295c29c29f5690aa8d3 |

[Runtime](runtime.json) records the schema digest from the synthetic database, computed over ordered SQLite definitions by the [probe](../../scripts/m0-fallback.py). Preserve both volumes. SQLite holds accounts, rights, configuration, pending operations, unsynced edits and board events. Local files or external Git hold committed material. See D01–D05 in the [inventory](features.md) for detached archives, import identity, media and manifests. App Git heads do not identify campaign commits. No user payload, keys or campaign repository was read or saved here.

**Stop conditions.** In M1 enumerate each target's actual roots, protected configuration, pending revisions and external Git heads on authorized copies. Block on any unknown source, drift or missing backup. Existing startup recovery can write. Never start this image as a shadow reader against production volumes. M2 must fence jobs and mutations. After Rust writes, test the old image with the latest isolated state. A pre-switch snapshot alone loses edits. Preserve return compatibility for at least 30 days of operation and until stability, recovery and owner approval.

## Test evidence

| Check | Observed result |
|---|---|
| Fresh source archive, isolated loopback, Node 24.24.0, npm 11.21.3, age 1.4.0 from pinned image | Offline locked installation, typecheck, production Next 15.5.31 build and ESLint passed. 27 warnings, no lint errors |
| Vitest 5.1.2 | 407 passed in 57 files, no skips. Existing Vite config loader warning |
| Standalone server and Chromium 159.0.8154.112 | HTTP, two restarts, English touch viewport and Russian desktop fixture, keyboard, shared theory, color, tags, placement across accounts, reveal, media and denial checks passed. See [assertions](../../scripts/group-smoke.mjs) |
| Docker 29.10.1, no network or published port | Fresh data and campaign volumes, readiness, liveness, non-root bootstrap, login, local campaign and Cyrillic character, movement, stale revision 409, anonymous 401, one event after recreation, SQLite integrity and foreign keys passed |
| Offline artifacts | Image save, gzip test, digest check, 22 OCI blobs, descriptor reachability and docker load returned the pinned image. Full-history source bundle passed git bundle verify |

An initial npm wrapper used Node 26 and skipped two backup tests without age. Only the clean Node 24 rerun counts above. The first container probe expected handler 403 for anonymous access. Middleware returns 401 first, so the assertion was corrected without changing application code. No application regression observed. Neither the full route differential suite nor physical-device, remote-provider or Rust compatibility checks ran. A separate empty Podman store could not start because newuidmap lacked capabilities.

## Clean-host evidence

The original Docker host already held the image. Two further checks used QEMU 11.1.3 with KVM, Linux 7.3.8-4-omarchy, 2 vCPUs and 3072 MiB RAM per guest. Each boot loaded an initramfs containing Docker, Python, the checked archive, [probe](../../scripts/m0-fallback.py) and [runtime reference](runtime.json). No host disk, shared directory, network adapter or host Docker socket was attached. The only network interface was loopback. Each guest mounted a fresh tmpfs at /var/lib before starting its own Docker 29.10.1 daemon with overlayfs.

| Check | Result in both guests |
|---|---|
| Before import | Empty /var/lib before daemon start, then 0 images, 0 containers and 0 volumes |
| Offline load | Archive SHA-256 matched [the pin](archive.sha256). Docker returned the exact image ID in runtime.json. Pulls disabled |
| First container | UID 1000, live and ready, anonymous access denied, bootstrap and login worked. Created a Cyrillic NPC and moved its card |
| Replacement container | Same two guest volumes. Position (123, 456) and one history entry survived. Repeating the stale move returned 409 |
| Storage and exit | SQLite 3.54.1 schema v2, integrity and foreign keys passed. Runtime and license matched. One image, no containers or volumes left. Guest exited successfully |

The first attempt to prepare the guest failed before Docker started because BusyBox needed an absolute path. Both subsequent boots passed. Missing guest OS branding metadata caused harmless Docker warnings. An independent reviewer checked the launch parameters, both serial outputs and the host metadata comparison.

Before and after the second boot, the host inventory matched for all 12 container IDs, image IDs, state, start times, restart counts and mount bindings, plus the volume names and image list. The existing demo stayed healthy with zero restarts. No campaign volume was opened by the test. Persistence here covers container replacement on guest storage, not recovery after loss of the guest or the host disk.

## Repeat on a clean Docker engine

Keep the offline directory private, outside Git. It contains the image and source history only. Copy it and this M0 checkout to the test host. Use Bash with Python 3.11+, Docker and Git. Verify against the tracked checksums before loading. The probe allocates and cleans up its own anonymous volumes. It never uses a demo name, port or deployment volume. Compare its stdout with runtime.json.

```sh
set -euo pipefail
D="${M0_OFFLINE:-$HOME/.codex/worktrees/m0/offline}"
SUMS="$PWD/docs/m0/archive.sha256"
(cd "$D" && sha256sum -c "$SUMS")
git bundle verify "$D/ux06.bundle"
python3 scripts/m0-verify.py "$D/ux06-amd64.tar.gz"
# Run only inside a disposable guest with its own empty local Docker store.
test "$(docker info --format '{{.Images}}/{{.Containers}}')" = 0/0
volumes=$(docker volume ls -q)
test -z "$volumes"
docker image load --input "$D/ux06-amd64.tar.gz"
python3 scripts/m0-fallback.py | diff -u docs/m0/runtime.json -
```

To repeat the reference suite, run the [CI sequence](../../.github/workflows/docker-image.yml) in a disposable checkout of 253e3e4 with Node 24, age and age-keygen on PATH, telemetry disabled, no deployment secrets, CHROMIUM_PATH pointing to Chromium, and a populated local npm cache for offline use. Use npm ci --offline --ignore-scripts --no-audit --no-fund. Verify the actual Node version inside npm. Stage public, static and the Linux SQLite binding as in CI. A skipped backup case invalidates this run.

## Scope of parity

35 Next pages map to the 34 grouped cases across workflows, integration settings, jobs and formats. 94 route files declare 160 methods. The scripts check registration coverage, not full behavioral parity. Role abbreviations are local to each registry. New user tests must include the case where a player creates a separate campaign and becomes its owner without gaining rights over the original one. Disabled features remain off. Require independent review before changing any access boundary.
