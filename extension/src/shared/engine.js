/* Content-side engine: DOM observation, time-sliced scanning, decision
   application, placeholder bars, and the batching queue that feeds the
   background classifier. Site adapters only have to describe how to read a node
   and which selector identifies it. */
(function () {
  'use strict';
  var CYP = (globalThis.CYP = globalThis.CYP || {});
  var U = CYP.util;
  var Rules = CYP.Rules;
  var LEX = CYP.LEX;

  var MAX_ITEMS = 800;
  var SCAN_BUDGET_MS = 9;
  var RETRY_MS = 900;

  var sites = {};
  var state = null;

  function registerSite(def) {
    if (!def || !def.id) throw new Error('adapter needs an id');
    sites[def.id] = def;
  }

  function pickSite(hostname) {
    var best = null;
    Object.keys(sites).forEach(function (id) {
      var def = sites[id];
      if (def.match && def.match(hostname)) {
        if (!best || (def.priority || 0) > (best.priority || 0)) best = def;
      }
    });
    return best;
  }

  function matchesAny(el, selectors) {
    for (var i = 0; i < selectors.length; i++) {
      try {
        if (el.matches(selectors[i])) return true;
      } catch (e) { /* bad selector from a stale adapter */ }
    }
    return false;
  }

  function titleCase(s) {
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  }

  /* ---------------------------------------------------------------- adapters */
  function collectItems(root, selectors) {
    var out = [];
    var seen = new Set();
    if (root.nodeType !== 1) return out;
    if (matchesAny(root, selectors)) {
      out.push(root);
      seen.add(root);
    }
    for (var i = 0; i < selectors.length; i++) {
      var list;
      try { list = root.querySelectorAll(selectors[i]); } catch (e) { continue; }
      for (var j = 0; j < list.length; j++) {
        if (seen.has(list[j])) continue;
        seen.add(list[j]);
        out.push(list[j]);
      }
    }
    return out;
  }

  /* ------------------------------------------------------------------- state */
  function createState(adapter, settings) {
    return {
      adapter: adapter,
      settings: settings,
      profile: CYP.profile(settings, adapter.profileId || adapter.id),
      learned: null,
      seen: new WeakMap(),
      tracked: new Set(),
      pending: new Set(),
      sessionVerdicts: new Map(),
      llmQueue: new Map(),
      llmInFlight: new Set(),
      llmDeferred: new Set(),
      llmDisabled: null,
      hiddenCount: 0,
      blocksByCategory: {},
      logBuffer: [],
      lastUrl: location.href,
      rootQueue: [],
      flushing: false,
      observer: null,
      started: false
    };
  }

  /* --------------------------------------------------------------- decisions */
  function decide(st, el, rec) {
    var prof = rec.localProfile || st.profile;
    var verdict = Rules.evaluate(rec, prof, { settings: st.settings, learned: st.learned });
    var entry = { state: 'decided', tries: 0, rec: rec, verdict: verdict };
    st.seen.set(el, entry);
    if (verdict.block) {
      applyBlock(st, el, rec, verdict, 'rules');
      return;
    }
    maybeEnqueueLLM(st, el, rec, verdict);
  }

  function applyBlock(st, el, rec, verdict, source) {
    if (st.profile.dryRun) {
      logBlock(st, rec, verdict, 'dry');
      return;
    }
    var target = containerOf(st, el);
    if (!target || target.dataset.cypHidden) return;
    target.dataset.cypHidden = verdict.category || 'block';
    var showBar = st.profile.placeholder && st.profile.hideMode !== 'strip';
    if (showBar && canHoldInPlace(target)) {
      target.dataset.cypMode = 'inplace';
      target.classList.add('cyp-holding');
      target.__cypBlock = { rec: rec, verdict: verdict, source: source };
      insertBar(st, target, rec, verdict, source, true);
    } else {
      target.dataset.cypMode = 'sibling';
      target.classList.add('cyp-hidden');
      if (showBar) insertBar(st, target, rec, verdict, source, false);
    }
    var entry = st.seen.get(el);
    if (entry) entry.state = 'blocked';
    st.hiddenCount++;
    var cat = verdict.category || 'generic';
    st.blocksByCategory[cat] = (st.blocksByCategory[cat] || 0) + 1;
    logBlock(st, rec, verdict, source);
    reportBadge(st);
  }

  function logBlock(st, rec, verdict, source) {
    var reasonLabel = verdict.reasons && verdict.reasons.length ? verdict.reasons[0].label : '';
    var terms = [];
    (verdict.reasons || []).forEach(function (r) {
      (r.terms || []).forEach(function (t) { if (terms.length < 3) terms.push(t); });
    });
    st.logBuffer.push({
      t: U.now(),
      site: st.adapter.id,
      cat: verdict.category,
      label: reasonLabel,
      score: verdict.score,
      src: source,
      terms: terms,
      author: rec.author || rec.handle || '',
      text: U.truncate([rec.title, rec.text].filter(Boolean).join(' · '), 160),
      url: location.href
    });
    if (st.logBuffer.length >= 12) flushLog(st);
  }

  function flushLog(st) {
    if (!st.logBuffer.length) return;
    var entries = st.logBuffer.splice(0, st.logBuffer.length);
    U.sendMessage({ type: 'cyp:log', entries: entries });
  }

  var badgeTimer = null;
  function reportBadge(st) {
    if (!st.settings.global.badge) return;
    if (badgeTimer) return;
    badgeTimer = setTimeout(function () {
      badgeTimer = null;
      U.sendMessage({ type: 'cyp:badge', site: st.adapter.id, count: st.hiddenCount });
    }, 400);
  }

  /* Custom elements can render through shadow DOM, where hiding light-DOM
     children would not hide the content; <p> cannot legally contain our block
     bar. Both fall back to a sibling bar over the hidden element. Everything
     else becomes an in-place holder so the bar occupies the item's own box
     (X's absolute timeline cells, B站's grid cards, normal flow alike). */
  function canHoldInPlace(el) {
    if (!el || !el.tagName) return false;
    var tag = String(el.tagName).toLowerCase();
    if (tag === 'p') return false;
    if (tag.indexOf('-') !== -1) return false;
    if (el.shadowRoot) return false;
    return true;
  }

  function containerOf(st, el) {
    var adapter = st.adapter;
    if (typeof adapter.containerOf === 'function') {
      try {
        var c = adapter.containerOf(el);
        if (c) return c;
      } catch (e) { /* fall through */ }
    }
    if (adapter.containerSelectors) {
      var node = el.parentElement;
      while (node && node !== document.body) {
        if (node.nodeType === 1 && matchesAny(node, adapter.containerSelectors)) return node;
        node = node.parentElement;
      }
    }
    return el;
  }

  /* ------------------------------------------------------------- placeholder */
  function insertBar(st, target, rec, verdict, source, inPlace) {
    var bar = document.createElement('div');
    bar.className = 'cyp-bar';
    var catLabel = (LEX.reasons && LEX.reasons[verdict.category]) || titleCase(verdict.category);
    var detail = '';
    var terms = [];
    (verdict.reasons || []).forEach(function (r) {
      (r.terms || []).forEach(function (t) { if (terms.length < 2) terms.push(t); });
    });
    if (terms.length) detail = terms.join(' / ');
    if (!detail && verdict.reasons && verdict.reasons[0] && verdict.reasons[0].label) {
      detail = verdict.reasons[0].label;
    }
    if (detail && U.compact(detail) === U.compact(catLabel)) detail = '';

    var label = document.createElement('span');
    label.className = 'cyp-bar__label';
    label.textContent = '已净化 · ' + catLabel;
    bar.appendChild(label);

    if (detail) {
      var why = document.createElement('span');
      why.className = 'cyp-bar__why';
      why.textContent = detail;
      why.title = detail;
      bar.appendChild(why);
    }

    var actions = document.createElement('span');
    actions.className = 'cyp-bar__actions';

    var showBtn = document.createElement('button');
    showBtn.type = 'button';
    showBtn.className = 'cyp-bar__btn';
    showBtn.dataset.cypAct = 'show';
    showBtn.textContent = '显示';
    actions.appendChild(showBtn);

    var author = rec.author || (rec.handle || '').replace(/^@/, '');
    if (author) {
      var blockBtn = document.createElement('button');
      blockBtn.type = 'button';
      blockBtn.className = 'cyp-bar__btn';
      blockBtn.dataset.cypAct = 'block-author';
      blockBtn.textContent = '屏蔽作者';
      actions.appendChild(blockBtn);
    }

    if (source === 'llm') {
      var tag = document.createElement('span');
      tag.className = 'cyp-bar__src';
      tag.textContent = '模型';
      tag.title = '由模型判定';
      actions.appendChild(tag);
    }

    bar.appendChild(actions);

    bar.addEventListener('mousedown', function (e) { e.stopPropagation(); }, true);
    bar.addEventListener('click', function (e) {
      e.stopPropagation();
      var act = e.target && e.target.dataset ? e.target.dataset.cypAct : null;
      if (!act) return;
      if (act === 'show') reveal(st, target, rec, verdict);
      else if (act === 'block-author') blockAuthor(st, rec);
    }, true);

    if (inPlace) {
      target.appendChild(bar);
    } else if (target.parentNode) {
      target.parentNode.insertBefore(bar, target);
    } else {
      target.insertAdjacentElement('beforebegin', bar);
    }
  }

  function dropBar(target) {
    var prev = target.previousElementSibling;
    if (prev && prev.classList && prev.classList.contains('cyp-bar')) prev.remove();
    var child = target.firstElementChild;
    while (child) {
      var next = child.nextElementSibling;
      if (child.classList && child.classList.contains('cyp-bar')) child.remove();
      child = next;
    }
  }

  function clearBlockMark(target) {
    delete target.dataset.cypHidden;
    delete target.dataset.cypMode;
    target.classList.remove('cyp-hidden');
    target.classList.remove('cyp-holding');
    target.__cypBlock = null;
    dropBar(target);
  }

  function reveal(st, target, rec, verdict) {
    clearBlockMark(target);
    var author = rec.author || (rec.handle || '').replace(/^@/, '');
    U.sendMessage({
      type: 'cyp:feedback',
      site: st.adapter.id,
      action: 'allow',
      author: author,
      handle: rec.handle || '',
      category: verdict && verdict.category,
      terms: ((verdict && verdict.reasons) || []).reduce(function (acc, r) {
        (r.terms || []).forEach(function (t) { if (acc.length < 3) acc.push(t); });
        return acc;
      }, [])
    });
  }

  function blockAuthor(st, rec) {
    var author = rec.author || (rec.handle || '').replace(/^@/, '');
    if (!author) return;
    U.sendMessage({ type: 'cyp:feedback', site: st.adapter.id, action: 'blockAuthor', author: author, handle: rec.handle || '' });
    // Apply immediately to everything already on screen.
    var key = U.compact(author);
    st.tracked.forEach(function (el) {
      var entry = st.seen.get(el);
      if (!entry || !entry.rec || entry.state === 'blocked') return;
      var a = U.compact(entry.rec.author || (entry.rec.handle || '').replace(/^@/, ''));
      if (a && a === key) {
        applyBlock(st, el, entry.rec, { category: 'author', reasons: [{ label: '作者黑名单', terms: [author] }], score: 100 }, 'rules');
      }
    });
  }

  /* -------------------------------------------------------------- LLM queue */
  function llmReady(st) {
    return !!(st.settings.llm.enabled && !st.llmDisabled);
  }

  function maybeEnqueueLLM(st, el, rec, verdict) {
    var cfg = st.settings.llm;
    if (!llmReady(st)) return;
    var text = U.compact([rec.title, rec.text].filter(Boolean).join(' '));
    if (text.length < 8) return;
    var shouldSend = cfg.mode === 'all' || verdict.ambiguous;
    if (!shouldSend) return;

    var key = U.verdictKey(cfg.model, st.adapter.id, rec.kind || 'post', text);
    var cached = st.sessionVerdicts.get(key);
    if (cached) {
      if (cached.v === 'block') applyBlock(st, el, rec, { category: cached.cat, reasons: [{ label: '模型判定', terms: cached.r ? [cached.r] : [] }], score: Math.round(cached.c * 100) }, 'llm-cache');
      return;
    }
    if (st.llmQueue.has(key) || st.llmInFlight.has(key)) return;

    var job = { key: key, el: el, rec: rec, queuedAt: U.now() };
    st.llmQueue.set(key, job);
    if (cfg.lazyVisibleOnly) deferUntilVisible(st, job);
    scheduleFlush(st);
  }

  function deferUntilVisible(st, job) {
    if (!('IntersectionObserver' in window)) return;
    if (!st.observer) {
      st.observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          st.llmDeferred.delete(en.target);
          st.observer.unobserve(en.target);
          scheduleFlush(st);
        });
      }, { rootMargin: '250px 0px' });
    }
    st.llmDeferred.add(job.el);
    try { st.observer.observe(job.el); } catch (e) { /* element gone */ }
  }

  var flushTimer = null;
  function scheduleFlush(st) {
    if (flushTimer) return;
    var wait = st.settings.llm.debounceMs || 800;
    flushTimer = setTimeout(function () {
      flushTimer = null;
      flushLLM(st);
    }, wait);
  }

  function flushLLM(st) {
    if (!llmReady(st)) return;
    if (st.llmInFlight.size >= 2) {
      scheduleFlush(st);
      return;
    }
    var cfg = st.settings.llm;
    var batch = [];
    st.llmQueue.forEach(function (job) {
      if (batch.length >= (cfg.batchSize || 12)) return;
      if (cfg.lazyVisibleOnly && st.llmDeferred.has(job.el)) return;
      if (job.retryAt && job.retryAt > U.now()) return;
      if (job.el.isConnected === false) {
        st.llmQueue.delete(job.key);
        return;
      }
      batch.push(job);
    });
    if (!batch.length) return;

    batch.forEach(function (job) {
      st.llmQueue.delete(job.key);
      st.llmInFlight.add(job.key);
      if (st.observer) {
        try { st.observer.unobserve(job.el); } catch (e) { /* already gone */ }
      }
    });

    var items = batch.map(function (job) {
      return {
        key: job.key,
        site: st.adapter.id,
        kind: job.rec.kind || 'post',
        title: job.rec.title || '',
        text: job.rec.text || '',
        author: job.rec.author || '',
        flags: job.rec.flags || {}
      };
    });

    U.sendMessage({ type: 'cyp:classify', site: st.adapter.id, items: items }).then(function (res) {
      batch.forEach(function (job) { st.llmInFlight.delete(job.key); });
      if (!res) return;
      if (res.error) {
        var fatal = res.error.code === 'auth' || res.error.code === 'config' || res.error.code === 'budget';
        if (fatal) {
          st.llmDisabled = res.error.message || res.error.code;
          U.sendMessage({ type: 'cyp:llm-state', site: st.adapter.id, error: st.llmDisabled });
          return;
        }
        // Transient (timeout / network / 5xx): requeue once, then give up on
        // these items rather than hammering a failing endpoint.
        batch.forEach(function (job) {
          job.tries = (job.tries || 0) + 1;
          if (job.tries <= 2) {
            job.retryAt = U.now() + 4000 * job.tries;
            st.llmQueue.set(job.key, job);
          }
        });
        setTimeout(function () { flushLLM(st); }, 4500);
        return;
      }
      var results = res.results || {};
      batch.forEach(function (job) {
        var v = results[job.key];
        if (!v) return;
        st.sessionVerdicts.set(job.key, v);
        if (v.v === 'block') {
          var label = v.r || '模型判定';
          applyBlock(st, job.el, job.rec, {
            category: v.cat || 'spam',
            reasons: [{ label: '模型判定', terms: [label], weight: 100 }],
            score: Math.round((v.c || 0.7) * 100)
          }, 'llm');
        }
      });
    });
  }

  /* ------------------------------------------------------------------ scan */
  function maybeProcess(st, el) {
    if (!st.profile.enabled) {
      st.seen.set(el, { state: 'skip', tries: 0, rec: null, verdict: null });
      return;
    }
    var entry = st.seen.get(el);
    if (entry) {
      if (entry.state === 'blocked' || entry.state === 'decided' || entry.state === 'skip') return;
      if (entry.state === 'pending' && entry.tries >= 4) return;
    }

    var rec;
    try {
      rec = st.adapter.extract(el, st);
    } catch (e) {
      if (st.profile.debug) console.warn('[clean] extract failed', e);
      rec = null;
    }
    if (!rec) {
      st.seen.set(el, { state: 'skip', tries: 0, rec: null, verdict: null });
      return;
    }
    var hasBody = U.compact((rec.title || '') + (rec.text || '')).length > 0;
    var hasFlag = rec.flags && (rec.flags.promoted || rec.flags.sponsored || rec.flags.bot || rec.flags.botLabel || rec.flags.nsfw || rec.flags.sensitive || rec.flags.accountLabel || rec.flags.aiAccount);
    if (!hasBody && !hasFlag && !(rec.flags && rec.flags.hasMedia)) {
      var tries = (entry && entry.tries ? entry.tries : 0) + 1;
      st.seen.set(el, { state: 'pending', tries: tries, rec: rec, verdict: null });
      st.pending.add(el);
      return;
    }
    st.tracked.add(el);
    if (st.tracked.size > MAX_ITEMS) {
      var first = st.tracked.values().next().value;
      if (first) st.tracked.delete(first);
    }
    decide(st, el, rec);
  }

  function scanRoot(st, root) {
    if (!root || root.nodeType !== 1) return;
    var selectors = st.adapter.itemSelectors || [];
    if (st.adapter.sweep) {
      try { st.adapter.sweep(root, st.profile); } catch (e) { /* adapter-level */ }
    }
    var items = collectItems(root, selectors);
    for (var i = 0; i < items.length; i++) maybeProcess(st, items[i]);
  }

  function drainQueue(st) {
    if (st.flushing) return;
    st.flushing = true;
    var start = performance.now();
    while (st.rootQueue.length) {
      if (performance.now() - start > SCAN_BUDGET_MS) break;
      var node = st.rootQueue.shift();
      // `isConnected === false` means detached; undefined means the DOM impl
      // does not expose it, in which case we assume it is still in the document.
      if (node && node.isConnected !== false) scanRoot(st, node);
    }
    st.flushing = false;
    if (st.rootQueue.length) setTimeout(function () { drainQueue(st); }, 16);
  }

  function enqueueRoot(st, node) {
    if (!node || node.nodeType !== 1) return;
    if (node.closest && node.closest('.cyp-bar, .cyp-sa-btn, .cyp-sa-panel')) return;
    st.rootQueue.push(node);
    if (st.rootQueue.length > 600) st.rootQueue.splice(0, st.rootQueue.length - 600);
    if (!st.flushing) setTimeout(function () { drainQueue(st); }, 0);
  }

  function onMutations(st, muts) {
    for (var i = 0; i < muts.length; i++) {
      var m = muts[i];
      if (m.type === 'childList') {
        for (var j = 0; j < m.addedNodes.length; j++) {
          var n = m.addedNodes[j];
          if (n.nodeType === 1) enqueueRoot(st, n);
        }
        // Text nodes appearing inside an already-seen container means the node
        // is now readable: re-check its nearest item ancestor.
        if (m.target && m.target.nodeType === 1) {
          var host = m.target.closest ? m.target.closest((st.adapter.itemSelectors || []).join(',')) : null;
          if (host) {
            var entry = st.seen.get(host);
            if (!entry || entry.state === 'pending') enqueueRoot(st, host);
          }
        }
      } else if (m.type === 'characterData') {
        var parent = m.target && m.target.parentElement;
        if (parent) {
          var item = parent.closest ? parent.closest((st.adapter.itemSelectors || []).join(',')) : null;
          if (item && st.seen.get(item) && st.seen.get(item).state === 'pending') enqueueRoot(st, item);
        }
      }
    }
    scheduleHolderRepair(st);
  }

  /* React/Vue can re-render a holder and drop our bar. Put it back without
     touching the host's children. */
  var repairTimer = null;
  function scheduleHolderRepair(st) {
    if (repairTimer) return;
    repairTimer = setTimeout(function () {
      repairTimer = null;
      var holders = document.querySelectorAll('.cyp-holding, [data-cyp-mode="inplace"]');
      for (var i = 0; i < holders.length; i++) {
        var holder = holders[i];
        var info = holder.__cypBlock;
        if (!info || !holder.isConnected) continue;
        var hasBar = false;
        for (var child = holder.firstElementChild; child; child = child.nextElementSibling) {
          if (child.classList && child.classList.contains('cyp-bar')) { hasBar = true; break; }
        }
        if (!hasBar) insertBar(st, holder, info.rec, info.verdict, info.source, true);
      }
    }, 120);
  }

  function retryLoop(st) {
    if (st.paused) return;
    if (!st.pending.size) return;
    var budget = 40;
    st.pending.forEach(function (el) {
      if (budget-- <= 0) return;
      if (!el.isConnected) {
        st.pending.delete(el);
        return;
      }
      var entry = st.seen.get(el);
      if (!entry || entry.state !== 'pending') {
        st.pending.delete(el);
        return;
      }
      maybeProcess(st, el);
      var after = st.seen.get(el);
      if (after && after.state !== 'pending') st.pending.delete(el);
    });
  }

  /* --------------------------------------------------------- css + routes */
  function injectCss(st) {
    var id = 'cyp-site-css';
    var existing = document.getElementById(id);
    if (existing) existing.remove();
    var css = '';
    if (typeof st.adapter.css === 'function') {
      try { css = st.adapter.css(st.profile) || ''; } catch (e) { css = ''; }
    }
    if (!css) return;
    var style = document.createElement('style');
    style.id = id;
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }

  function onRouteChange(st) {
    if (location.href === st.lastUrl) return;
    st.lastUrl = location.href;
    st.seen = new WeakMap();
    st.tracked.clear();
    st.pending.clear();
    st.sessionVerdicts.clear();
    st.llmQueue.clear();
    st.llmDeferred.clear();
    document.querySelectorAll('.cyp-bar').forEach(function (b) { b.remove(); });
    document.querySelectorAll('[data-cyp-hidden]').forEach(function (el) {
      clearBlockMark(el);
    });
    st.hiddenCount = 0;
    flushLog(st);
    injectCss(st);
    setTimeout(function () {
      enqueueRoot(st, document.body);
      reportBadge(st);
    }, 120);
  }

  /* --------------------------------------------------------------- lifecycle */
  function start(adapter, settings) {
    if (state) return state;
    var st = createState(adapter, settings);
    state = st;

    CYP.store.readLearned().then(function (learned) {
      st.learned = learned;
      injectCss(st);

      var mo = new MutationObserver(function (muts) { onMutations(st, muts); });
      mo.observe(document.documentElement, {
        childList: true,
        subtree: true,
        characterData: true
      });

      setInterval(function () {
        if (!st.started) return;
        if (st.settings.global.pauseWhenHidden && document.visibilityState === 'hidden') return;
        retryLoop(st);
        onRouteChange(st);
      }, RETRY_MS);

      window.addEventListener('pagehide', function () { flushLog(st); });
      window.addEventListener('beforeunload', function () { flushLog(st); });

      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') {
          enqueueRoot(st, document.body);
          retryLoop(st);
        }
      });

      var origPush = history.pushState;
      var origReplace = history.replaceState;
      history.pushState = function () {
        var r = origPush.apply(this, arguments);
        setTimeout(function () { onRouteChange(st); }, 60);
        return r;
      };
      history.replaceState = function () {
        var r = origReplace.apply(this, arguments);
        setTimeout(function () { onRouteChange(st); }, 60);
        return r;
      };
      window.addEventListener('popstate', function () { setTimeout(function () { onRouteChange(st); }, 60); });

      st.started = true;
      enqueueRoot(st, document.body);

      // Late hydration pass: SPA frameworks often replace the whole list once
      // more after our first scan.
      setTimeout(function () { enqueueRoot(st, document.body); }, 1200);
      setTimeout(function () { enqueueRoot(st, document.body); }, 3500);

      CYP.store.subscribe(function (next) {
        st.settings = next;
        st.profile = CYP.profile(next, adapter.profileId || adapter.id);
        injectCss(st);
        // Decisions were made under the old profile: drop them and re-scan.
        st.seen = new WeakMap();
        st.tracked.clear();
        st.pending.clear();
        st.sessionVerdicts.clear();
        enqueueRoot(st, document.body);
      });

      if (st.profile.debug) {
        console.info('[clean] started', adapter.id, JSON.stringify({
          enabled: st.profile.enabled,
          threshold: st.profile.threshold,
          llm: !!next_llm_enabled(st)
        }));
      }
    });
    return st;
  }

  function next_llm_enabled(st) {
    return st.settings && st.settings.llm && st.settings.llm.enabled;
  }

  function getState() {
    return state;
  }

  CYP.registerSite = registerSite;
  CYP.pickSite = pickSite;
  CYP.Engine = {
    start: start,
    getState: getState,
    rescan: function () {
      var st = state;
      if (!st) return false;
      st.seen = new WeakMap();
      st.pending.clear();
      st.tracked.clear();
      enqueueRoot(st, document.body);
      return true;
    },
    revealAll: function () {
      var st = state;
      if (!st) return false;
      document.querySelectorAll('.cyp-bar').forEach(function (b) { b.remove(); });
      document.querySelectorAll('[data-cyp-hidden]').forEach(function (el) {
        clearBlockMark(el);
      });
      st.hiddenCount = 0;
      st.blocksByCategory = {};
      return true;
    },
    _sites: sites
  };
})();
