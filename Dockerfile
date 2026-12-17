FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS base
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
    cp "node_modules/better-sqlite3/prebuilds/linux-$(node -p process.arch).node" "$dest/better-sqlite3/prebuilds/"; \
    find node_modules -type f \( -iname 'license*' -o -iname 'notice*' -o -iname 'copying*' \) \
      -exec cp --parents '{}' .next/standalone/ \;

# Verified upstream release, including its redistribution notice.
FROM base AS age-amd64
ADD --checksum=sha256:63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-amd64.tar.gz /age.tar.gz
FROM base AS age-arm64
ADD --checksum=sha256:2d6f8a8c3eb30f365103993601a71fce71e57eeccf6a4c43c42192f899eab436 https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-arm64.tar.gz /age.tar.gz
FROM age-${TARGETARCH} AS age-tools
RUN tar -xzf /age.tar.gz age/age age/age-keygen age/LICENSE

FROM base AS runner
COPY --from=age-tools /app/age/age /app/age/age-keygen /usr/local/bin/
COPY --from=age-tools /app/age/LICENSE /usr/local/share/doc/age/LICENSE
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    CAMPAIGNREPO_DB=/app/data/campaignrepo.sqlite \
    CAMPAIGNREPO_ROOT=/app/campaigns
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
COPY LICENSE ./
COPY scripts/operator.mjs scripts/backup.mjs ./scripts/
# Docker initializes new named volumes with the ownership of these directories.
# Do not silently replace missing persistent mounts with anonymous volumes.
RUN install -d -o node -g node -m 0700 /app/data /app/campaigns /app/.next/cache
RUN <<'INSTALL'
cat > /usr/local/bin/start-campaignrepo <<'SH'
#!/bin/sh
set -eu
umask 077
for dir in /app/data /app/campaigns; do
  if ! grep -q " $dir " /proc/self/mountinfo || [ ! -w "$dir" ]; then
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
