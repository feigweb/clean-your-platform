/* 软广检测（Bilibili 播放页）。
   A small floating control next to the player: click → gather this video's
   metadata / chapters / subtitles → ask the background worker to run the video
   classifier → draw the returned segments with clickable timestamps.
   Nothing runs until the user clicks (unless autoRun is enabled). */
(function () {
  'use strict';
  var CYP = (globalThis.CYP = globalThis.CYP || {});
  var U = CYP.util;

  var TYPE_LABEL = {
    sponsor: '口播赞助',
    product: '产品植入',
    course: '卖课引流',
    app: '应用推广',
    other: '疑似推广'
  };

  var state = {
    settings: null,
    mounted: false,
    bvid: '',
    running: false,
    report: null,
    meta: null,
    button: null,
    panel: null,
    hostEl: document.body,
    helperReady: false,
    helperWaiters: [],
    autoRan: {},
    lastRect: null
  };

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }

  function isVideoPage() {
    return /^\/video\/(BV[0-9A-Za-z]+)/.test(location.pathname) ||
      /^\/list\/watchlater/.test(location.pathname) ||
      /^\/bangumi\/play\//.test(location.pathname);
  }

  function currentBvid() {
    var m = location.pathname.match(/\/(BV[0-9A-Za-z]+)/);
    return m ? m[1] : '';
  }

  function videoEl() {
    return $('#bilibili-player video, .bpx-player-video-wrap video, video');
  }

  function softadCfg() {
    var s = state.settings;
    var b = s && s.sites && s.sites.bilibili;
    return (b && b.softad) || { enabled: true, autoRun: false, minConfidence: 0.55, showMarkers: true, maxChars: 12000 };
  }

  /* ------------------------------------------------------------------ styles */
  var STYLE = [
    '.cyp-sa-btn{position:fixed;z-index:2147483000;display:none;align-items:center;gap:6px;',
    'padding:6px 11px;border-radius:999px;border:1px solid rgba(120,130,150,.35);',
    'background:rgba(22,26,34,.82);color:#eef2f8;font:12px/1.2 -apple-system,"PingFang SC",sans-serif;',
    'cursor:pointer;backdrop-filter:blur(8px);box-shadow:0 4px 16px rgba(0,0,0,.25)}',
    '.cyp-sa-btn:hover{background:rgba(38,44,56,.92)}',
    '.cyp-sa-btn[data-busy="1"]{opacity:.7;cursor:progress}',
    '.cyp-sa-panel{position:fixed;z-index:2147483001;display:none;flex-direction:column;',
    'width:340px;max-height:62vh;border-radius:14px;overflow:hidden;',
    'background:#1a1f27;color:#e8edf5;border:1px solid rgba(120,130,150,.28);',
    'box-shadow:0 18px 48px rgba(0,0,0,.42);font:12.5px/1.55 -apple-system,"PingFang SC",sans-serif}',
    '.cyp-sa-head{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid rgba(255,255,255,.08)}',
    '.cyp-sa-head b{font-size:13px;font-weight:650}',
    '.cyp-sa-head span{margin-left:auto;color:#9aa4b5;font-size:11px}',
    '.cyp-sa-x{appearance:none;border:none;background:transparent;color:#9aa4b5;cursor:pointer;font-size:15px;line-height:1;padding:2px 4px}',
    '.cyp-sa-x:hover{color:#fff}',
    '.cyp-sa-body{padding:10px 12px 12px;overflow:auto}',
    '.cyp-sa-status{color:#9aa4b5;margin-bottom:8px;white-space:pre-wrap}',
    '.cyp-sa-track{position:relative;height:8px;border-radius:4px;background:rgba(255,255,255,.09);margin:6px 0 12px}',
    '.cyp-sa-track i{position:absolute;top:0;bottom:0;border-radius:4px;background:#f59e0b;opacity:.85;cursor:pointer}',
    '.cyp-sa-track u{position:absolute;top:-2px;bottom:-2px;width:2px;background:#fff;opacity:.65}',
    '.cyp-sa-seg{border:1px solid rgba(255,255,255,.09);border-radius:10px;padding:8px 10px;margin-bottom:6px;cursor:pointer}',
    '.cyp-sa-seg:hover{border-color:rgba(245,158,11,.6);background:rgba(245,158,11,.08)}',
    '.cyp-sa-seg__top{display:flex;align-items:center;gap:8px}',
    '.cyp-sa-seg__t{font-variant-numeric:tabular-nums;color:#fbbf24;font-weight:600}',
    '.cyp-sa-seg__type{color:#c7d2e0}',
    '.cyp-sa-seg__c{margin-left:auto;color:#8b96a8;font-size:11px}',
    '.cyp-sa-seg__why{color:#98a3b4;margin-top:2px;font-size:11.5px}',
    '.cyp-sa-none{color:#7dd3a0;padding:6px 0}',
    '.cyp-sa-foot{margin-top:8px;color:#7f8998;font-size:11px;border-top:1px solid rgba(255,255,255,.07);padding-top:8px}',
    '.cyp-sa-link{color:#93b4ff;text-decoration:none;cursor:pointer}'
  ].join('');

  function ensureStyles() {
    if (document.getElementById('cyp-softad-css')) return;
    var style = document.createElement('style');
    style.id = 'cyp-softad-css';
    style.textContent = STYLE;
    (document.head || document.documentElement).appendChild(style);
  }

  /* ------------------------------------------------------- page helper bridge */
  function injectHelper() {
    return U.sendMessage({ type: 'cyp:page:inject' }).then(function (res) {
      if (res && res.ok) return true;
      // Fallback for hosts where scripting.executeScript is unavailable: a plain
      // script tag. May be blocked by the page CSP — then we simply report it.
      try {
        var s = document.createElement('script');
        s.src = chrome.runtime.getURL('src/sites/bilibili-page.js');
        s.onload = function () { s.remove(); };
        s.onerror = function () { s.remove(); };
        (document.head || document.documentElement).appendChild(s);
        return true;
      } catch (e) {
        return false;
      }
    });
  }

  function onPageMessage(event) {
    if (event.source !== window) return;
    var msg = event.data;
    if (!msg || msg.__cyp !== 'video:res') return;
    var waiter = state.helperWaiters.find(function (w) { return w.id === msg.id; });
    if (!waiter) return;
    state.helperWaiters = state.helperWaiters.filter(function (w) { return w !== waiter; });
    clearTimeout(waiter.timer);
    waiter.resolve(msg);
  }

  function askPage() {
    return new Promise(function (resolve) {
      var id = 'cyp' + Math.random().toString(36).slice(2);
      var timer = setTimeout(function () {
        state.helperWaiters = state.helperWaiters.filter(function (w) { return w.id !== id; });
        resolve({ ok: false, error: '页面脚本无响应（可能被站点 CSP 拦截）' });
      }, 15000);
      state.helperWaiters.push({ id: id, resolve: resolve, timer: timer });
      window.postMessage({ __cyp: 'video:req', id: id }, '*');
    });
  }

  function requestVideoInfo() {
    var chain = state.helperReady ? Promise.resolve(true) : injectHelper().then(function (ok) {
      state.helperReady = ok;
      return ok;
    });
    return chain.then(function (ok) {
      if (!ok) return { ok: false, error: '无法注入页面脚本' };
      return askPage().then(function (res) {
        if (!res.ok) {
          // One retry: the player may have replaced the helper's globals.
          state.helperReady = false;
          return injectHelper().then(function () { return askPage(); });
        }
        return res;
      });
    });
  }

  /* ---------------------------------------------------------------- position */
  function anchorRect() {
    var v = videoEl();
    if (v) {
      var r = v.getBoundingClientRect();
      if (r.width > 200 && r.height > 120) return r;
    }
    var wrap = $('.bpx-player-container, #bilibili-player, .player-wrap, #playerWrap');
    if (wrap) return wrap.getBoundingClientRect();
    return null;
  }

  function syncPosition() {
    if (!state.mounted) return;
    var rect = anchorRect();
    var visible = rect && rect.bottom > 80 && rect.top < window.innerHeight - 40;
    var btn = state.button;
    if (!btn) return;
    if (!visible) {
      btn.style.display = 'none';
      if (state.panel) state.panel.style.display = 'none';
      return;
    }
    btn.style.display = 'inline-flex';
    btn.style.top = Math.round(Math.max(8, rect.top + 10)) + 'px';
    btn.style.left = Math.round(Math.min(window.innerWidth - 120, rect.right - 104)) + 'px';
    if (state.panel && state.panel.dataset.open === '1') {
      state.panel.style.top = Math.round(Math.max(8, rect.top + 46)) + 'px';
      state.panel.style.left = Math.round(Math.max(8, Math.min(window.innerWidth - 356, rect.right - 344))) + 'px';
    }
    state.lastRect = rect;
  }

  /* ---------------------------------------------------------------- rendering */
  function fmt(sec) {
    sec = Math.max(0, Math.round(Number(sec) || 0));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function setStatus(html) {
    if (!state.panel) return;
    var box = $('.cyp-sa-status', state.panel);
    if (box) box.innerHTML = html;
  }

  function openPanel() {
    if (!state.panel) return;
    state.panel.dataset.open = '1';
    state.panel.style.display = 'flex';
    syncPosition();
  }

  function closePanel() {
    if (!state.panel) return;
    state.panel.dataset.open = '0';
    state.panel.style.display = 'none';
  }

  function renderReport(report, meta) {
    if (!state.panel) return;
    var body = $('.cyp-sa-body', state.panel);
    var old = $('.cyp-sa-result', body);
    if (old) old.remove();

    var wrap = document.createElement('div');
    wrap.className = 'cyp-sa-result';

    var cfg = softadCfg();
    var minConf = typeof cfg.minConfidence === 'number' ? cfg.minConfidence : 0.55;
    var segs = (report.segments || []).filter(function (s) { return s.c >= minConf; });
    var duration = (meta && meta.duration) || 0;

    if (!segs.length) {
      var none = document.createElement('div');
      none.className = 'cyp-sa-none';
      none.textContent = report.summary || '未发现明确的商业推广片段';
      wrap.appendChild(none);
    } else {
      var track = document.createElement('div');
      track.className = 'cyp-sa-track';
      var total = duration || (segs[segs.length - 1].end + 10);
      segs.forEach(function (seg) {
        var tick = document.createElement('i');
        tick.style.left = U.clamp((seg.start / total) * 100, 0, 99) + '%';
        tick.style.width = U.clamp(((seg.end - seg.start) / total) * 100, 1.5, 100) + '%';
        tick.title = fmt(seg.start) + '–' + fmt(seg.end) + ' · ' + (TYPE_LABEL[seg.type] || seg.type);
        tick.addEventListener('click', function () { seek(seg.start); });
        track.appendChild(tick);
      });
      wrap.appendChild(track);

      segs.forEach(function (seg) {
        var row = document.createElement('div');
        row.className = 'cyp-sa-seg';
        row.addEventListener('click', function () { seek(seg.start); });

        var top = document.createElement('div');
        top.className = 'cyp-sa-seg__top';
        var t = document.createElement('span');
        t.className = 'cyp-sa-seg__t';
        t.textContent = fmt(seg.start) + '–' + fmt(seg.end);
        var type = document.createElement('span');
        type.className = 'cyp-sa-seg__type';
        type.textContent = TYPE_LABEL[seg.type] || '疑似推广';
        var conf = document.createElement('span');
        conf.className = 'cyp-sa-seg__c';
        conf.textContent = seg.c ? Math.round(seg.c * 100) + '%' : '';
        top.appendChild(t);
        top.appendChild(type);
        top.appendChild(conf);
        row.appendChild(top);

        if (seg.why) {
          var why = document.createElement('div');
          why.className = 'cyp-sa-seg__why';
          why.textContent = seg.why;
          row.appendChild(why);
        }
        wrap.appendChild(row);
      });
    }

    var foot = document.createElement('div');
    foot.className = 'cyp-sa-foot';
    var bits = [];
    if (meta) {
      if (meta.transcript && meta.transcript.length) bits.push('字幕 ' + meta.transcript.length + ' 段');
      else if (meta.chapters && meta.chapters.length) bits.push('章节 ' + meta.chapters.length + ' 条');
      else bits.push('仅标题/简介');
    }
    if (meta && meta.cached) bits.push('缓存命中');
    if (meta && meta.truncated) bits.push('字幕已截断');
    foot.textContent = bits.join(' · ');
    wrap.appendChild(foot);

    body.appendChild(wrap);
  }

  function seek(sec) {
    var v = videoEl();
    if (!v) return;
    try {
      v.currentTime = Math.max(0, sec);
      v.play().catch(function () { /* autoplay may be blocked */ });
    } catch (e) { /* ignore */ }
  }

  /* ------------------------------------------------------------------- run */
  function run() {
    if (state.running) return;
    var cfg = softadCfg();
    var s = state.settings;
    if (!cfg.enabled) return;
    state.running = true;
    if (state.button) state.button.dataset.busy = '1';
    openPanel();
    setStatus('正在读取视频信息…');

    if (!s.llm || !s.llm.enabled) {
      setStatus('未启用 LLM 智能识别。<br>软广检测需要模型参与，请先在设置里填好接口与 Key。');
      addOptionsLink();
      finish();
      return;
    }

    requestVideoInfo().then(function (res) {
      if (!res || !res.ok) {
        setStatus('读取失败：' + ((res && res.error) || '未知错误'));
        finish();
        return;
      }
      var data = res.data || {};
      state.meta = data;
      var hasTranscript = data.transcript && data.transcript.length > 0;
      setStatus(hasTranscript
        ? '已获取字幕 ' + data.transcript.length + ' 段，正在让模型找广告片段…'
        : '没有可用字幕，正在基于标题 / 简介 / 章节判断…');

      var payload = {
        bvid: data.bvid || currentBvid(),
        cid: data.cid || '',
        title: data.title || document.title,
        desc: data.desc || '',
        tags: data.tags || [],
        duration: data.duration || 0,
        uploader: data.owner || '',
        chapters: data.chapters || [],
        transcript: data.transcript || []
      };
      var started = Date.now();
      return U.sendMessage({ type: 'cyp:video:analyze', payload: payload }).then(function (resp) {
        if (!resp || resp.error) {
          var code = resp && resp.error && resp.error.code;
          var msg = (resp && resp.error && resp.error.message) || '后台无响应';
          setStatus('检测失败：' + msg + (code === 'auth' ? '（检查 API Key）' : ''));
          finish();
          return;
        }
        state.report = resp.report;
        var elapsed = ((Date.now() - started) / 1000).toFixed(1);
        setStatus(resp.report.hasAd
          ? '发现 ' + (resp.report.segments || []).length + ' 个疑似推广片段，点击时间可跳转。'
          : '未发现明确的商业推广片段。');
        renderReport(resp.report, {
          duration: data.duration,
          chapters: data.chapters,
          transcript: data.transcript,
          cached: !!resp.cached,
          truncated: (resp.report.transcript && resp.report.transcript.used < resp.report.transcript.total)
        });
        var foot = state.panel && $('.cyp-sa-foot', state.panel);
        if (foot) foot.textContent += ' · ' + elapsed + 's';
        finish();
      });
    }).catch(function (err) {
      setStatus('检测失败：' + ((err && err.message) || err));
      finish();
    });
  }

  function addOptionsLink() {
    var body = state.panel && $('.cyp-sa-body', state.panel);
    if (!body) return;
    var link = document.createElement('div');
    link.className = 'cyp-sa-foot';
    var a = document.createElement('a');
    a.className = 'cyp-sa-link';
    a.textContent = '打开设置';
    a.addEventListener('click', function () {
      if (chrome && chrome.runtime && chrome.runtime.openOptionsPage) chrome.runtime.openOptionsPage();
    });
    link.appendChild(a);
    body.appendChild(link);
  }

  function finish() {
    state.running = false;
    if (state.button) state.button.dataset.busy = '0';
  }

  /* ------------------------------------------------------------------- mount */
  function buildUI() {
    ensureStyles();
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cyp-sa-btn';
    btn.dataset.busy = '0';
    btn.innerHTML = '<span>🛡</span><span>检测广告</span>';
    btn.title = '让 AI 找出口播广告 / 植入片段';
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (state.panel && state.panel.dataset.open === '1') closePanel();
      else run();
    });
    document.body.appendChild(btn);

    var panel = document.createElement('div');
    panel.className = 'cyp-sa-panel';
    panel.dataset.open = '0';
    panel.innerHTML =
      '<div class="cyp-sa-head"><b>软广检测</b><span>AI</span>' +
      '<button type="button" class="cyp-sa-x" title="关闭">×</button></div>' +
      '<div class="cyp-sa-body"><div class="cyp-sa-status">点击右上角按钮开始检测。</div></div>';
    panel.addEventListener('click', function (e) { e.stopPropagation(); });
    $('.cyp-sa-x', panel).addEventListener('click', closePanel);
    document.body.appendChild(panel);

    state.button = btn;
    state.panel = panel;
    state.mounted = true;
    syncPosition();
    if (softadCfg().autoRun) maybeAutoRun();
  }

  function unmount() {
    if (state.button) state.button.remove();
    if (state.panel) state.panel.remove();
    state.button = null;
    state.panel = null;
    state.mounted = false;
    state.report = null;
    state.meta = null;
    state.bvid = '';
  }

  function maybeAutoRun() {
    var bvid = currentBvid();
    if (!bvid || state.autoRan[bvid]) return;
    // Auto-run is worthless without a model, and would just pop a config panel.
    if (!state.settings || !state.settings.llm || !state.settings.llm.enabled) return;
    state.autoRan[bvid] = true;
    setTimeout(function () {
      if (!state.running) run();
    }, 1500);
  }

  /* -------------------------------------------------------------------- loop */
  function tick() {
    var cfg = softadCfg();
    var onVideo = isVideoPage() && cfg.enabled;
    if (!onVideo) {
      if (state.mounted) unmount();
      return;
    }
    if (!state.mounted) {
      if (!document.body) return;
      buildUI();
    }
    var bvid = currentBvid();
    if (bvid && bvid !== state.bvid) {
      state.bvid = bvid;
      if (state.panel) {
        var body = $('.cyp-sa-body', state.panel);
        if (body) body.innerHTML = '<div class="cyp-sa-status">点击按钮检测这个视频里的广告片段。</div>';
      }
      if (cfg.autoRun) maybeAutoRun();
    }
    syncPosition();
  }

  /* -------------------------------------------------------------------- boot */
  window.addEventListener('message', onPageMessage);
  window.addEventListener('resize', syncPosition);
  window.addEventListener('scroll', syncPosition, { passive: true });
  document.addEventListener('fullscreenchange', function () {
    var fs = document.fullscreenElement;
    var host = fs || document.body;
    if (state.button && state.button.parentNode !== host) host.appendChild(state.button);
    if (state.panel && state.panel.parentNode !== host) host.appendChild(state.panel);
    syncPosition();
  });

  CYP.store.loadSettings().then(function (settings) {
    state.settings = settings;
    if (isVideoPage() && softadCfg().enabled) buildUI();
    setInterval(tick, 1500);
    CYP.store.subscribe(function (next) {
      state.settings = next;
      tick();
    });
  });
})();
