/* 小红书 adapter. The web client ships hashed class names that churn between
   releases, so the hooks used here are the few semantic ones that have survived:
   `section.note-item` for feed cards, `.comment-item` for comments, and the
   `.title / .author-wrapper .name / .content` text slots. */
(function () {
  'use strict';
  var CYP = (globalThis.CYP = globalThis.CYP || {});
  var D = CYP.dom;
  var LEX = CYP.LEX;

  var NOTE = 'section.note-item, div.note-item';
  var COMMENT = 'div.comment-item';
  var AD_LABELS = LEX.adLabels.concat(['赞助', '商业合作', '品牌合作', '购买同款']);

  function isComment(el) {
    return el.matches(COMMENT);
  }

  function noteRecord(el) {
    var title = D.txt(el, ['.footer .title', 'a.title', '.note-title', '.title']);
    var author = D.txt(el, ['.author-wrapper .name', '.author .name', 'a.name', '.name']);
    var desc = D.txt(el, ['#detail-desc', '.note-text', '.desc', '.note-content']);
    if (!title && !desc) return null;

    var promoted = !!el.querySelector('[class*="ad-badge"], [class*="sponsor"], [class*="ad-tag"]') ||
      D.hasLabel(el, AD_LABELS, { maxLeaves: 60 }) !== null;
    var hasGoods = !!el.querySelector('[class*="goods"], [class*="commodity"], [class*="shop"]');

    return {
      site: 'xiaohongshu',
      kind: 'post',
      title: title,
      text: desc,
      author: author,
      handle: '',
      url: (el.querySelector('a[href*="/explore/"], a[href*="/search_result/"]') || {}).href || location.href,
      flags: {
        promoted: promoted,
        sponsored: promoted,
        hasMedia: !!el.querySelector('img, video'),
        hasGoods: hasGoods,
        ambiguous: hasGoods && !promoted
      },
      links: D.links(el)
    };
  }

  function commentRecord(el) {
    var text = D.txt(el, ['.content', '.note-text', '.comment-content']);
    if (!text) return null;
    var author = D.txt(el, ['.author .name', '.name', 'a.name']);
    return {
      site: 'xiaohongshu',
      kind: 'comment',
      title: '',
      text: text,
      author: author,
      handle: '',
      url: location.href,
      flags: {
        hasMedia: !!el.querySelector('img, video'),
        ambiguous: text.length > 10 && text.length < 30
      },
      links: D.links(el)
    };
  }

  function extract(el, ctx) {
    void ctx;
    return isComment(el) ? commentRecord(el) : noteRecord(el);
  }

  CYP.registerSite({
    id: 'xiaohongshu',
    profileId: 'xiaohongshu',
    priority: 20,
    match: function (host) { return /(^|\.)xiaohongshu\.com$/.test(host); },
    itemSelectors: [NOTE, COMMENT],
    containerOf: function (el) {
      // A comment inside a note's detail page must not take the whole note down.
      if (el.matches && el.matches(COMMENT)) return el;
      var note = el.closest ? el.closest(NOTE) : null;
      return note || el;
    },
    extract: extract,
    css: function () { return ''; }
  });
})();
