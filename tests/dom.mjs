/* DOM-level adapter tests. Each case feeds a trimmed-but-realistic snapshot of
   the host page into the adapter, then runs the full rule engine over the
   extracted record. This is the layer that catches selector drift.
   Run: node tests/dom.mjs */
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

function boot(html, url) {
  const { document, window } = parseHTML(html);
  const location = new URL(url || 'https://example.com/');
  const sandbox = {
    document,
    window,
    location,
    console,
    URL,
    URLSearchParams,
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
    Promise,
    Node: window.Node
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const rel of FILES) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }
  return { ctx, CYP: ctx.CYP, document };
}

function judge(CYP, siteId, settingsPatch, record) {
  const settings = CYP.migrateSettings(settingsPatch || {});
  return CYP.Rules.evaluate(record, CYP.profile(settings, siteId), { settings, learned: null });
}

/* ---------------------------------------------------------------------- X */
const X_PROMOTED = `
<main>
  <div data-testid="cellInnerDiv">
    <article data-testid="tweet">
      <div data-testid="User-Name">
        <span>Big Brand</span><span>@bigbrand</span>
      </div>
      <span>Promoted</span>
      <div data-testid="tweetText">Try our new oat milk, 20% off this week.</div>
    </article>
  </div>
</main>`;

test('X: promoted cell is detected and blocked when ads are on', () => {
  const { CYP, document } = boot(X_PROMOTED, 'https://x.com/home');
  const el = document.querySelector('article[data-testid="tweet"]');
  const rec = CYP.Engine._sites.x.extract(el, { settings: CYP.migrateSettings({}), profile: CYP.profile(CYP.migrateSettings({}), 'x') });
  assert.equal(rec.flags.promoted, true);
  assert.equal(rec.author, 'Big Brand');
  assert.equal(rec.handle, 'bigbrand');
  assert.equal(judge(CYP, 'x', { sites: { x: { ads: true } } }, rec).block, true);
});

test('X: a tweet that merely contains the word Promotion is not an ad', () => {
  const html = `
  <main><div data-testid="cellInnerDiv"><article data-testid="tweet">
    <div data-testid="User-Name"><span>Ann</span><span>@ann</span></div>
    <div data-testid="tweetText">Promotion season at work is exhausting, I want a raise.</div>
  </article></div></main>`;
  const { CYP, document } = boot(html, 'https://x.com/home');
  const el = document.querySelector('article');
  const rec = CYP.Engine._sites.x.extract(el, { settings: CYP.migrateSettings({}), profile: CYP.profile(CYP.migrateSettings({}), 'x') });
  assert.equal(rec.flags.promoted, false);
  assert.equal(judge(CYP, 'x', { sites: { x: { ads: true } } }, rec).block, false);
});

test('X: NSFW interstitial triggers the nsfw rule', () => {
  const html = `
  <main><div data-testid="cellInnerDiv"><article data-testid="tweet">
    <div data-testid="User-Name"><span>Acct</span><span>@acct</span></div>
    <div data-testid="tweetText">night out</div>
    <div data-testid="tweetPhoto"><img alt=""></div>
    <span>The following media includes potentially sensitive content.</span>
  </article></div></main>`;
  const { CYP, document } = boot(html, 'https://x.com/home');
  const el = document.querySelector('article');
  const rec = CYP.Engine._sites.x.extract(el, { settings: CYP.migrateSettings({}), profile: CYP.profile(CYP.migrateSettings({}), 'x') });
  assert.equal(rec.flags.nsfw, true);
  const v = judge(CYP, 'x', { sites: { x: { nsfw: { enabled: true, aggressiveness: 'strict' } } } }, rec);
  assert.equal(v.block, true);
  assert.equal(v.category, 'nsfw');
});

