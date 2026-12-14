/* Background worker: the only place that talks to the network, owns the API key,
   writes cache/learned/log/stats, and enforces rate + budget limits.
   Classic worker (no ES modules) so importScripts can pull the shared files. */
'use strict';

try {
  importScripts(
    '/src/shared/ns.js',
    '/src/shared/util.js',
    '/src/shared/defaults.js',
    '/src/shared/lexicon.js',
    '/src/shared/rules.js',
    '/src/shared/store.js',
    '/src/shared/llm.js'
  );
} catch (e) {
  console.error('[clean] importScripts failed', e);
}

var CYP = globalThis.CYP;
var U = CYP.util;

var recentCalls = [];
var lastError = null;

/* Cache hot path.
   Reading + rewriting the whole 2 MB cache object for every batch is the single
   most expensive thing the worker could do, so the worker keeps an in-memory Map
   and flushes it on a short debounce. The worker is the only writer, so there is
   no conflict window. */
var cacheState = { map: null, dirty: false, timer: null, writes: 0 };
var CACHE_MAX = 20000;

function cacheLoad() {
  if (cacheState.map) return Promise.resolve(cacheState.map);
  return CYP.store.readCache().then(function (cache) {
    var map = new Map();
    Object.keys(cache.entries || {}).forEach(function (k) {
      map.set(k, cache.entries[k]);
    });
    cacheState.map = map;
    return map;
  });
}

function cacheLookup(keys) {
  return cacheLoad().then(function (map) {
    var out = {};
    keys.forEach(function (k) {
      var v = map.get(k);
      if (v) out[k] = v;
    });
    return out;
  });
}

function cacheStore(fresh) {
  return cacheLoad().then(function (map) {
    var t = U.now();
    Object.keys(fresh).forEach(function (k) {
      map.set(k, Object.assign({}, fresh[k], { t: t }));
    });
    cacheState.dirty = true;
    if (!cacheState.timer) {
      cacheState.timer = setTimeout(function () {
        cacheState.timer = null;
        flushCache();
      }, 2500);
    }
  });
}

function flushCache() {
  if (!cacheState.dirty || !cacheState.map) return Promise.resolve(false);
  cacheState.dirty = false;
  var map = cacheState.map;
  if (map.size > CACHE_MAX) {
    var rows = Array.from(map.entries()).sort(function (a, b) {
      return (a[1].t || 0) - (b[1].t || 0);
    });
    var drop = rows.slice(0, Math.floor(rows.length * 0.25));
    drop.forEach(function (row) { map.delete(row[0]); });
  }
  var entries = {};
  map.forEach(function (v, k) { entries[k] = v; });
  cacheState.writes++;
  return CYP.store.writeCache(entries);
}

function sleep(ms) {
  return new Promise(function (r) { setTimeout(r, ms); });
}

function rateLimit(perMinute) {
  var cut = U.now() - 60000;
  recentCalls = recentCalls.filter(function (t) { return t > cut; });
  if (recentCalls.length < perMinute) {
    recentCalls.push(U.now());
    return 0;
  }
  var oldest = recentCalls[0];
  return Math.max(200, 60000 - (U.now() - oldest));
}

function approximateTokens(text) {
  return Math.ceil(String(text || '').length / 2.6);
}

function badgeFor(tabId, count) {
  if (typeof chrome === 'undefined' || !chrome.action) return;
  var text = count > 0 ? (count > 99 ? '99+' : String(count)) : '';
  try {
    chrome.action.setBadgeText({ tabId: tabId, text: text });
    chrome.action.setBadgeBackgroundColor({ tabId: tabId, color: count > 0 ? '#3b5bdb' : '#5c6470' });
  } catch (e) { /* tab already gone */ }
}

