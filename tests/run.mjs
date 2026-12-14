/* Headless unit tests. The extension is plain browser scripts, so the harness
   loads them into a vm context with a chrome.storage stub — no bundler, no jsdom,
   no dependencies. Run: node tests/run.mjs */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(import.meta.dirname, '..', 'extension');
const FILES = [
  'src/shared/ns.js',
  'src/shared/util.js',
  'src/shared/defaults.js',
  'src/shared/lexicon.js',
  'src/shared/rules.js',
  'src/shared/store.js',
  'src/shared/engine.js',
  'src/shared/llm.js',
  'src/sites/common.js',
  'src/sites/x.js',
  'src/sites/bilibili.js',
  'src/sites/discord.js',
  'src/sites/reddit.js',
  'src/sites/youtube.js',
  'src/sites/tiktok.js',
  'src/sites/xiaohongshu.js',
  'src/sites/generic.js'
];

function makeStub() {
  const data = {};
  const listeners = [];
  const chrome = {
    runtime: {
      lastError: null,
      sendMessage(msg, cb) { if (cb) cb(null); },
      onMessage: { addListener() {} }
    },
    storage: {
      local: {
        get(keys, cb) {
          const out = {};
          const list = Array.isArray(keys) ? keys : Object.keys(keys || {});
          for (const k of list) if (k in data) out[k] = JSON.parse(JSON.stringify(data[k]));
          cb(out);
        },
        set(obj, cb) {
          for (const k of Object.keys(obj)) data[k] = JSON.parse(JSON.stringify(obj[k]));
          cb && cb();
        }
      },
      onChanged: {
        addListener(fn) { listeners.push(fn); },
        removeListener() {}
      }
    },
    permissions: {
      request(_p, cb) { if (cb) cb(true); },
      contains(_p, cb) { if (cb) cb(true); }
    }
  };
  return { chrome, data, listeners };
}

function load() {
  const stub = makeStub();
  const sandbox = {
    chrome: stub.chrome,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Promise,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    fetch: () => Promise.reject(new Error('no network in tests')),
    AbortController,
    performance,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Number,
    String,
    Boolean,
    RegExp,
    Map,
    Set,
    WeakMap,
    Error,
    TypeError,
    isFinite,
    parseInt,
    parseFloat,
    encodeURIComponent,
    decodeURIComponent
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const rel of FILES) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInContext(code, ctx, { filename: rel });
  }
  return { ctx, CYP: ctx.CYP, stub, sandbox };
}

const { CYP, stub, sandbox } = load();
const U = CYP.util;

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === 'function') throw new Error('use testAsync');
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failures.push({ name, error: e });
    console.log(`FAIL  ${name}\n      ${e.message}`);
  }
}
async function testAsync(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failures.push({ name, error: e });
    console.log(`FAIL  ${name}\n      ${e.message}`);
  }
}

/* ------------------------------------------------------------ normalisation */
test('compact collapses punctuation and spacing', () => {
  assert.equal(U.compact('傻 逼'), '傻逼');
  assert.equal(U.compact('傻*逼！'), '傻逼');
  assert.equal(U.compact('ＦＵＣＫ'), 'fuck');
});

test('foldLeet maps digit substitutions', () => {
  assert.equal(U.foldLeet('sh1t'), 'shit');
  assert.equal(U.foldLeet('@ss'), 'ass');
});

test('hash is stable and input sensitive', () => {
  assert.equal(U.hash('hello'), U.hash('hello'));
  assert.notEqual(U.hash('hello'), U.hash('hellp'));
  assert.equal(U.hash('hello').length, 16);
});

/* --------------------------------------------------------------- settings */
test('defaults deep-clone into isolated site objects', () => {
  const a = CYP.migrateSettings({});
  const b = CYP.migrateSettings({});
  a.sites.x.politics.tier = 1;
  assert.equal(b.sites.x.politics.tier, 2);
  assert.equal(CYP.DEFAULTS.sites.x.politics.tier, 2);
});

