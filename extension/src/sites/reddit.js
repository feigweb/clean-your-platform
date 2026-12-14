/* Reddit adapter — works on the current shreddit surface and the legacy
   `.thing` DOM so old.reddit keeps functioning. */
(function () {
  'use strict';
  var CYP = (globalThis.CYP = globalThis.CYP || {});
  var D = CYP.dom;
  var LEX = CYP.LEX;

  var NSFW_LABELS = ['nsfw', '18+', 'mature content', '成人内容'];

  function extract(el, ctx) {
    var promoted = false;
    if (el.tagName === 'SHREDDIT-AD-POST') promoted = true;
    if (!promoted && el.querySelector('[data-testid="promoted-label"], [class*="promoted"], faceplate-tracker[source="promoted"]')) {
      promoted = true;
    }
    if (!promoted && D.hasLabel(el, LEX.adLabels, { maxLeaves: 60 })) promoted = true;

    var title = D.txt(el, ['[slot="title"]', 'a[slot="full-post-link"]', 'h1', 'h3', '[data-testid="post-title"]']);
    var body = D.txt(el, ['[slot="text-body"]', '[data-post-click-location="text-body"]', '.md']);
    var author = D.txt(el, ['[slot="authorName"]', 'a[href^="/user/"]', '[data-testid="post_author_link"]']);
    author = author.replace(/^u\//, '');

    var nsfw = false;
    if (el.getAttribute) {
      var attr = el.getAttribute('nsfw');
      if (attr !== null && attr !== 'false') nsfw = true;
      if ((el.getAttribute('data-nsfw') || '') === 'true') nsfw = true;
    }
    if (!nsfw && el.querySelector('[data-testid="nsfw-label"], [class*="nsfw"], .over18')) nsfw = true;
    if (!nsfw && D.hasLabel(el, NSFW_LABELS, { maxLeaves: 40 })) nsfw = true;

    var flair = D.txt(el, ['[slot="flair"]', 'shreddit-post-flair', '.flair']);
    var botAuthor = /bot$/i.test(author) || /automoderator/i.test(author);
    var botFlair = /\bbot\b/i.test(flair);
    var accountLabel = botAuthor || botFlair ? 'automated' : null;

    if (!title && !body && !promoted) return null;

    return {
      site: 'reddit',
      kind: el.matches('shreddit-comment, [data-testid="comment"]') ? 'comment' : 'post',
      title: title,
      text: body,
      author: author,
      handle: author,
      url: location.href,
      flags: {
        promoted: promoted,
        sponsored: promoted,
        bot: botAuthor,
        botLabel: botAuthor || botFlair,
        accountLabel: accountLabel,
        nsfw: nsfw,
        sensitive: nsfw,
        hasMedia: !!el.querySelector('img, video, shreddit-player, [slot="post-media-container"]')
      },
      links: D.links(el)
    };
  }

  CYP.registerSite({
    id: 'reddit',
    profileId: 'reddit',
    priority: 20,
    match: function (host) { return /(^|\.)reddit\.com$/.test(host) || /(^|\.)redd\.it$/.test(host); },
    itemSelectors: [
      'shreddit-post',
      'shreddit-ad-post',
      'shreddit-comment',
      'div[data-testid="post-container"]',
      'div[data-testid="comment"]',
      'div.thing'
    ],
    extract: extract,
    css: function (profile) {
      var css = '';
      if (profile.ads) css += 'shreddit-ad-post{display:none!important}';
      return css;
    }
  });
})();