test('X: parody label blocks only when labeled filter is on and kind selected', () => {
  const html = `
  <main><div data-testid="cellInnerDiv"><article data-testid="tweet">
    <div data-testid="User-Name"><span>Not Elon</span><span>@notelon</span><span>Parody account</span></div>
    <div data-testid="tweetText">I am buying Twitter again</div>
  </article></div></main>`;
  const { CYP, document } = boot(html, 'https://x.com/home');
  const el = document.querySelector('article');
  const rec = CYP.Engine._sites.x.extract(el, { settings: CYP.migrateSettings({}), profile: CYP.profile(CYP.migrateSettings({}), 'x') });
  assert.equal(rec.flags.accountLabel, 'parody');
  assert.equal(judge(CYP, 'x', { sites: { x: { labeled: { enabled: true, kinds: ['parody'] } } } }, rec).block, true);
  assert.equal(judge(CYP, 'x', { sites: { x: { labeled: { enabled: false } } } }, rec).block, false);
});

test('X: focal tweet on a status page is left alone', () => {
  const html = `
  <div data-testid="primaryColumn"><div data-testid="cellInnerDiv">
    <article data-testid="tweet" tabindex="-1">
      <div data-testid="User-Name"><span>A</span><span>@a</span></div>
      <div data-testid="tweetText">加我微信 日入过万</div>
    </article>
  </div></div>`;
  const { CYP, document } = boot(html, 'https://x.com/someone/status/123');
  const el = document.querySelector('article');
  const rec = CYP.Engine._sites.x.extract(el, { settings: CYP.migrateSettings({}), profile: CYP.profile(CYP.migrateSettings({}), 'x') });
  assert.equal(rec, null);
});

/* ------------------------------------------------------------------ Reddit */
test('Reddit: shreddit-ad-post and nsfw attribute are honoured', () => {
  const html = `
  <main>
    <shreddit-ad-post><h3>Buy stuff</h3></shreddit-ad-post>
    <shreddit-post nsfw="true">
      <a slot="full-post-link" href="/r/x/comments/1">Party pics</a>
      <div slot="text-body">some body</div>
      <a slot="authorName" href="/user/someone">u/someone</a>
    </shreddit-post>
  </main>`;
  const { CYP, document } = boot(html, 'https://www.reddit.com/r/all');
  const settings = CYP.migrateSettings({});
  const profile = CYP.profile(settings, 'reddit');

  const ad = document.querySelector('shreddit-ad-post');
  const adRec = CYP.Engine._sites.reddit.extract(ad, { settings, profile });
  assert.equal(adRec.flags.promoted, true);
  assert.equal(judge(CYP, 'reddit', {}, adRec).block, true);

  const post = document.querySelector('shreddit-post');
  const rec = CYP.Engine._sites.reddit.extract(post, { settings, profile });
  assert.equal(rec.flags.nsfw, true);
  assert.equal(rec.author, 'someone');
  assert.equal(judge(CYP, 'reddit', { sites: { reddit: { nsfw: { enabled: true } } } }, rec).block, true);
});

test('Reddit: AutoModerator is treated as a bot only when the toggle is on', () => {
  const html = `
  <main><shreddit-post>
    <a slot="full-post-link" href="/r/x/comments/1">Weekly thread</a>
    <a slot="authorName" href="/user/AutoModerator">u/AutoModerator</a>
  </shreddit-post></main>`;
  const { CYP, document } = boot(html, 'https://www.reddit.com/r/x');
  const settings = CYP.migrateSettings({});
  const rec = CYP.Engine._sites.reddit.extract(document.querySelector('shreddit-post'), {
    settings,
    profile: CYP.profile(settings, 'reddit')
  });
  assert.equal(rec.flags.botLabel, true);
  // labeled.enabled is on by default for reddit; isolate the bots toggle here.
  const labeledOff = { sites: { reddit: { labeled: { enabled: false } } } };
  assert.equal(judge(CYP, 'reddit', { sites: { reddit: Object.assign({ bots: true }, labeledOff.sites.reddit) } }, rec).block, true);
  assert.equal(judge(CYP, 'reddit', { sites: { reddit: Object.assign({ bots: false }, labeledOff.sites.reddit) } }, rec).block, false);
});