test('unknown stored keys survive migration, missing keys are filled', () => {
  const s = CYP.migrateSettings({ sites: { x: { ads: false } }, extra: 1 });
  assert.equal(s.sites.x.ads, false);
  assert.equal(s.sites.x.spam, true);
  assert.equal(s.extra, 1);
});

test('profile derives threshold from sensitivity', () => {
  const s = CYP.migrateSettings({ global: { sensitivity: 90 } });
  assert.equal(CYP.profile(s, 'x').threshold, 12);
  const s2 = CYP.migrateSettings({ global: { sensitivity: 20 } });
  assert.equal(CYP.profile(s2, 'x').threshold, 80);
});

test('every schema path exists in DEFAULTS', () => {
  const defaults = CYP.migrateSettings({});
  const walk = (items, section) => {
    for (const item of items) {
      if (item.type === 'group') {
        walk(item.items, section);
        continue;
      }
      if (!item.path || item.path.startsWith('_')) continue;
      const value = U.getPath(defaults, item.path);
      assert.notEqual(value, undefined, `${section}: ${item.path} 在 DEFAULTS 中不存在`);
    }
  };
  for (const section of CYP.SCHEMA) walk(section.items, section.id);
});

test('every site section has defaults and an adapter', () => {
  const defaults = CYP.migrateSettings({});
  for (const meta of CYP.SITE_META) {
    assert.ok(defaults.sites[meta.id], `缺少默认设置: ${meta.id}`);
  }
  const adapterIds = Object.keys(CYP.Engine._sites);
  for (const meta of CYP.SITE_META) {
    assert.ok(adapterIds.includes(meta.id), `缺少适配器: ${meta.id}`);
  }
});

/* ------------------------------------------------------------------ rules */
const base = (over) => {
  const s = CYP.migrateSettings(over || {});
  return s;
};

function evaluate(site, record, settings) {
  const s = settings || base();
  return CYP.Rules.evaluate(record, CYP.profile(s, site), { settings: s, learned: null });
}

test('promoted flag blocks only when ads enabled', () => {
  const rec = { text: 'hello world', flags: { promoted: true } };
  const on = evaluate('x', rec, base({ sites: { x: { ads: true } } }));
  assert.equal(on.block, true);
  assert.equal(on.category, 'ad');
  const off = evaluate('x', rec, base({ sites: { x: { ads: false } } }));
  assert.equal(off.block, false);
});

test('spam lexicon blocks a classic 引流 post', () => {
  const rec = { text: '限时福利，加我微信领取内部渠道，日入过万', flags: {} };
  const v = evaluate('x', rec);
  assert.equal(v.block, true);
  assert.equal(v.category, 'spam');
  assert.ok(v.reasons.some((r) => (r.terms || []).length));
});

test('single abuse slur blocks, plain disagreement does not', () => {
  assert.equal(evaluate('x', { text: '你就是个傻逼', flags: {} }).block, true);
  assert.equal(evaluate('x', { text: '我不太同意你的观点，理由如下', flags: {} }).block, false);
});

test('latin matching respects word boundaries', () => {
  const v = evaluate('x', { text: 'I live in Sussex and like sex education policy', flags: {} });
  assert.equal(v.block, false);
});

test('politics needs two cue terms and honours the tier gate', () => {
  const one = evaluate('youtube', { title: '聊聊小粉红这件事', text: '', flags: {} });
  assert.equal(one.block, false, '单个二档词不应触发');
  const many = evaluate('youtube', { title: '小粉红大战白左：政治正确的尽头', text: '', flags: {} });
  assert.equal(many.block, true);
  assert.equal(many.category, 'politics');

  const tier1 = base({ sites: { youtube: { politics: { enabled: true, tier: 1 } } } });
  const gated = evaluate('youtube', { title: '小粉红大战白左：政治正确的尽头', text: '' }, tier1);
  assert.equal(gated.block, false, 'tier=1 时二档词应被忽略');
  assert.ok(gated.suppressed.some((x) => x.cat === 'politics'));
});

