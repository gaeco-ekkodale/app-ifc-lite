# Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
#
# This file is part of the gaeco platform system.
#
# Use of this file is governed by the terms of the license
# in LICENSE.md at the root of this repository.
# Unauthorized copying, modification, distribution, or use of this file,
# via any medium, is strictly prohibited except as expressly permitted
# under that license.

# Static IFClite embed viewer (AB#9957). Builds external/ifc-lite/apps/viewer-embed from the pinned
# submodule WITHOUT changing upstream code and serves it with nginx under /v1 (the path the
# @ifc-lite/embed-sdk frames). Headers, origin allowlist and CSP come from Viewer/.
# Context: repository root. Smoke test of the built image: Viewer/smoke-test.sh <image>.

# ---- build ----------------------------------------------------------------------------------
FROM node:24-bookworm AS build
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:/root/.cargo/bin:$PATH \
    CI=true \
    TURBO_TELEMETRY_DISABLED=1 \
    NODE_OPTIONS=--max-old-space-size=8192
RUN corepack enable && corepack prepare pnpm@10.8.1 --activate
WORKDIR /src
COPY external/ifc-lite/ ./

# A Windows checkout (core.autocrlf) gives the upstream shell scripts CRLF endings; normalise them
# inside the build container only - the submodule itself stays untouched.
RUN find . -path ./node_modules -prune -o -name '*.sh' -type f -exec sed -i 's/\r$//' {} +

RUN pnpm install --frozen-lockfile

# WASM runtime: the prebuilt @ifc-lite/wasm from npm when its exports match the committed
# bindings of the pinned commit (fetch-prebuilt-wasm.mjs checks that), otherwise from source
# (Rust toolchain of rust-toolchain.toml + wasm-pack).
ARG WASM_FROM_SOURCE=false
RUN set -eu; \
    if [ "$WASM_FROM_SOURCE" != "true" ] && node scripts/fetch-prebuilt-wasm.mjs; then \
      echo "Using prebuilt @ifc-lite/wasm"; \
    else \
      echo "Building WASM from source"; \
      curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --default-toolchain none --profile minimal; \
      CHANNEL=$(awk -F'"' '/^channel/ { print $2 }' rust-toolchain.toml); \
      rustup toolchain install "$CHANNEL" --target wasm32-unknown-unknown --profile minimal; \
      curl --proto '=https' --tlsv1.2 -sSfL https://rustwasm.github.io/wasm-pack/installer/init.sh | sh; \
    fi

RUN npx turbo build --filter='@ifc-lite/viewer-embed...'

# ---- runtime --------------------------------------------------------------------------------
FROM nginx:1.30-alpine
COPY --from=build /src/apps/viewer-embed/dist/ /usr/share/nginx/html/
# MPL-2.0: the source form of the upstream files is the pinned commit on GitHub; license text ships along.
COPY --from=build /src/LICENSE /usr/share/nginx/html/LICENSE-ifc-lite.txt
COPY Viewer/nginx.conf /etc/nginx/conf.d/default.conf
COPY Viewer/gaeco-embed-guard.js /usr/share/nginx/html/gaeco-embed-guard.js
COPY Viewer/gaeco-embed.css /usr/share/nginx/html/gaeco-embed.css
COPY Viewer/gaeco-embed-ext.js /usr/share/nginx/html/gaeco-embed-ext.js
COPY Viewer/40-ifclite-config.sh /docker-entrypoint.d/40-ifclite-config.sh
# The gaeco <link>/<script> tags go into the built index.html here, at image build time, instead of
# an nginx sub_filter at runtime: GET and HEAD serve the same bytes, gzip and ETag work, and the
# build fails if the upstream index.html no longer has exactly one </head>.
COPY Viewer/inject-gaeco-tags.sh /tmp/inject-gaeco-tags.sh
RUN sh /tmp/inject-gaeco-tags.sh /usr/share/nginx/html/index.html \
 && rm /tmp/inject-gaeco-tags.sh \
 && chmod +x /docker-entrypoint.d/40-ifclite-config.sh \
 && rm -rf /usr/share/nginx/html/demo
EXPOSE 80
