FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS base
# CVE-2026-124747 affects the BusyBox family in the pinned Alpine base.
# Keep the minimum in the image build so an outdated mirror fails closed.
RUN apk add --no-cache --upgrade 'busybox>=1.38.0-r12' 'busybox-binsh>=1.38.0-r12' 'ssl_client>=1.38.0-r12'
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS builder
COPY package.json package-lock.json ./
# Native SQLite and sharp binaries ship in the locked packages.
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts --no-fund --no-audit
COPY . .
RUN --mount=type=cache,target=/app/.next/cache CAMPAIGNREPO_DB=:memory: npm run build
# Next traces imports from the web app only. Include the CLI dependencies
# and the architecture-specific native binding loaded by a dynamic path.
RUN set -eu; \
    dest=.next/standalone/node_modules; \
    cp -R node_modules/bcryptjs "$dest/"; \
    mkdir -p "$dest/better-sqlite3/prebuilds"; \
    cp -R node_modules/better-sqlite3/lib node_modules/better-sqlite3/package.json "$dest/better-sqlite3/"; \
    binding="linuxmusl-$(node -p process.arch).node"; \
    find "$dest/better-sqlite3/prebuilds" -type f ! -name "$binding" -delete; \
    cp "node_modules/better-sqlite3/prebuilds/$binding" "$dest/better-sqlite3/prebuilds/"; \
    find node_modules -type f \( -iname 'license*' -o -iname 'notice*' -o -iname 'copying*' \) \
      | tar -cf - -T - | tar -xf - -C .next/standalone

# Use the pinned toolchain for age's standard library. Go verifies module
# versions against the public checksum database. Only CLI binaries ship.
FROM golang:1.27.5-alpine@sha256:5f45016684b61f62471a0fb44e9f5db16a4583df2cd2897c8e601123415c124d AS age-tools
ENV CGO_ENABLED=0 GOTOOLCHAIN=local
RUN go install -trimpath -ldflags="-s -w" filippo.io/age/cmd/age@v1.4.0 filippo.io/age/cmd/age-keygen@v1.4.0
RUN mkdir /licenses && cd /go/pkg/mod && find . -name LICENSE | tar -cf - -T - | tar -xf - -C /licenses
RUN cp /usr/local/go/LICENSE /licenses/Go-LICENSE

FROM base AS runner
# Package managers are only used by the builder.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY --from=age-tools /go/bin/age /go/bin/age-keygen /usr/local/bin/
COPY --from=age-tools /licenses /usr/local/share/doc/age/
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    CAMPAIGNREPO_DB=/app/data/campaignrepo.sqlite \
    CAMPAIGNREPO_ROOT=/app/campaigns
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
COPY LICENSE ./
COPY scripts/operator.mjs scripts/backup.mjs scripts/maintenance.mjs ./scripts/
# Docker initializes new named volumes with the ownership of these directories.
# Do not silently replace missing persistent mounts with anonymous volumes.
RUN install -d -o node -g node -m 0700 /app/data /app/campaigns /app/.next/cache
RUN <<'INSTALL'
cat > /usr/local/bin/start-campaignrepo <<'SH'
#!/bin/sh
set -eu
umask 077
for dir in /app/data /app/campaigns; do
  if [ "${CAMPAIGNREPO_READ_ONLY:-0}" = 1 ]; then
    awk -v dir="$dir" '$5 == dir && $6 ~ /^ro(,|$)/ {found=1} END {exit !found}' /proc/self/mountinfo ||
      { echo "Read-only mount required at $dir" >&2; exit 1; }
  elif ! grep -q " $dir " /proc/self/mountinfo || [ ! -w "$dir" ]; then
    echo "A writable persistent mount is required at $dir" >&2
    exit 1
  fi
done
exec node server.js
SH
chmod 0755 /usr/local/bin/start-campaignrepo
INSTALL
USER node
RUN node -e 'require("bcryptjs"); const db = require("better-sqlite3")(":memory:"); db.exec("CREATE VIRTUAL TABLE probe USING fts5(text)"); const v = db.prepare("SELECT sqlite_version() v").get().v; if (v.localeCompare("3.51.3", "en", {numeric: true}) < 0) throw Error(v)'
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health/ready', {redirect:'error'}).then(r => process.exit(r.status === 200 ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["start-campaignrepo"]
