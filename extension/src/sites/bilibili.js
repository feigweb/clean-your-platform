/* Bilibili adapter: video cards (adjust: cards, feed, related, rank) and the
   comment tree. The "大肥鱼" class of accounts is handled with three levels of
   evidence: explicit name list, signature patterns, and (aggressive) low-effort
   mass-production markers. */
(function () {
  'use strict';
  var CYP = (globalThis.CYP = globalThis.CYP || {});
  var D = CYP.dom;
  var LEX = CYP.LEX;
  var U = CYP.util;

  var CARD_SELECTORS = [
    'div.bili-video-card',
    'div.feed-card',
    'div.video-page-card-small',
    'div.rank-item',
    'div.video-item',
    'div.bili-dyn-item'
  ];
  var COMMENT_SELECTORS = ['div.reply-item', 'div.sub-reply-item'];

  var BOT_LABELS = ['bot', '机器人', '官方账号'];
  var PIN_LABELS = ['置顶'];
  /* @ has to reach a real user: `12345@qq.com` and a bare `@` do not count.
     Ported from the setup the reference project converged on. */
  var RE_AT = /(?:^|[^\w.+-])@[\w\u4e00-\u9fa5\u3040-\u30ff\uac00-\ud7af-]/;
  var RE_QUOTE = /^回复\s*@[\s\S]{0,40}?\s*[:：]\s*/;
  var PERSONA_WEAK = ['鲸鱼', '鯨魚', '主人'];

  var LOW_QUALITY = ['震惊', '揭秘', '盘点', '合集', '必看', '全网最', '第一集', '完整版', '合集版', '解说'];

  function commentProfile(settings, base) {
    var c = (settings.sites.bilibili && settings.sites.bilibili.comments) || {};
    var p = Object.assign({}, base);
    p.abuse = !!c.abuse;
    p.sexual = !!c.sexual;
    p.bots = !!c.ai;
    p.spam = true;
    p.ai = { enabled: !!c.ai, mode: 'pattern', list: (base.ai && base.ai.list) || [] };
    p.politics = { enabled: !!(c.politics && c.politics.enabled), tier: (c.politics && c.politics.tier) || 2 };
    p.course = c.course === undefined ? true : !!c.course;
    p.extreme = c.extreme === undefined ? true : !!c.extreme;
    p.persona = { enabled: !!(base.persona && base.persona.enabled), tier: (base.persona && base.persona.tier) || 'brand' };
    p.ads = false;
    p.nsfw = { enabled: false, aggressiveness: 'strict' };
    p.labeled = { enabled: false, kinds: [] };
    return p;
  }

  function aiAuthorMatch(name, list) {
    if (!name) return false;
    var compactName = U.compact(name);
    for (var i = 0; i < list.length; i++) {
      var needle = U.compact(list[i]);
      if (needle && compactName.indexOf(needle) !== -1) return true;
    }
    return false;
  }

  function aiSignature(name, text, mode) {
    var tx = CYP.Rules.texts(name + ' ' + text);
    var nameHit = LEX.aiAccountName.some(function (term) {
      return CYP.Rules.matcher(term)(CYP.Rules.texts(name));
    });
    var contentHit = LEX.aiContent.some(function (term) {
      return CYP.Rules.matcher(term)(tx);
    });
    if (mode === 'seed') return false;
    if (nameHit) return true;
    if (contentHit) return true;
    if (mode === 'aggressive') {
      var low = 0;
      for (var i = 0; i < LOW_QUALITY.length; i++) {
        if (text.indexOf(LOW_QUALITY[i]) !== -1) low++;
      }
      if (low >= 2) return true;
    }
    return false;
  }

  function videoRecord(el, ctx) {
    var profile = ctx.profile;
    var title = D.txt(el, [
      '.bili-video-card__info--tit',
      '.video-name',
      'a.title',
      '.title',
      'h3'
    ]);
    var author = D.txt(el, [
      '.bili-video-card__info--author',
      '.bili-video-card__info--owner',
      '.up-name',
      '.name',
      '.bili-video-card__info--bottom .name'
    ]);
    var desc = D.txt(el, ['.bili-video-card__info--desc', '.desc']);
    if (!title && !author) return null;

    var adNode = el.querySelector('.bili-video-card__info--ad, [class*="ad-tag"], [class*="adTag"]');
    var promoted = !!adNode || D.hasLabel(el, LEX.adLabels, { maxLeaves: 60 });

    var aiList = (profile.ai && profile.ai.list) || [];
    var aiAccount = false;
    if (profile.ai.enabled) {
      aiAccount = aiAuthorMatch(author, aiList) ||
        aiSignature(author, title + ' ' + desc, profile.ai.mode || 'pattern');
    }

    var links = D.links(el);
    var bvid = el.querySelector('a[href*="/video/"]');

    return {
      site: 'bilibili',
      kind: 'video',
      title: title,
      text: desc,
      author: author,
      handle: '',
      url: (bvid && bvid.getAttribute('href')) || location.href,
      flags: {
        promoted: promoted,
        sponsored: promoted,
        hasMedia: true,
        aiAccount: aiAccount,
        ambiguous: !promoted && LEX.aiContent.some(function (t) { return title.indexOf(t) !== -1; })
      },
      links: links
    };
  }

  function commentRecord(el, ctx) {
    var body = el.querySelector('.reply-content, .reply-content-container .content, .sub-reply-content');
    var text = body ? (body.textContent || '').trim() : '';
    if (!text) return null;
    var author = D.txt(el, ['.user-name', '.sub-user-name', 'a.name', '.name']);
    var profile = commentProfile(ctx.settings, ctx.profile);
    var aiList = (profile.ai && profile.ai.list) || [];

    var botish = aiAuthorMatch(author, aiList) ||
      !!D.hasLabel(el, BOT_LABELS, { maxLeaves: 20 });

    var personaWhy = null;
    if (profile.persona && profile.persona.enabled) {
      personaWhy = personaHit(author, text, profile.persona.tier);
    }

    var pinned = !!el.querySelector('.top-tag, [class*="top-tag"], [class*="topTag"]') ||
      !!D.hasLabel(el, PIN_LABELS, { maxLeaves: 24 });

    return {
      site: 'bilibili',
      kind: 'comment',
      title: '',
      text: text,
      author: author,
      handle: '',
      url: location.href,
      localProfile: profile,
      flags: {
        hasMedia: !!el.querySelector('img, video'),
        bot: !!botish,
        aiAccount: !!botish,
        persona: !!personaWhy,
        personaWhy: personaWhy || '',
        pinned: pinned,
        ambiguous: text.length > 12 && text.length < 40
      },
      links: D.links(body || el)
    };
  }

  /* AI-persona fingerprint, tiered the way the reference blocker tiers it:
       brand → 名字/品牌词
       at    → 叠加批量 @（先剥掉「回复 @x:」前缀）
       kill  → 再叠加单字「鱼/鲸」与全角标点/直角引号 */
  function personaHit(name, text, tier) {
    var nameTx = CYP.Rules.texts(name);
    var tx = CYP.Rules.texts(text);

    for (var i = 0; i < LEX.persona.name.length; i++) {
      var n = U.toSimp(U.compact(LEX.persona.name[i]));
      if (n && nameTx.fold.indexOf(n) !== -1) return '账号名';
    }
    for (var b = 0; b < LEX.persona.brand.length; b++) {
      var brand = U.toSimp(U.compact(LEX.persona.brand[b]));
      if (brand && (tx.fold.indexOf(brand) !== -1 || nameTx.fold.indexOf(brand) !== -1)) return '品牌词';
    }
    if (tier === 'brand') return null;

    for (var w = 0; w < PERSONA_WEAK.length; w++) {
      var weak = U.toSimp(U.compact(PERSONA_WEAK[w]));
      if (weak && tx.fold.indexOf(weak) !== -1) return '品牌词';
    }
    var body = text.replace(RE_QUOTE, '');
    if (body.indexOf('@') !== -1 && RE_AT.test(body)) return '批量@';
    if (tier === 'at') return null;

    for (var c = 0; c < LEX.persona.killChars.length; c++) {
      if (tx.fold.indexOf(U.toSimp(LEX.persona.killChars[c])) !== -1) return '单字';
    }
    if (LEX.persona.punctuation.test(text)) return '标点';
    return null;
  }

  function extract(el, ctx) {
    if (el.matches(COMMENT_SELECTORS.join(','))) return commentRecord(el, ctx);
    return videoRecord(el, ctx);
  }

  CYP.registerSite({
    id: 'bilibili',
    profileId: 'bilibili',
    priority: 20,
    match: function (host) { return /(^|\.)bilibili\.com$/.test(host); },
    itemSelectors: CARD_SELECTORS.concat(COMMENT_SELECTORS),
    containerOf: function (el) {
      if (el.matches && el.matches(COMMENT_SELECTORS.join(','))) return el;
      // Cards are matched twice (inner video card + outer grid cell). Hide the
      // whole cell so the bar takes its place and stats count once.
      var outer = el.closest && el.closest('div.feed-card, div.bili-dyn-item, div.rank-item, div.video-item, div.video-page-card-small');
      return outer || el;
    },
    extract: extract,
    css: function (profile) {
      if (!profile.ads) return '';
      return '.ad-report,.bili-video-card__info--ad,[class*="ad-floor"]{display:none!important}';
    },
    sweep: function (root, profile) {
      if (!profile.ads || !root.querySelectorAll) return;
      if (root.classList && (root.classList.contains('ad-report') || root.id === 'ad-report')) {
        root.style.display = 'none';
      }
    }
  });
})();