/* ---------------------------------------------------------------- classify */
function classifyBatch(items, settings) {
  var cfg = settings.llm;
  if (!cfg.enabled) return Promise.resolve({ error: { code: 'config', message: 'LLM 未启用' } });

  var keys = items.map(function (it) { return it.key; });
  return cacheLookup(keys).then(function (cached) {
    var results = {};
    var hits = 0;
    var misses = [];
    items.forEach(function (it) {
      var hit = cached[it.key];
      if (hit) {
        results[it.key] = hit;
        hits++;
      } else {
        misses.push(it);
      }
    });
    if (!misses.length) {
      return (hits ? CYP.store.bumpStats({ cacheHits: hits }) : Promise.resolve())
        .then(function () { return { results: results, cached: hits }; });
    }

    // Await the counter update before the token update to avoid two
    // read-modify-write cycles racing on the same storage key.
    return (hits ? CYP.store.bumpStats({ cacheHits: hits }) : Promise.resolve())
      .then(function () { return CYP.store.readStats(); })
      .then(function (stats) {
      if (cfg.dailyTokenBudget && stats.dayTokens >= cfg.dailyTokenBudget) {
        return { results: results, cached: hits, error: { code: 'budget', message: '今日 Token 预算已用尽' } };
      }
      var wait = rateLimit(cfg.requestsPerMinute || 20);
      var estTokens = approximateTokens(JSON.stringify(misses));
      var chain = wait > 0 ? sleep(wait) : Promise.resolve();
      return chain.then(function () {
        return CYP.llm.classify(misses, cfg);
      }).then(function (res) {
        if (res.error) {
          lastError = res.error;
          return { results: results, cached: hits, error: res.error };
        }
        var fresh = {};
        Object.keys(res.results || {}).forEach(function (k) {
          var v = res.results[k];
          fresh[k] = v;
          results[k] = v;
        });
        if (Object.keys(fresh).length) {
          cacheStore(fresh);
        }
        return CYP.store.bumpStats({
          tokens: (res.usage && (res.usage.total_tokens || (res.usage.prompt_tokens || 0) + (res.usage.completion_tokens || 0))) || estTokens
        }).then(function () {
          return {
            results: results,
            cached: hits,
            usage: res.usage || {},
            fresh: Object.keys(fresh).length,
            freshKeys: Object.keys(fresh)
          };
        });
      });
    });
  }).then(function (out) {
    if (out && out.error && out.error.code !== 'budget') lastError = out.error;
    if (out && out.results && out.freshKeys && out.freshKeys.length) {
      var freshItems = items.filter(function (it) {
        return out.freshKeys.indexOf(it.key) !== -1;
      });
      rememberAuthors(out.results, freshItems, settings);
    }
    return out;
  });
}

/* A model verdict on one message is not enough to blacklist a whole account;
   two independent blocks from the same author is. */
function rememberAuthors(results, items, settings) {
  if (!settings.llm || !settings.llm.learnAuthors) return;
  var blocked = [];
  items.forEach(function (it) {
    var v = results[it.key];
    if (v && v.v === 'block' && v.src === 'llm') blocked.push(it);
  });
  if (!blocked.length) return;
  CYP.store.readLearned().then(function (learned) {
    var changed = false;
    blocked.forEach(function (it) {
      var id = U.compact(it.author || '');
      if (!id) return;
      var rec = learned.authors[id] || { b: 0, a: 0 };
      rec.b = (rec.b || 0) + 1;
      if (rec.b >= 2 && !rec.allow) {
        rec.block = U.now();
        changed = true;
      }
      learned.authors[id] = rec;
    });
    if (changed) CYP.store.writeLearned(learned);
  });
}

/* ---------------------------------------------------------------- feedback */
function applyFeedback(msg) {
  return Promise.all([CYP.store.readLearned(), CYP.store.loadSettings()]).then(function (pair) {
    var learned = pair[0];
    var settings = pair[1];
    var author = (msg.author || '').trim();
    var id = U.compact(author);

    if (msg.action === 'blockAuthor' && id) {
      learned.authors[id] = learned.authors[id] || { b: 0, a: 0 };
      learned.authors[id].block = U.now();
      learned.authors[id].allow = 0;
      var list = (settings.user.blockAuthors || []).slice();
      var exists = list.some(function (x) { return U.compact(x) === id; });
      if (!exists) list.push(author);
      settings.user.blockAuthors = list;
      return Promise.all([CYP.store.writeLearned(learned), CYP.store.saveSettings(settings)]);
    }

    if (msg.action === 'allow') {
      if (id) {
        learned.authors[id] = learned.authors[id] || { b: 0, a: 0 };
        learned.authors[id].a = (learned.authors[id].a || 0) + 1;
        delete learned.authors[id].block;
        learned.authors[id].allow = 1;
      }
      var terms = msg.terms || [];
      terms.forEach(function (term) {
        var tk = U.compact(term);
        if (!tk) return;
        learned.terms[tk] = learned.terms[tk] || { b: 0, a: 0 };
        learned.terms[tk].a = (learned.terms[tk].a || 0) + 1;
      });
      if (msg.category) {
        var r = learned.rules[msg.category] || { w: 1, n: 0 };
        r.w = U.clamp((r.w || 1) - 0.08, 0.4, 1.6);
        r.n = (r.n || 0) + 1;
        learned.rules[msg.category] = r;
      }
      return CYP.store.writeLearned(learned);
    }
    return Promise.resolve();
  });
}

