FROM --platform=$BUILDPLATFORM node:24-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
RUN mkdir /empty

FROM scratch AS age-arm64
ADD --checksum=sha256:2d6f8a8c3eb30f365103993601a71fce71e57eeccf6a4c43c42192f899eab436 \
  https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-arm64.tar.gz /age.tar.gz

FROM scratch AS age-amd64
ADD --checksum=sha256:63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd \
  https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-amd64.tar.gz /age.tar.gz

FROM age-$TARGETARCH AS age-archive

FROM build AS age
COPY --from=age-archive /age.tar.gz /
RUN tar -xzf /age.tar.gz -C / age/age

FROM gcr.io/distroless/nodejs24-debian13:nonroot@sha256:5fdb66b60fd1637afb585b529db7d4a3c58df77d6deecae93e6fb918844497fe
ARG COMMIT=unknown
LABEL org.opencontainers.image.source=https://github.com/TGL-Studios/accounts \
  org.opencontainers.image.licenses=AGPL-3.0-only \
  org.opencontainers.image.revision=$COMMIT
WORKDIR /app
ENV NODE_ENV=production PORT=8080 DATA=/data BACKUPS=/backups SECRETS=/run/secrets
COPY --from=age /age/age /usr/local/bin/age
# New volumes take the owner of these folders.
COPY --from=build --chown=65532:65532 /empty /data
COPY --from=build --chown=65532:65532 /empty /backups
COPY LICENSE package.json ./
COPY migrations migrations
COPY --from=build /app/public public
COPY --from=build /app/dist dist
CMD ["dist/server.js"]