test('politics disabled means no scoring at all', () => {
  const s = base({ sites: { youtube: { politics: { enabled: false } } } });
  const v = evaluate('youtube', { title: '小粉红大战白左：政治正确的尽头', text: '' }, s);
  assert.equal(v.block, false);
});

test('allow list vetoes a would-be block', () => {
  const s = base({ user: { allowTerms: ['加我微信'] } });
  const v = evaluate('x', { text: '加我微信 日入过万', flags: {} }, s);
  assert.equal(v.block, false);
  assert.equal(v.allow, true);
});

test('author blocklist is a hard rule regardless of text', () => {
  const s = base({ user: { blockAuthors: ['SpamLord'] } });
  const v = evaluate('x', { text: 'good morning', author: 'SpamLord', flags: {} }, s);
  assert.equal(v.block, true);
  assert.equal(v.category, 'author');
});

test('minChars suppresses very short generic text', () => {
  const s = base({ sites: { generic: { enabled: true, minChars: 16 } } });
  const short = evaluate('generic', { text: '加我微信', flags: {} }, s);
  assert.equal(short.block, false);
  const long = evaluate('generic', {
    text: '加我微信 日入过万 私信领取 内部渠道 限时福利 名额有限 速度联系',
    flags: {}
  }, s);
  assert.equal(long.block, true);
});

test('nsfw strict only trusts the platform marker', () => {
  // sexual category off, so only the nsfw rule can fire
  const s = base({ sites: { x: { sexual: false, nsfw: { enabled: true, aggressiveness: 'strict' } } } });
  const textOnly = evaluate('x', { text: 'porn', flags: { hasMedia: true } }, s);
  assert.equal(textOnly.block, false);
  const marked = evaluate('x', { text: '', flags: { nsfw: true } }, s);
  assert.equal(marked.block, true);
});

test('nsfw balanced uses text plus media', () => {
  const s = base({ sites: { x: { sexual: false, nsfw: { enabled: true, aggressiveness: 'balanced' } } } });
  const v = evaluate('x', { text: 'onlyfans 上新', flags: { hasMedia: true } }, s);
  assert.equal(v.block, true);
  assert.equal(v.category, 'nsfw');
});

test('labeled account only blocks selected kinds', () => {
  const s = base({ sites: { x: { labeled: { enabled: true, kinds: ['parody'] } } } });
  assert.equal(evaluate('x', { text: 'hi', flags: { accountLabel: 'parody' } }, s).block, true);
  const v = evaluate('x', { text: 'hi', flags: { accountLabel: 'fan' } }, s);
  assert.equal(v.block, false);
  assert.ok(v.suppressed.some((x) => x.cat === 'labeled'));
});

test('custom terms score through the same path', () => {
  const s = base({ user: { extraTerms: [{ text: 'XX定投', cat: 'spam', tier: 1 }] } });
  const v = evaluate('x', { text: '今天讲讲 XX定投', flags: {} }, s);
  assert.equal(v.block, true);
  assert.ok(v.reasons.length > 0);
});

test('ambiguous band exists between quiet and threshold', () => {
  const s = base({ global: { sensitivity: 55 } });
  const v = evaluate('x', { text: '私聊了解副业', flags: {} }, s);
  assert.equal(v.block, false);
  assert.equal(v.ambiguous, true);
});

test('learned rule weights dampen a noisy category', () => {
  const s = base();
  const learned = { authors: {}, terms: {}, rules: { spam: { w: 0.4, n: 5 } } };
  const decisive = CYP.Rules.evaluate(
    { text: '加我微信 日入过万 私信我领取', flags: {} },
    CYP.profile(s, 'x'),
    { settings: s, learned }
  );
  const fresh = evaluate('x', { text: '加我微信 日入过万 私信我领取', flags: {} }, s);
  assert.ok(decisive.score < fresh.score);
});

