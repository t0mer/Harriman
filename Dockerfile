FROM --platform=$BUILDPLATFORM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
COPY web ./web
# _headers is for Workers Static Assets only; do not serve it from Node.
RUN npm run build:node && npm run build:web && rm dist/web/_headers

# Distroless Node runtime: non-root, no shell. Pinned by digest.
FROM gcr.io/distroless/nodejs24-debian13:nonroot@sha256:5fdb66b60fd1637afb585b529db7d4a3c58df77d6deecae93e6fb918844497fe
WORKDIR /app
COPY --from=build /app/dist/node/main.mjs ./main.mjs
COPY --from=build /app/dist/web ./public
COPY scripts/healthcheck.mjs ./healthcheck.mjs
USER nonroot
ARG VERSION=dev
ENV NODE_ENV=production HARRIMAN_VERSION=${VERSION}
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD ["/nodejs/bin/node", "/app/healthcheck.mjs"]
CMD ["main.mjs"]
