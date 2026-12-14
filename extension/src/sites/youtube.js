/* YouTube adapter: feed/recommendation cards, Shorts, and every ad surface that
   ships in the recommendation feed. In-stream player ads are intentionally left
   alone — skipping them tends to break playback negotiation. */
(function () {
  'use strict';
  var CYP = (globalThis.CYP = globalThis.CYP || {});
  var D = CYP.dom;

  var ADS = [
    'ytd-ad-slot-renderer',
    'ytd-in-feed-ad-layout-renderer',
    'ytd-promoted-sparkles-web-renderer',
    'ytd-promoted-sparkles-text-search-renderer',
    'ytd-promoted-video-renderer',
    'ytd-display-ad-renderer',
    'ytd-banner-promo-renderer',
    'ytd-statement-banner-renderer',
    'ytd-companion-slot-renderer',
    'ytd-action-companion-ad-renderer',
    'ytd-compact-promoted-video-renderer',
    '#masthead-ad'
  ];

  var CARDS = [
    'ytd-rich-item-renderer',
    'ytd-video-renderer',
    'ytd-compact-video-renderer',
    'ytd-grid-video-renderer',
    'ytd-reel-item-renderer',
    'ytd-playlist-video-renderer',
    'ytd-compact-radio-renderer',
    'yt-lockup-view-model',
    'ytm-shorts-lockup-view-model',
    'ytm-video-with-context-renderer'
  ];

  var TITLE_SELECTORS = [
    '#video-title',
    'a#video-title-link',
    'yt-formatted-string#video-title',
    'h3 a.yt-simple-endpoint',
    'h3 span.yt-core-attributed-string',
    'span#video-title',
    'h3',
    '[aria-label][role="link"]'
  ];

  var CHANNEL_SELECTORS = [
    'ytd-channel-name a',
    'ytd-channel-name #text',
    '#channel-name a',
    '#channel-name #text',
    '.ytd-channel-name a',
    'yt-content-metadata-view-model a'
  ];

  function isAd(el) {
    for (var i = 0; i < ADS.length; i++) {
      if (el.matches && el.matches(ADS[i])) return true;
    }
    return false;
  }

  function extract(el, ctx) {
    var ad = isAd(el);
    var title = D.txt(el, TITLE_SELECTORS);
    var channel = D.txt(el, CHANNEL_SELECTORS);
    var meta = D.txt(el, ['#metadata-line', '.inline-metadata-item', 'yt-content-metadata-view-model']);
    if (!ad && !title) return null;

    var promoBadge = !ad && !!el.querySelector('[class*="badge"] , badge-shape');
    var badgeText = promoBadge ? (el.querySelector('[class*="badge"]') || {}).textContent : '';
    var promoted = ad || /sponsored|广告|赞助/i.test(badgeText || '');

    return {
      site: 'youtube',
      kind: 'video',
      title: title,
      text: meta,
      author: channel,
      handle: '',
      url: (el.querySelector('a[href*="/watch"], a[href*="/shorts/"]') || {}).href || location.href,
      flags: {
        promoted: promoted,
        sponsored: promoted,
        hasMedia: true,
        ambiguous: false
      },
      links: []
    };
  }

  CYP.registerSite({
    id: 'youtube',
    profileId: 'youtube',
    priority: 20,
    match: function (host) { return /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/.test(host); },
    itemSelectors: ADS.concat(CARDS),
    extract: extract,
    css: function (profile) {
      if (!profile.ads) return '';
      return [
        ADS.join(',') + '{display:none!important}',
        'ytd-rich-item-renderer:has(ytd-ad-slot-renderer), ytd-rich-section-renderer:has(ytd-statement-banner-renderer){display:none!important}',
        'ytd-rich-item-renderer:has(ytd-in-feed-ad-layout-renderer){display:none!important}'
      ].join('\n');
    }
  });
})();
