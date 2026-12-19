# F15 private group exercise

**Started, awaiting evidence.** The owner selected this Linux amd64 workstation with Docker and local disk as the acceptance host. The [release register](private-group.md) stays blocked until the workload completes and the results are reviewed.

## Run record · 2026-12-18

- Application `abac9ad`, Docker image `sha256:b344188e58c43b7851fd32f1428ae1a13362f49a12696678e401c20acd0d2e59`. Driver SHA-256 `4ce45e19848d1e20ea6fd5e0a79c3796cd1383a7a31ecc04aa805f865662a338`.
- **Interrupted.** First container `cr-f15-b9f3791a-61e4-4314-be82-6ad44a773d6c` started its timed workload at 04:37:18 UTC. The last sample at 07:26:21 contained 19,131 requests, 336 conflicts, 360 retried reads and zero job errors. Docker recorded exit 143 at 07:27:19 during a host restart, without an OOM kill or a passed event. Keep this partial record separate.
- **Interrupted.** Second container `cr-f15-dd2fac15-4352-4942-8a99-63a2f73f2e61` started at 09:36:11 UTC and exited 143 at 21:20:17 UTC without OOM or a pass. Last sample had 80,072 requests, 1,394 conflicts, 2,047 retried reads and no job errors.
- **In progress.** Third container `cr-f15-d2d8c4a3-188d-45e5-815e-0e52097ef55f` started a fresh interval at 21:33:27.979 UTC on December 18 with the same P0 image and driver. At 04:40:58 UTC on December 19 it reported 48,596 requests, 848 conflicts, 1,144 retried reads and no job errors. Earliest completion is 21:33:28 UTC on December 19. Do not combine intervals. The UX05 preview uses separate data and a different build. Concurrent host builds may affect timings.
- The 40-second rehearsal on tmpfs passed 160 application requests, three pairs of competing edits, two planned server restarts and three retried reads. The 503s occurred during concurrent reads and writes. The final file revision, SQLite integrity and foreign keys passed. No background job errors were recorded.
- The disk run uses two new Docker volumes. The initial recovery compared 35 files by SHA-256, four membership rows and the write journal. Startup completed the interrupted batch. Old sessions were rejected. This verifies recovery with the same application image. A rollback rehearsal with an earlier build and its matching stores is still required.

## Reproduce and observe

Run from the repository root on a Linux Docker host with cgroup v2, the candidate image already loaded and space for fresh volumes. The [launcher](../../scripts/start-group-soak.sh) uses a random experiment name, never reuses the deployment volumes, publishes no ports and disables external networking. The root filesystem and driver mount are read-only. The 1 GiB memory limit, 1.5 CPU limit and 128-process limit isolate this experiment. These are not installation requirements. The image healthcheck is off during planned server stops. The driver polls readiness on each launch.

```sh
image=sha256:b344188e58c43b7851fd32f1428ae1a13362f49a12696678e401c20acd0d2e59
sh scripts/start-group-soak.sh "$image" 86400
```

Use 40 seconds for a rehearsal. The launcher prints the container name and driver digest. Keep the machine awake and Docker running. The supervisor exits on completion or failure. Leave the two synthetic volumes and stopped container intact for review. Use the actual name printed by the launcher for subsequent runs.

```sh
name=cr-f15-d2d8c4a3-188d-45e5-815e-0e52097ef55f
docker inspect --format '{{.State.Status}} {{.State.ExitCode}} {{.State.OOMKilled}} {{.RestartCount}}' "$name"
docker logs --tail 5 "$name"
```

## What is checked

The [driver](../../scripts/group-soak.mjs) refuses host execution, nonempty stores and network interfaces other than loopback. It creates an owner, GM and player, a shared campaign and an inaccessible campaign. Passwords are random. No external credentials or campaign files are supplied.

Before the timed phase it stops the server and seeds a pending two-file journal entry with one file already present. It snapshots the stores with age, verifies the archive and restores into new directories on the same test volumes. It checks the original inventory, restored membership, journal, removal of sessions and synthetic API token, and revocation of an unused invite. After the restart it verifies replay without replacing the first file, checks old cookies, logs in again and checks access. The midpoint repeats the interrupted write and restart on the recovered stores. These are simulated interruptions with a known journal state. They do not model physical power loss.

Each round reads detail, graph and search under live roles, checks secret markers and denies unauthorized access. Rounds pause for five seconds. Every sixth round the owner and GM submit distinct edits against one revision while the player reads. Exactly one edit must succeed and one must yield a conflict. The winning revision must match a fresh read and the file on disk. Every thirtieth round the GM loses and regains privileges and a PDF is deleted, replaced and republished. The new version must be inaccessible before publication. The first round also exercises both operations.

## Interpret the evidence

- JSON samples cover approximately one minute. Request counts, conflicts, GET retries, job errors and planned restarts are cumulative. Status counts and p95 HTTP latency cover the interval, including expected denials and individual retry attempts. Startup readiness probes are excluded. Separate the setup sample before the begin event.
- A 503 during a read can indicate a concurrent version change. The driver counts every 503 and retries a GET up to three times. It never retries a mutation. Review the frequency and user impact of transient failures even if the run passes. Other unexpected responses fail the exercise.
- RSS refers to the server child. Container CPU includes the test driver and child processes. Divide the change in containerCpuUs by elapsed microseconds for average cores used. Storage bytes include both the original and recovered test trees and SQLite sidecars. Compare samples before and after the planned restart separately.
- Require the passed event with at least 86,400 elapsed seconds, exit code 0, no OOM kill, zero container restarts, two planned child restarts, zero job errors and no assertion failures. Review sample gaps, memory and storage trends before signing off. The small synthetic group exercise complements the [larger owner fixtures](foundation-performance.md). It cannot establish a concurrent user capacity.
