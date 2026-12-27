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
# Two requests over a persistent relay catch line-buffered response tails.
python3 - "$server" <<'PROBE'
from http.client import HTTPResponse
import socket, subprocess, sys
client, peer = socket.socketpair()
client.settimeout(7)
with client, peer, subprocess.Popen(["docker","exec","-i",sys.argv[1],"/app/preview","connect"],
                                   stdin=peer, stdout=peer) as proc:
    peer.close()
    try:
        for host, code in [("foreign.invalid",403),("127.0.0.4:3703",401)]:
            client.sendall(f"GET /api/campaigns HTTP/1.1\r\nHost: {host}\r\n\r\n".encode())
            response = HTTPResponse(client)
            response.begin()
            assert response.status == code and response.read()
    finally:
        client.shutdown(socket.SHUT_RDWR)
        proc.wait(timeout=5)
PROBE
probe write
docker restart -t 1 "$server" >/dev/null
ready
probe reset
