#!/usr/bin/env bash
# Exercise the actual scratch image without a host port or shared filesystem.
set -euo pipefail
image=$1
limits=(--read-only --cap-drop=ALL --security-opt=no-new-privileges --pids-limit=64 --memory=256m)
server=$(docker run -d "${limits[@]}" --network none --tmpfs /tmp:rw,noexec,nosuid,nodev,mode=1777,size=64m "$image")
trap 'docker rm -f "$server" >/dev/null' EXIT
ready() {
  for ((i=0; i<150; i++)); do
    if docker exec "$server" /app/preview credentials 2>/dev/null | grep -q '^player '; then return; fi
    sleep .2
  done
  docker logs "$server" >&2
  exit 1
}
ready
client=node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f
probe() {
  docker exec "$server" /app/preview credentials | docker run -i --rm "${limits[@]}" --user node \
    --network "container:$server" "$client" node --input-type=module -e "$(cat scripts/preview-check.mjs)" "$1"
}
probe write
docker restart -t 1 "$server" >/dev/null
ready
probe reset