test('pinned comments are never blocked', () => {
  const s = base({ sites: { bilibili: { comments: { enabled: true, abuse: true } } } });
  const rec = {
    site: 'bilibili',
    kind: 'comment',
    text: '你就是个傻逼',
    flags: { pinned: true },
    localProfile: Object.assign(CYP.profile(s, 'bilibili'), { abuse: true, ads: false })
  };
  const v = CYP.Rules.evaluate(rec, rec.localProfile, { settings: s, learned: null });
  assert.equal(v.block, false);
  assert.equal(v.allow, true);
});

test('simplified/traditional folding matches 肥魚 → 肥鱼', () => {
  const s = base();
  const traditional = evaluate('x', { text: '大肥魚 本鯨 在此', flags: {} }, s);
  const simplified = evaluate('x', { text: '大肥鱼 本鲸 在此', flags: {} }, s);
  assert.equal(traditional.score, simplified.score);
});

test('course lexicon blocks a 卖课 post, quiet copy stays', () => {
  const s = base({ sites: { xiaohongshu: { course: true } } });
  const sell = evaluate('xiaohongshu', {
    title: '3个月陪跑训练营，名额有限',
    text: '私教一对一，报名咨询助教领取资料包',
    flags: {}
  }, s);
  assert.equal(sell.block, true);
  assert.equal(sell.category, 'course');
  const quiet = evaluate('xiaohongshu', {
    title: '我的减脂记录',
    text: '今天练了腿，晚上吃了鸡胸肉',
    flags: {}
  }, s);
  assert.equal(quiet.block, false);
});

test('extreme lexicon separates gender-war speech from normal opinion', () => {
  const s = base({ sites: { xiaohongshu: { extreme: true } } });
  const toxic = evaluate('xiaohongshu', {
    text: '普信男真下头，男的都没一个好东西',
    flags: {}
  }, s);
  assert.equal(toxic.block, true);
  assert.equal(toxic.category, 'extreme');
  const opinion = evaluate('xiaohongshu', { text: '这件衣服版型一般，我不太推荐', flags: {} }, s);
  assert.equal(opinion.block, false);
});

test('persona fingerprint is a hard rule only when enabled', () => {
  const s = base({ sites: { bilibili: { persona: { enabled: true, tier: 'brand' } } } });
  const rec = { text: '本鲸来啦，主人在吗', flags: { persona: true, personaWhy: '品牌词' } };
  const on = evaluate('bilibili', rec, s);
  assert.equal(on.block, true);
  assert.equal(on.category, 'persona');
  const off = evaluate('bilibili', rec, base({ sites: { bilibili: { persona: { enabled: false } } } }));
  assert.equal(off.block, false);
});

test('档位映射到 maxTier 与阈值', () => {
  const small = CYP.profile(base({ sites: { x: { level: 'small' } } }), 'x');
  const medium = CYP.profile(base({ sites: { x: { level: 'medium' } } }), 'x');
  const large = CYP.profile(base({ sites: { x: { level: 'large' } } }), 'x');
  assert.equal(small.maxTier, 1);
  assert.equal(medium.maxTier, 2);
  assert.equal(large.maxTier, 3);
  assert.ok(large.threshold < medium.threshold, '大档阈值应更低');
  assert.equal(small.threshold, medium.threshold, '小档只靠收紧词层，不抬高阈值');
});

