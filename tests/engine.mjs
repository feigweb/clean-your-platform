/* End-to-end engine test: boots the real engine against a linkedom page and
   checks that scanning → extraction → rules → hiding → placeholder bars all work.
   This is the only test that exercises engine.js wiring (ctx passing, container
   resolution, counters).
   Run: node tests/engine.mjs */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';

const ROOT = path.resolve(import.meta.dirname, '..', 'extension');
const FILES = [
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
  'src/sites/xiaohongshu.js',
  'src/sites/generic.js'
];

const HTML = `<!doctype html><html><body>
<main>
  <div data-testid="cellInnerDiv" id="cell-ad" style="position:absolute;transform:translateY(0px)">
    <article data-testid="tweet">
      <div data-testid="User-Name"><span>Big Brand</span><span>@bigbrand</span></div>
      <span>Promoted</span>
      <div data-testid="tweetText">Try our oat milk</div>
    </article>
  </div>
  <div data-testid="cellInnerDiv" id="cell-spam" style="position:absolute;transform:translateY(420px)">
    <article data-testid="tweet">
      <div data-testid="User-Name"><span>Money Guy</span><span>@money</span></div>
      <div data-testid="tweetText">加我微信 日入过万 名额有限</div>
    </article>
  </div>
  <div data-testid="cellInnerDiv" id="cell-clean">
    <article data-testid="tweet">
      <div data-testid="User-Name"><span>Friend</span><span>@friend</span></div>
      <div data-testid="tweetText">周末爬山，风景不错</div>
    </article>
  </div>
</main>
</body></html>`;

function makeStorage() {
  const data = {};
  return {
    runtime: {
      lastError: null,
      sendMessage(msg, cb) { if (cb) setTimeout(() => cb({ ok: true }), 0); },
      onMessage: { addListener() {} }
    },
    storage: {
      local: {
        get(keys, cb) {
          const out = {};
          const list = Array.isArray(keys) ? keys : Object.keys(keys || {});
          for (const k of list) if (k in data) out[k] = JSON.parse(JSON.stringify(data[k]));
          setTimeout(() => cb(out), 0);
        },
        set(obj, cb) {
          for (const k of Object.keys(obj)) data[k] = JSON.parse(JSON.stringify(obj[k]));
          setTimeout(() => cb && cb(), 0);
        }
      },
      onChanged: { addListener() {}, removeListener() {} }
    }
  };
}

function boot(html, url) {
  const { document, window } = parseHTML(html || HTML);
  const sandbox = {
    document,
    window,
    chrome: makeStorage(),
    location: new URL(url || 'https://x.com/home'),
    console,
    URL,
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
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
    Promise,
    performance,
    Node: window.Node,
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    IntersectionObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    history: { pushState() {}, replaceState() {} },
    CustomEvent: class {
      constructor(type) { this.type = type; }
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const rel of FILES) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }
  return { CYP: ctx.CYP, document, window };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const { CYP, document, window } = boot();
const settings = CYP.migrateSettings({});
const adapter = CYP.pickSite('x.com');
assert.equal(adapter.id, 'x');

// Replace the item hide with the real path: start the engine the same way
// content.js does.
CYP.Engine.start(adapter, settings);
await sleep(160);

const hidden = document.querySelectorAll('[data-cyp-hidden]');
const bars = document.querySelectorAll('.cyp-bar');
const state = CYP.Engine.getState();

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failures.push({ name, error: e });
    console.log(`FAIL  ${name}\n      ${e.message}`);
  }
}

test('engine starts and scans the initial DOM', () => {
  assert.ok(state.started, 'engine should be started');
  assert.ok(state.tracked.size >= 3, `expected 3 tracked items, got ${state.tracked.size}`);
});

