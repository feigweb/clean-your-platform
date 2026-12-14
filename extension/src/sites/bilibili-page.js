/* Main-world bridge for Bilibili video pages.
   Runs in the page's own JS context (injected by the background via
   chrome.scripting.executeScript with world: "MAIN"), so it can read
   `__INITIAL_STATE__`, use the page's cookies, and call Bilibili's public APIs
   without CORS surprises. It only answers one request type and never mutates the
   page. */
(function () {
  'use strict';
  if (window.__cypBiliHelper) return;
  window.__cypBiliHelper = true;

  var API = 'https://api.bilibili.com';

  function bvidFromUrl() {
    var m = location.pathname.match(/\/(BV[0-9A-Za-z]{9,})/);
    if (m) return m[1];
    var s = window.__INITIAL_STATE__;
    return (s && s.bvid) || '';
  }

  function stateInfo() {
    var s = window.__INITIAL_STATE__ || {};
    var v = s.videoData || {};
    return {
      aid: s.aid || v.aid,
      bvid: s.bvid || v.bvid || bvidFromUrl(),
      cid: v.cid || s.cid || (v.pages && v.pages[0] && v.pages[0].cid),
      title: v.title || '',
      desc: v.desc || '',
      duration: v.duration || 0,
      owner: (v.owner && v.owner.name) || '',
      tags: (v.tag || []).map(function (t) { return t && t.tag_name; }).filter(Boolean),
      pages: (v.pages || []).map(function (p) {
        return { cid: p.cid, part: p.part, duration: p.duration };
      })
    };
  }

  function getJson(url) {
    return fetch(url, { credentials: 'include' })
      .then(function (r) { return r.json(); })
      .catch(function (e) { return { __error: String((e && e.message) || e) }; });
  }

  function viewInfo(bvid) {
    if (!bvid) return Promise.resolve(null);
    return getJson(API + '/x/web-interface/view?bvid=' + encodeURIComponent(bvid)).then(function (res) {
      if (!res || res.code !== 0 || !res.data) return null;
      var d = res.data;
      return {
        aid: d.aid,
        bvid: d.bvid,
        cid: d.cid,
        title: d.title || '',
        desc: d.desc || '',
        duration: d.duration || 0,
        owner: (d.owner && d.owner.name) || '',
        tags: (d.tname ? [d.tname] : []),
        pages: (d.pages || []).map(function (p) {
          return { cid: p.cid, part: p.part, duration: p.duration };
        })
      };
    });
  }

  function playerInfo(aid, cid) {
    if (!aid || !cid) return Promise.resolve({ chapters: [], subtitles: [] });
    var urls = [
      API + '/x/player/v2?aid=' + aid + '&cid=' + cid,
      API + '/x/player/wbi/v2?aid=' + aid + '&cid=' + cid
    ];
    var i = 0;
    function next() {
      if (i >= urls.length) return Promise.resolve({ chapters: [], subtitles: [] });
      var url = urls[i++];
      return getJson(url).then(function (res) {
        if (!res || res.code !== 0 || !res.data) return next();
        var d = res.data;
        var subtitles = ((d.subtitle && d.subtitle.subtitles) || []).map(function (s) {
          return {
            lan: s.lan,
            doc: s.lan_doc,
            url: s.subtitle_url && s.subtitle_url.indexOf('//') === 0 ? 'https:' + s.subtitle_url : s.subtitle_url
          };
        });
        var chapters = (d.view_points || []).map(function (p) {
          return { from: p.from, to: p.to, text: p.content };
        });
        return { chapters: chapters, subtitles: subtitles };
      });
    }
    return next();
  }

  function subtitleBody(subtitles) {
    if (!subtitles || !subtitles.length) return Promise.resolve({ transcript: [], lan: '' });
    var pick = null;
    for (var i = 0; i < subtitles.length; i++) {
      var s = subtitles[i];
      if (!s.url) continue;
      if (!pick && /^zh/i.test(s.lan || '')) pick = s;
      if (!pick) pick = s;
    }
    if (!pick) return Promise.resolve({ transcript: [], lan: '' });
    return getJson(pick.url).then(function (res) {
      if (!res || !res.body) return { transcript: [], lan: pick.lan };
      return {
        lan: pick.lan,
        transcript: res.body.map(function (line) {
          return { t: Math.round(line.from), text: String(line.content || '').trim() };
        }).filter(function (x) { return x.text; })
      };
    });
  }

  function buildInfo() {
    var st = stateInfo();
    var bvid = st.bvid || bvidFromUrl();
    var warnings = [];
    var base = viewInfo(bvid).then(function (view) {
      var merged = Object.assign({}, st, view || {});
      if (!view) warnings.push('view-api');
      // A different bvid than the cached state means SPA navigation; trust the API.
      if (view && view.bvid && view.bvid !== st.bvid) merged = Object.assign({}, st, view);
      merged.bvid = merged.bvid || bvid;
      if (!merged.cid && st.pages && st.pages.length) merged.cid = st.pages[0].cid;
      return merged;
    });
    return base.then(function (info) {
      return playerInfo(info.aid, info.cid).then(function (extra) {
        if (!extra.chapters.length && !extra.subtitles.length) warnings.push('player-api');
        return subtitleBody(extra.subtitles).then(function (sub) {
          if (!sub.transcript.length) warnings.push('no-subtitle');
          return {
            bvid: info.bvid,
            aid: info.aid,
            cid: info.cid,
            title: info.title || document.title.replace(/_哔哩哔哩.*$/, ''),
            desc: info.desc || '',
            duration: info.duration || 0,
            owner: info.owner || '',
            tags: info.tags || [],
            pages: info.pages || [],
            chapters: extra.chapters,
            subtitles: extra.subtitles.map(function (s) { return { lan: s.lan, doc: s.doc }; }),
            transcript: sub.transcript,
            subtitleLan: sub.lan,
            warnings: warnings
          };
        });
      });
    });
  }

  window.addEventListener('message', function (event) {
    if (event.source !== window) return;
    var msg = event.data;
    if (!msg || msg.__cyp !== 'video:req') return;
    var reply = function (payload) {
      window.postMessage(Object.assign({ __cyp: 'video:res', id: msg.id }, payload), '*');
    };
    try {
      buildInfo().then(function (data) {
        reply({ ok: true, data: data });
      }).catch(function (e) {
        reply({ ok: false, error: String((e && e.message) || e) });
      });
    } catch (e) {
      reply({ ok: false, error: String((e && e.message) || e) });
    }
  });
})();
