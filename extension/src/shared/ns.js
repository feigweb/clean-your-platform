/* Clean Your Platform — shared namespace.
   No build step, no ES modules: every script attaches to one global so the same
   files run as content scripts, as a classic service worker (importScripts), and
   and as plain pages for the layout preview. */
(function () {
  'use strict';
  var g = typeof globalThis !== 'undefined' ? globalThis : self;
  g.CYP = g.CYP || {};
  g.CYP.VERSION = '0.3.0';
  // Bumped whenever the classifier prompt changes: it is part of every cache key.
  g.CYP.PROMPT_VERSION = 'p1';
})();
