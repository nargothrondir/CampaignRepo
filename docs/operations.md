# Private group operations

This candidate targets a **new** single-process Linux amd64 or arm64 installation on local storage. Check the [acceptance register](acceptance/private-group.md) before entrusting real data. Production deployment and remote publishing require separate approval.

## Start an isolated instance

Use a trusted run of Verify application and container. Download the matching legacy-linux-amd64 or legacy-linux-arm64 artifact and verify its provenance and artifact digest on GitHub before loading it. The enclosed checksum detects corruption only. For PRs the image tag uses the Actions merge SHA. Keep the verified archive separately for rollback before the seven-day retention expires. The reader artifact is only a synthetic migration probe. PRs never publish. For registry images see [GHCR publication](#ghcr-publication).

Use Docker Compose with support for `include` or pass `-f docker-compose.image.yml` directly. Choose a unique project name. Compose requires the image to be loaded locally, including during recovery. It binds only to 127.0.0.1 on port 3000. The image requires independent, writable mounts at /app/data and /app/campaigns. Use a local filesystem with reliable locking and fsync. Never scale the service to multiple writers. Do not run volume deletion or volume pruning commands against an instance.

```sh
# From a reviewed Actions artifact. On arm64 replace amd64 with arm64 below.
sha256sum -c legacy-linux-amd64.tar.sha256
docker load -i legacy-linux-amd64.tar
# Set VERIFIED_RUN_SHA to just the SHA after the colon in the loaded tag. Return to the project root.
export CAMPAIGNREPO_IMAGE="campaignrepo-legacy:${VERIFIED_RUN_SHA:?Set the Actions image tag SHA}"
export COMPOSE_PROJECT_NAME=campaignrepo-lab
docker compose up --no-build --pull never --detach --wait
docker compose exec campaignrepo node scripts/operator.mjs bootstrap operator@example.test
```

Enter a unique password in the hidden prompt, 12 or more characters and at most 72 UTF-8 bytes. For automation use protected standard input with exec -T. An existing active operator prevents a second bootstrap. Login at [the local dashboard](http://127.0.0.1:3000/dashboard). **Global Admin** provisions accounts. Transfer temporary passwords privately. Users must change them before accessing campaigns. The instance operator is trusted with accounts, password resets and storage. Campaign authority comes from explicit membership. See [player and GM workflow](../GETTING_STARTED.md).

For a private network, terminate HTTPS at a trusted proxy. Set APP_URL to the exact external origin and recreate the service. Keep port 3000 inaccessible to other hosts. Preserve Origin, set Host correctly and limit request size and rate at the proxy. HTTPS enables Secure cookies. Only pass TRUST_PROXY=1 if the sole trusted proxy overwrites X-Real-IP. Otherwise the process uses one shared address bucket. Browser mutations require same-origin requests. Send Content-Length, including for empty POSTs. The body limits are 2 MiB and 12 MiB for media, with 8 MiB decoded uploads. Unknown lengths and chunked uploads are unsupported.

GET /api/health/live checks the HTTP process. GET /api/health/ready checks schema, access to both stores, local wiki folders and unfinished writes. A transient 503 may accompany a write. Persistent failure requires offline inspection of the volumes, disk space, permissions and pending journal. Preserve originals. Never discard a pending row to force startup. Health does not certify the content of a backup. Request denials log an event, status and generated ID. Restrict access to platform logs and avoid logging query strings or payloads.

## Backup, verify and restore

Stop **all** writers first. Use a trusted host with age-keygen to create and protect an identity offline. Record the public recipient separately. Use a dedicated empty backup directory outside the project, accessible to container UID 1000. The following commands assume BACKUPS is an absolute path, RECIPIENT is the public age1… value and IDENTITY names a protected identity file readable by the recovery container. Use an isolated recovery host when handling private keys. Never store the identity alongside the archive or in the image.

```sh
docker compose stop
docker compose run --rm --no-deps -T -v "$BACKUPS:/backup" campaignrepo \
  node scripts/backup.mjs backup "$RECIPIENT" /backup/snapshot.age
docker compose run --rm --no-deps -T -v "$BACKUPS:/backup:ro" -v "$IDENTITY:/identity:ro" campaignrepo \
  node scripts/backup.mjs verify-backup /identity /backup/snapshot.age
```

The CLI snapshots SQLite through its backup API, inventories the entire campaign root including disconnected directories and encrypts both stores. It rejects links and special files. A failed run may leave a partial archive. Use a new filename and verify before retention. Keep an independent off-host copy. Secure temporary storage is required. Verification and restore use space for the decrypted stream and extracted files under /tmp, a tmpfs by default. For large instances mount private scratch storage with sufficient capacity and restrict swap and access. Remote GitHub contents require an independent repository backup.

Restore into **new empty** volumes on an isolated recovery host or with a fresh Compose project. Leave the source stopped. **Disable the proxy and any other ingress before starting recovery.** The recovery service binds the same loopback port as the source. Old passwords and memberships can still grant access. Keep integrations off and restrict local access throughout the review.

Record the image ID with each backup. The example assumes the original build is loaded on the recovery host, CAMPAIGNREPO_IMAGE references that build and EXPECTED_IMAGE_ID holds its recorded full local SHA-256 ID. Use a unique project name for each attempt. Do not rebuild during recovery.

```sh
set -eu
export CAMPAIGNREPO_IMAGE
test "$(docker image inspect --format '{{.Id}}' "$CAMPAIGNREPO_IMAGE")" = "$EXPECTED_IMAGE_ID"
recovery_compose() {
  docker compose -p campaignrepo-recovery -f docker-compose.image.yml "$@"
}
recovery_compose run --pull never --rm --no-deps -T \
  -v "$BACKUPS:/backup:ro" -v "$IDENTITY:/identity:ro" campaignrepo \
  node scripts/backup.mjs restore /identity /backup/snapshot.age
# Check restored records, files, access decisions and external heads offline first.
# Start only on an isolated copy with outbound access blocked. Startup can replay writes.
recovery_compose up --pull never --detach --wait
```

The decoder checks paths, file lengths, SHA-256, SQLite integrity, foreign keys, schema version and local campaign roots before copying. It updates local paths and invalidates sessions, API tokens and unused invites. Review restored accounts, old passwords, group membership and provider credentials before admitting users. Reconcile unresolved changes and reindex. Check owner access, player restrictions, representative Markdown, attachments and search. An interrupted copy must be inspected and repeated on fresh empty volumes. Keep the old volumes and exact previous build for rollback. Switching back after new writes needs reconciliation.

## Changes and upgrades

Back up and rehearse restore before each upgrade. Run the candidate against copies. The backup CLI accepts schema v1 and v2 with managed UUID paths. The M1 CLI also rejects duplicate roots and preserves existing invitation revocation dates. See the [recovery drill](m1/README.md) before using an older CLI. Before upgrading an older installation, stop all writers and make a protected cold copy of the entire database directory including any WAL files, every external campaign directory and the matching software. Verify the copies in isolation. Legacy arbitrary local paths require manual offline relocation to distinct UUID directories and matching database rows. Startup refuses unmanaged paths. Schema v1 disables a remaining known default account and revokes unscoped tokens. Preserve access to a trusted operator. Roll back using the matching pre-upgrade stores and software. Never run an older binary on an upgraded database.

Only edit files externally while the service is stopped and after resolving pending changes. Restart and run Refresh repo or Repair indexes. Owner ZIP and JSON exports contain readable README and wiki content including GM material, with a 64 MiB input limit and 10,000 wiki files. They exclude the AI config, application database and root search manifest. Protect them like private notes. Use encrypted backup for recovery.

## Optional capabilities

The supplied Compose file forwards only APP_URL and SECURE_COOKIES. Use a Compose override to set TRUST_PROXY, either optional write limit or the integration flags in the container environment. Public sites, sharing, AI endpoints, OAuth, public registration and legacy import paths remain closed. Some legacy UI affordances may still be present. New accounts never need a GitHub or Foundry account.

- CAMPAIGNREPO_IMPORTS=1 enables only the [reviewed local Foundry JSON endpoint](integrations/foundry.md).
- CAMPAIGNREPO_MCP=1 enables campaign-bound tokens and /api/mcp. Send Authorization Bearer. Tokens expire after 30 days. The dashboard issues read tokens. Managers can explicitly request write scope for private drafts. Revoke tokens on suspected disclosure.
- CAMPAIGNREPO_GITHUB=1 is an experimental test setting. Use only a private independent test repository and a dedicated owner credential. Database and backup operators can access stored credentials. Review the full inventory and remove sensitive material before confirming. A migration can create remote objects even if cutover fails. Validate the destination, published media and queues before resuming writes. See [rollback](migration.md).

For bare Node operation set CAMPAIGNREPO_DB and CAMPAIGNREPO_ROOT to absolute local paths with existing parent and root directories. Reserve :memory: for isolated tests and builds. CAMPAIGNREPO_MAX_WRITE_BYTES limits a local batch and CAMPAIGNREPO_MIN_FREE_BYTES reserves free space. Both default to zero, which leaves the corresponding optional limit off. Monitor free space for the SQLite WAL, journal, temp copies and backups.

## GHCR publication

For an approved candidate, the repository owner pushes to `migration/kit-static` with the final commit subject starting with `[publish-images]`. The [publisher](../.github/workflows/publish.yml) runs both verification workflows on that exact commit using native amd64 and arm64 runners. PR merge builds are separate. Only the final job can write packages. It verifies all four archives, publishes per-run platform tags and checks both manifest lists against the pushed digests. There is no rebuild, automatic deployment or floating latest tag.

Use only a successful run's summary. A failed run may leave partial packages. Ignore staging tags starting with `build-`. Both `ghcr.io/nargothrondir/campaignrepo-legacy` and `ghcr.io/nargothrondir/campaignrepo-reader` use `sha-<full-commit>`. A rerun can replace that tag. Record the top-level digest for reproducible pulls and rollback. The reader remains a synthetic test image. Authenticate with read access if the package is private.

```sh
# Alternative to docker load. Supply the legacy index digest including sha256.
export CAMPAIGNREPO_IMAGE="ghcr.io/nargothrondir/campaignrepo-legacy@${INDEX_DIGEST:?Set the reviewed legacy digest}"
docker pull "$CAMPAIGNREPO_IMAGE"
```

Continue with the isolated Compose instructions above, keeping this image reference. Preserve the previous verified image and matching backup before changing versions. Publication never starts or updates a running instance.

## Disposable M5.2 Preview

Only an approved owner push starting with `[publish-preview] ` to `migration/kit-static` publishes `ghcr.io/nargothrondir/campaignrepo-preview:sha-<commit>`. The publisher selects only Preview for this trigger. The regular image trigger excludes it. Use the successful run's index digest. The scratch image contains the M5 Rust writer, static client, notices and a synthetic seed without usable hashes or sessions. Never use real data. The default reader stays read-only.

On Linux with Docker and socat, choose an unused container name and keep the terminal local. The relay preserves the exact Host and Origin. Use separate browser profiles for the two accounts. The credentials command is for a private terminal only.

```sh
image="ghcr.io/nargothrondir/campaignrepo-preview@${INDEX_DIGEST:?Use the verified Preview index digest}"
docker pull "$image"
id=$(docker run -d --pull never --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges --pids-limit 128 --memory 256m \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,mode=1777,size=64m "$image")
# Once ready, read the newly generated demo credentials privately.
docker exec "$id" /app/preview credentials
socat TCP4-LISTEN:3703,bind=127.0.0.4,fork,reuseaddr,range=127.0.0.0/8 "EXEC:docker exec -i $id /app/preview connect"
```

Open http://127.0.0.4:3703/login. Stop the relay with Ctrl+C. A container stop or restart discards every edit on tmpfs. Restarting generates new credentials. Do not mount existing volumes or expose the relay. This reset tests isolation, not crash recovery. Separate [rollback exercises](m5/knowledge.md) cover the latest durable test copy.

### Optional Android access over NetBird

For a **separate disposable Preview only**, use a verified local Preview image from the matching Kit run or an approved digest. Keep the existing Preview and its port untouched. Choose an unused TCP port already restricted to the test phone by the overlay policy and host firewall. Verify both peer IPs in NetBird and confirm traffic can arrive only through that interface. Stop if these conditions are unavailable. Shared address space alone does not authenticate a peer.

Set `M5_PREVIEW_ORIGIN` to one canonical `http://IPv4:port` using the server's [shared IPv4 address](https://www.rfc-editor.org/rfc/rfc6598.html) in `100.64.0.0/10` and port 1024–65535. Omit the trailing slash. The setting replaces the accepted browser origin. The listener stays on container loopback. Invalid values abort startup. Without it, the existing loopback instructions apply. Never rewrite Host or Origin or inject forwarding headers.

Example on the server, with illustrative peer addresses. Use a dedicated browser profile and a trusted server with no unrelated web services on that address. Cookies can cross ports. HTTP here relies on the private tunnel and must never carry production credentials or data.

```sh
server_ip=100.64.0.1
phone_ip=100.64.0.2
port=13704
origin="http://$server_ip:$port"
id=$(docker run -d --pull never --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges --pids-limit 128 --memory 256m \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,mode=1777,size=64m \
  -e M5_PREVIEW_ORIGIN="$origin" "${PREVIEW_IMAGE:?Set the verified local Preview image ID}")
# Once ready, read credentials only in a private terminal.
docker exec "$id" /app/preview credentials
socat "TCP4-LISTEN:$port,bind=$server_ip,fork,reuseaddr,range=$phone_ip/32" "EXEC:docker exec -i $id /app/preview connect"
```

Open `http://100.64.0.1:13704/login` with the chosen server address and port directly in the phone browser. No phone relay is needed. Stop the server relay with Ctrl+C and stop only the disposable test container. Clear its browser site data. Recreate without the variable to return to loopback.
