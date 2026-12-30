# Built from a private allowlisted CI context, including only a sanitized synthetic seed.
FROM scratch AS preview
WORKDIR /app
COPY LICENSE preview campaignrepo-reader packs.json ./
COPY dist/ ./dist/
COPY notices/ /usr/share/doc/campaignrepo/
COPY seed/ ./seed/
USER 65532:65532
ENTRYPOINT ["/app/preview"]
