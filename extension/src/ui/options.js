/* Options controller: renders the whole settings surface from CYP.SCHEMA so new
   fields only need to be declared once (in defaults.js). */
(function () {
  'use strict';
  var CYP = globalThis.CYP;
  var U = CYP.util;
  var LEX = CYP.LEX;

  var settings = null;
  var sectionId = 'general';
  var saveTimer = null;
  var renderToken = 0;

  var SECTION_HINTS = {
    general: '总开关与全局口径。灵敏度越高，同样的证据越容易触发屏蔽。',
    x: '时间线与推文详情。账号标记和 NSFW 要平台自己渲染标记才会命中。',
    bilibili: '推荐流、排行榜、评论区、播放页分开处理。',
    xiaohongshu: '笔记与评论分开：卖课、软广、辱骂、极端各有开关。',
    discord: '只清理服务器频道，Bot 标签是最稳的机器人信号。',
    reddit: '新旧两套界面都认；NSFW 走帖子属性与标签。',
    youtube: '推荐流、Shorts 与信息流广告位；播放器内插播不动，免得影响播放。',
    tiktok: '网页版结构不稳，识别以 data-e2e 属性为准，必要时让模型兜底。',
    generic: '默认关闭。在 popup 里对具体站点授权后，才会用这套规则。',
    llm: '只把拿不准的文本发给你的模型端点，Key 存在本机，同一段文本不重复计费。',
    custom: '名单优先级最高：黑名单直接屏蔽，白名单直接放行，自定义词参与评分。',
    log: '最近 300 条判定，标了来源：规则 / 模型 / 缓存 / 演练。',
    about: '版本、隐私与备份。'
  };

  function $(id) {
    return document.getElementById(id);
  }

  function h(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  function toast(msg, isErr) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.toggle('toast--err', !!isErr);
    t.classList.add('is-on');
    clearTimeout(t._timer);
    t._timer = setTimeout(function () { t.classList.remove('is-on'); }, 2800);
  }

  function mountOut(field, out) {
    if (field.classList && field.classList.contains('field--action') && field.parentNode) {
      field.parentNode.appendChild(out);
    } else {
      field.appendChild(out);
    }
  }

  /* ------------------------------------------------------------- persistence */
  function setValue(path, value) {
    U.setPath(settings, path, value);
    scheduleSave();
  }

  function scheduleSave() {
    var el = $('saveState');
    el.textContent = '保存中…';
    el.classList.add('is-busy');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      CYP.store.saveSettings(settings).then(function () {
        el.textContent = '已保存';
        el.classList.remove('is-busy');
      }).catch(function () {
        el.textContent = '保存失败';
        el.classList.remove('is-busy');
      });
    }, 320);
  }

  /* --------------------------------------------------------------- widgets */
  function fieldShell(label, hint) {
    var field = h('div', 'field');
    var text = h('div', 'field__text');
    text.appendChild(h('div', 'field__label', label));
    if (hint) text.appendChild(h('div', 'field__hint', hint));
    field.appendChild(text);
    var control = h('div', 'field__control');
    field.appendChild(control);
    return { field: field, text: text, control: control };
  }


  function renderSwitch(item) {
    var value = !!U.getPath(settings, item.path);
    var shell = fieldShell(item.label, item.hint);
    var label = h('label', 'sw');
    var input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = value;
    input.addEventListener('change', function () {
      setValue(item.path, input.checked);
    });
    label.appendChild(input);
    label.appendChild(document.createElement('i'));
    shell.control.appendChild(label);
    return shell.field;
  }

  function renderSlider(item) {
    var value = Number(U.getPath(settings, item.path));
    var shell = fieldShell(item.label, item.hint);
    var row = h('div', 'slider-row');
    var input = document.createElement('input');
    input.type = 'range';
    input.min = item.min;
    input.max = item.max;
    input.step = item.step || 1;
    input.value = value;
    var out = h('span', 'slider-val', value);
    input.addEventListener('input', function () {
      out.textContent = input.value;
      setValue(item.path, Number(input.value));
    });
    row.appendChild(input);
    row.appendChild(out);
    shell.control.appendChild(row);
    return shell.field;
  }

  function renderSelect(item) {
    var value = U.getPath(settings, item.path);
    var shell = fieldShell(item.label, item.hint);
    var select = document.createElement('select');
    var numeric = item.options.every(function (o) { return typeof o.value === 'number'; });
    item.options.forEach(function (o) {
      var opt = document.createElement('option');
      opt.value = String(o.value);
      opt.textContent = o.label;
      if (String(value) === String(o.value)) opt.selected = true;
      select.appendChild(opt);
    });
    select.addEventListener('change', function () {
      setValue(item.path, numeric ? Number(select.value) : select.value);
    });
    shell.control.appendChild(select);
    return shell.field;
  }

  function renderNumber(item) {
    var value = Number(U.getPath(settings, item.path));
    var shell = fieldShell(item.label, item.hint);
    var input = document.createElement('input');
    input.type = 'number';
    if (item.min !== undefined) input.min = item.min;
    if (item.max !== undefined) input.max = item.max;
    input.value = value;
    input.addEventListener('change', function () {
      var n = Number(input.value);
      if (!isFinite(n)) return;
      if (item.min !== undefined) n = Math.max(item.min, n);
      if (item.max !== undefined) n = Math.min(item.max, n);
      input.value = n;
      setValue(item.path, n);
    });
    shell.control.appendChild(input);
    return shell.field;
  }

  function renderText(item, isSecret) {
    var value = U.getPath(settings, item.path) || '';
    var shell = fieldShell(item.label, item.hint);
    var input = document.createElement('input');
    input.type = isSecret ? 'password' : 'text';
    if (item.placeholder) input.placeholder = item.placeholder;
    input.value = value;
    input.dataset.path = item.path;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.addEventListener('input', function () {
      setValue(item.path, input.value);
      if (item.path === 'llm.baseUrl') syncProviderPicker();
    });
    shell.control.appendChild(input);
    return shell.field;
  }

  function normalizeUrl(u) {
    return String(u || '').trim().replace(/\/+$/, '').toLowerCase();
  }

  function providerFor(baseUrl) {
    var list = CYP.PROVIDERS || [];
    var target = normalizeUrl(baseUrl);
    for (var i = 0; i < list.length; i++) {
      if (normalizeUrl(list[i].baseUrl) === target) return list[i];
    }
    return null;
  }

  function providerNote(p) {
    if (!p) return '自己填地址和模型名，任何 OpenAI 兼容端点都行。';
    return p.note || '默认模型已填好，可以改。';
  }

  function setInputValue(path, value) {
    var input = document.querySelector('input[data-path="' + path + '"]');
    if (input) input.value = value;
  }

  /* Keep the preset dropdown honest when the address is edited by hand. */
  function syncProviderPicker() {
    var select = document.querySelector('select[aria-label="服务商预设"]');
    if (!select) return;
    var p = providerFor(settings.llm.baseUrl);
    select.value = p ? p.id : 'custom';
    var field = select.closest('.field');
    var note = field && field.querySelector('.provider-note');
    if (note) note.textContent = providerNote(p);
  }

  function renderProvider(item) {
    var shell = fieldShell(item.label, item.hint);
    var current = providerFor(settings.llm.baseUrl);
    var select = document.createElement('select');
    select.setAttribute('aria-label', item.label);

    (CYP.PROVIDERS || []).forEach(function (p) {
      var opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.label;
      select.appendChild(opt);
    });
    var custom = document.createElement('option');
    custom.value = 'custom';
    custom.textContent = '自定义端点';
    select.appendChild(custom);
    select.value = current ? current.id : 'custom';

    var note = h('div', 'field__hint provider-note', providerNote(current));
    shell.text.appendChild(note);

    select.addEventListener('change', function () {
      var picked = null;
      (CYP.PROVIDERS || []).forEach(function (p) {
        if (p.id === select.value) picked = p;
      });
      if (!picked) {
        note.textContent = providerNote(null);
        return;
      }
      settings.llm.baseUrl = picked.baseUrl;
      settings.llm.model = picked.models[0];
      scheduleSave();
      setInputValue('llm.baseUrl', picked.baseUrl);
      setInputValue('llm.model', picked.models[0]);
      note.textContent = providerNote(picked);
      toast('已切到 ' + picked.label);
    });

    shell.control.appendChild(select);
    return shell.field;
  }

  function renderTags(item, isTerms) {
    var field = h('div', 'field field--stack');
    var text = h('div', 'field__text');
    text.appendChild(h('div', 'field__label', item.label));
    if (item.hint) text.appendChild(h('div', 'field__hint', item.hint));
    field.appendChild(text);

    var area = document.createElement('textarea');
    var value = U.getPath(settings, item.path) || [];
    if (isTerms) {
      area.value = value.map(function (t) {
        return [t.text || t, t.cat || 'spam', t.tier || 2].join(' | ');
      }).join('\n');
      area.placeholder = '例如：\nXX定投 | spam | 1\n某UP主 | ai | 1';
    } else {
      area.value = value.join('\n');
      area.placeholder = '每行一个';
    }
    area.addEventListener('input', function () {
      var lines = area.value.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
      if (isTerms) {
        var terms = lines.map(function (line) {
          var parts = line.split('|').map(function (p) { return p.trim(); });
          return {
            text: parts[0] || '',
            cat: (parts[1] || 'spam').toLowerCase(),
            tier: Number(parts[2]) || 2
          };
        }).filter(function (t) { return t.text; });
        setValue(item.path, terms);
      } else {
        setValue(item.path, lines);
      }
    });
    field.appendChild(area);
    return field;
  }

  function renderTagsSelect(item) {
    var value = U.getPath(settings, item.path) || [];
    var field = h('div', 'field field--stack');
    var text = h('div', 'field__text');
    text.appendChild(h('div', 'field__label', item.label));
    if (item.hint) text.appendChild(h('div', 'field__hint', item.hint));
    field.appendChild(text);
    var group = h('div', 'pill-group');
    item.options.forEach(function (o) {
      var pill = h('label', 'pill');
      var input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = value.indexOf(o.value) !== -1;
      input.addEventListener('change', function () {
        var next = (U.getPath(settings, item.path) || []).slice();
        var idx = next.indexOf(o.value);
        if (input.checked && idx === -1) next.push(o.value);
        if (!input.checked && idx !== -1) next.splice(idx, 1);
        pill.classList.toggle('is-on', input.checked);
        setValue(item.path, next);
      });
      pill.classList.toggle('is-on', input.checked);
      pill.appendChild(input);
      pill.appendChild(document.createTextNode(o.label));
      group.appendChild(pill);
    });
    field.appendChild(group);
    return field;
  }

  /* --------------------------------------------------------------- actions */
  function originPattern(url) {
    try {
      var u = new URL(url);
      if (!/^https?:$/.test(u.protocol)) return '';
      return u.origin + '/*';
    } catch (e) {
      return '';
    }
  }

  function requestOrigin(pattern, cb) {
    if (!pattern || !chrome.permissions) {
      cb(false);
      return;
    }
    chrome.permissions.request({ origins: [pattern] }, function (granted) {
      void (chrome.runtime.lastError);
      cb(!!granted);
    });
  }

  function ensureLlmPermission(cb) {
    var pattern = originPattern(settings.llm.baseUrl);
    if (!pattern) {
      cb(false, '接口地址无效');
      return;
    }
    requestOrigin(pattern, function (granted) {
      cb(granted, granted ? '' : '未授权接口域名，请求可能被浏览器拦截');
    });
  }

  function errorText(err) {
    if (!err) return '未知错误';
    return String(err.code || 'error') + (err.message ? ' ' + String(err.message).slice(0, 160) : '');
  }

  function renderBench(out, results) {
    out.textContent = '';
    var wrap = h('div', 'bench');
    var head = h('div', 'bench__row bench__head');
    head.appendChild(h('span', 'bench__model', '模型'));
    head.appendChild(h('span', 'bench__num', '中位'));
    head.appendChild(h('span', 'bench__num', '吞吐'));
    head.appendChild(h('span', 'bench__num', ''));
    wrap.appendChild(head);

    results.forEach(function (r) {
      var row = h('div', 'bench__row');
      row.appendChild(h('span', 'bench__model', r.model));
      row.appendChild(h('span', 'bench__num', r.ok ? r.medianMs + 'ms' : '失败'));
      row.appendChild(h('span', 'bench__num', r.ok && r.tokensPerSec ? r.tokensPerSec + ' t/s' : '—'));
      if (r.ok) {
        var btn = h('button', 'btn', '选用');
        btn.type = 'button';
        btn.addEventListener('click', function () {
          settings.llm.model = r.model;
          scheduleSave();
          setInputValue('llm.model', r.model);
          toast('模型已换成 ' + r.model);
        });
        row.appendChild(btn);
      } else {
        row.appendChild(h('span', 'bench__err', errorText(r.error)));
      }
      wrap.appendChild(row);
    });
    out.appendChild(wrap);
  }

  var ACTIONS = {
    'llm.test': function (item, field) {
      var out = h('div', 'action-out', '请求中…');
      mountOut(field, out);
      ensureLlmPermission(function (granted, warn) {
        if (!granted) {
          out.textContent = warn || '未授权接口域名';
          return;
        }
        U.sendMessage({ type: 'cyp:llm:test', overrides: settings.llm }).then(function (res) {
          if (!res) {
            out.textContent = '后台无响应，请重新加载扩展后再试。';
            return null;
          }
          if (!res.ok) {
            out.textContent = '判定失败：' + errorText(res.error);
            return null;
          }
          var verdict = res.sample && res.sample.v ? res.sample.v : 'ok';
          out.textContent = '判定通过 · ' + verdict + ' · ' + res.ms + 'ms\n正在测速…';
          return U.sendMessage({
            type: 'cyp:llm:bench',
            overrides: settings.llm,
            models: [settings.llm.model],
            rounds: 3
          }).then(function (bench) {
            if (bench && bench.error) {
              out.textContent = '判定通过 · ' + res.ms + 'ms\n测速失败：' + errorText(bench.error);
              return;
            }
            var r = bench && bench.results && bench.results[0];
            if (!r) {
              out.textContent = '判定通过 · ' + res.ms + 'ms\n测速失败：后台无响应';
              return;
            }
            if (!r.ok) {
              out.textContent = '判定通过 · ' + res.ms + 'ms\n测速失败：' + errorText(r.error);
              return;
            }
            out.textContent = [
              '判定通过 · ' + verdict + ' · ' + res.ms + 'ms',
              '测速 3 次 · 中位 ' + r.medianMs + 'ms' + (r.tokensPerSec ? ' · ' + r.tokensPerSec + ' tok/s' : ''),
              '明细 ' + r.rounds.join(' / ') + ' ms'
            ].join('\n');
          });
        });
      });
    },
    'llm.race': function (item, field) {
      var out = h('div', 'action-out', '');
      mountOut(field, out);
      var provider = providerFor(settings.llm.baseUrl);
      var models = provider ? provider.models.slice(0, 4) : [settings.llm.model];
      models = models.filter(Boolean);
      if (!models.length) {
        out.textContent = '先填一个模型名，或先选一个服务商预设。';
        return;
      }
      ensureLlmPermission(function (granted, warn) {
        if (!granted) {
          out.textContent = warn || '未授权接口域名';
          return;
        }
        out.textContent = '测速中（每个模型 2 次）：' + models.join(' / ') + '…';
        U.sendMessage({
          type: 'cyp:llm:bench',
          overrides: settings.llm,
          models: models,
          rounds: 2
        }).then(function (res) {
          if (res && res.error) {
            out.textContent = '测速失败：' + errorText(res.error);
            return;
          }
          if (!res || !res.results || !res.results.length) {
            out.textContent = '后台无响应，请重新加载扩展后再试。';
            return;
          }
          renderBench(out, res.results);
        });
      });
    },
    'llm.grant': function (item, field) {
      var out = h('div', 'action-out', '');
      mountOut(field, out);
      ensureLlmPermission(function (granted, warn) {
        out.textContent = granted ? '已授权 ' + originPattern(settings.llm.baseUrl) : warn || '未授权';
      });
    },
    'cache.stats': function (item, field) {
      var out = h('div', 'action-out', '读取中…');
      mountOut(field, out);
      U.sendMessage({ type: 'cyp:cache:stats' }).then(function (res) {
        out.textContent = res ? JSON.stringify(res, null, 2) : '后台无响应';
      });
    },
    'cache.clear': function (item, field) {
      var out = h('div', 'action-out', '');
      mountOut(field, out);
      U.sendMessage({ type: 'cyp:cache:clear' }).then(function () {
        out.textContent = '缓存已清空';
        refreshStats();
      });
    },
    'log.clear': function (item, field) {
      var out = h('div', 'action-out', '');
      mountOut(field, out);
      U.sendMessage({ type: 'cyp:log:clear' }).then(function () {
        out.textContent = '日志已清空';
        if (sectionId === 'log') renderSection('log');
      });
    },
    'settings.export': function (item, field) {
      var blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'clean-your-platform-settings.json';
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      var out = h('div', 'action-out', '已导出设置文件');
      mountOut(field, out);
    },
    'settings.import': function () {
      $('fileInput').click();
    },
    'settings.reset': function () {
      if (!window.confirm('恢复默认设置？自定义名单与日志不受影响。')) return;
      settings = CYP.store.defaults();
      scheduleSave();
      renderSection(sectionId);
      refreshStats();
      toast('已恢复默认设置');
    }
  };

  /* ----------------------------------------------------------------- items */
  function renderItem(item) {
    if (item.type === 'group') {
      var group = h('div', 'group');
      if (item.title) group.appendChild(h('div', 'group__title', item.title));
      item.items.forEach(function (child) {
        group.appendChild(renderItem(child));
      });
      return group;
    }

    switch (item.type) {
      case 'switch':
        return renderSwitch(item);
      case 'slider':
        return renderSlider(item);
      case 'select':
        return renderSelect(item);
      case 'number':
        return renderNumber(item);
      case 'text':
        return renderText(item, false);
      case 'password':
        return renderText(item, true);
      case 'provider':
        return renderProvider(item);
      case 'tags':
        return renderTags(item, false);
      case 'terms':
        return renderTags(item, true);
      case 'tags-select':
        return renderTagsSelect(item);
      case 'action': {
        var field = h('div', item.hint ? 'field field--stack' : 'field field--stack field--action');
        if (item.hint) {
          var text = h('div', 'field__text');
          text.appendChild(h('div', 'field__hint', item.hint));
          field.appendChild(text);
        }
        var btn = h('button', 'btn', item.label);
        btn.type = 'button';
        if (item.title) btn.title = item.title;
        btn.addEventListener('click', function () {
          var fn = ACTIONS[item.action];
          if (fn) fn(item, field);
        });
        var wrap = h('div');
        wrap.style.display = 'flex';
        wrap.appendChild(btn);
        field.appendChild(wrap);
        return field;
      }
      default:
        return h('div', 'hint', '未知控件：' + item.type);
    }
  }

  /* ------------------------------------------------------------------- log */
  function renderLogSection(section) {
    return CYP.store.readLog().then(function (log) {
      var tools = h('div', 'log-tools');
      var filter = document.createElement('select');
      filter.style.width = '160px';
      var cats = ['all', 'ad', 'spam', 'scam', 'bot', 'nsfw', 'abuse', 'sexual', 'politics', 'ai', 'author', 'learned'];
      cats.forEach(function (c) {
        var o = document.createElement('option');
        o.value = c;
        o.textContent = c === 'all' ? '全部类别' : (LEX.reasons[c] || c);
        filter.appendChild(o);
      });
      var refresh = h('button', 'btn', '刷新');
      refresh.addEventListener('click', function () { renderSection('log'); });
      var clear = h('button', 'btn btn--danger', '清空日志');
      clear.addEventListener('click', function () {
        U.sendMessage({ type: 'cyp:log:clear' }).then(function () {
          renderSection('log');
        });
      });
      tools.appendChild(filter);
      tools.appendChild(refresh);
      tools.appendChild(clear);

      var list = h('div', 'log-list');
      var renderRows = function () {
        list.textContent = '';
        var cat = filter.value;
        var rows = log.filter(function (e) { return cat === 'all' || e.cat === cat; });
        if (!rows.length) {
          list.appendChild(h('div', 'empty', '暂无记录。浏览一会儿再回来。'));
          return;
        }
        rows.slice(0, 200).forEach(function (e) {
          var row = h('div', 'log-row');
          var d = new Date(e.t);
          row.appendChild(h('div', 'log-row__time', d.toLocaleString('zh-CN', {
            month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
          })));
          row.appendChild(h('div', 'log-row__cat', LEX.reasons[e.cat] || e.cat || '—'));
          var textCell = h('div', 'log-row__text', e.text || '（无文本）');
          textCell.title = (e.terms || []).join(' / ');
          row.appendChild(textCell);
          var meta = (e.site || '') + ' · ' + (e.src || '') + (e.score ? ' · ' + e.score : '');
          row.appendChild(h('div', 'log-row__meta', meta));
          list.appendChild(row);
        });
      };
      filter.addEventListener('change', renderRows);
      renderRows();

      var frag = document.createDocumentFragment();
      frag.appendChild(tools);
      frag.appendChild(list);
      void section;
      return frag;
    });
  }

  /* ----------------------------------------------------------------- about */
  function renderAbout() {
    var frag = document.createDocumentFragment();
    var grid = h('div', 'about-grid');

    var make = function (title, body) {
      var card = h('div', 'about-card');
      card.appendChild(h('b', null, title));
      card.appendChild(document.createTextNode(body));
      return card;
    };

    grid.appendChild(make('判定层级', '名单 → 平台标记 → 词库评分 → 模型。哪层命中都折叠。'));
    grid.appendChild(make('隐私', '开启模型识别后，只发拿不准的文本；@ 与链接可脱敏。Key 存在本机。'));
    grid.appendChild(make('成本控制', '命中缓存不重复请求；同一个作者被模型拦两次就转本地规则；每日预算用完退回纯规则。'));
    grid.appendChild(make('误伤处理', '占位条上点“显示”计一次负面反馈，同一词条累计 3 次后淡出。'));
    grid.appendChild(make('兼容', 'Chrome / Edge（Manifest V3）。其他 Chromium 内核未逐一测试。'));
    grid.appendChild(make('快捷键', 'Alt+Shift+C 打开设置，Alt+Shift+R 恢复本页。'));

    frag.appendChild(grid);
    return frag;
  }

  /* ------------------------------------------------------------------ shell */
  function renderNav() {
    var nav = $('nav');
    nav.textContent = '';
    var groups = { x: '站点', llm: '系统' };
    CYP.SCHEMA.forEach(function (section) {
      if (groups[section.id]) nav.appendChild(h('div', 'nav__group', groups[section.id]));
      var btn = h('button', 'nav-item');
      btn.type = 'button';
      btn.dataset.id = section.id;
      btn.appendChild(document.createTextNode(section.title));
      if (section.id === sectionId) btn.classList.add('is-active');
      btn.addEventListener('click', function () {
        history.replaceState(null, '', '#' + section.id);
        renderSection(section.id);
      });
      nav.appendChild(btn);
    });
  }

  function renderSection(id) {
    var section = null;
    for (var i = 0; i < CYP.SCHEMA.length; i++) {
      if (CYP.SCHEMA[i].id === id) section = CYP.SCHEMA[i];
    }
    if (!section) section = CYP.SCHEMA[0];
    sectionId = section.id;

    $('pageTitle').textContent = section.title;
    $('pageHint').textContent = SECTION_HINTS[section.id] || '';

    Array.prototype.forEach.call(document.querySelectorAll('.nav-item'), function (btn) {
      btn.classList.toggle('is-active', btn.dataset.id === section.id);
    });

    var panel = $('panel');
    panel.textContent = '';

    if (section.id === 'log') {
      var token = ++renderToken;
      renderLogSection(section).then(function (frag) {
        if (token !== renderToken) return;
        panel.appendChild(frag);
      });
      return;
    }
    if (section.id === 'about') {
      panel.appendChild(renderAbout());
      return;
    }

    section.items.forEach(function (item) {
      panel.appendChild(renderItem(item));
    });
  }

  function refreshStats() {
    U.sendMessage({ type: 'cyp:cache:stats' }).then(function (res) {
      if (!res) return;
      $('navDay').textContent = res.dayBlocks || 0;
      $('navTotal').textContent = res.totalBlocks || 0;
      $('navCache').textContent = res.entries || 0;
      $('navCalls').textContent = res.dayCalls || 0;
    });
  }

  function bindGlobal() {
    $('fileInput').addEventListener('change', function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var raw = JSON.parse(String(reader.result));
          settings = CYP.migrateSettings(raw);
          CYP.store.saveSettings(settings).then(function () {
            renderSection(sectionId);
            refreshStats();
            toast('设置已导入');
          });
        } catch (err) {
          toast('文件不是有效的设置 JSON', true);
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    document.addEventListener('keydown', function (e) {
      if (e.altKey && e.shiftKey && (e.key === 'C' || e.key === 'c')) {
        e.preventDefault();
        renderSection('general');
      }
    });
  }

  function init() {
    $('brandVer').textContent = CYP.VERSION;
    bindGlobal();
    CYP.store.loadSettings().then(function (loaded) {
      settings = loaded;
      var hash = (location.hash || '').replace('#', '');
      renderNav();
      renderSection(hash || 'general');
      refreshStats();
    });
    window.addEventListener('hashchange', function () {
      renderSection((location.hash || '').replace('#', '') || 'general');
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
