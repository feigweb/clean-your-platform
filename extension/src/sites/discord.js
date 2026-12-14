/* Discord adapter.
   Message rows are identified by id, which survives Discord's hashed class
   churn. Continuation messages have no header, so the author is carried forward
   per messages-list container. */
(function () {
  'use strict';
  var CYP = (globalThis.CYP = globalThis.CYP || {});
  var D = CYP.dom;
  var U = CYP.util;
  var LEX = CYP.LEX;

  var authorCache = new WeakMap();

  function isDM() {
    return /\/channels\/@me(\/|$)/.test(location.pathname) || location.pathname.indexOf('/@me') === 0;
  }

  function channelKey(el) {
    return el.closest('[data-list-id="chat-messages"], [class*="messagesWrapper"], main') || document.body;
  }

  function channelName() {
    var header = document.querySelector('[class*="channelName"] h1, [class*="title"] h1, h1[class*="title"]');
    if (header) return (header.textContent || '').trim();
    return location.pathname.split('/').filter(Boolean).pop() || '';
  }

  function allowed(profile) {
    var list = profile.allowChannels || [];
    if (!list.length) return false;
    var name = channelName();
    var id = location.pathname.split('/').filter(Boolean).pop() || '';
    for (var i = 0; i < list.length; i++) {
      var needle = String(list[i]).trim();
      if (!needle) continue;
      if (needle === id || (name && name.toLowerCase() === needle.toLowerCase())) return true;
    }
    return false;
  }

  function extract(el, ctx) {
    var profile = ctx.profile;
    if (profile.skipDMs && isDM()) return null;
    if (allowed(profile)) return null;

    var contentEl = el.querySelector('[id^="message-content-"], [class*="messageContent"], [class*="markup"]');
    var text = contentEl ? (contentEl.textContent || '').trim() : '';
    var embed = el.querySelector('[class*="embedWrapper"], [class*="embedFull"]');
    if (embed) text = (text + ' ' + (embed.textContent || '').trim()).trim();

    var nameEl = el.querySelector('[id^="message-username-"], h3 [class*="username"], [class*="username"]');
    var name = nameEl ? (nameEl.textContent || '').trim() : '';
    var key = channelKey(el);
    var cached = authorCache.get(key) || { name: '', bot: false };
    if (name) {
      var botTag = el.querySelector('[class*="botTag"], [aria-label="Bot"], [aria-label="机器人"]');
      var bot = !!botTag || /bot$/i.test(U.compact(name)) || /\bbot\b/i.test(name);
      authorCache.set(key, { name: name, bot: bot });
      cached = { name: name, bot: bot };
    }
    if (!text && !cached.name) return null;
    if (!text) return null;

    var links = D.links(el);

    return {
      site: 'discord',
      kind: 'message',
      title: '',
      text: text,
      author: cached.name,
      handle: '',
      url: location.href,
      flags: {
        bot: cached.bot,
        botLabel: cached.bot,
        hasMedia: !!el.querySelector('img, video, [class*="imageWrapper"]'),
        ambiguous: links.length > 0 && text.length < 200
      },
      links: links
    };
  }

  CYP.registerSite({
    id: 'discord',
    profileId: 'discord',
    priority: 20,
    match: function (host) { return /(^|\.)discord(app)?\.com$/.test(host); },
    itemSelectors: [
      'li[id^="chat-messages-"]',
      '[data-list-item-id^="chat-messages___"]',
      'div[class*="messageListItem"]'
    ],
    containerSelectors: ['li[id^="chat-messages-"]', '[data-list-item-id^="chat-messages___"]'],
    extract: extract,
    css: function (profile) {
      if (!profile.bots) return '';
      // The bot tag is a stable visual anchor for "this row is a bot".
      return '';
    }
  });
})();