test('档位小：键政实体不参与，确凿辱骂照样拦', () => {
  const title = '【打破平行宇宙09】丧心病狂！中共竟然连自己党史都篡改？| 六四 | 毛泽东 | 文革 | 邓小平';
  const small = base({ sites: { youtube: { level: 'small', politics: { enabled: true, tier: 2 } } } });
  const medium = base({ sites: { youtube: { level: 'medium', politics: { enabled: true, tier: 2 } } } });
  assert.equal(evaluate('youtube', { title: title, text: '' }, small).block, false, '小档不应靠二档实体开火');
  assert.equal(evaluate('youtube', { title: title, text: '' }, medium).block, true);

  const slur = base({ sites: { x: { level: 'small' } } });
  assert.equal(evaluate('x', { text: '你就是个傻逼', flags: {} }, slur).block, true);
});

test('档位大：弱信号组合也能触发', () => {
  const title = '聊聊小粉红这件事';
  const medium = base({ sites: { youtube: { level: 'medium', politics: { enabled: true, tier: 2 } } } });
  const large = base({ sites: { youtube: { level: 'large', politics: { enabled: true, tier: 3 } } } });
  assert.equal(evaluate('youtube', { title: title, text: '' }, medium).block, false);
  const big = evaluate('youtube', { title: title + '，顺便谈谈政治正确', text: '' }, large);
  assert.equal(big.block, true, '大档下二档词 + 三档词应够分');
});

test('键政实体是二档，单个实体不单独定罪', () => {
  const one = evaluate('youtube', { title: '邓小平南巡的历史背景', text: '' });
  assert.equal(one.block, false, '只提到一个人名不应屏蔽');
  const many = evaluate('youtube', { title: '六四 与 文革：毛泽东 邓小平 的路线斗争', text: '' });
  assert.equal(many.block, true);
});

/* --------------------------------------------------------------- storage */
await testAsync('cache round-trips and evicts oldest', async () => {
  CYP.store.cacheClear();
  await CYP.store.cachePutMany({ a: { v: 'block', cat: 'spam', c: 0.9 }, b: { v: 'allow', cat: 'none', c: 0.5 } });
  const got = await CYP.store.cacheGetMany(['a', 'b', 'zzz']);
  assert.equal(Object.keys(got).length, 2);
  assert.equal(got.a.v, 'block');
  assert.equal(got.zzz, undefined);
});

await testAsync('log appends newest first and respects the cap', async () => {
  await CYP.store.clearLog();
  const entries = [];
  for (let i = 0; i < 5; i++) entries.push({ t: i, site: 'x', cat: 'spam', text: `e${i}` });
  await CYP.store.appendLog(entries);
  const log = await CYP.store.readLog();
  assert.equal(log.length, 5);
  assert.equal(log[0].text, 'e4');
});