/* ------------------------------------------------------------ message bus */
function handle(msg, sender) {
  switch (msg.type) {
    case 'cyp:classify': {
      return CYP.store.loadSettings().then(function (settings) {
        return classifyBatch(msg.items || [], settings);
      });
    }
    case 'cyp:log': {
      var entries = msg.entries || [];
      return CYP.store.appendLog(entries).then(function () {
        var counts = {};
        entries.forEach(function (e) {
          if (e.src === 'dry' || !e.cat) return;
          counts[e.cat] = (counts[e.cat] || 0) + 1;
        });
        var deltas = Object.keys(counts).map(function (cat) {
          return { blocks: counts[cat], category: cat };
        });
        return CYP.store.bumpStatsMulti(deltas).then(function () {
          return { ok: true, count: entries.length };
        });
      });
    }
    case 'cyp:badge': {
      if (sender && sender.tab && sender.tab.id !== undefined) {
        badgeFor(sender.tab.id, msg.count || 0);
      }
      return Promise.resolve({ ok: true });
    }
    case 'cyp:feedback': {
      return applyFeedback(msg).then(function () { return { ok: true }; });
    }
    case 'cyp:llm-state': {
      lastError = msg.error ? { code: 'client', message: msg.error } : null;
      return Promise.resolve({ ok: true });
    }
    case 'cyp:llm:test': {
      return CYP.store.loadSettings().then(function (settings) {
        var cfg = Object.assign({}, settings.llm, msg.overrides || {});
        return CYP.llm.test(cfg);
      });
    }
    case 'cyp:llm:bench': {
      return CYP.store.loadSettings().then(function (settings) {
        var cfg = Object.assign({}, settings.llm, msg.overrides || {});
        var models = Array.isArray(msg.models) && msg.models.length ? msg.models : [cfg.model];
        return CYP.llm.bench(cfg, models, msg.rounds || 3).then(function (out) {
          var best = out.results.filter(function (r) { return r.ok; })[0];
          if (!best) return out;
          return CYP.store.writeBench({
            at: out.at,
            cfgModel: cfg.model,
            model: best.model,
            baseUrl: cfg.baseUrl,
            medianMs: best.medianMs,
            tokensPerSec: best.tokensPerSec,
            rounds: best.rounds,
            results: out.results
          }).then(function () { return out; });
        });
      });
    }
    case 'cyp:cache:stats': {
      return Promise.all([cacheLoad(), CYP.store.readStats(), CYP.store.readBench()]).then(function (trio) {
        var map = trio[0];
        var stats = trio[1];
        var entries = map.size;
        return {
          entries: entries,
          hits: stats.cacheHits,
          calls: stats.totalCalls,
          dayTokens: stats.dayTokens,
          dayCalls: stats.dayCalls,
          dayBlocks: stats.dayBlocks,
          totalBlocks: stats.totalBlocks,
          byCategory: stats.byCategory,
          bench: trio[2]
        };
      });
    }
    case 'cyp:page:inject': {
      if (!sender || !sender.tab || sender.tab.id === undefined) {
        return Promise.resolve({ ok: false, error: '没有可注入的标签页' });
      }
      var tabId = sender.tab.id;
      return new Promise(function (resolve) {
        if (!chrome.scripting || !chrome.scripting.executeScript) {
          resolve({ ok: false, error: 'scripting API 不可用' });
          return;
        }
        try {
          chrome.scripting.executeScript({
            target: { tabId: tabId },
            files: ['src/sites/bilibili-page.js'],
            world: 'MAIN'
          }, function () {
            var err = chrome.runtime.lastError;
            resolve(err ? { ok: false, error: err.message } : { ok: true });
          });
        } catch (e) {
          resolve({ ok: false, error: String((e && e.message) || e) });
        }
      });
    }
    case 'cyp:video:analyze': {
      return CYP.store.loadSettings().then(function (settings) {
        var softad = (settings.sites.bilibili && settings.sites.bilibili.softad) || {};
        var cfg = Object.assign({}, settings.llm, {
          softadMaxChars: softad.maxChars || 12000
        });
        if (!cfg.enabled) {
          return { error: { code: 'config', message: '未启用 LLM 智能识别' } };
        }
        var payload = msg.payload || {};
        var mode = payload.transcript && payload.transcript.length ? 'transcript' : 'meta';
        var key = CYP.llm.videoKey(payload.bvid, payload.cid, mode, cfg.model);
        return CYP.store.videoCacheGetMany([key]).then(function (cached) {
          if (cached[key]) {
            return { report: cached[key], cached: true, key: key };
          }
          return CYP.store.readStats().then(function (stats) {
            if (cfg.dailyTokenBudget && stats.dayTokens >= cfg.dailyTokenBudget) {
              return { error: { code: 'budget', message: '今日 Token 预算已用尽' } };
            }
            var wait = rateLimit(cfg.requestsPerMinute || 20);
            return (wait > 0 ? sleep(wait) : Promise.resolve())
              .then(function () {
                return CYP.llm.analyzeVideo(Object.assign({ mode: mode }, payload), cfg);
              })
              .then(function (res) {
                if (res.error) return res;
                var entry = Object.assign({}, res.report);
                var store = {};
                store[key] = entry;
                CYP.store.videoCachePutMany(store);
                var tokens = (res.usage && res.usage.total_tokens) ||
                  approximateTokens(JSON.stringify(payload).slice(0, 20000)) * 2;
                return CYP.store.bumpStats({ tokens: tokens }).then(function () {
                  return { report: res.report, cached: false, key: key, usage: res.usage || {} };
                });
              });
          });
        });
      });
    }
    case 'cyp:video:cache:clear': {
      return CYP.store.videoCacheClear().then(function () { return { ok: true }; });
    }
    case 'cyp:cache:clear': {
      cacheState.map = new Map();
      cacheState.dirty = false;
      if (cacheState.timer) {
        clearTimeout(cacheState.timer);
        cacheState.timer = null;
      }
      return CYP.store.cacheClear().then(function () { return { ok: true }; });
    }
    case 'cyp:log:read': {
      return CYP.store.readLog().then(function (log) { return { log: log }; });
    }
    case 'cyp:log:clear': {
      return CYP.store.clearLog().then(function () { return { ok: true }; });
    }
    case 'cyp:stats:read': {
      return CYP.store.readStats().then(function (stats) { return { stats: stats }; });
    }
    case 'cyp:learned:read': {
      return CYP.store.readLearned().then(function (l) { return { learned: l }; });
    }
    case 'cyp:learned:clear': {
      return CYP.store.writeLearned({ authors: {}, rules: {}, terms: {} }).then(function () { return { ok: true }; });
    }
    case 'cyp:status': {
      return Promise.resolve({ error: lastError, version: CYP.VERSION });
    }
    default:
      return Promise.resolve(null);
  }
}

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || !msg.type) return false;
    handle(msg, sender).then(function (res) {
      sendResponse(res || { ok: false });
    }).catch(function (err) {
      sendResponse({ error: { code: 'internal', message: String(err && err.message || err) } });
    });
    return true;
  });
}

if (typeof chrome !== 'undefined' && chrome.commands && chrome.commands.onCommand) {
  chrome.commands.onCommand.addListener(function (cmd) {
    if (cmd === 'open-options') {
      chrome.runtime.openOptionsPage();
      return;
    }
    if (cmd === 'reveal-page') {
      chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
        var tab = tabs && tabs[0];
        if (!tab || tab.id === undefined) return;
        chrome.tabs.sendMessage(tab.id, { type: 'cyp:page:reset' }, function () {
          void chrome.runtime.lastError;
        });
      });
    }
  });
}

if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onInstalled) {
  chrome.runtime.onInstalled.addListener(function () {
    CYP.store.loadSettings().then(function (settings) {
      return CYP.store.saveSettings(settings);
    }).catch(function () { /* ignore */ });
  });
}
