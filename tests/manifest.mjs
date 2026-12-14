/* Structural validation: manifest integrity, file references, script order, and
   MV3 compatibility guardrails. Run: node tests/manifest.mjs */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', 'extension');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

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
function exists(rel) {
  assert.ok(fs.existsSync(path.join(ROOT, rel)), `missing file: ${rel}`);
}

test('manifest basics', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.name && manifest.version);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(manifest.default_locale, undefined, 'no _locales directory is shipped');
});

test('every declared file exists', () => {
  exists(manifest.background.service_worker);
  exists(manifest.action.default_popup);
  exists(manifest.options_ui.page);
  for (const [size, rel] of Object.entries(manifest.icons)) {
    exists(rel);
    assert.equal(manifest.action.default_icon[size], rel, `action icon ${size} mismatch`);
  }
  for (const block of manifest.content_scripts) {
    (block.js || []).forEach(exists);
    (block.css || []).forEach(exists);
  }
});

test('content script order is load-order safe', () => {
  const js = manifest.content_scripts[0].js;
  const idx = (rel) => js.indexOf(rel);
  assert.equal(idx('src/shared/ns.js'), 0, 'ns.js must load first');
  assert.ok(idx('src/shared/util.js') < idx('src/shared/defaults.js'));
  assert.ok(idx('src/shared/defaults.js') < idx('src/shared/lexicon.js'));
  assert.ok(idx('src/shared/lexicon.js') < idx('src/shared/rules.js'));
  assert.ok(idx('src/shared/rules.js') < idx('src/shared/engine.js'));
  assert.ok(idx('src/shared/engine.js') < idx('src/sites/common.js'), 'common.js needs the engine namespace');
  assert.ok(idx('src/sites/common.js') < idx('src/sites/x.js'));
  assert.equal(idx('src/content.js'), js.length - 1, 'content.js boots last');
  assert.equal(new Set(js).size, js.length, 'no duplicate script entries');
});

test('every site in SITE_META has an adapter file in the manifest', () => {
  const js = manifest.content_scripts[0].js;
  const expected = ['x', 'bilibili', 'discord', 'reddit', 'youtube', 'tiktok', 'xiaohongshu', 'generic'];
  assert.ok(js.includes('src/sites/bilibili-softad.js'), 'missing softad module');
  for (const id of expected) {
    assert.ok(js.includes(`src/sites/${id}.js`), `missing adapter script: ${id}`);
  }
});

test('content script matches cover every advertised platform', () => {
  const matches = manifest.content_scripts[0].matches.join(' ');
  for (const host of ['x.com', 'twitter.com', 'bilibili.com', 'discord.com', 'reddit.com', 'youtube.com', 'tiktok.com', 'xiaohongshu.com']) {
    assert.ok(matches.includes(host), `no match pattern for ${host}`);
  }
});

test('html pages only reference shipped assets', () => {
  for (const page of [manifest.action.default_popup, manifest.options_ui.page]) {
    const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
    const dir = path.dirname(path.join(ROOT, page));
    const refs = [...html.matchAll(/(?:src|href)="([^"#?]+)"/g)].map((m) => m[1]);
    assert.ok(refs.length > 0, `${page}: no assets found`);
    for (const ref of refs) {
      if (/^(https?:|data:|#)/.test(ref)) continue;
      const resolved = path.resolve(dir, ref);
      assert.ok(fs.existsSync(resolved), `${page} references missing ${ref}`);
    }
  }
});

test('web accessible resources are real files', () => {
  const war = manifest.web_accessible_resources || [];
  assert.ok(war.length > 0, 'main-world helper must be reachable');
  for (const entry of war) {
    assert.ok(Array.isArray(entry.matches) && entry.matches.length, 'war needs matches');
    for (const rel of entry.resources) exists(rel);
  }
  assert.ok(war.some((e) => e.resources.includes('src/sites/bilibili-page.js')));
});

test('no legacy or MV3-rejected keys', () => {
  const forbidden = ['browser_action', 'page_action', 'web_accessible_resources_v2', 'side_panel', 'declarative_net_request'];
  for (const key of forbidden) {
    assert.equal(manifest[key], undefined, `remove ${key}`);
  }
  const perms = manifest.permissions || [];
  assert.ok(!perms.includes('webRequestBlocking'), 'webRequestBlocking is not allowed in MV3');
  assert.ok(!perms.includes('<all_urls>'), 'use optional_host_permissions instead');
  assert.ok(perms.includes('storage'), 'storage permission is required');
});

test('background uses a classic worker (importScripts, no modules)', () => {
  assert.equal(typeof manifest.background.service_worker, 'string');
  assert.equal(manifest.background.type, undefined, 'module workers cannot use importScripts');
  const src = fs.readFileSync(path.join(ROOT, manifest.background.service_worker), 'utf8');
  assert.ok(src.includes('importScripts'), 'background should pull shared files with importScripts');
  for (const rel of ['ns', 'util', 'defaults', 'lexicon', 'rules', 'store', 'llm']) {
    assert.ok(src.includes(`/src/shared/${rel}.js`), `background is missing ${rel}.js`);
  }
});

test('content script never touches eval-ish APIs', () => {
  const files = manifest.content_scripts[0].js;
  for (const rel of files) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!/\beval\s*\(/.test(src), `${rel} uses eval`);
    assert.ok(!/new Function\s*\(/.test(src), `${rel} uses new Function`);
  }
});

test('api key never appears in a content script', () => {
  const files = manifest.content_scripts[0].js;
  for (const rel of files) {
    assert.ok(!files.includes('src/shared/llm.js'), 'llm.js must stay out of page context');
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!/apiKey\s*[:=]\s*['"]sk-/.test(src), `${rel} contains a literal key`);
  }
});

console.log('');
if (failures.length) {
  console.error(`${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`${passed} passed`);
