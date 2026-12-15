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

# Writes the runtime configuration of the static viewer at container start (the nginx image runs
# /docker-entrypoint.d/*.sh before nginx; a non-zero exit stops the container):
#   - /usr/share/nginx/html/gaeco-config.js   window.IFCLITE_GAECO = { origins: [...] }, read by
#                                             gaeco-embed-guard.js and gaeco-embed-ext.js (both
#                                             compare event.origin / ancestor origins EXACTLY)
#   - /etc/nginx/ifclite-headers.conf         CSP (frame-ancestors = gaeco origins, connect-src =
#                                             'self' + model origins), COOP/COEP/CORP, nosniff,
#                                             Referrer-Policy - included by every nginx location
# The <script>/<link> tags that load these files are written into index.html at image build time
# (inject-gaeco-tags.sh), not here.
#
# IFCLITE_GAECO_ORIGINS  comma separated gaeco origins allowed to frame and drive the viewer
#                        (PluginHost, InstanceService, AdapterHost, IFClite client). Required -
#                        an empty allowlist would allow every origin upstream (BR-06).
# IFCLITE_MODEL_ORIGINS  comma separated origins the viewer may load models from (public
#                        gaeco-s3 host of the presigned URLs). Required.
# IFCLITE_ALLOW_HTTP     "true" accepts plain http:// origins on any host (local package only).
#                        Otherwise every origin must be https://, except http://localhost and
#                        http://127.0.0.1 (any port).
#
# Every origin is normalised to what a browser reports as event.origin: lower-case scheme and
# host, no default port (:443 for https, :80 for http), no trailing slash. Anything that is not
# scheme://host[:port] stops the container with a message.
set -eu

allow_http=$(printf '%s' "${IFCLITE_ALLOW_HTTP:-false}" | tr 'A-Z' 'a-z')

# normalise_origins VAR VALUE - prints the normalised, de-duplicated origins of a comma list, one
# per line; exits non-zero with a message on stderr at the first invalid entry.
normalise_origins() {
  printf '%s\n' "$2" | tr ',' '\n' | awk -v var="$1" -v allow_http="$allow_http" '
    function fail(msg) {
      printf "40-ifclite-config: invalid origin in %s: \"%s\" - %s\n", var, o, msg > "/dev/stderr"
      exit 1
    }
    {
      o = $0
      gsub(/^[ \t\r]+|[ \t\r]+$/, "", o)
      sub(/\/+$/, "", o)
      if (o == "") next
      i = index(o, "://")
      if (i == 0) fail("expected scheme://host[:port]")
      scheme = tolower(substr(o, 1, i - 1))
      host = substr(o, i + 3)
      port = ""
      j = index(host, ":")
      if (j > 0) {
        port = substr(host, j + 1)
        host = substr(host, 1, j - 1)
        if (port !~ /^[0-9]+$/ || port + 0 < 1 || port + 0 > 65535) fail("invalid port")
        port = sprintf("%d", port + 0)
      }
      host = tolower(host)
      if (scheme != "https" && scheme != "http") fail("scheme must be https")
      if (host !~ /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/) fail("invalid host (no path, query or credentials)")
      if ((scheme == "https" && port == "443") || (scheme == "http" && port == "80")) port = ""
      if (scheme == "http" && host != "localhost" && host != "127.0.0.1" && allow_http != "true")
        fail("must be https:// (plain http only for localhost/127.0.0.1 or with IFCLITE_ALLOW_HTTP=true)")
      n = scheme "://" host (port == "" ? "" : ":" port)
      if (!(n in seen)) { seen[n] = 1; print n }
    }'
}

gaeco_origins=$(normalise_origins IFCLITE_GAECO_ORIGINS "${IFCLITE_GAECO_ORIGINS:-}") || exit 1
model_origins=$(normalise_origins IFCLITE_MODEL_ORIGINS "${IFCLITE_MODEL_ORIGINS:-}") || exit 1

if [ -z "$gaeco_origins" ]; then
  echo "40-ifclite-config: IFCLITE_GAECO_ORIGINS is empty - refusing to start an open viewer (BR-06)." >&2
  exit 1
fi
if [ -z "$model_origins" ]; then
  echo "40-ifclite-config: IFCLITE_MODEL_ORIGINS is empty - the viewer could not load any model (set the public gaeco-s3 origin, S3_PUBLIC_URL)." >&2
  exit 1
fi
if [ "$allow_http" = "true" ]; then
  echo "40-ifclite-config: IFCLITE_ALLOW_HTTP=true - plain http origins are accepted (local package only)."
fi

json=""
csp_frame=""
for o in $gaeco_origins; do
  json="${json:+$json, }\"$o\""
  csp_frame="$csp_frame $o"
done

csp_connect=""
for o in $model_origins; do
  csp_connect="$csp_connect $o"
done

cat > /usr/share/nginx/html/gaeco-config.js <<JS
// Generated at container start by 40-ifclite-config.sh - do not edit.
window.IFCLITE_GAECO = { origins: [$json] };
JS

csp="default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' blob: data:$csp_connect; frame-ancestors$csp_frame; base-uri 'self'; form-action 'none'; object-src 'none'"

cat > /etc/nginx/ifclite-headers.conf <<NGINX
# Generated at container start by 40-ifclite-config.sh - do not edit.
add_header Content-Security-Policy "$csp" always;
add_header Cross-Origin-Opener-Policy "same-origin" always;
add_header Cross-Origin-Embedder-Policy "credentialless" always;
add_header Cross-Origin-Resource-Policy "cross-origin" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
NGINX

echo "40-ifclite-config: gaeco origins:$csp_frame; model origins:$csp_connect"