/* ----------------------------------------------------------------- YouTube */
test('YouTube: in-feed ad slot and a normal card', () => {
  const html = `
  <div>
    <ytd-ad-slot-renderer id="ad"><div>Ad</div></ytd-ad-slot-renderer>
    <ytd-rich-item-renderer>
      <a id="video-title-link" href="/watch?v=1" title="小粉红大战白左：政治正确的尽头">t</a>
      <ytd-channel-name><a>Some Channel</a></ytd-channel-name>
      <div id="metadata-line">1M views</div>
    </ytd-rich-item-renderer>
  </div>`;
  const { CYP, document } = boot(html, 'https://www.youtube.com/');
  const settings = CYP.migrateSettings({});
  const profile = CYP.profile(settings, 'youtube');

  const adRec = CYP.Engine._sites.youtube.extract(document.querySelector('ytd-ad-slot-renderer'), { settings, profile });
  assert.equal(adRec.flags.promoted, true);
  assert.equal(judge(CYP, 'youtube', {}, adRec).block, true);

  const cardRec = CYP.Engine._sites.youtube.extract(document.querySelector('ytd-rich-item-renderer'), { settings, profile });
  assert.match(cardRec.title, /小粉红/);
  assert.equal(cardRec.author, 'Some Channel');
  assert.equal(judge(CYP, 'youtube', { sites: { youtube: { politics: { enabled: true, tier: 2 } } } }, cardRec).block, true);
  assert.equal(judge(CYP, 'youtube', { sites: { youtube: { politics: { enabled: false } } } }, cardRec).block, false);
});

/* ----------------------------------------------------------------- Discord */
test('Discord: bot tag blocks, plain message survives, DM is skipped', () => {
  const html = `
  <ol data-list-id="chat-messages">
    <li id="chat-messages-1-2" data-list-item-id="chat-messages___1-2">
      <h3><span class="username-abc">HelperBot</span><span class="botTag-xyz">BOT</span></h3>
      <div id="message-content-2">Daily standup in 5 minutes</div>
    </li>
    <li id="chat-messages-1-3" data-list-item-id="chat-messages___1-3">
      <h3><span class="username-abc">Alice</span></h3>
      <div id="message-content-3">thanks!</div>
    </li>
  </ol>`;
  const { CYP, document } = boot(html, 'https://discord.com/channels/1/2');
  const settings = CYP.migrateSettings({});
  const profile = CYP.profile(settings, 'discord');
  const rows = document.querySelectorAll('li[id^="chat-messages-"]');

  const botRec = CYP.Engine._sites.discord.extract(rows[0], { settings, profile });
  assert.equal(botRec.flags.bot, true);
  assert.equal(judge(CYP, 'discord', { sites: { discord: { bots: true } } }, botRec).block, true);
  assert.equal(judge(CYP, 'discord', { sites: { discord: { bots: false } } }, botRec).block, false);

  const userRec = CYP.Engine._sites.discord.extract(rows[1], { settings, profile });
  assert.equal(userRec.flags.bot, false);
  assert.equal(judge(CYP, 'discord', {}, userRec).block, false);

  const dm = boot(html, 'https://discord.com/channels/@me/9');
  const dmSettings = dm.CYP.migrateSettings({});
  const dmRec = dm.CYP.Engine._sites.discord.extract(dm.document.querySelector('li[id^="chat-messages-"]'), {
    settings: dmSettings,
    profile: dm.CYP.profile(dmSettings, 'discord')
  });
  assert.equal(dmRec, null);
});

test('Discord: scam message is caught by the scam lexicon', () => {
  const html = `
  <ol data-list-id="chat-messages">
    <li id="chat-messages-1-4" data-list-item-id="chat-messages___1-4">
      <h3><span>promo</span></h3>
      <div id="message-content-4">free nitro gift for the first 10 people, connect your wallet to claim</div>
    </li>
  </ol>`;
  const { CYP, document } = boot(html, 'https://discord.com/channels/1/2');
  const settings = CYP.migrateSettings({});
  const rec = CYP.Engine._sites.discord.extract(document.querySelector('li[id^="chat-messages-"]'), {
    settings,
    profile: CYP.profile(settings, 'discord')
  });
  const v = judge(CYP, 'discord', {}, rec);
  assert.equal(v.block, true);
  assert.equal(v.category, 'scam');
});

