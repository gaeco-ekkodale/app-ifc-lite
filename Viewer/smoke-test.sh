#!/bin/sh
# Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
#
# This file is part of the gaeco platform system.
#
# Use of this file is governed by the terms of the license
# in LICENSE.md at the root of this repository.
# Unauthorized copying, modification, distribution, or use of this file,
# via any medium, is strictly prohibited except as expressly permitted
# under that license.

# Container smoke test of the static viewer image (POSIX sh, docker, curl). Run by the NUKE target
# ViewerSmokeTest (ViewerCI / ViewerCD) and locally, e.g. from Git Bash:
#   sh Viewer/smoke-test.sh local/ifc-lite-viewer:dev
# Starts throw-away containers with their own names and a free host port (SMOKE_PORT, default
# 18196) and removes them again; running stacks are not touched.
#   1. valid origins: /health and GET /v1 answer 200, the CSP carries the normalised origins
#      (frame-ancestors, connect-src), gaeco-config.js lists them, index.html loads the gaeco css
#      and the three gaeco scripts, HEAD /v1 matches GET, an asset is served gzip-compressed.
#   2. missing gaeco origins, missing model origins and a plain http origin on a public host:
#      the container must exit non-zero.
set -eu

IMAGE=${1:-${VIEWER_IMAGE:-ifc-lite-viewer:ci}}
PORT=${SMOKE_PORT:-18196}
NAME="ifclite-viewer-smoke-$$"
BASE="http://127.0.0.1:$PORT"
failures=0

cleanup() {
  docker rm -f "$NAME" "$NAME-neg" >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 130' INT TERM

ok() { echo "  ok    $1"; }
bad() { echo "  FAIL  $1" >&2; failures=$((failures + 1)); }
check() { # check <description> <command...>
  desc=$1
  shift
  if "$@"; then ok "$desc"; else bad "$desc"; fi
}
contains() { case "$1" in *"$2"*) return 0 ;; *) return 1 ;; esac; }
# headers_of <curl args...> - status line and response headers, CR stripped. No "-o /dev/null": a
# native Windows curl (Git Bash) cannot open /dev/null when MSYS path conversion is off.
headers_of() { curl -sS -i "$@" | tr -d '\r' | sed -n '1,/^$/p'; }

echo "Smoke test of $IMAGE"

# ---- 1. valid configuration --------------------------------------------------------------------
# Deliberately unnormalised input: upper case, default port, trailing slash, duplicate.
docker run -d --name "$NAME" -p "127.0.0.1:$PORT:80" \
  -e IFCLITE_GAECO_ORIGINS="HTTPS://Gaeco.Example.test:443/, http://localhost:5000, https://gaeco.example.test" \
  -e IFCLITE_MODEL_ORIGINS="https://S3.Example.test/" \
  "$IMAGE" >/dev/null

i=0
until curl -fsS "$BASE/health" >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge 30 ] || [ "$(docker inspect -f '{{.State.Running}}' "$NAME" 2>/dev/null)" != "true" ]; then
    echo "viewer did not become healthy:" >&2
    docker logs "$NAME" >&2 || true
    exit 1
  fi
  sleep 1
done
ok "/health answers 200"

status=$(headers_of "$BASE/v1?embed=1" | head -n 1 | cut -d ' ' -f 2)
check "GET /v1 answers 200 (got $status)" [ "$status" = "200" ]

headers=$(headers_of "$BASE/v1")
csp=$(printf '%s\n' "$headers" | sed -n 's/^[Cc]ontent-[Ss]ecurity-[Pp]olicy: //p')
check "CSP frame-ancestors = normalised gaeco origins" \
  contains "$csp" "frame-ancestors https://gaeco.example.test http://localhost:5000;"
check "CSP connect-src contains the normalised model origin" \
  contains "$csp" "connect-src 'self' blob: data: https://s3.example.test;"
for h in "Cross-Origin-Opener-Policy: same-origin" "Cross-Origin-Embedder-Policy: credentialless" \
         "Cross-Origin-Resource-Policy: cross-origin" "X-Content-Type-Options: nosniff" \
         "Referrer-Policy: strict-origin-when-cross-origin"; do
  check "header $h" contains "$headers" "$h"
done

html=$(curl -fsS "$BASE/v1")
for tag in '<link rel="stylesheet" href="/gaeco-embed.css">' '<script src="/gaeco-config.js"></script>' \
           '<script src="/gaeco-embed-guard.js"></script>' '<script src="/gaeco-embed-ext.js"></script>'; do
  check "index.html contains $tag" contains "$html" "$tag"
done

config=$(curl -fsS "$BASE/gaeco-config.js")
check "gaeco-config.js lists the normalised origins" \
  contains "$config" 'origins: ["https://gaeco.example.test", "http://localhost:5000"]'

get_len=$(curl -fsS "$BASE/v1" | wc -c | tr -d ' ')
head_len=$(curl -fsS -I "$BASE/v1" | tr -d '\r' | sed -n 's/^[Cc]ontent-[Ll]ength: //p')
check "HEAD /v1 Content-Length ($head_len) = GET body ($get_len)" [ "$head_len" = "$get_len" ]

asset=$(printf '%s' "$html" | grep -o '/assets/[^"]*\.js' | head -n 1 || true)
if [ -n "$asset" ]; then
  enc=$(headers_of -H 'Accept-Encoding: gzip' "$BASE$asset" | sed -n 's/^[Cc]ontent-[Ee]ncoding: //p')
  check "$asset is served gzip-compressed (Content-Encoding: $enc)" [ "$enc" = "gzip" ]
else
  bad "no /assets/*.js referenced in index.html"
fi

docker rm -f "$NAME" >/dev/null

# ---- 2. invalid configuration must stop the container ------------------------------------------
expect_exit() { # expect_exit <description> <docker run -e ... arguments>
  desc=$1
  shift
  docker rm -f "$NAME-neg" >/dev/null 2>&1 || true
  docker run -d --name "$NAME-neg" "$@" "$IMAGE" >/dev/null
  n=0
  while [ "$(docker inspect -f '{{.State.Running}}' "$NAME-neg")" = "true" ] && [ "$n" -lt 20 ]; do
    n=$((n + 1))
    sleep 1
  done
  state=$(docker inspect -f '{{.State.Running}} {{.State.ExitCode}}' "$NAME-neg")
  if [ "${state%% *}" = "false" ] && [ "${state#* }" != "0" ]; then
    ok "$desc (exit ${state#* })"
  else
    bad "$desc - container state: running/exit = $state"
    docker logs "$NAME-neg" >&2 || true
  fi
  docker rm -f "$NAME-neg" >/dev/null 2>&1 || true
}

expect_exit "no gaeco origins -> container exits non-zero" \
  -e IFCLITE_MODEL_ORIGINS="https://s3.example.test"
expect_exit "no model origins -> container exits non-zero" \
  -e IFCLITE_GAECO_ORIGINS="https://gaeco.example.test"
expect_exit "plain http origin on a public host -> container exits non-zero" \
  -e IFCLITE_GAECO_ORIGINS="http://gaeco.example.test" -e IFCLITE_MODEL_ORIGINS="https://s3.example.test"

if [ "$failures" -gt 0 ]; then
  echo "Smoke test FAILED: $failures check(s)." >&2
  exit 1
fi
echo "Smoke test passed."
