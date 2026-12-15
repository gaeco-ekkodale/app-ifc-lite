// Copyright (c) 2025 Ekkodale GmbH. All rights reserved.
//
// This file is part of the gaeco platform system.
//
// Use of this file is governed by the terms of the license
// in LICENSE.md at the root of this repository.
// Unauthorized copying, modification, distribution, or use of this file,
// via any medium, is strictly prohibited except as expressly permitted
// under that license.

// gaeco extension of the IFClite embed page (AB#9965), loaded next to the guard (inject-gaeco-tags.sh). Upstream code
// stays unchanged; this only drives IFClite's own mouse-wheel zoom:
//
// 1. Smooth zoom: a mouse-wheel notch is spread over a few frames instead of one 10 % jump (see below).
// 2. For what the embed protocol cannot do:
//
//   { source: 'gaeco-ifclite-ext', type: 'ZOOM_OUT', steps: 1..10 }
//
// FIT_TO_VIEW frames an element so it fills the view; the wrapper then asks for a few wheel steps out at
// the centre of the canvas (where the framed element is), so the user sees the element in its context.
// Accepted only from the parent window and only from the configured gaeco origins (gaeco-config.js).
(function () {
  'use strict';
  var SOURCE = 'gaeco-ifclite-ext';
  var FRAME_ANIMATION_MS = 400; // frameSelection animates 300 ms upstream; zoom after it settled
  var config = window.IFCLITE_GAECO || {};
  var origins = Array.isArray(config.origins) ? config.origins : [];

  function wheelOut(steps) {
    var canvas = document.querySelector('canvas');
    if (!canvas) return;
    var rect = canvas.getBoundingClientRect();
    var x = rect.left + rect.width / 2;
    var y = rect.top + rect.height / 2;
    for (var i = 0; i < steps; i++) {
      canvas.dispatchEvent(new WheelEvent('wheel', {
        deltaY: 100, deltaMode: 0, clientX: x, clientY: y, bubbles: true, cancelable: true,
      }));
    }
  }

  // -- Smooth wheel zoom ---------------------------------------------------------------------------------
  // IFClite zooms a fixed 10 % per mouse-wheel notch in one jump, which feels jerky. A notch from a real mouse
  // wheel is caught before IFClite sees it and handed on as a few small wheel events over ~150 ms at the same
  // pointer position: the same total zoom, as a glide. Left alone: trackpads and pinch (small deltas,
  // horizontal deltas, Ctrl/Meta for pinch and fine zoom) and our own synthetic events (wheelOut above).
  var GLIDE_SHARE = 0.3;      // part of the remaining zoom handed on per frame (~150 ms to settle at 60 Hz)
  var GLIDE_MIN_DELTA = 0.5;  // below this the rest goes in one last step
  var NOTCH_MIN_DELTA = 50;   // a mouse notch is ~100 px (deltaMode 0) or one line/page (deltaMode 1/2)
  var glide = null;           // { canvas, x, y, shiftKey, altKey, remaining }

  function isMouseNotch(e) {
    if (e.ctrlKey || e.metaKey || e.deltaX !== 0 || e.deltaY === 0) return false;
    return e.deltaMode !== 0 || Math.abs(e.deltaY) >= NOTCH_MIN_DELTA;
  }

  function glideStep() {
    if (!glide) return;
    var step = Math.abs(glide.remaining) <= GLIDE_MIN_DELTA ? glide.remaining : glide.remaining * GLIDE_SHARE;
    glide.remaining -= step;
    glide.canvas.dispatchEvent(new WheelEvent('wheel', {
      deltaY: step, deltaMode: 0, clientX: glide.x, clientY: glide.y,
      shiftKey: glide.shiftKey, altKey: glide.altKey, bubbles: true, cancelable: true,
    }));
    if (glide.remaining === 0) glide = null;
    else window.requestAnimationFrame(glideStep);
  }

  window.addEventListener('wheel', function (e) {
    // Untrusted = dispatched by a script (this one included): IFClite handles it as it is.
    if (!e.isTrusted || !(e.target instanceof HTMLCanvasElement) || !isMouseNotch(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    var px = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 100 : 1);
    var running = !!glide;
    // A new notch joins the running glide (same direction) or replaces it (direction changed).
    var remaining = running && glide.remaining * px > 0 ? glide.remaining + px : px;
    glide = { canvas: e.target, x: e.clientX, y: e.clientY, shiftKey: e.shiftKey, altKey: e.altKey, remaining: remaining };
    if (!running) window.requestAnimationFrame(glideStep);
  }, { capture: true, passive: false });

  window.addEventListener('message', function (event) {
    if (event.source !== window.parent || origins.indexOf(event.origin) < 0) return;
    var data = event.data;
    if (!data || data.source !== SOURCE) return;
    if (data.type === 'ZOOM_OUT') {
      var steps = Math.max(1, Math.min(10, Math.round(Number(data.steps) || 0)));
      window.setTimeout(function () { wheelOut(steps); }, FRAME_ANIMATION_MS);
    }
  });
})();