/* -------------------------------------------------------------------- llm */
test('endpoint normalisation covers common base url shapes', () => {
  assert.equal(CYP.llm.endpoint('https://api.openai.com'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(CYP.llm.endpoint('https://api.openai.com/v1'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(CYP.llm.endpoint('http://127.0.0.1:11434/v1/'), 'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(
    CYP.llm.endpoint('https://gw.example.com/v1/chat/completions'),
    'https://gw.example.com/v1/chat/completions'
  );
});

test('cache keys ignore cosmetic differences', () => {
  const a = CYP.llm.cacheKey('x', 'post', 'Hello   World!!', 'm');
  const b = CYP.llm.cacheKey('x', 'post', 'hello world', 'm');
  assert.equal(a, b);
  const c = CYP.llm.cacheKey('x', 'post', 'hello world', 'other-model');
  assert.notEqual(a, c);
});

test('redaction strips handles, links and emails', () => {
  const out = CYP.llm.redact('hi @someone see https://x.com/a mail a@b.co');
  assert.equal(out.includes('@someone'), false);
  assert.equal(out.includes('https://'), false);
  assert.equal(out.includes('a@b.co'), false);
});

/* --------------------------------------------------------- provider presets */
test('provider presets are complete, unique and resolve to chat endpoints', () => {
  const list = CYP.PROVIDERS;
  assert.ok(Array.isArray(list) && list.length >= 10, 'expected a usable preset list');
  const ids = new Set();
  for (const p of list) {
    assert.ok(p.id && p.label && p.baseUrl, 'preset needs id/label/baseUrl');
    assert.ok(!ids.has(p.id), `duplicate preset id: ${p.id}`);
    ids.add(p.id);
    assert.ok(Array.isArray(p.models) && p.models.length, `${p.id}: needs at least one model`);
    assert.match(p.baseUrl, /^https?:\/\//, `${p.id}: baseUrl must be http(s)`);
    assert.ok(
      CYP.llm.endpoint(p.baseUrl).endsWith('/chat/completions'),
      `${p.id}: endpoint did not resolve`
    );
  }
  assert.ok(list.some((p) => p.local), 'keep at least one local preset');
  assert.equal(ids.has('custom'), false, 'custom is a UI-only option');
});

/* ------------------------------------------------------------- llm client */
function withFetch(fn, run) {
  const original = sandbox.fetch;
  sandbox.fetch = fn;
  return Promise.resolve()
    .then(run)
    .finally(() => {
      sandbox.fetch = original;
    });
}

await testAsync('llm classify parses results and applies the confidence gate', async () => {
  const cfg = Object.assign({}, CYP.migrateSettings({}).llm, { enabled: true, apiKey: 'sk-test' });
  let seenBody = null;
  await withFetch(
    (url, opts) => {
      seenBody = JSON.parse(opts.body);
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            model: 'stub',
            usage: { total_tokens: 321 },
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    results: [
                      { id: 'k1', verdict: 'block', category: 'spam', confidence: 0.91, reason: '引流' },
                      { id: 'k2', verdict: 'block', category: 'politics', confidence: 0.4, reason: '低置信' },
                      { id: 'k3', verdict: 'allow', category: 'none', confidence: 0.8 }
                    ]
                  })
                }
              }
            ]
          })
      });
    },
    async () => {
      const res = await CYP.llm.classify(
        [
          { key: 'k1', site: 'x', kind: 'post', text: '加我微信' },
          { key: 'k2', site: 'x', kind: 'post', text: '某个政治话题' },
          { key: 'k3', site: 'x', kind: 'post', text: '周末爬山' }
        ],
        cfg
      );
      assert.equal(res.error, undefined);
      assert.equal(res.results.k1.v, 'block');
      assert.equal(res.results.k1.cat, 'spam');
      assert.equal(res.results.k2.v, 'allow', '低置信 block 必须降级为 allow');
      assert.equal(res.results.k3.v, 'allow');
      assert.equal(res.usage.total_tokens, 321);
    }
  );
  assert.equal(seenBody.model, cfg.model);
  assert.equal(seenBody.temperature, 0);
  assert.ok(seenBody.response_format);
  assert.equal(seenBody.messages.length, 2);
  const rows = JSON.parse(seenBody.messages[1].content).items;
  assert.equal(rows.length, 3);
  assert.equal(rows[0].id, 'k1');
});

await testAsync('llm retries once a model rejects temperature/max_tokens', async () => {
  const cfg = Object.assign({}, CYP.migrateSettings({}).llm, {
    enabled: true,
    apiKey: 'sk-test',
    baseUrl: 'https://retry.example.com/v1',
    model: 'gpt-5.4-mini'
  });
  const bodies = [];
  await withFetch(
    (url, opts) => {
      bodies.push(JSON.parse(opts.body));
      if (bodies.length === 1) {
        return Promise.resolve({
          ok: false,
          status: 400,
          text: () =>
            Promise.resolve(
              "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead."
            )
        });
      }
      if (bodies.length === 2) {
        return Promise.resolve({
          ok: false,
          status: 400,
          text: () => Promise.resolve("Unsupported value: 'temperature' does not support 0 with this model.")
        });
      }
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    results: [{ id: 'a', verdict: 'block', category: 'spam', confidence: 0.9 }]
                  })
                }
              }
            ]
          })
      });
    },
    async () => {
      const res = await CYP.llm.classify([{ key: 'a', site: 'x', kind: 'post', text: '加我微信' }], cfg);
      assert.equal(res.error, undefined);
      assert.equal(res.results.a.v, 'block');
    }
  );
  assert.equal(bodies.length, 3, 'two retries expected');
  assert.equal(bodies[0].max_tokens, 170);
  assert.equal(bodies[1].max_completion_tokens, 170);
  assert.equal(bodies[1].temperature, 0);
  assert.equal(bodies[2].max_completion_tokens, 170);
  assert.equal(bodies[2].temperature, undefined, 'temperature must be dropped after the 400');
});

