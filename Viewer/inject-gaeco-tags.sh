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

# Runs at IMAGE BUILD time (runtime stage of Viewer/Dockerfile) on the built
# apps/viewer-embed index.html - the upstream source stays unchanged. Puts the gaeco tags right
# before </head>, i.e. after the upstream module script: classic scripts run during parsing, module
# scripts only afterwards, so the guard rewrites allowOrigin/parentOrigin before the upstream
# bridge reads them (BR-06).
#   gaeco-embed.css       restores pointer-events utilities the embed bundle lacks (AB#9965)
#   gaeco-config.js       origin allowlist, written at container start by 40-ifclite-config.sh
#   gaeco-embed-guard.js  forces allowOrigin/parentOrigin to the configured origins
#   gaeco-embed-ext.js    context zoom after FIT_TO_VIEW (AB#9965)
# Fails the build unless </head> occurs exactly once before and the tags sit in front of it after.
set -eu

f=${1:?usage: inject-gaeco-tags.sh <index.html>}
tags='<link rel="stylesheet" href="/gaeco-embed.css"><script src="/gaeco-config.js"></script><script src="/gaeco-embed-guard.js"></script><script src="/gaeco-embed-ext.js"></script>'

count=$(grep -oi '</head>' "$f" | wc -l | tr -d ' ')
if [ "$count" -ne 1 ]; then
  echo "inject-gaeco-tags: expected exactly one </head> in $f, found $count - upstream index.html changed, adjust the injection." >&2
  exit 1
fi
if grep -q 'gaeco-embed-guard.js' "$f"; then
  echo "inject-gaeco-tags: $f already references gaeco-embed-guard.js - refusing to inject twice." >&2
  exit 1
fi

sed -i "s#</head>#${tags}</head>#" "$f"

if ! grep -qF "${tags}</head>" "$f"; then
  echo "inject-gaeco-tags: the gaeco tags are not in front of </head> in $f after injection." >&2
  exit 1
fi
for asset in gaeco-embed.css gaeco-config.js gaeco-embed-guard.js gaeco-embed-ext.js; do
  n=$(grep -o "/$asset\"" "$f" | wc -l | tr -d ' ')
  if [ "$n" -ne 1 ]; then
    echo "inject-gaeco-tags: /$asset is referenced $n times in $f, expected once." >&2
    exit 1
  fi
done
echo "inject-gaeco-tags: gaeco tags injected into $f"