/* ---------------------------------------------------------------- Bilibili */
test('Bilibili: inner video card resolves to the outer grid cell', () => {
  const html = `<div class="container">
    <div class="feed-card" id="feed"><div class="bili-video-card" id="inner"></div></div>
  </div>`;
  const { CYP, document } = boot(html, 'https://www.bilibili.com/');
  const cfg = CYP.Engine._sites.bilibili;
  assert.equal(typeof cfg.containerOf, 'function');
  assert.equal(cfg.containerOf(document.getElementById('inner')), document.getElementById('feed'));
  assert.equal(cfg.containerOf(document.getElementById('feed')), document.getElementById('feed'));
});

test('Bilibili: AI account by name list and by signature', () => {
  const html = `
  <div>
    <div class="bili-video-card">
      <a href="//www.bilibili.com/video/BV1"><h3 class="bili-video-card__info--tit">震惊！AI 数字人 盘点 合集</h3></a>
      <span class="bili-video-card__info--author">大肥鱼</span>
    </div>
    <div class="bili-video-card">
      <a href="//www.bilibili.com/video/BV2"><h3 class="bili-video-card__info--tit">我的周末做饭记录</h3></a>
      <span class="bili-video-card__info--author">小王</span>
    </div>
  </div>`;
  const { CYP, document } = boot(html, 'https://www.bilibili.com/');
  const settings = CYP.migrateSettings({});
  const profile = CYP.profile(settings, 'bilibili');
  const cards = document.querySelectorAll('.bili-video-card');

  const ai = CYP.Engine._sites.bilibili.extract(cards[0], { settings, profile });
  assert.equal(ai.flags.aiAccount, true);
  assert.equal(judge(CYP, 'bilibili', { sites: { bilibili: { ai: { enabled: true, mode: 'pattern', list: ['大肥鱼'] } } } }, ai).block, true);

  const normal = CYP.Engine._sites.bilibili.extract(cards[1], { settings, profile });
  assert.equal(normal.flags.aiAccount, false);
  assert.equal(judge(CYP, 'bilibili', {}, normal).block, false);
});

test('Bilibili: seed-only mode ignores signature matches', () => {
  const html = `
  <div class="bili-video-card">
    <h3 class="bili-video-card__info--tit">AI 生成 一键生成 合集</h3>
    <span class="bili-video-card__info--author">随便一个号</span>
  </div>`;
  const { CYP, document } = boot(html, 'https://www.bilibili.com/');
  const settings = CYP.migrateSettings({ sites: { bilibili: { ai: { enabled: true, mode: 'seed', list: ['大肥鱼'] } } } });
  const rec = CYP.Engine._sites.bilibili.extract(document.querySelector('.bili-video-card'), {
    settings,
    profile: CYP.profile(settings, 'bilibili')
  });
  assert.equal(rec.flags.aiAccount, false);
});

test('Bilibili: toxic comment uses the comment profile', () => {
  const html = `
  <div class="reply-item">
    <a class="user-name">路人甲</a>
    <div class="reply-content">你就是个傻逼，滚</div>
  </div>`;
  const { CYP, document } = boot(html, 'https://www.bilibili.com/video/BV1');
  const settings = CYP.migrateSettings({});
  const rec = CYP.Engine._sites.bilibili.extract(document.querySelector('.reply-item'), {
    settings,
    profile: CYP.profile(settings, 'bilibili')
  });
  assert.ok(rec.localProfile, '评论记录应带独立 profile');
  assert.equal(rec.localProfile.ads, false);
  const v = CYP.Rules.evaluate(rec, rec.localProfile, { settings, learned: null });
  assert.equal(v.block, true);
  assert.equal(v.category, 'abuse');
});

/* ------------------------------------------------------------------- TikTok */
test('TikTok: ad label and description extraction', () => {
  const html = `
  <div>
    <div data-e2e="recommend-list-item-container">
      <div data-e2e="video-desc">sunset drive with the crew</div>
      <span data-e2e="video-author-uniqueid">someuser</span>
      <span data-e2e="ad-label">Sponsored</span>
    </div>
  </div>`;
  const { CYP, document } = boot(html, 'https://www.tiktok.com/foryou');
  const settings = CYP.migrateSettings({});
  const profile = CYP.profile(settings, 'tiktok');
  const rec = CYP.Engine._sites.tiktok.extract(document.querySelector('[data-e2e="recommend-list-item-container"]'), {
    settings,
    profile
  });
  assert.equal(rec.flags.promoted, true);
  assert.equal(rec.author, 'someuser');
  assert.equal(judge(CYP, 'tiktok', {}, rec).block, true);
});

