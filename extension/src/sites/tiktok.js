/* TikTok web adapter. The web client is heavily obfuscated and its class names
   are unstable, so everything keys off data-e2e attributes that have survived
   several redesigns. */
(function () {
  'use strict';
  var CYP = (globalThis.CYP = globalThis.CYP || {});
  var D = CYP.dom;
  var LEX = CYP.LEX;

  var CARD = '[data-e2e="recommend-list-item-container"], [data-e2e="search-card-container"], [data-e2e="user-post-item"]';

  function extract(el, ctx) {
    if (el.getAttribute && el.getAttribute('data-e2e') === 'ad-label') {
      return {
        site: 'tiktok',
        kind: 'video',
        title: '',
        text: '',
        author: '',
        handle: '',
        url: location.href,
        flags: { promoted: true, sponsored: true, hasMedia: true },
        links: []
      };
    }

    var desc = D.txt(el, [
      '[data-e2e="video-desc"]',
      '[data-e2e="search-card-desc"]',
      '[data-e2e="browse-video-desc"]',
      'h1[data-e2e="browse-video-desc"]'
    ]);
    var author = D.txt(el, [
      '[data-e2e="video-author-uniqueid"]',
      '[data-e2e="search-card-user-unique-id"]',
      '[data-e2e="browse-username"]',
      'a[href^="/@"]'
    ]).replace(/^@/, '');
    if (!desc && !author) return null;

    var promo = !!el.querySelector('[data-e2e="ad-label"], [data-e2e="promoted-label"]') ||
      D.hasLabel(el, LEX.adLabels, { maxLeaves: 40 }) !== null;

    var botish = /bot$/i.test(author) || /\d{7,}$/.test(author);

    return {
      site: 'tiktok',
      kind: 'video',
      title: '',
      text: desc,
      author: author,
      handle: author,
      url: (el.querySelector('a[href*="/video/"]') || {}).href || location.href,
      flags: {
        promoted: !!promo,
        sponsored: !!promo,
        bot: botish,
        hasMedia: true,
        ambiguous: desc.length > 40 && desc.length < 120
      },
      links: D.links(el)
    };
  }

  CYP.registerSite({
    id: 'tiktok',
    profileId: 'tiktok',
    priority: 20,
    match: function (host) { return /(^|\.)tiktok\.com$/.test(host); },
    itemSelectors: [CARD, '[data-e2e="ad-label"]'],
    containerOf: function (el) {
      if (el.getAttribute && el.getAttribute('data-e2e') === 'ad-label') {
        return el.closest(CARD) || el.parentElement || el;
      }
      return el;
    },
    extract: extract,
    css: function (profile) {
      return '';
    }
  });
})();
