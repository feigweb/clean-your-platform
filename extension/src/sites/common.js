/* DOM helpers shared by the site adapters. Kept deliberately small: adapters
   stay readable and the hot path allocates as little as possible. */
(function () {
  'use strict';
  var CYP = (globalThis.CYP = globalThis.CYP || {});
  var U = CYP.util;

  function q(el, selectors) {
    if (!el) return null;
    for (var i = 0; i < selectors.length; i++) {
      var node;
      try { node = el.querySelector(selectors[i]); } catch (e) { continue; }
      if (node) return node;
    }
    return null;
  }

  function qa(el, selectors) {
    var out = [];
    if (!el) return out;
    for (var i = 0; i < selectors.length; i++) {
      var list;
      try { list = el.querySelectorAll(selectors[i]); } catch (e) { continue; }
      for (var j = 0; j < list.length; j++) if (out.indexOf(list[j]) === -1) out.push(list[j]);
    }
    return out;
  }

  function nodeText(node) {
    if (!node) return '';
    var text = (node.textContent || '').replace(/\s+/g, ' ').trim();
    // YouTube clips the visible title but keeps the full string in @title.
    var title = node.getAttribute && (node.getAttribute('title') || '').trim();
    if (title && title.length > text.length) return title;
    if (text) return text;
    var aria = node.getAttribute && (node.getAttribute('aria-label') || '').trim();
    return aria || '';
  }

  function txt(el, selectors) {
    return nodeText(q(el, selectors));
  }

  function allTxt(el, selectors, max) {
    var nodes = qa(el, selectors);
    var parts = [];
    for (var i = 0; i < nodes.length && parts.length < (max || 4); i++) {
      var t = nodeText(nodes[i]);
      if (t) parts.push(t);
    }
    return parts.join('\n');
  }

  /* Leaf elements are where short labels ("Promoted", "Parody account") live;
     scanning them is far cheaper than regexing innerText. */
  function leaves(el, max) {
    var out = [];
    if (!el || !el.querySelectorAll) return out;
    var all = el.querySelectorAll('span, div, a, p, time, button, [dir]');
    for (var i = 0; i < all.length && out.length < (max || 200); i++) {
      if (all[i].childElementCount === 0) out.push(all[i]);
    }
    return out;
  }

  /* Labels are short UI strings ("Promoted", "Parody account", "广告"). Matching
     them with per-term regexes is the hottest path on a timeline, so each list is
     pre-compacted once and compared with plain indexOf. Short labels must match
     the whole leaf, otherwise "ad" would fire on "upload". */
  var labelIndex = new WeakMap();

  function prepare(labels) {
    var cached = labelIndex.get(labels);
    if (cached) return cached;
    var out = [];
    for (var i = 0; i < labels.length; i++) {
      var needle = U.compact(labels[i]);
      if (!needle) continue;
      out.push({ needle: needle, exact: needle.length <= 4, source: labels[i] });
    }
    labelIndex.set(labels, out);
    return out;
  }

  function matchPrepared(compactText, prepared) {
    for (var i = 0; i < prepared.length; i++) {
      var p = prepared[i];
      if (p.exact ? compactText === p.needle : compactText.indexOf(p.needle) !== -1) return p.source;
    }
    return null;
  }

  function candidateLeaves(el, opts) {
    opts = opts || {};
    var nodes = opts.nodes || leaves(el, opts.maxLeaves || 160);
    var skip = opts.skipSelector || null;
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      if (skip && node.closest && node.closest(skip)) continue;
      var raw = (node.textContent || '').trim();
      if (!raw || raw.length > 90) continue;
      var compactText = U.compact(raw);
      if (compactText) out.push(compactText);
    }
    return out;
  }

  function findLabel(el, groups, opts) {
    var kinds = Object.keys(groups);
    var prepared = kinds.map(function (k) { return { kind: k, index: prepare(groups[k]) }; });
    var leavesCompact = candidateLeaves(el, opts);
    for (var i = 0; i < leavesCompact.length; i++) {
      for (var k = 0; k < prepared.length; k++) {
        if (matchPrepared(leavesCompact[i], prepared[k].index)) return prepared[k].kind;
      }
    }
    return null;
  }

  function hasLabel(el, labelGroups, opts) {
    var prepared = prepare(labelGroups);
    var leavesCompact = candidateLeaves(el, opts);
    for (var i = 0; i < leavesCompact.length; i++) {
      var hit = matchPrepared(leavesCompact[i], prepared);
      if (hit) return hit;
    }
    return null;
  }

  function links(el) {
    var out = [];
    if (!el) return out;
    var anchors = el.querySelectorAll('a[href^="http"], a[href^="/"]');
    for (var i = 0; i < anchors.length && out.length < 12; i++) {
      var href = anchors[i].getAttribute('href') || '';
      var host = '';
      try { host = new URL(href, location.origin).hostname; } catch (e) { host = ''; }
      out.push({ href: href, host: host });
    }
    return out;
  }

  function hasMedia(el, selectors) {
    return !!q(el, selectors);
  }

  function compactEq(a, b) {
    return U.compact(a) === U.compact(b);
  }

  CYP.dom = {
    q: q,
    qa: qa,
    txt: txt,
    allTxt: allTxt,
    nodeText: nodeText,
    leaves: leaves,
    findLabel: findLabel,
    hasLabel: hasLabel,
    links: links,
    hasMedia: hasMedia,
    compactEq: compactEq
  };
})();