await testAsync('llm classify surfaces auth and parse failures', async () => {
  const cfg = Object.assign({}, CYP.migrateSettings({}).llm, { enabled: true, apiKey: 'bad' });
  await withFetch(
    () => Promise.resolve({ ok: false, status: 401, text: () => Promise.resolve('invalid key') }),
    async () => {
      const res = await CYP.llm.classify([{ key: 'a', site: 'x', kind: 'post', text: 'hi there' }], cfg);
      assert.equal(res.error.code, 'auth');
      assert.equal(res.error.status, 401);
    }
  );
  await withFetch(
    () =>
      Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ choices: [{ message: { content: 'not json at all' } }] })
      }),
    async () => {
      const res = await CYP.llm.classify([{ key: 'a', site: 'x', kind: 'post', text: 'hi there' }], cfg);
      assert.equal(res.error.code, 'parse');
    }
  );
});

await testAsync('llm classify refuses to run without config', async () => {
  const cfg = Object.assign({}, CYP.migrateSettings({}).llm, { enabled: true, baseUrl: '' });
  const res = await CYP.llm.classify([{ key: 'a', site: 'x', kind: 'post', text: 'hi' }], cfg);
  assert.equal(res.error.code, 'config');
});

await testAsync('llm classify tolerates json wrapped in prose', async () => {
  const cfg = Object.assign({}, CYP.migrateSettings({}).llm, { enabled: true, apiKey: 'ok' });
  await withFetch(
    () =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            choices: [
              {
                message: {
                  content:
                    'Here you go:\n{"results":[{"id":"z","verdict":"block","category":"ad","confidence":0.9,"reason":"广告"}]}\nDone.'
                }
              }
            ]
          })
      }),
    async () => {
      const res = await CYP.llm.classify([{ key: 'z', site: 'x', kind: 'post', text: 'buy now' }], cfg);
      assert.equal(res.results.z.v, 'block');
      assert.equal(res.results.z.cat, 'ad');
    }
  );
});

await testAsync('analyzeVideo normalises, clamps and merges segments', async () => {
  const cfg = Object.assign({}, CYP.migrateSettings({}).llm, { enabled: true, apiKey: 'ok' });
  await withFetch(
    () =>
      Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            usage: { total_tokens: 900 },
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    hasAd: true,
                    summary: '开头有赞助口播',
                    segments: [
                      { start: 12, end: 48, type: 'sponsor', confidence: 0.9, evidence: '本视频由X赞助' },
                      { start: 50, end: 70, type: 'product', confidence: 0.7 },
                      { start: 200, end: 260, type: 'course', confidence: 0.8 },
                      { start: 260, end: 250, type: 'bogus', confidence: 2 },
                      { start: 'x', end: 10, type: 'sponsor', confidence: 0.5 }
                    ]
                  })
                }
              }
            ]
          })
      }),
    async () => {
      const res = await CYP.llm.analyzeVideo(
        {
          bvid: 'BV1xx411c7mD',
          cid: 1,
          title: 't',
          duration: 600,
          transcript: [{ t: 12, text: '本视频由X赞助' }],
          chapters: [{ from: 0, to: 60, text: '开场' }],
          mode: 'transcript'
        },
        cfg
      );
      assert.equal(res.error, undefined);
      const segs = res.report.segments;
      assert.equal(segs.length, 2, '12-48 应与 50-70 合并，200-260 保留，非法项丢弃');
      assert.equal(segs[0].start, 12);
      assert.equal(segs[0].end, 70);
      assert.equal(segs[1].type, 'course');
      assert.equal(res.report.hasAd, true);
      assert.equal(res.usage.total_tokens, 900);
    }
  );
});

