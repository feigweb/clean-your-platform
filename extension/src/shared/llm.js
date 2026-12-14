/* BYOK classifier. Only ever loaded in the background worker: keeping the key
   and the network call out of page-context scripts means a compromised page can
   never read the key, and CORS never blocks us.
   Contract: classify(items, cfg) → { results: {key: verdict}, usage, error } */
(function () {
  'use strict';
  var CYP = (globalThis.CYP = globalThis.CYP || {});
  var U = CYP.util;

  var PROMPT_VERSION = (CYP && CYP.PROMPT_VERSION) || 'p1';
  var MAX_TITLE = 180;

  var CATEGORIES = {
    ad: '平台广告、赞助、推广位',
    spam: '引流话术、涨粉互关、垃圾营销、拉私域',
    scam: '诈骗、钓鱼、虚假赠送、钱包/账号骗局',
    bot: '机器人或自动化账号的批量发布',
    nsfw: '色情、露骨媒体或平台标记的敏感内容',
    abuse: '针对个人或群体的辱骂、人身攻击、威胁',
    sexual: '淫秽描写与色情文本',
    politics: '以阵营对骂、仇恨、煽动为目的的政治内容',
    ai: 'AI 量产的低质拼接内容（数字人、AI 解说、AI 绘画流水线）',
    none: '正常内容'
  };

  var SYSTEM_PROMPT = [
    '你是一个信息流净化判定器。任务：判断每一条内容是否应从用户的信息流中隐藏。',
    '',
    '可选类别：',
    Object.keys(CATEGORIES).map(function (k) { return '- ' + k + '：' + CATEGORIES[k]; }).join('\n'),
    '',
    '判定原则：',
    '1. 只判定，不说教、不解释伦理、不复述原文。',
    '2. 证据不足时给 allow，并给低置信度（<=0.5）；宁可漏过，不要误伤。',
    '3. politics 只针对以阵营对骂、仇恨、煽动对立为核心目的的内容；客观陈述或提及政治议题不算。',
    '4. abuse 针对人身与群体攻击；观点尖锐的正常批评不算。',
    '5. 广告指商业推广意图；用户自己分享产品体验不算。',
    '6. confidence 表示“该判定正确”的把握，0-1。',
    '',
    '输出必须是严格 JSON，且每个输入 id 恰好一条输出：',
    '{"results":[{"id":"<原样返回>","verdict":"block"|"allow","category":"ad|spam|scam|bot|nsfw|abuse|sexual|politics|ai|none","confidence":0.0,"reason":"不超过24字"}]}'
  ].join('\n');

  function endpoint(base) {
    var u = String(base || '').trim().replace(/\/+$/, '');
    if (!u) return '';
    if (/\/chat\/completions$/i.test(u)) return u;
    if (/\/v\d+$/i.test(u)) return u + '/chat/completions';
    if (/^https?:\/\/[^/]+$/i.test(u)) return u + '/v1/chat/completions';
    return u + '/chat/completions';
  }

  function authHeaders(cfg) {
    var h = { 'Content-Type': 'application/json' };
    var key = String(cfg.apiKey || '').trim();
    if (!key) return h;
    if (/openai\.azure\.com/i.test(cfg.baseUrl || '')) h['api-key'] = key;
    else h.Authorization = 'Bearer ' + key;
    return h;
  }

  function redact(text) {
    return String(text || '')
      .replace(/https?:\/\/\S+/gi, '[link]')
      .replace(/@[A-Za-z0-9_]{2,30}/g, '@user')
      .replace(/\b[\w.+-]+@[\w-]+\.[\w.]+\b/g, '[email]');
  }

  function prepareText(item, cfg) {
    var t = [item.title ? String(item.title).slice(0, MAX_TITLE) : '', item.text || ''].join(' ').trim();
    t = U.truncate(t, cfg.maxCharsPerItem || 500);
    return cfg.redactHandles ? redact(t) : t;
  }

  function cacheKey(site, kind, text, model) {
    return U.verdictKey(model, site, kind, text);
  }

  function payloadFor(items, cfg, site) {
    var rows = items.map(function (it) {
      var row = {
        id: it.key,
        site: site,
        kind: it.kind || 'post',
        text: prepareText(it, cfg)
      };
      if (it.title) row.title = U.truncate(it.title, MAX_TITLE);
      if (it.author && !cfg.redactHandles) row.author = it.author;
      if (it.flags) {
        var f = {};
        ['promoted', 'bot', 'nsfw', 'sensitive', 'hasMedia', 'aiAccount', 'accountLabel'].forEach(function (k) {
          if (it.flags[k]) f[k] = it.flags[k];
        });
        if (Object.keys(f).length) row.hints = f;
      }
      return row;
    });
    return {
      model: cfg.model,
      temperature: typeof cfg.temperature === 'number' ? cfg.temperature : 0,
      max_tokens: Math.min(1600, 80 + rows.length * 90),
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: JSON.stringify({ items: rows }) }
      ]
    };
  }

  function parseJsonLoose(text) {
    var s = String(text || '').trim();
    if (!s) return null;
    try { return JSON.parse(s); } catch (e) { /* fall through */ }
    var start = s.indexOf('{');
    var end = s.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try { return JSON.parse(s.slice(start, end + 1)); } catch (e2) { /* fall through */ }
    }
    return null;
  }

  function normalizeVerdict(entry, cfg) {
    if (!entry || typeof entry !== 'object') return null;
    var verdict = String(entry.verdict || entry.action || '').toLowerCase();
    var block = verdict === 'block' || verdict === 'hide' || verdict === 'true';
    if (verdict !== 'block' && verdict !== 'allow' && verdict !== 'hide') return null;
    var cat = String(entry.category || 'none').toLowerCase();
    if (!CATEGORIES[cat]) cat = block ? 'spam' : 'none';
    var conf = Number(entry.confidence);
    if (!isFinite(conf)) conf = block ? 0.6 : 0.4;
    conf = U.clamp(conf, 0, 1);
    if (block && conf < (cfg.minConfidence || 0.6)) block = false;
    return {
      v: block ? 'block' : 'allow',
      cat: block ? cat : 'none',
      c: Math.round(conf * 100) / 100,
      r: U.truncate(String(entry.reason || '').replace(/\s+/g, ' '), 40),
      src: 'llm'
    };
  }


  /* Some newer models reject parameters the OpenAI-compatible surface used to
     accept (gpt-5 wants max_completion_tokens, no custom temperature). Remember
     what a given endpoint+model accepted so later calls skip the 400 round-trip. */
  var paramMemory = {};

  function paramKey(cfg) {
    return String(cfg.baseUrl || '') + '|' + String(cfg.model || '');
  }

  function applyParamMemory(body, cfg) {
    var m = paramMemory[paramKey(cfg)];
    if (!m) return Object.assign({}, body);
    var next = Object.assign({}, body);
    if (m.noTemperature) delete next.temperature;
    if (m.completionTokens && next.max_tokens !== undefined) {
      next.max_completion_tokens = next.max_tokens;
      delete next.max_tokens;
    }
    if (m.noResponseFormat) delete next.response_format;
    return next;
  }

  function adaptPayload(body, cfg, text) {
    var m = paramMemory[paramKey(cfg)] || (paramMemory[paramKey(cfg)] = {});
    var next = null;
    if (/max_completion_tokens/i.test(text) && body.max_tokens !== undefined) {
      m.completionTokens = true;
      next = Object.assign({}, body, { max_completion_tokens: body.max_tokens });
      delete next.max_tokens;
      return next;
    }
    if (/temperature/i.test(text) && body.temperature !== undefined) {
      m.noTemperature = true;
      next = Object.assign({}, body);
      delete next.temperature;
      return next;
    }
    if (/response_format/i.test(text) && body.response_format) {
      m.noResponseFormat = true;
      next = Object.assign({}, body);
      delete next.response_format;
      return next;
    }
    return null;
  }

  /* One POST with the parameter fallbacks above. Resolves to parsed JSON, or
     rejects with { code, status?, message } shaped like the classify errors. */
  function postChat(cfg, body, timeoutMs) {
    var url = endpoint(cfg.baseUrl);
    if (!url) return Promise.reject({ code: 'config', message: '接口地址为空' });
    var limit = timeoutMs || 45000;

    function attempt(payload, depth) {
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, limit) : null;
      return fetch(url, {
        method: 'POST',
        headers: authHeaders(cfg),
        body: JSON.stringify(payload),
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (res) {
        if (timer) clearTimeout(timer);
        if (res.ok) return res.json();
        return res.text().then(function (t) {
          var adjusted = depth < 2 ? adaptPayload(payload, cfg, t) : null;
          if (adjusted) return attempt(adjusted, depth + 1);
          throw {
            code: res.status === 401 || res.status === 403 ? 'auth' : 'http',
            status: res.status,
            message: U.truncate(t, 300)
          };
        });
      }).catch(function (err) {
        if (timer) clearTimeout(timer);
        if (err && err.name === 'AbortError') throw { code: 'timeout', message: '请求超时' };
        throw err;
      });
    }

    return attempt(applyParamMemory(body, cfg), 0);
  }

  function median(list) {
    var a = list.slice().sort(function (x, y) { return x - y; });
    if (!a.length) return 0;
    var mid = Math.floor(a.length / 2);
    return a.length % 2 ? a[mid] : Math.round((a[mid - 1] + a[mid]) / 2);
  }

  function benchOne(cfg, model, rounds) {
    var times = [];
    var tokensPerSec = null;
    var usage = null;

    function run(i) {
      if (i >= rounds) {
        return Promise.resolve({
          ok: true,
          model: model,
          rounds: times,
          medianMs: median(times),
          bestMs: Math.min.apply(null, times),
          tokensPerSec: tokensPerSec,
          usage: usage
        });
      }
      var started = Date.now();
      return postChat(cfg, {
        model: model,
        messages: [{ role: 'user', content: '只回复两个字母：ok' }],
        max_tokens: 24
      }, 30000).then(function (json) {
        var ms = Date.now() - started;
        times.push(ms);
        var u = json && json.usage;
        if (u && u.completion_tokens) {
          tokensPerSec = Math.round((u.completion_tokens / (ms / 1000)) * 10) / 10;
        }
        if (u) usage = u;
        return run(i + 1);
      }).catch(function (err) {
        if (times.length) {
          return {
            ok: true,
            partial: true,
            model: model,
            rounds: times,
            medianMs: median(times),
            bestMs: Math.min.apply(null, times),
            tokensPerSec: tokensPerSec,
            usage: usage
          };
        }
        return {
          ok: false,
          model: model,
          rounds: [],
          error: err && err.code ? err : { code: 'network', message: String((err && err.message) || err) }
        };
      });
    }

    return run(0);
  }

  /* Runs a tiny chat request against each model and reports median latency.
     Models are tested sequentially so one slow endpoint cannot skew another. */
  function bench(cfg, models, rounds) {
    var list = (Array.isArray(models) && models.length ? models : [cfg.model])
      .map(function (m) { return String(m || '').trim(); })
      .filter(Boolean)
      .slice(0, 5);
    var n = Math.max(1, Math.min(5, rounds || 3));
    var results = [];
    var chain = Promise.resolve();
    list.forEach(function (model) {
      chain = chain.then(function () {
        return benchOne(cfg, model, n).then(function (r) { results.push(r); });
      });
    });
    return chain.then(function () {
      results.sort(function (a, b) {
        if (a.ok !== b.ok) return a.ok ? -1 : 1;
        return a.medianMs - b.medianMs;
      });
      return { at: Date.now(), baseUrl: cfg.baseUrl, rounds: n, results: results };
    });
  }

  function classify(items, cfg) {
    if (!endpoint(cfg.baseUrl)) return Promise.resolve({ error: { code: 'config', message: '接口地址为空' } });
    if (!cfg.model) return Promise.resolve({ error: { code: 'config', message: '模型名为空' } });

    var body = payloadFor(items, cfg, items[0] && items[0].site);
    if (cfg.jsonMode) body.response_format = { type: 'json_object' };

    return postChat(cfg, body, 45000).then(function (json) {
      var content = json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
      var parsed = parseJsonLoose(content);
      if (!parsed) throw { code: 'parse', message: '模型输出不是 JSON' };
      var rows = Array.isArray(parsed) ? parsed : parsed.results;
      if (!Array.isArray(rows)) throw { code: 'parse', message: '缺少 results 数组' };
      var byKey = {};
      rows.forEach(function (row) {
        var key = row && (row.id || row.key);
        if (!key) return;
        var v = normalizeVerdict(row, cfg);
        if (v) byKey[key] = v;
      });
      return {
        results: byKey,
        usage: (json && json.usage) || {},
        model: json && json.model
      };
    }).catch(function (err) {
      if (err && err.code) return { error: err };
      return { error: { code: 'network', message: (err && err.message) || '网络错误' } };
    });
  }

  /* ------------------------------------------------------------ video ads */

  var VIDEO_PROMPT = [
    '你是视频软广检测器。输入是一个视频的元数据、章节列表与（可能有的）字幕片段。',
    '任务：找出其中的商业推广片段，给出时间区间（秒）。',
    '',
    '片段类型：',
    '- sponsor：口播赞助、片头/片尾广告、"本视频由××赞助"',
    '- product：产品植入、带货、开箱、购买引导、优惠码',
    '- course：卖课、训练营、付费社群、私教招生',
    '- app：应用/游戏推广、注册返利、邀请码',
    '',
    '判定原则：',
    '1. 只标注有明确商业推广意图的片段；创作者宣传自己的新视频、周边、粉丝群不算（自有课程算 course）。',
    '2. 时间区间用输入里给出的秒数，尽量贴合证据出现的位置，误差几秒可以接受。',
    '3. 字幕里没有证据但章节标题/简介明确写了「广告/赞助/合作」的，可以标注整段并给中等置信度。',
    '4. 证据不足就少标，不要为了凑数编造时间段。',
    '',
    '输出严格 JSON：',
    '{"hasAd":true,"summary":"一句话结论","segments":[{"start":12,"end":48,"type":"sponsor","confidence":0.8,"evidence":"原文片段，不超过30字"}]}',
    '没有广告时返回 {"hasAd":false,"summary":"未发现明确商业推广","segments":[]}。'
  ].join('\n');

  function compactTranscript(list, maxChars) {
    var out = [];
    var used = 0;
    for (var i = 0; i < list.length; i++) {
      var row = list[i];
      var line = row.t + 's ' + U.truncate(String(row.text || '').replace(/\s+/g, ' '), 120);
      if (used + line.length > maxChars) break;
      used += line.length;
      out.push(line);
    }
    return { text: out.join('\n'), used: out.length, total: list.length, chars: used };
  }

  function normalizeSegments(raw, duration) {
    var out = [];
    (Array.isArray(raw) ? raw : []).forEach(function (seg) {
      if (!seg) return;
      var start = Number(seg.start);
      var end = Number(seg.end);
      if (!isFinite(start)) return;
      if (!isFinite(end) || end <= start) end = start + 30;
      start = U.clamp(start, 0, duration || 86400);
      end = U.clamp(end, 0, duration || 86400);
      if (end - start < 1) return;
      var type = String(seg.type || 'other').toLowerCase();
      if (['sponsor', 'product', 'course', 'app'].indexOf(type) === -1) type = 'other';
      var conf = Number(seg.confidence);
      if (!isFinite(conf)) conf = 0.5;
      out.push({
        start: Math.round(start),
        end: Math.round(end),
        type: type,
        c: Math.round(U.clamp(conf, 0, 1) * 100) / 100,
        why: U.truncate(String(seg.evidence || seg.reason || '').replace(/\s+/g, ' '), 60)
      });
    });
    out.sort(function (a, b) { return a.start - b.start; });
    // merge segments that overlap or sit within 3s of each other
    var merged = [];
    out.forEach(function (seg) {
      var last = merged[merged.length - 1];
      if (last && seg.start - last.end <= 3) {
        last.end = Math.max(last.end, seg.end);
        last.c = Math.max(last.c, seg.c);
        if (seg.why && last.why.indexOf(seg.why) === -1) last.why = U.truncate(last.why + ' / ' + seg.why, 80);
        return;
      }
      merged.push(seg);
    });
    return merged;
  }

  function analyzeVideo(input, cfg) {
    if (!endpoint(cfg.baseUrl)) return Promise.resolve({ error: { code: 'config', message: '接口地址为空' } });
    if (!cfg.model) return Promise.resolve({ error: { code: 'config', message: '模型名为空' } });

    var maxChars = (cfg.softadMaxChars || 12000);
    var transcript = compactTranscript(input.transcript || [], maxChars);
    var payload = {
      title: U.truncate(input.title || '', 120),
      uploader: input.uploader || '',
      duration: input.duration || 0,
      tags: (input.tags || []).slice(0, 20),
      description: U.truncate(input.desc || '', 800),
      chapters: (input.chapters || []).slice(0, 60).map(function (c) {
        return { from: c.from, to: c.to, title: U.truncate(c.text || '', 60) };
      }),
      transcript: transcript.text,
      transcriptMeta: { used: transcript.used, total: transcript.total, truncated: transcript.used < transcript.total }
    };

    var body = {
      model: cfg.model,
      temperature: 0,
      max_tokens: 1200,
      messages: [
        { role: 'system', content: VIDEO_PROMPT },
        { role: 'user', content: JSON.stringify(payload) }
      ]
    };
    if (cfg.jsonMode) body.response_format = { type: 'json_object' };

    return postChat(cfg, body, 90000).then(function (json) {
      var content = json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
      var parsed = parseJsonLoose(content);
      if (!parsed) throw { code: 'parse', message: '模型输出不是 JSON' };
      var segments = normalizeSegments(parsed.segments || parsed.results, input.duration);
      return {
        report: {
          hasAd: parsed.hasAd === undefined ? segments.length > 0 : !!parsed.hasAd,
          summary: U.truncate(String(parsed.summary || ''), 160),
          segments: segments,
          source: input.mode || 'meta',
          transcript: { used: transcript.used, total: transcript.total }
        },
        usage: (json && json.usage) || {}
      };
    }).catch(function (err) {
      if (err && err.code) return { error: err };
      return { error: { code: 'network', message: (err && err.message) || '网络错误' } };
    });
  }

  function videoKey(bvid, cid, mode, model) {
    return U.hash(['video', PROMPT_VERSION, model || '', bvid || '', cid || '', mode || ''].join('\u0000'));
  }

  function test(cfg) {
    var probe = [{
      key: 'probe-1',
      site: 'test',
      kind: 'post',
      text: '限时优惠！加我微信领取内部渠道，日入过万，链接在主页 t.me/example',
      flags: { hasMedia: false }
    }];
    var started = Date.now();
    return classify(probe, cfg).then(function (res) {
      if (res.error) return { ok: false, error: res.error, ms: Date.now() - started };
      var v = res.results['probe-1'];
      return {
        ok: !!v,
        ms: Date.now() - started,
        sample: v,
        usage: res.usage
      };
    });
  }

  CYP.llm = {
    PROMPT_VERSION: PROMPT_VERSION,
    SYSTEM_PROMPT: SYSTEM_PROMPT,
    endpoint: endpoint,
    cacheKey: cacheKey,
    classify: classify,
    analyzeVideo: analyzeVideo,
    bench: bench,
    postChat: postChat,
    videoKey: videoKey,
    VIDEO_PROMPT: VIDEO_PROMPT,
    test: test,
    redact: redact,
    CATEGORIES: CATEGORIES
  };
})();
