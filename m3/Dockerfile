# Linux amd64 and arm64 release artifacts only. scripts/kit-container.sh stages the context.
# Synthetic M3 reader, no default opt-in, published ports or writable data.
FROM scratch AS reader
WORKDIR /app
COPY LICENSE campaignrepo-reader ./
COPY notices/ /usr/share/doc/campaignrepo/
COPY dist/ ./dist/
ENV M3_DIST=/app/dist
USER 65532:65532
ENTRYPOINT ["/app/campaignrepo-reader"]
