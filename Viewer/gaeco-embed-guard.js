// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

// Runs before the upstream viewer-embed app (classic script in <head>, written into index.html at image
// build time by inject-gaeco-tags.sh).
// The upstream bridge reads its origin allowlist from the URL (?allowOrigin=, ?parentOrigin=) and
// accepts every origin when it is empty. This guard rewrites both parameters to the origins
// configured for this container (window.IFCLITE_GAECO.origins, see 40-ifclite-config.sh), so a
// framing page cannot widen the allowlist (BR-06, test T2). Upstream code stays unchanged.
(function () {
  'use strict';
  var config = window.IFCLITE_GAECO || {};
  var origins = Array.isArray(config.origins) ? config.origins : [];
  var url = new URL(window.location.href);

  if (origins.length === 0) {
    // Fail closed: no allowlist configured -> no host may drive the viewer.
    url.searchParams.set('allowOrigin', 'https://invalid.invalid');
  } else {
    url.searchParams.set('allowOrigin', origins.join(','));
  }

  var parent = null;
  try {
    if (window.location.ancestorOrigins && window.location.ancestorOrigins.length > 0) {
      parent = window.location.ancestorOrigins[0];
    } else if (document.referrer) {
      parent = new URL(document.referrer).origin;
    }
  } catch (e) {
    parent = null;
  }
  if (parent && origins.indexOf(parent) >= 0) {
    url.searchParams.set('parentOrigin', parent);
  } else {
    url.searchParams.delete('parentOrigin');
  }

  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
})();
