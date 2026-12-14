/* X / Twitter adapter.
   Selectors follow the stable data-testid hooks X has kept for years; everything
   is defensive because the DOM is rebuilt on every render pass. */
(function () {
  'use strict';
  var CYP = (globalThis.CYP = globalThis.CYP || {});
  var D = CYP.dom;
  var LEX = CYP.LEX;

  var TWEET = 'article[data-testid="tweet"]';
  var LABEL_HINT = /(promoted|sponsored|parody|commentary|sensitive|广告|推广|赞助|敏感|模仿|评论账号|自动化)/i;
  var TEXT = '[data-testid="tweetText"]';
  var USER = '[data-testid="User-Name"]';

  function isFocalTweet(el) {
    if (!/\/status\/\d+/.test(location.pathname)) return false;
    if (el.getAttribute('tabindex') !== '-1') return false;
    var column = document.querySelector('[data-testid="primaryColumn"]');
    if (!column) return false;
    var first = column.querySelector(TWEET);
    return first === el;
  }

  function authorOf(el) {
    var userBox = el.querySelector(USER);
    var name = '';
    var handle = '';
    if (userBox) {
      var spans = userBox.querySelectorAll('span');
      for (var i = 0; i < spans.length && !name; i++) {
        if (spans[i].childElementCount === 0) {
          var t = (spans[i].textContent || '').trim();
          if (t && t.charAt(0) !== '@' && !/^(·|follows you)$/i.test(t)) name = t;
        }
      }
      var handleLink = userBox.querySelector('a[href^="/"][role="link"] span');
      var candidates = userBox.querySelectorAll('span');
      for (var j = 0; j < candidates.length; j++) {
        var ht = (candidates[j].textContent || '').trim();
        if (ht.charAt(0) === '@') { handle = ht.slice(1); break; }
      }
      void handleLink;
    }
    if (!name) {
      var profileLink = el.querySelector('a[href^="/"][role="link"]');
      if (profileLink) {
        var href = profileLink.getAttribute('href') || '';
        handle = handle || href.replace(/^\//, '').split('/')[0];
      }
    }
    return { name: name, handle: handle };
  }

  function extract(el) {
    if (isFocalTweet(el)) return null;

    var textEl = el.querySelector(TEXT);
    var text = textEl ? (textEl.textContent || '').trim() : '';
    var author = authorOf(el);

    // Leaf scanning is the expensive part, so first ask the cheap question: does
    // this tweet contain any string that could be a UI label? Most tweets do not,
    // which keeps a 20-tweet render pass in the low-millisecond range.
    var raw = el.textContent || '';
    var mayHaveLabel = LABEL_HINT.test(raw);
    var leaves = mayHaveLabel ? D.leaves(el, 140) : [];
    var skip = TEXT + ', ' + USER;

    var promoted = !!D.hasLabel(el, LEX.adLabels, { nodes: leaves, skipSelector: skip });
    if (!promoted) {
      var social = el.querySelector('[data-testid="socialContext"]');
      if (social) {
        var ctx = (social.textContent || '').trim();
        if (/^(promoted|ad|sponsored|广告|推广)$/i.test(ctx)) promoted = true;
      }
    }

    var sensitiveLabel = D.hasLabel(el, LEX.sensitiveMarkers, { nodes: leaves, skipSelector: skip, maxLeaves: 60 });
    var mediaEl = el.querySelector('[data-testid="tweetPhoto"], [data-testid="videoPlayer"], [data-testid="videoComponent"], [data-testid="card.wrapper"]');
    var ariaSensitive = !!el.querySelector('[aria-label*="sensitive" i], [aria-label*="敏感"]');
    var hasMedia = !!mediaEl;

    var userBox = el.querySelector(USER);
    var accountLabel = userBox
      ? D.findLabel(userBox, LEX.accountLabels, { skipSelector: TEXT, maxLeaves: 40 })
      : null;

    var links = D.links(textEl || el);
    var promoLink = links.some(function (l) {
      if (!l.host) return false;
      return LEX.spam.linkShorteners.some(function (h) { return l.host.indexOf(h) !== -1; }) ||
        LEX.spam.promoHosts.some(function (h) { return l.host.indexOf(h) !== -1; });
    });

    var handle = author.handle || '';
    var botish = !!(/bot(account)?$/i.test(handle) || /\d{8,}$/.test(handle) ||
      D.hasLabel(userBox || el, LEX.botName, { maxLeaves: 20, skipSelector: TEXT }));

    var followsYou = !!el.querySelector('[data-testid="userFollowIndicator"]');

    return {
      site: 'x',
      kind: 'post',
      title: '',
      text: text,
      author: author.name,
      handle: handle,
      url: (el.querySelector('a[href*="/status/"]') || {}).href || location.href,
      flags: {
        promoted: promoted,
        bot: botish,
        botLabel: botish,
        accountLabel: accountLabel,
        nsfw: !!sensitiveLabel || ariaSensitive,
        sensitive: !!sensitiveLabel || ariaSensitive,
        hasMedia: hasMedia,
        followsYou: followsYou,
        ambiguous: promoLink && !promoted
      },
      links: links
    };
  }

  CYP.registerSite({
    id: 'x',
    profileId: 'x',
    priority: 20,
    match: function (host) { return /(^|\.)(x|twitter)\.com$/.test(host); },
    itemSelectors: [TWEET],
    containerSelectors: ['div[data-testid="cellInnerDiv"]'],
    extract: extract,
    css: function () { return ''; }
  });
})();