test('Bilibili: persona fingerprint is precise at the default tier', () => {
  const html = `
  <div class="reply-item"><a class="user-name">肥鱼</a><div class="reply-content">今天天气不错</div></div>
  <div class="reply-item"><a class="user-name">路人甲</a><div class="reply-content">大肥鱼又来了</div></div>
  <div class="reply-item"><a class="user-name">海洋馆</a><div class="reply-content">鲸鱼好可爱啊</div></div>`;
  const { CYP, document } = boot(html, 'https://www.bilibili.com/video/BV1');
  const settings = CYP.migrateSettings({});
  const profile = CYP.profile(settings, 'bilibili');
  const rows = document.querySelectorAll('.reply-item');
  const recs = [...rows].map((el) => CYP.Engine._sites.bilibili.extract(el, { settings, profile }));

  assert.equal(recs[0].flags.persona, true, '账号名含肥鱼应命中');
  assert.equal(recs[0].flags.personaWhy, '账号名');
  assert.equal(recs[1].flags.persona, true, '正文出现大肥鱼应命中');
  assert.equal(recs[2].flags.persona, false, '普通名词「鲸鱼」在保守档不应命中');
});

test('Bilibili: kill tier catches punctuation, at tier catches 主人', () => {
  const html = `
  <div class="reply-item"><a class="user-name">某人</a><div class="reply-content">主人在吗</div></div>
  <div class="reply-item"><a class="user-name">某人</a><div class="reply-content">本鲸「打卡」——今日</div></div>`;
  const { CYP, document } = boot(html, 'https://www.bilibili.com/video/BV1');
  const rows = document.querySelectorAll('.reply-item');

  const brand = CYP.migrateSettings({ sites: { bilibili: { persona: { enabled: true, tier: 'brand' } } } });
  const at = CYP.migrateSettings({ sites: { bilibili: { persona: { enabled: true, tier: 'at' } } } });
  const kill = CYP.migrateSettings({ sites: { bilibili: { persona: { enabled: true, tier: 'kill' } } } });

  const recBrand = CYP.Engine._sites.bilibili.extract(rows[0], {
    settings: brand,
    profile: CYP.profile(brand, 'bilibili')
  });
  assert.equal(recBrand.flags.persona, false);

  const recAt = CYP.Engine._sites.bilibili.extract(rows[0], {
    settings: at,
    profile: CYP.profile(at, 'bilibili')
  });
  assert.equal(recAt.flags.persona, true, 'at 档应识别「主人」');

  const recKill = CYP.Engine._sites.bilibili.extract(rows[1], {
    settings: kill,
    profile: CYP.profile(kill, 'bilibili')
  });
  assert.equal(recKill.flags.persona, true);
});

test('Bilibili: pinned comment is flagged and survives the rules', () => {
  const html = `
  <div class="reply-item"><span class="top-tag">置顶</span>
    <a class="user-name">UP主</a><div class="reply-content">你就是个傻逼</div></div>`;
  const { CYP, document } = boot(html, 'https://www.bilibili.com/video/BV1');
  const settings = CYP.migrateSettings({});
  const rec = CYP.Engine._sites.bilibili.extract(document.querySelector('.reply-item'), {
    settings,
    profile: CYP.profile(settings, 'bilibili')
  });
  assert.equal(rec.flags.pinned, true);
  const v = CYP.Rules.evaluate(rec, rec.localProfile, { settings, learned: null });
  assert.equal(v.block, false);
  assert.equal(v.allow, true);
});

