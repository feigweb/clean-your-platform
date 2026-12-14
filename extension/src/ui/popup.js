/* Popup controller: current-site status, per-site quick switches, generic-site
   opt-in. Uses callback-style extension APIs to stay dependency-free. */
(function () {
  'use strict';
  var CYP = globalThis.CYP;
  var U = CYP.util;
  // In an extension this is `chrome`; opened as a plain page it falls back to the
  // preview shim so the layout can be reviewed without loading the extension.
  var EXT = typeof chrome !== 'undefined' && chrome.tabs ? chrome : U.preview();

  var KNOWN_HOSTS = {
    'x.com': 'x',
    'twitter.com': 'x',
    'bilibili.com': 'bilibili',
    'discord.com': 'discord',
    'discordapp.com': 'discord',
    'reddit.com': 'reddit',
    'youtube.com': 'youtube',
    'youtu.be': 'youtube',
    'tiktok.com': 'tiktok',
    'xiaohongshu.com': 'xiaohongshu'
  };

  var CONTENT_FILES = [
    'src/shared/ns.js',
    'src/shared/util.js',
    'src/shared/defaults.js',
    'src/shared/lexicon.js',
    'src/shared/rules.js',
    'src/shared/store.js',
    'src/shared/engine.js',
    'src/sites/common.js',
    'src/sites/x.js',
    'src/sites/bilibili.js',
    'src/sites/discord.js',
    'src/sites/reddit.js',
    'src/sites/youtube.js',
    'src/sites/tiktok.js',
    'src/sites/generic.js',
    'src/content.js'
  ];

  var QUICK_COMMON = [
    ['ads', '广告与推广位'],
    ['course', '卖课 / 训练营 / 付费社群'],
    ['spam', '垃圾引流 / 诈骗'],
    ['extreme', '极端言论（性别对立 / 地域黑）'],
    ['bots', '机器人内容'],
    ['abuse', '辱骂与人身攻击'],
    ['sexual', '淫秽文本'],
    ['politics.enabled', '键盘政治 / 偏激言论']
  ];

  var QUICK_EXTRA = {
    x: [['nsfw.enabled', 'NSFW 标记内容'], ['labeled.enabled', '被标记账号（模仿/评论/自动化）']],
    reddit: [['nsfw.enabled', 'NSFW 标记内容'], ['labeled.enabled', '自动化账号']],
    bilibili: [['ai.enabled', '量产账号'], ['persona.enabled', '人格刷评']]
  };

  var settings = null;
  var bench = null;
  var tab = null;
  var siteId = 'generic';
  var genericRegistered = false;

  function $(id) {
    return document.getElementById(id);
  }

  function toast(msg, isErr) {
    var t = document.querySelector('.toast');
    if (!t) {
      t = document.createElement('div');
      t.className = 'toast';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.toggle('toast--err', !!isErr);
    t.classList.add('is-on');
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.classList.remove('is-on'); }, 2600);
  }

  function siteFor(host) {
    var h = String(host || '').toLowerCase();
    var names = Object.keys(KNOWN_HOSTS);
    for (var i = 0; i < names.length; i++) {
      var key = names[i];
      if (h === key || h.slice(-(key.length + 1)) === '.' + key) return KNOWN_HOSTS[key];
    }
    return 'generic';
  }

  function siteLabel(id) {
    if (id === 'generic') return '此页面';
    for (var i = 0; i < CYP.SITE_META.length; i++) {
      if (CYP.SITE_META[i].id === id) return CYP.SITE_META[i].name;
    }
    return id;
  }

  function currentOrigin() {
    if (!tab || !tab.url) return '';
    try {
      var u = new URL(tab.url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
      return u.origin;
    } catch (e) {
      return '';
    }
  }

  function saveSettings(next) {
    settings = next;
    CYP.store.saveSettings(settings);
  }

  function setValue(path, value) {
    var next = JSON.parse(JSON.stringify(settings));
    U.setPath(next, path, value);
    saveSettings(next);
  }

  function renderQuickToggles() {
    var host = $('quickToggles');
    host.textContent = '';
    var base = 'sites.' + siteId + '.';
    var list = QUICK_COMMON.slice();
    (QUICK_EXTRA[siteId] || []).forEach(function (row) { list.push(row); });

    list.forEach(function (row) {
      var path = base + row[0];
      var current = U.getPath(settings, path);
      if (typeof current === 'undefined') return;
      var field = document.createElement('div');
      field.className = 'field';
      var text = document.createElement('div');
      text.className = 'field__text';
      var label = document.createElement('div');
      label.className = 'field__label';
      label.textContent = row[1];
      text.appendChild(label);
      var control = document.createElement('div');
      control.className = 'field__control';
      var sw = document.createElement('label');
      sw.className = 'sw';
      var input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = !!current;
      input.setAttribute('aria-label', row[1]);
      input.addEventListener('change', function () {
        setValue(path, input.checked);
      });
      var knob = document.createElement('i');
      sw.appendChild(input);
      sw.appendChild(knob);
      control.appendChild(sw);
      field.appendChild(text);
      field.appendChild(control);
      host.appendChild(field);
    });
    var count = $('ruleCount');
    if (count) count.textContent = String(host.children.length);
  }

  function renderSite() {
    $('siteName').textContent = siteLabel(siteId);
    $('siteHost').textContent = tab && tab.url ? new URL(tab.url).hostname : '';

    var siteSettings = settings.sites[siteId] || {};
    $('siteEnabled').checked = !!siteSettings.enabled && !!settings.global.enabled;
    $('siteEnabled').disabled = !settings.global.enabled;
    $('master').checked = !!settings.global.enabled;
    $('siteToggleHint').textContent = settings.global.enabled
      ? '关闭后本站不做任何处理'
      : '总开关关着，所有站点都暂停';

    var supported = siteId !== 'generic' || genericRegistered;
    var chip = $('siteState');
    chip.innerHTML = '';
    var dot = document.createElement('span');
    dot.className = 'dot ' + (supported ? (siteSettings.enabled ? 'dot--ok' : 'dot--warn') : 'dot--off');
    var txt = document.createElement('span');
    txt.textContent = !supported ? '未启用' : siteSettings.enabled ? '净化中' : '已暂停';
    chip.appendChild(dot);
    chip.appendChild(txt);
  }

  function renderLevel() {
    var siteSettings = settings.sites[siteId] || {};
    var level = siteSettings.level === 'small' || siteSettings.level === 'large' ? siteSettings.level : 'medium';
    Array.prototype.forEach.call(document.querySelectorAll('#levelSeg button'), function (btn) {
      var on = btn.dataset.level === level;
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function renderLLM() {
    var cfg = settings.llm || {};
    var dot = $('llmDot');
    if (!cfg.enabled) {
      dot.className = 'dot dot--off';
      $('llmHint').textContent = '未启用 · 只用内置规则';
    } else if (!cfg.apiKey) {
      dot.className = 'dot dot--warn';
      $('llmHint').textContent = '已开启 · 还没填 API Key';
    } else {
      dot.className = 'dot dot--ok';
      var hint = '已开启 · ' + cfg.model;
      if (bench && bench.model === cfg.model && bench.medianMs) {
        hint += ' · ' + (bench.medianMs / 1000).toFixed(1) + 's';
        $('llmHint').title = '最近一次测速：中位 ' + bench.medianMs + 'ms' +
          (bench.tokensPerSec ? ' · ' + bench.tokensPerSec + ' tok/s' : '');
      }
      $('llmHint').textContent = hint;
    }
  }

  function loadGlobalStats() {
    U.sendMessage({ type: 'cyp:cache:stats' }).then(function (res) {
      if (!res) return;
      $('statToday').textContent = res.dayBlocks || 0;
      $('statTotal').textContent = res.totalBlocks || 0;
      if (res.bench) {
        bench = res.bench;
        if (settings) renderLLM();
      }
    });
  }

  function loadPageStats() {
    if (!tab || tab.id === undefined) return;
    EXT.tabs.sendMessage(tab.id, { type: 'cyp:page:stats' }, function (res) {
      void (EXT.runtime.lastError);
      if (!res) {
        $('statHidden').textContent = '0';
        $('pageActions').classList.add('hidden');
        if (siteId !== 'generic') {
          $('llmNotice').classList.remove('hidden');
          $('llmNotice').textContent = '这个页面还没注入脚本，刷新一下就好。';
        }
        return;
      }
      $('pageActions').classList.remove('hidden');
      $('statHidden').textContent = res.hidden || 0;
      if (res.llmDisabled) {
        $('llmNotice').classList.remove('hidden');
        $('llmNotice').textContent = 'LLM 已暂停：' + res.llmDisabled;
      } else {
        $('llmNotice').classList.add('hidden');
      }
    });
  }

  function checkGenericRegistration(cb) {
    var origin = currentOrigin();
    if (!origin || !EXT.scripting || !EXT.scripting.getRegisteredContentScripts) {
      cb(false);
      return;
    }
    var id = 'cyp-generic-' + U.hash(origin);
    EXT.scripting.getRegisteredContentScripts(function (list) {
      void (EXT.runtime.lastError);
      var found = (list || []).some(function (s) { return s.id === id; });
      cb(found);
    });
  }

  function enableGeneric() {
    var origin = currentOrigin();
    if (!origin) {
      toast('此页面不支持通用净化', true);
      return;
    }
    EXT.permissions.request({ origins: [origin + '/*'] }, function (granted) {
      void (EXT.runtime.lastError);
      if (!granted) {
        toast('未授予该站点权限', true);
        return;
      }
      var id = 'cyp-generic-' + U.hash(origin);
      var register = function (done) {
        EXT.scripting.getRegisteredContentScripts(function (list) {
          void (EXT.runtime.lastError);
          var exists = (list || []).some(function (s) { return s.id === id; });
          if (exists) {
            done();
            return;
          }
          EXT.scripting.registerContentScripts([
            {
              id: id,
              matches: [origin + '/*'],
              js: CONTENT_FILES,
              css: ['css/base.css'],
              runAt: 'document_idle',
              allFrames: false,
              persistAcrossSessions: true
            }
          ], function () {
            void (EXT.runtime.lastError);
            done();
          });
        });
      };
      register(function () {
        EXT.scripting.executeScript({ target: { tabId: tab.id }, files: CONTENT_FILES }, function () {
          void (EXT.runtime.lastError);
          var next = JSON.parse(JSON.stringify(settings));
          next.sites.generic.enabled = true;
          saveSettings(next);
          genericRegistered = true;
          toast('已为此站点启用，正在净化');
          setTimeout(function () {
            renderSite();
            renderLevel();
            renderQuickToggles();
            loadPageStats();
          }, 500);
        });
      });
    });
  }

  function bind() {
    $('master').addEventListener('change', function (e) {
      setValue('global.enabled', e.target.checked);
      renderSite();
    });

    Array.prototype.forEach.call(document.querySelectorAll('#levelSeg button'), function (btn) {
      btn.addEventListener('click', function () {
        setValue('sites.' + siteId + '.level', btn.dataset.level);
        renderLevel();
      });
    });

    $('siteEnabled').addEventListener('change', function (e) {
      setValue('sites.' + siteId + '.enabled', e.target.checked);
      renderSite();
    });

    $('rescan').addEventListener('click', function () {
      EXT.tabs.sendMessage(tab.id, { type: 'cyp:page:rescan' }, function () {
        void (EXT.runtime.lastError);
        toast('已重新扫描');
        setTimeout(loadPageStats, 600);
      });
    });

    $('reveal').addEventListener('click', function () {
      EXT.tabs.sendMessage(tab.id, { type: 'cyp:page:reset' }, function () {
        void (EXT.runtime.lastError);
        toast('已恢复本页内容');
        setTimeout(loadPageStats, 300);
      });
    });

    $('enableGeneric').addEventListener('click', enableGeneric);
    $('openOptions').addEventListener('click', function () {
      EXT.runtime.openOptionsPage();
      window.close();
    });
    $('openLlm').addEventListener('click', function () {
      EXT.tabs.create({ url: EXT.runtime.getURL('src/ui/options.html#llm') });
      window.close();
    });
    $('openLog').addEventListener('click', function (e) {
      e.preventDefault();
      EXT.tabs.create({ url: EXT.runtime.getURL('src/ui/options.html#log') });
      window.close();
    });
  }

  function init() {
    $('ver').textContent = 'v' + CYP.VERSION;
    EXT.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      tab = tabs && tabs[0];
      if (!tab || !tab.url) {
        $('siteName').textContent = '无法读取当前页面';
        return;
      }
      var host = '';
      try { host = new URL(tab.url).hostname; } catch (e) { host = ''; }
      siteId = siteFor(host);

      CYP.store.loadSettings().then(function (loaded) {
        settings = loaded;
        renderSite();
        renderLevel();
        renderQuickToggles();
        renderLLM();
        loadGlobalStats();

        checkGenericRegistration(function (registered) {
          genericRegistered = registered;
          if (siteId === 'generic') {
            $('genericBox').classList.toggle('hidden', registered);
            if (registered) {
              var next = JSON.parse(JSON.stringify(settings));
              if (!next.sites.generic.enabled) {
                next.sites.generic.enabled = true;
                saveSettings(next);
              }
            }
          } else {
            $('genericBox').classList.add('hidden');
          }
          renderSite();
          loadPageStats();
        });
      });
    });
    bind();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
