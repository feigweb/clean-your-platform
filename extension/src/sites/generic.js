/* Generic adapter for any site the user opted into. Deliberately conservative:
   it only looks at article-ish containers and standalone paragraphs, and the
   default site profile keeps the threshold high (minChars + politics tier) so a
   random blog does not get shredded. */
(function () {
  'use strict';
  var CYP = (globalThis.CYP = globalThis.CYP || {});
  var D = CYP.dom;

  var CONTAINERS = [
    'article',
    '[role="article"]',
    '[data-testid*="post"]',
    '[class*="post-card"]',
    '[class*="post-item"]',
    '[class*="feed-item"]',
    '[class*="comment-item"]'
  ];

  function extract(el, ctx) {
    var isParagraph = el.tagName === 'P';
    var text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text) return null;
    var title = isParagraph ? '' : D.txt(el, ['h1', 'h2', '[class*="title"]', '[itemprop="headline"]']);
    if (!isParagraph) text = text.slice(0, 1500);

    var author = D.txt(el, [
      '[rel="author"]',
      '[itemprop="author"]',
      '[class*="author"]',
      '[class*="byline"]'
    ]);

    var links = D.links(el);
    return {
      site: 'generic',
      kind: isParagraph ? 'text' : 'post',
      title: title,
      text: text,
      author: author,
      handle: '',
      url: location.href,
      flags: {
        hasMedia: !!el.querySelector('img, video, iframe, picture'),
        ambiguous: text.length > 60 && text.length < 200
      },
      links: links
    };
  }

  CYP.registerSite({
    id: 'generic',
    profileId: 'generic',
    priority: -50,
    match: function () { return true; },
    itemSelectors: CONTAINERS.concat(['main p', 'body p']),
    containerOf: function (el) {
      if (el.tagName === 'P') {
        var block = el.closest('article, li, blockquote, [role="article"], [class*="comment"], [class*="post"]');
        return block || el;
      }
      return el;
    },
    extract: extract,
    css: function () { return ''; }
  });
})();