test('ad cell and spam cell become in-place holders, clean cell is not', () => {
  const ad = document.getElementById('cell-ad');
  const spam = document.getElementById('cell-spam');
  const clean = document.getElementById('cell-clean');
  assert.equal(ad.classList.contains('cyp-holding'), true, 'absolute ad cell holds the bar');
  assert.equal(spam.classList.contains('cyp-holding'), true, 'absolute spam cell holds the bar');
  assert.equal(ad.classList.contains('cyp-hidden'), false, 'holder must keep its layout slot');
  assert.equal(clean.classList.contains('cyp-holding'), false, 'clean tweet must stay');
  assert.equal(hidden.length, 2);
});

test('each hidden cell gets exactly one in-place bar with wrapped actions', () => {
  assert.equal(bars.length, 2, `expected 2 bars, got ${bars.length}`);
  const bar = bars[0];
  assert.match(bar.textContent, /已净化/);
  assert.equal(bar.parentElement.id, 'cell-ad', 'bar lives inside the blocked cell');
  assert.ok(bar.querySelector('.cyp-bar__actions'), 'actions group exists for wrapping');
  const acts = [...bar.querySelectorAll('.cyp-bar__actions button')].map((b) => b.dataset.cypAct);
  assert.deepEqual(acts, ['show', 'block-author']);
});

test('counters and category breakdown are recorded', () => {
  assert.equal(state.hiddenCount, 2);
  assert.ok(state.blocksByCategory.ad >= 1, 'ad bucket');
  assert.ok(state.blocksByCategory.spam >= 1, 'spam bucket');
});

test('revealAll restores everything and clears the counters', () => {
  CYP.Engine.revealAll();
  assert.equal(document.querySelectorAll('[data-cyp-hidden]').length, 0);
  assert.equal(document.querySelectorAll('.cyp-holding').length, 0);
  assert.equal(document.querySelectorAll('.cyp-hidden').length, 0);
  assert.equal(document.querySelectorAll('.cyp-bar').length, 0);
  assert.equal(CYP.Engine.getState().hiddenCount, 0);
});

test('re-enabling scans again because state resets on rescan', () => {
  assert.equal(CYP.Engine.rescan(), true);
  // engine queues the body; drain happens on a timer
});

await sleep(60);
test('rescan re-hides the same cells', () => {
  assert.ok(document.querySelectorAll('[data-cyp-hidden]').length >= 2);
  assert.ok(document.querySelectorAll('.cyp-holding .cyp-bar').length >= 2);
});

/* Custom elements (Reddit / YouTube web components) can render through shadow
   DOM, so they fall back to a sibling bar over the hidden element. */
const sibling = boot('<!doctype html><html><body><main><x-card id="sib-ad"></x-card></main></body></html>', 'https://sib.test/');
sibling.CYP.registerSite({
  id: 'sibtest',
  profileId: 'x',
  priority: 999,
  match: (host) => host === 'sib.test',
  itemSelectors: ['x-card'],
  extract: () => ({
    site: 'x',
    kind: 'post',
    text: '加我微信 日入过万 名额有限 加我微信',
    author: 'Money Guy',
    flags: {}
  })
});
sibling.CYP.Engine.start(sibling.CYP.pickSite('sib.test'), sibling.CYP.migrateSettings({}));
await sleep(400);

test('custom elements use a sibling bar and keep the item hidden', () => {
  const cell = sibling.document.getElementById('sib-ad');
  const bar = sibling.document.querySelector('.cyp-bar');
  assert.ok(bar, 'bar exists');
  assert.equal(cell.classList.contains('cyp-hidden'), true);
  assert.equal(cell.classList.contains('cyp-holding'), false);
  assert.equal(bar.nextElementSibling, cell, 'bar sits immediately before the item');
  assert.ok(bar.querySelector('.cyp-bar__actions'));
  sibling.CYP.Engine.revealAll();
  assert.equal(sibling.document.querySelectorAll('.cyp-bar').length, 0);
  assert.equal(sibling.document.querySelectorAll('[data-cyp-hidden]').length, 0);
});

console.log('');
if (failures.length) {
  console.error(`${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`${passed} passed`);
void window;
