#!/bin/sh
# Run from a clean repository root with the exact local image ID.
set -eu
image=${1:?Supply the full local sha256 image ID}
seconds=${2:-86400}
case "$seconds" in ''|*[!0-9]*) exit 2 ;; esac
test "$seconds" -ge 10 && test "$seconds" -le 86400 || exit 2
test "$(docker image inspect "$image" --format '{{.Id}}')" = "$image"
driver="$PWD/scripts/group-soak.mjs"
test -f "$driver"
name=cr-f15-$(cat /proc/sys/kernel/random/uuid)
digest=$(sha256sum "$driver" | cut -d' ' -f1)
printf 'Experiment %s\nImage %s\nDriver %s\n' "$name" "$image" "$digest"
docker run --detach --name "$name" --init --pull never --restart no \
  --label "campaignrepo.test=f15" --label "campaignrepo.driver=$digest" \
  --network none --read-only --user 1000:1000 --cap-drop ALL --security-opt=no-new-privileges \
  --memory=1g --cpus=1.5 --pids-limit=128 --no-healthcheck \
  --log-driver local --log-opt max-size=4m --log-opt max-file=2 \
  --tmpfs /tmp:rw,nosuid,nodev,noexec,mode=1777,size=128m \
  --tmpfs /app/.next/cache:rw,nosuid,nodev,noexec,uid=1000,gid=1000,mode=0700,size=32m \
  --mount "type=bind,src=$driver,dst=/app/scripts/group-soak.mjs,readonly" \
  --mount "type=volume,src=$name-data,dst=/app/data" \
  --mount "type=volume,src=$name-campaigns,dst=/app/campaigns" \
  "$image" node scripts/group-soak.mjs "$seconds"