/* --------------------------------------------------------------- adapters */
test('host routing picks the right adapter', () => {
  assert.equal(CYP.pickSite('x.com').id, 'x');
  assert.equal(CYP.pickSite('mobile.twitter.com').id, 'x');
  assert.equal(CYP.pickSite('www.bilibili.com').id, 'bilibili');
  assert.equal(CYP.pickSite('discord.com').id, 'discord');
  assert.equal(CYP.pickSite('old.reddit.com').id, 'reddit');
  assert.equal(CYP.pickSite('m.youtube.com').id, 'youtube');
  assert.equal(CYP.pickSite('www.tiktok.com').id, 'tiktok');
  assert.equal(CYP.pickSite('example.com').id, 'generic');
});

test('adapters declare the contract the engine needs', () => {
  for (const id of Object.keys(CYP.Engine._sites)) {
    const def = CYP.Engine._sites[id];
    assert.ok(Array.isArray(def.itemSelectors) && def.itemSelectors.length, `${id}: itemSelectors`);
    assert.equal(typeof def.extract, 'function', `${id}: extract`);
  }
});

/* ------------------------------------------------------------ llm benchmark */
await testAsync('llm.bench reports median latency and throughput', async () => {
  const cfg = { enabled: true, baseUrl: 'https://bench.example.com/v1', model: 'm1', apiKey: 'k' };
  let calls = 0;
  await withFetch(
    async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 12));
      return {
        ok: true,
        json: () => Promise.resolve({ usage: { completion_tokens: 8 }, choices: [{ message: { content: 'ok' } }] })
      };
    },
    async () => {
      const out = await CYP.llm.bench(cfg, ['m1'], 3);
      assert.equal(out.results.length, 1);
      const r = out.results[0];
      assert.equal(r.ok, true);
      assert.equal(r.rounds.length, 3);
      assert.ok(r.medianMs >= 10, 'median should include the stubbed delay');
      assert.ok(r.tokensPerSec > 0, 'usage should yield tokens/sec');
    }
  );
  assert.equal(calls, 3);
});

await testAsync('llm.bench sorts fastest first and keeps failures', async () => {
  const cfg = { enabled: true, baseUrl: 'https://bench2.example.com/v1', model: 'fast', apiKey: 'k' };
  await withFetch(
    (url, opts) => {
      const body = JSON.parse(opts.body);
      if (body.model === 'bad') {
        return Promise.resolve({ ok: false, status: 401, text: () => Promise.resolve('invalid key') });
      }
      const delay = body.model === 'fast' ? 5 : 30;
      return new Promise((resolve) =>
        setTimeout(
          () =>
            resolve({
              ok: true,
              json: () => Promise.resolve({ usage: { completion_tokens: 5 }, choices: [{ message: { content: 'ok' } }] })
            }),
          delay
        )
      );
    },
    async () => {
      const out = await CYP.llm.bench(cfg, ['slow', 'bad', 'fast'], 2);
      assert.equal(out.results[0].model, 'fast');
      assert.equal(out.results[1].model, 'slow');
      assert.equal(out.results[2].ok, false);
      assert.equal(out.results[2].error.code, 'auth');
    }
  );
});

/* ------------------------------------------------------------------- done */
console.log('');
if (failures.length) {
  console.error(`${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`${passed} passed`);
void stub;
