#!/usr/bin/env bash
# Run at repository root after the builds in .github/workflows/kit-static.yml.
set -euo pipefail
tmp=$(mktemp -d)
server=
cleanup() {
  if [[ -n $server ]]; then docker stop -t 2 "$server" >/dev/null || true; fi
  rm -rf -- "$tmp"
}
trap cleanup EXIT

# Keep the production .dockerignore and build context independent of this probe.
context=$tmp/context
host=$(rustc -vV | sed -n 's/^host: //p')
binary=${CARGO_TARGET_DIR:-m3/server/target}/$host/release/campaignrepo-reader
headers=$(readelf -l "$binary")
if [[ $headers == *INTERP* ]]; then echo "Expected a static reader" >&2; exit 1; fi
mkdir "$context"
install -m755 "$binary" "$context/campaignrepo-reader"
install -m644 LICENSE "$context/"
# Include dependency notices outside the served dist tree.
notices=$context/notices
mkdir -p "$notices"
find node_modules m3/web/node_modules -type f \
  \( -iname 'license*' -o -iname 'notice*' -o -iname 'copying*' \) \
  -exec cp --parents -t "$notices" {} +
cargo metadata --locked --features m5 --manifest-path m3/server/Cargo.toml --format-version 1 --filter-platform "$host" \
  | jq -r '.packages[] | select(.source != null) | .manifest_path' > "$tmp/crates"
test -s "$tmp/crates"
while read -r manifest; do
  crate=${manifest%/*}
  mkdir -p "$notices/crates/${crate##*/}"
  (cd "$crate" && find . -type f \( -iname 'license*' -o -iname 'notice*' -o -iname 'copying*' \) \
    -exec cp --parents -t "$notices/crates/${crate##*/}" {} +)
done < "$tmp/crates"
dist=m3/web/dist
for file in index.html _app/boot.js; do test -s "$dist/$file"; done
if [[ -L $dist || -L $dist/_app || -L $dist/index.html ]] ||
   [[ -n $(find "$dist/_app" ! -type f ! -type d -print -quit) ]]; then
  echo "Unexpected link or special file in static output" >&2
  exit 1
fi
styles=("$dist"/_app/immutable/assets/*.css)
test -s "${styles[0]}"
mkdir "$context/dist"
cp -r "$dist"/{index.html,_app} "$context/dist/"
chmod -R a+rX "$context/dist"
docker build --network=none \
  --label "org.opencontainers.image.source=${GITHUB_SERVER_URL:-https://github.com}/${GITHUB_REPOSITORY:-nargothrondir/CampaignRepo}" \
  --label "org.opencontainers.image.revision=${GITHUB_SHA:-$(git rev-parse HEAD)}" -f m3/Dockerfile --iidfile "$tmp/image" "$context"
image=$(cat "$tmp/image")
docker image inspect --format 'Reader {{.Id}} {{.Size}} bytes user {{.Config.User}}' "$image"
[[ $(docker image inspect --format '{{.Config.User}}' "$image") == 65532:65532 ]]

# Only a new disposable SQLite fixture, never the operator's configured paths.
python3 - "$tmp/fixture.sqlite" <<'PY'
import sqlite3, sys
with sqlite3.connect(sys.argv[1]) as db:
    db.executescript("""
        PRAGMA user_version=2;
        CREATE TABLE users(id, mustChangePassword, disabled);
        CREATE TABLE sessions(token, userId, expiresAt);
        INSERT INTO users VALUES(1, 0, 0);
        INSERT INTO sessions VALUES('kit-test', 1, datetime('now','+1 hour'));
    """)
PY
chmod 444 "$tmp/fixture.sqlite"
limits=(--rm --read-only --cap-drop=ALL --security-opt=no-new-privileges --pids-limit=64 --memory=128m)
server=$(docker run -d "${limits[@]}" --network=none -e M3_SYNTHETIC=1 \
  --mount "type=bind,src=$tmp/fixture.sqlite,dst=/fixture.sqlite,readonly" \
  -e CAMPAIGNREPO_DB=/fixture.sqlite "$image")
for ((i=0; i<50; i++)); do
  address=$(docker logs "$server")
  [[ -n $address ]] && break
  sleep .1
done
[[ $address =~ ^127\.0\.0\.1:([0-9]+)$ ]]
port=${BASH_REMATCH[1]}

# A separate client shares only the isolated network namespace. No host port.
client=debian@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c
docker run -i "${limits[@]}" --user 65532:65532 --network="container:$server" \
  "$client" timeout 15 bash -s -- "$port" "${styles[0]#"$dist"}" <<'PROBE'
set -euo pipefail
port=$1
request() {
  local path=$1 status=$2 cookie=${3:-} line
  exec 3<>"/dev/tcp/127.0.0.1/$port"
  printf 'GET %s HTTP/1.1\r\nHost: 127.0.0.1:%s\r\nCookie: campaignrepo_session=%s\r\nConnection: close\r\n\r\n' \
    "$path" "$port" "$cookie" >&3
  read -r line <&3
  echo "$path $line"
  [[ $line == "HTTP/1.1 $status "* ]]
  local headers=
  while IFS= read -r line <&3 && [[ $line != $'\r' ]]; do
    headers+=${line,,}$'\n'
  done
  [[ $headers == *"cache-control: private, no-store"* ]]
  if [[ $status == 200 ]]; then
    [[ $headers == *"content-security-policy: default-src 'self'"* ]]
    [[ $headers != *unsafe-inline* && $headers != *unsafe-eval* ]]
    [[ $headers == *"content-type: $4"* ]]
    [[ $(wc -c <&3) -gt 0 ]]
  fi
  exec 3>&-
}
request /dashboard 307
request /api/campaigns 401
request /dashboard 200 kit-test text/html
request /_app/boot.js 200 '' application/javascript
request "$2" 200 '' text/css
request /_app/missing.js 404
PROBE

if [[ -n ${GITHUB_OUTPUT:-} ]]; then
  printf 'image=%s\n' "$image" >> "$GITHUB_OUTPUT"
fi


# The reader image is already immutable. Reuse only its checked static assets and notices.
if [[ ${1:-} == --preview ]]; then
  (
    cd m3/server
    RUSTFLAGS='-C target-feature=+crt-static' cargo build --release --locked --features m5 --target "$host" --bin campaignrepo-reader --bin preview
  )
  for bin in campaignrepo-reader preview; do
    src="${binary%/*}/$bin"
    headers=$(readelf -l "$src")
    [[ $headers != *INTERP* ]]
    install -m755 "$src" "$context/$bin"
  done
  node scripts/m52-preview.mjs --export-seed "$context"
  chmod -R a+rX "$context/seed" "$context/packs.json"
  docker build --network=none -f m3/Preview.Dockerfile \
    --label "org.opencontainers.image.source=$GITHUB_SERVER_URL/$GITHUB_REPOSITORY" \
    --label "org.opencontainers.image.revision=$GITHUB_SHA" \
    -t "campaignrepo-preview:$GITHUB_SHA" "$context"
  scripts/preview-check.sh "campaignrepo-preview:$GITHUB_SHA"
fi
