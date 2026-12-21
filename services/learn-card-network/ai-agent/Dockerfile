# syntax=docker/dockerfile:1.7
# The build stage only emits a self-contained Bun bundle plus the DIDKit WASM,
# both architecture-independent, so it runs on the builder's native platform.
# Building it under QEMU for linux/arm64 made apt + `bun install` take ~4 min.
# The arm64 runtime stage below still smoke-tests the bundle on the target arch.
FROM --platform=$BUILDPLATFORM oven/bun:1.4.5 AS build

ENV NODE_ENV=production \
    SKIP_DIDKIT_NAPI=1

WORKDIR /app

# Some dependencies can fall back to node-gyp during the frozen install.
# Keep the compiler toolchain in this build stage, out of the runtime image.
RUN apt-get update && \
    apt-get install -y --no-install-recommends python3 make g++ && \
    rm -rf /var/lib/apt/lists/*

COPY . .

RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile
RUN bun run --cwd services/learn-card-network/ai-agent build
RUN bun build services/learn-card-network/ai-agent/scripts/runtime-did-auth-smoke.ts \
    --target=bun \
    --conditions=development \
    --outfile=services/learn-card-network/ai-agent/dist/runtime-did-auth-smoke.js \
    --external='@learncard/didkit-plugin/dist/didkit_wasm_bg.wasm'

# Alpine 3.24's ARM64 repository is behind its security patches for BusyBox
# (CVE-2026-38753 and CVE-2026-38754). Build the official patched aports
# recipe until signed ARM64 packages are published; keep build tools out of
# the runtime. The pinned archive hash also protects its APKBUILD and patches.
# Archive: https://gitlab.alpinelinux.org/alpine/aports/-/archive/6886ccb041fe43c9cf0f1a76ad3d9a1f2a24785c/aports-6886ccb041fe43c9cf0f1a76ad3d9a1f2a24785c.tar.gz?path=main%2Fbusybox
FROM oven/bun:1.4.5-alpine AS busybox-build
COPY services/learn-card-network/ai-agent/vendor/aports-busybox-6886ccb041fe43c9cf0f1a76ad3d9a1f2a24785c.tar.gz /tmp/aports.tar.gz
RUN apk add --no-cache alpine-sdk sudo && \
    adduser -D builder && addgroup builder abuild && \
    echo '%abuild ALL=(ALL) NOPASSWD: ALL' >> /etc/sudoers && \
    mkdir -p /home/builder/busybox && \
    echo '1b0ae585a6c6d3d44613cc1d931af6c62b4990372690d258cef494b49b312e50  /tmp/aports.tar.gz' | sha256sum -c && \
    tar -xzf /tmp/aports.tar.gz -C /home/builder/busybox --strip-components=3 && \
    chown -R builder:builder /home/builder/busybox && rm /tmp/aports.tar.gz
USER builder
WORKDIR /home/builder/busybox
RUN abuild-keygen -a -n && sudo cp /home/builder/.abuild/*.pub /etc/apk/keys/ && abuild -r
RUN mkdir /home/builder/public-keys && cp /etc/apk/keys/* /home/builder/public-keys/

FROM oven/bun:1.4.5-alpine

RUN --mount=from=busybox-build,source=/home/builder/public-keys,target=/tmp/apk-keys,ro \
    --mount=from=busybox-build,source=/home/builder/packages/builder,target=/tmp/busybox-packages,ro \
    apk upgrade --no-cache && \
    arch="$(apk --print-arch)" && \
    if apk info -e 'busybox>=1.37.0-r35' 'busybox-binsh>=1.37.0-r35' 'ssl_client>=1.37.0-r35'; then \
        echo 'Alpine already provides patched BusyBox packages'; \
    else \
        if apk info -e 'busybox>1.37.0-r35' || apk info -e 'busybox-binsh>1.37.0-r35' || apk info -e 'ssl_client>1.37.0-r35'; then \
            echo 'Refusing to downgrade newer Alpine packages' >&2; exit 1; \
        fi && \
        apk --keys-dir /tmp/apk-keys add --no-network \
            "/tmp/busybox-packages/${arch}/busybox-1.37.0-r35.apk" \
            "/tmp/busybox-packages/${arch}/busybox-binsh-1.37.0-r35.apk" \
            "/tmp/busybox-packages/${arch}/ssl_client-1.37.0-r35.apk" && \
        apk add --no-network 'busybox>=1.37.0-r35' 'busybox-binsh>=1.37.0-r35' 'ssl_client>=1.37.0-r35'; \
    fi

ARG GIT_SHA=unknown
ENV GIT_SHA=${GIT_SHA} \
    NODE_ENV=production \
    PORT=3000 \
    SKIP_DIDKIT_NAPI=1

WORKDIR /app
RUN install -d -o bun -g bun -m 0555 \
    ./node_modules/@learncard/didkit-plugin/src/didkit/pkg

COPY --chown=bun:bun --chmod=0444 --from=build /app/services/learn-card-network/ai-agent/dist/index.js ./index.js
COPY --chown=bun:bun --chmod=0444 --from=build /app/packages/plugins/didkit/package.json ./node_modules/@learncard/didkit-plugin/package.json
COPY --chown=bun:bun --chmod=0444 --from=build /app/packages/plugins/didkit/src/didkit/pkg/didkit_wasm_bg.wasm ./node_modules/@learncard/didkit-plugin/src/didkit/pkg/didkit_wasm_bg.wasm

EXPOSE 3000

USER bun
# Resolve the smoke's external WASM from the same node_modules as index.js.
# A /tmp entrypoint can resolve a registry package instead of our copied artifact.
RUN --mount=from=build,source=/app/services/learn-card-network/ai-agent/dist/runtime-did-auth-smoke.js,target=/app/runtime-did-auth-smoke.js,ro \
    bun --no-install --conditions=development /app/runtime-did-auth-smoke.js


CMD ["bun", "--no-install", "--conditions=development", "index.js"]
