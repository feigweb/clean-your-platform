/* Persistence layer.
   Single-writer discipline keeps concurrent content scripts from racing:
     settings  → written by popup / options pages
     llmCache  → written only by the background worker
     learned   → written only by the background worker (via cyp:feedback)
     log/stats → written only by the background worker
   Content scripts read settings directly and go through messaging for the rest. */
(function () {
  'use strict';
  var CYP = (globalThis.CYP = globalThis.CYP || {});
  var U = CYP.util;

  var KEYS = {
    settings: 'settings',
    cache: 'llmCache',
    videoCache: 'videoCache',
    learned: 'learned',
    log: 'log',
    stats: 'stats',
    bench: 'llmBench'
  };
  var VIDEO_CACHE_LIMIT = 500;
  var LOG_LIMIT = 300;
  var CACHE_LIMIT = 20000;

  function defaults() {
    return JSON.parse(JSON.stringify(CYP.DEFAULTS));
  }

  function loadSettings() {
    return U.storageGet([KEYS.settings]).then(function (res) {
      return CYP.migrateSettings(res[KEYS.settings]);
    });
  }

  function saveSettings(settings) {
    var payload = {};
    payload[KEYS.settings] = settings;
    return U.storageSet(payload);
  }

  function patchSettings(path, value) {
    return loadSettings().then(function (s) {
      U.setPath(s, path, value);
      return saveSettings(s).then(function () { return s; });
    });
  }

  function subscribe(cb) {
    var api = U.api();
    if (!api.storage || !api.storage.onChanged) return function () {};
    var handler = function (changes, area) {
      if (area && area !== 'local') return;
      if (!changes[KEYS.settings]) return;
      cb(CYP.migrateSettings(changes[KEYS.settings].newValue));
    };
    api.storage.onChanged.addListener(handler);
    return function () {
      try { api.storage.onChanged.removeListener(handler); } catch (e) { /* ignore */ }
    };
  }

  /* ---- LLM cache --------------------------------------------------------- */
  function readCache() {
    return U.storageGet([KEYS.cache]).then(function (res) {
      var c = res[KEYS.cache];
      if (!c || typeof c !== 'object' || !c.entries) return { entries: {} };
      return c;
    });
  }

  function cacheGetMany(keys) {
    return readCache().then(function (cache) {
      var out = {};
      keys.forEach(function (k) {
        if (cache.entries[k]) out[k] = cache.entries[k];
      });
      return out;
    });
  }

  function cachePutMany(map) {
    if (!map || !Object.keys(map).length) return Promise.resolve(0);
    return readCache().then(function (cache) {
      var t = U.now();
      var n = 0;
      Object.keys(map).forEach(function (k) {
        cache.entries[k] = map[k];
        cache.entries[k].t = t;
        n++;
      });
      var keys = Object.keys(cache.entries);
      if (keys.length > CACHE_LIMIT) {
        keys.sort(function (a, b) { return (cache.entries[a].t || 0) - (cache.entries[b].t || 0); });
        var drop = keys.slice(0, keys.length - Math.floor(CACHE_LIMIT * 0.75));
        drop.forEach(function (k) { delete cache.entries[k]; });
      }
      var payload = {};
      payload[KEYS.cache] = cache;
      return U.storageSet(payload).then(function () { return n; });
    });
  }

  function writeCache(entries) {
    var payload = {};
    payload[KEYS.cache] = { entries: entries || {} };
    return U.storageSet(payload);
  }

  function cacheClear() {
    var payload = {};
    payload[KEYS.cache] = { entries: {} };
    return U.storageSet(payload);
  }

  /* ---- video report cache (one entry per video, much bigger than a verdict) */
  function readVideoCache() {
    return U.storageGet([KEYS.videoCache]).then(function (res) {
      var c = res[KEYS.videoCache];
      if (!c || typeof c !== 'object' || !c.entries) return { entries: {} };
      return c;
    });
  }

  function videoCacheGetMany(keys) {
    return readVideoCache().then(function (cache) {
      var out = {};
      keys.forEach(function (k) {
        if (cache.entries[k]) out[k] = cache.entries[k];
      });
      return out;
    });
  }

  function videoCachePutMany(map) {
    if (!map || !Object.keys(map).length) return Promise.resolve(0);
    return readVideoCache().then(function (cache) {
      var t = U.now();
      Object.keys(map).forEach(function (k) {
        cache.entries[k] = map[k];
        cache.entries[k].t = t;
      });
      var keys = Object.keys(cache.entries);
      if (keys.length > VIDEO_CACHE_LIMIT) {
        keys.sort(function (a, b) { return (cache.entries[a].t || 0) - (cache.entries[b].t || 0); });
        keys.slice(0, keys.length - Math.floor(VIDEO_CACHE_LIMIT * 0.7)).forEach(function (k) {
          delete cache.entries[k];
        });
      }
      var payload = {};
      payload[KEYS.videoCache] = cache;
      return U.storageSet(payload).then(function () { return Object.keys(map).length; });
    });
  }

  function videoCacheClear() {
    var payload = {};
    payload[KEYS.videoCache] = { entries: {} };
    return U.storageSet(payload);
  }

  /* ---- learned preferences ---------------------------------------------- */
  function readLearned() {
    return U.storageGet([KEYS.learned]).then(function (res) {
      var l = res[KEYS.learned];
      if (!l || typeof l !== 'object') l = {};
      l.authors = l.authors || {};
      l.rules = l.rules || {};
      l.terms = l.terms || {};
      return l;
    });
  }

  function writeLearned(learned) {
    var payload = {};
    payload[KEYS.learned] = learned;
    return U.storageSet(payload);
  }

  /* ---- log -------------------------------------------------------------- */
  function readLog() {
    return U.storageGet([KEYS.log]).then(function (res) {
      return Array.isArray(res[KEYS.log]) ? res[KEYS.log] : [];
    });
  }

  function appendLog(entries) {
    if (!entries || !entries.length) return Promise.resolve();
    return readLog().then(function (log) {
      // Batches arrive oldest-first; the newest entry should end up on top.
      var next = entries.slice().reverse().concat(log);
      if (next.length > LOG_LIMIT) next = next.slice(0, LOG_LIMIT);
      var payload = {};
      payload[KEYS.log] = next;
      return U.storageSet(payload);
    });
  }

  function clearLog() {
    var payload = {};
    payload[KEYS.log] = [];
    return U.storageSet(payload);
  }

  /* ---- stats ------------------------------------------------------------ */
  var EMPTY_STATS = {
    day: '',
    dayTokens: 0,
    dayCalls: 0,
    dayBlocks: 0,
    totalBlocks: 0,
    totalCalls: 0,
    cacheHits: 0,
    byCategory: {}
  };

  function readStats() {
    return U.storageGet([KEYS.stats]).then(function (res) {
      var s = res[KEYS.stats] || {};
      var out = Object.assign({}, EMPTY_STATS, s);
      out.byCategory = Object.assign({}, s.byCategory || {});
      var today = U.dayKey();
      if (out.day !== today) {
        out.day = today;
        out.dayTokens = 0;
        out.dayCalls = 0;
        out.dayBlocks = 0;
      }
      return out;
    });
  }

  function writeStats(stats) {
    var payload = {};
    payload[KEYS.stats] = stats;
    return U.storageSet(payload);
  }

  function bumpStatsMulti(deltas) {
    if (!deltas || !deltas.length) return Promise.resolve(null);
    return readStats().then(function (s) {
      deltas.forEach(function (delta) {
        if (delta.tokens) {
          s.dayTokens += delta.tokens;
          s.totalCalls += 1;
          s.dayCalls += 1;
        }
        if (delta.calls) s.totalCalls += delta.calls;
        if (delta.cacheHits) s.cacheHits += delta.cacheHits;
        if (delta.blocks) {
          s.totalBlocks += delta.blocks;
          s.dayBlocks = (s.dayBlocks || 0) + delta.blocks;
          var cat = delta.category || 'other';
          s.byCategory[cat] = (s.byCategory[cat] || 0) + delta.blocks;
        }
      });
      return writeStats(s).then(function () { return s; });
    });
  }

  function bumpStats(delta) {
    return bumpStatsMulti([delta]);
  }

  /* Last speed probe, written by the background worker after cyp:llm:bench. */
  function readBench() {
    return U.storageGet([KEYS.bench]).then(function (res) {
      var b = res[KEYS.bench];
      return b && typeof b === 'object' ? b : null;
    });
  }

  function writeBench(value) {
    var payload = {};
    payload[KEYS.bench] = value;
    return U.storageSet(payload);
  }

  CYP.store = {
    KEYS: KEYS,
    defaults: defaults,
    loadSettings: loadSettings,
    saveSettings: saveSettings,
    patchSettings: patchSettings,
    subscribe: subscribe,
    readCache: readCache,
    cacheGetMany: cacheGetMany,
    cachePutMany: cachePutMany,
    writeCache: writeCache,
    cacheClear: cacheClear,
    readVideoCache: readVideoCache,
    videoCacheGetMany: videoCacheGetMany,
    videoCachePutMany: videoCachePutMany,
    videoCacheClear: videoCacheClear,
    readLearned: readLearned,
    writeLearned: writeLearned,
    readLog: readLog,
    appendLog: appendLog,
    clearLog: clearLog,
    readStats: readStats,
    readBench: readBench,
    writeBench: writeBench,
    bumpStats: bumpStats,
    bumpStatsMulti: bumpStatsMulti
  };
})();
