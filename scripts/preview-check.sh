#!/usr/bin/env bash
# Exercise the actual scratch image without a host port or shared filesystem.
set -euo pipefail
image=$1
limits=(--read-only --cap-drop=ALL --security-opt=no-new-privileges --pids-limit=64 --memory=256m)
sandbox=("${limits[@]}" --network none --tmpfs /tmp:rw,noexec,nosuid,nodev,mode=1777,size=64m)
server=$(docker run -d "${sandbox[@]}" "$image")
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
# Exercise the same byte relay used by the phone, without a host listener.
relay() {
python3 - "$server" "$1" "$2" <<'PROBE'
from http.client import HTTPResponse
import json, socket, subprocess, sys
server, host, other = sys.argv[1:]
origin = "http://" + host
client, peer = socket.socketpair()
client.settimeout(7)
with client, peer, subprocess.Popen(["docker","exec","-i",server,"/app/preview","connect"],
                                   stdin=peer, stdout=peer) as proc:
    peer.close()
    def check(path, status, authority=host, headers=(), body=None):
        method = "GET" if body is None else "POST"
        fields = [f"{method} {path} HTTP/1.1", f"Host: {authority}", *headers]
        if body is not None:
            fields += ["Content-Type: application/json", f"Content-Length: {len(body)}"]
        client.sendall(("\r\n".join(fields)+"\r\n\r\n").encode() + (body or b""))
        response = HTTPResponse(client)
        response.begin()
        data = response.read()
        assert response.status == status, (method, path, response.status)
        if status == 403:
            assert not response.getheader("Set-Cookie")
        return response, data
    try:
        check("/api/campaigns",401)
        assert b'content="m5"' in check("/login",200)[1]
        for wrong in (other, "foreign.invalid", host+",foreign.invalid"):
            check("/login",403,wrong)
        for forged in ("Host: "+host, "Forwarded: host="+host, "X-Forwarded-Host: "+host,
                       "X-Forwarded-Proto: http", "X-Real-IP: 100.64.0.2"):
            check("/login",403,headers=[forged])
        check("http://foreign.invalid/login",403)
        login = "/api/auth/login"
        valid = "Origin: "+origin
        for headers in ([], ["Origin: null"], ["Origin: http://"+other], [valid+"/"],
                        [valid,valid], [valid,"Origin: http://foreign.invalid"], [valid+", http://foreign.invalid"]):
            check(login,403,headers=headers,body=b"")
        check(login,403,other,[valid],b"")
        users = dict(row.split() for row in subprocess.check_output(
            ["docker","exec",server,"/app/preview","credentials"], text=True).splitlines())
        body = json.dumps({"login":"player","password":users["player"]}).encode()
        response, _ = check(login,200,headers=[valid],body=body)
        cookie = response.getheader("Set-Cookie").split(";",1)[0]
        check("/api/campaigns",200,headers=["Cookie: "+cookie])
    finally:
        client.shutdown(socket.SHUT_RDWR)
        proc.wait(timeout=5)
PROBE
}
relay 127.0.0.4:3703 100.64.0.1:13703
probe write
docker restart -t 1 "$server" >/dev/null
ready
probe reset

docker rm -f "$server" >/dev/null
if failure=$(timeout 15 docker run --rm "${sandbox[@]}" -e M5_PREVIEW_ORIGIN=http://0.0.0.0:13703 "$image" 2>&1); then
  exit 1
else
  test "$?" = 1
  [[ $failure == *"Invalid M5_PREVIEW_ORIGIN"* ]]
fi
server=$(docker run -d "${sandbox[@]}" -e M5_PREVIEW_ORIGIN=http://100.64.0.1:13703 "$image")
ready
relay 100.64.0.1:13703 127.0.0.4:3703
