/* Pure helpers: text normalisation, hashing, timing, tiny DOM/Host shims.
   Loaded in content scripts AND in the background worker, so keep it free of
   `document`/`window` assumptions at module scope. */
(function () {
  'use strict';
  var CYP = (globalThis.CYP = globalThis.CYP || {});
  var root = typeof globalThis !== 'undefined' ? globalThis : self;

  var CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/;

  var ZERO_WIDTH = /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u00ad]/g;
  var LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i', '|': 'l' };

  function normalize(text) {
    if (text === null || text === undefined) return '';
    var s = String(text);
    try { s = s.normalize('NFKC'); } catch (e) { /* very old engines */ }
    s = s.replace(ZERO_WIDTH, '').toLowerCase();
    s = s.replace(/[\t\r\n]+/g, ' ').replace(/\s{2,}/g, ' ');
    return s.trim();
  }

  /* Collapsed form: letters+digits only. Used for CJK matching so that
     "傻 逼", "傻*逼" and "傻.逼" all collapse onto the same needle. */
  function compact(text) {
    return normalize(text).replace(/[^\p{L}\p{N}]+/gu, '');
  }

  /* Traditional → Simplified folding for the CJK lexicons. Not a full OpenCC
     table: only characters that actually appear in our term lists, which keeps
     the map small and the matcher allocation-free. */
  var S2T_PAIRS =
    '魚鱼,鯨鲸,課课,賣卖,學学,費费,報报,額额,滿满,練练,營营,資资,領领,掃扫,碼码,' +
    '進进,導导,師师,帶带,賺赚,錢钱,業业,變变,現现,網网,號号,視视,頻频,黃黄,罵骂,' +
    '極极,惡恶,髒脏,醜丑,賤贱,蕩荡,婦妇,穢秽,姦奸,屍尸,殺杀,滅灭,種种,絕绝,驅驱,' +
    '殘残,廢废,腦脑,騙骗,詐诈,贊赞,貸贷,賭赌,幣币,穩稳,貨货,價价,買买,開开,關关,' +
    '點点,擊击,閱阅,讀读,書书,寫写,觀观,賞赏,劇剧,場场,戲戏,藝艺,團团,隊队,員员,' +
    '國国,黨党,選选,舉举,議议,會会,總总,統统,戰战,爭争,條条,約约,貿贸,稅税,債债,' +
    '經经,濟济,愛爱,賊贼,漢汉,鍵键,確确,輿舆,論论,顏颜,勢势,傳传,紅红,綠绿,藍蓝,' +
    '髮发,發发,隻只,幾几,個个,們们,來来,時时,間间,後后,裡里,這这,說说,話话,嗎吗,' +
    '對对,於于,與与,為为,讓让,給给,沒没,還还,從从,誰谁,樣样,覺觉,應应,該该,處处,' +
    '鮮鲜,鳥鸟,龍龙,鳳凤,麗丽,錄录,製制,麼么,麼么,況况,嗎吗,黨党,鬱郁';

  var s2tMap = Object.create(null);
  var s2tChars = [];
  S2T_PAIRS.split(',').forEach(function (pair) {
    if (pair.length !== 2) return;
    if (!s2tMap[pair[0]]) s2tChars.push(pair[0]);
    s2tMap[pair[0]] = pair[1];
  });
  var S2T_RE = s2tChars.length ? new RegExp('[' + s2tChars.join('') + ']', 'g') : null;

  function toSimp(text) {
    if (!S2T_RE || !text) return text || '';
    return text.replace(S2T_RE, function (ch) { return s2tMap[ch] || ch; });
  }

  /* Leet-speak folding is applied per-need (profanity pass), never globally:
     folding digits inside a URL would break link detection. */
  function foldLeet(text) {
    var s = normalize(text);
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      out += Object.prototype.hasOwnProperty.call(LEET, c) ? LEET[c] : c;
    }
    return out;
  }

  function hasCJK(text) {
    return CJK.test(text || '');
  }

  /* 64-bit-ish stable hash, synchronous: content scripts and the worker must
     agree on cache keys without an async crypto round-trip. */
  function hash(text) {
    var h1 = 0x811c9dc5;
    var h2 = 0x9e3779b9;
    var s = String(text || '');
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 = (h2 + c) | 0;
      h2 = Math.imul(h2 ^ (h2 >>> 13), 0x85ebca6b) >>> 0;
    }
    return ('0000000' + h1.toString(16)).slice(-8) + ('0000000' + h2.toString(16)).slice(-8);
  }

  /* Cache key for a model verdict. Lives here (not in llm.js) because content
     scripts compute keys too, and llm.js must never load in page context. */
  function verdictKey(model, site, kind, text) {
    return hash([CYP.PROMPT_VERSION || 'p1', model || '', site || '', kind || '', compact(text)].join('\u0000'));
  }

  function clamp(n, lo, hi) {
    return n < lo ? lo : n > hi ? hi : n;
  }

  function now() {
    return Date.now();
  }

  function debounce(fn, wait) {
    var t = null;
    return function () {
      var args = arguments;
      var self = this;
      if (t) clearTimeout(t);
      t = setTimeout(function () {
        t = null;
        fn.apply(self, args);
      }, wait);
    };
  }

  function dayKey(ts) {
    var d = new Date(ts || Date.now());
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }

  function truncate(s, max) {
    s = String(s || '');
    return s.length > max ? s.slice(0, max) : s;
  }

  /* Storage API shim: `chrome.*` in Chromium, `browser.*` in Firefox.
     When neither exposes storage (plain page, design preview, `file://`) we fall
     back to an in-memory + localStorage shim so the UI stays inspectable. */
  var shimApi = null;

  function previewApi() {
    if (shimApi) return shimApi;
    var mem = {};
    try {
      var raw = root.localStorage && root.localStorage.getItem('__cyp_preview');
      if (raw) mem = JSON.parse(raw) || {};
    } catch (e) { mem = {}; }
    var persist = function () {
      try { root.localStorage && root.localStorage.setItem('__cyp_preview', JSON.stringify(mem)); } catch (e) { /* private mode */ }
    };
    shimApi = {
      runtime: {
        lastError: null,
        sendMessage: function (msg, cb) { if (cb) setTimeout(function () { cb(null); }, 0); },
        onMessage: { addListener: function () {}, removeListener: function () {} },
        getURL: function (p) { return p; },
        openOptionsPage: function () {}
      },
      storage: {
        local: {
          get: function (keys, cb) {
            var out = {};
            var list = Array.isArray(keys) ? keys : Object.keys(keys || {});
            list.forEach(function (k) { if (k in mem) out[k] = JSON.parse(JSON.stringify(mem[k])); });
            setTimeout(function () { cb(out); }, 0);
          },
          set: function (obj, cb) {
            Object.keys(obj).forEach(function (k) { mem[k] = JSON.parse(JSON.stringify(obj[k])); });
            persist();
            setTimeout(function () { if (cb) cb(); }, 0);
          }
        },
        onChanged: { addListener: function () {}, removeListener: function () {} }
      },
      permissions: {
        request: function (p, cb) { if (cb) cb(false); },
        contains: function (p, cb) { if (cb) cb(false); }
      },
      /* Preview-only stand-ins: a plain page has no tabs to inspect, so the popup
         gets a synthetic active tab pointing at X. */
      tabs: {
        query: function (q, cb) { if (cb) setTimeout(function () { cb([{ id: 1, url: 'https://x.com/home' }]); }, 0); },
        sendMessage: function (id, msg, cb) { if (cb) setTimeout(function () { cb(null); }, 0); },
        create: function () {}
      },
      scripting: {
        getRegisteredContentScripts: function (cb) { if (cb) setTimeout(function () { cb([]); }, 0); },
        registerContentScripts: function (list, cb) { if (cb) setTimeout(function () { cb(); }, 0); },
        executeScript: function (opts, cb) { if (cb) setTimeout(function () { cb([]); }, 0); }
      }
    };
    return shimApi;
  }

  function api() {
    var a = root.chrome || root.browser;
    if (a && a.storage && a.storage.local) return a;
    return previewApi();
  }

  function storageGet(keys) {
    return new Promise(function (resolve, reject) {
      try {
        api().storage.local.get(keys, function (res) {
          var err = api().runtime && api().runtime.lastError;
          if (err) reject(new Error(err.message));
          else resolve(res || {});
        });
      } catch (e) { reject(e); }
    });
  }

  function storageSet(obj) {
    return new Promise(function (resolve, reject) {
      try {
        api().storage.local.set(obj, function () {
          var err = api().runtime && api().runtime.lastError;
          if (err) reject(new Error(err.message));
          else resolve();
        });
      } catch (e) { reject(e); }
    });
  }

  function sendMessage(msg) {
    return new Promise(function (resolve) {
      try {
        api().runtime.sendMessage(msg, function (res) {
          void (api().runtime && api().runtime.lastError);
          resolve(res || null);
        });
      } catch (e) { resolve(null); }
    });
  }

  /* Deep get/set by dot path, used by the schema-driven options page. */
  function getPath(obj, path) {
    var parts = String(path).split('.');
    var cur = obj;
    for (var i = 0; i < parts.length; i++) {
      if (cur === null || cur === undefined) return undefined;
      cur = cur[parts[i]];
    }
    return cur;
  }

  function setPath(obj, path, value) {
    var parts = String(path).split('.');
    var cur = obj;
    for (var i = 0; i < parts.length - 1; i++) {
      var k = parts[i];
      if (typeof cur[k] !== 'object' || cur[k] === null) cur[k] = {};
      cur = cur[k];
    }
    cur[parts[parts.length - 1]] = value;
    return obj;
  }

  function deepMerge(base, patch) {
    if (patch === null || patch === undefined) return base;
    if (Array.isArray(patch)) return patch.slice();
    if (typeof patch !== 'object') return patch;
    var out = {};
    var k;
    if (base && typeof base === 'object' && !Array.isArray(base)) {
      for (k in base) if (Object.prototype.hasOwnProperty.call(base, k)) out[k] = base[k];
    }
    for (k in patch) {
      if (!Object.prototype.hasOwnProperty.call(patch, k)) continue;
      out[k] = deepMerge(out[k], patch[k]);
    }
    return out;
  }

  CYP.util = {
    normalize: normalize,
    compact: compact,
    toSimp: toSimp,
    foldLeet: foldLeet,
    hasCJK: hasCJK,
    hash: hash,
    clamp: clamp,
    now: now,
    debounce: debounce,
    dayKey: dayKey,
    truncate: truncate,
    api: api,
    storageGet: storageGet,
    storageSet: storageSet,
    sendMessage: sendMessage,
    getPath: getPath,
    setPath: setPath,
    deepMerge: deepMerge,
    verdictKey: verdictKey,
    preview: previewApi
  };
})();