/* -------------------------------------------------------------- 小红书 */
test('小红书: sponsored note, selling-course note and a normal note', () => {
  const html = `
  <main>
    <section class="note-item">
      <a class="cover" href="/explore/1"><img src="a.jpg"></a>
      <div class="footer">
        <a class="title"><span>换季护肤清单</span></a>
        <div class="author-wrapper"><span class="name">小美</span></div>
      </div>
      <span class="ad-badge">赞助</span>
    </section>
    <section class="note-item">
      <a class="cover" href="/explore/2"><img src="b.jpg"></a>
      <div class="footer">
        <a class="title"><span>3个月陪跑训练营｜名额有限</span></a>
        <div class="author-wrapper"><span class="name">卖课老师</span></div>
      </div>
    </section>
    <section class="note-item">
      <a class="cover" href="/explore/3"><img src="c.jpg"></a>
      <div class="footer">
        <a class="title"><span>周末去爬山啦</span></a>
        <div class="author-wrapper"><span class="name">路人</span></div>
      </div>
    </section>
  </main>`;
  const { CYP, document } = boot(html, 'https://www.xiaohongshu.com/explore');
  const settings = CYP.migrateSettings({});
  const profile = CYP.profile(settings, 'xiaohongshu');
  const cards = document.querySelectorAll('section.note-item');

  const ad = CYP.Engine._sites.xiaohongshu.extract(cards[0], { settings, profile });
  assert.equal(ad.flags.promoted, true);
  assert.equal(judge(CYP, 'xiaohongshu', {}, ad).block, true);

  const course = CYP.Engine._sites.xiaohongshu.extract(cards[1], { settings, profile });
  assert.equal(course.author, '卖课老师');
  const v = judge(CYP, 'xiaohongshu', { sites: { xiaohongshu: { course: true } } }, course);
  assert.equal(v.block, true);
  assert.equal(v.category, 'course');

  const normal = CYP.Engine._sites.xiaohongshu.extract(cards[2], { settings, profile });
  assert.equal(judge(CYP, 'xiaohongshu', {}, normal).block, false);
});

test('小红书: toxic comment is caught by the extreme/abuse buckets', () => {
  const html = `
  <main><div class="comment-item">
    <span class="author"><span class="name">路人</span></span>
    <div class="content">普信男真下头，男的都没一个好东西</div>
  </div></main>`;
  const { CYP, document } = boot(html, 'https://www.xiaohongshu.com/explore/1');
  const settings = CYP.migrateSettings({});
  const rec = CYP.Engine._sites.xiaohongshu.extract(document.querySelector('.comment-item'), {
    settings,
    profile: CYP.profile(settings, 'xiaohongshu')
  });
  const v = judge(CYP, 'xiaohongshu', { sites: { xiaohongshu: { extreme: true } } }, rec);
  assert.equal(v.block, true);
  assert.equal(v.category, 'extreme');
});

test('小红书: a comment is hidden on its own, a note is hidden whole', () => {
  const html = `
  <main>
    <section class="note-item" id="note">
      <a class="cover" href="/explore/1"><img src="a.jpg"></a>
      <div class="footer"><a class="title"><span>标题</span></a></div>
      <div class="comments">
        <div class="comment-item" id="c1"><div class="content">评论</div></div>
      </div>
    </section>
  </main>`;
  const { CYP, document } = boot(html, 'https://www.xiaohongshu.com/explore/1');
  const adapter = CYP.Engine._sites.xiaohongshu;
  const note = document.getElementById('note');
  const comment = document.getElementById('c1');
  assert.equal(adapter.containerOf(comment), comment, '评论不能连带整篇笔记一起折叠');
  assert.equal(adapter.containerOf(note.querySelector('.title')), note);
});

/* ------------------------------------------------------------------ generic */
test('Generic: paragraph text is judged with the generic profile', () => {
  const html = `
  <main><article>
    <h1>社区周报</h1>
    <p>本周我们发布了三个小版本，修好了登录闪退的问题，感谢反馈。</p>
  </article></main>`;
  const { CYP, document } = boot(html, 'https://blog.example.com/p/1');
  const settings = CYP.migrateSettings({ sites: { generic: { enabled: true } } });
  const profile = CYP.profile(settings, 'generic');
  const rec = CYP.Engine._sites.generic.extract(document.querySelector('p'), { settings, profile });
  const v = judge(CYP, 'generic', { sites: { generic: { enabled: true } } }, rec);
  assert.equal(v.block, false);
});

console.log('');
if (failures.length) {
  console.error(`${failures.length} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`${passed} passed`);
