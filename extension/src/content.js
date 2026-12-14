/* Content entry point: pick the adapter for this host and start the engine.
   Also answers popup RPCs about the current page. */
(function () {
  'use strict';
  var CYP = (globalThis.CYP = globalThis.CYP || {});

  var adapter = CYP.pickSite(location.hostname);
  if (!adapter) return;

  function state() {
    return CYP.Engine.getState();
  }

  CYP.store.loadSettings().then(function (settings) {
    CYP.Engine.start(adapter, settings);
  });

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      if (!msg || !msg.type) return undefined;
      var st = state();
      if (msg.type === 'cyp:page:stats') {
        sendResponse({
          site: adapter.id,
          hidden: st ? st.hiddenCount : 0,
          byCategory: st ? st.blocksByCategory : {},
          llmDisabled: st ? st.llmDisabled : null,
          active: !!(st && st.started),
          enabled: !!(st && st.profile && st.profile.enabled)
        });
        return false;
      }
      if (msg.type === 'cyp:page:reset') {
        sendResponse({ ok: CYP.Engine.revealAll() });
        return false;
      }
      if (msg.type === 'cyp:page:rescan') {
        sendResponse({ ok: CYP.Engine.rescan() });
        return false;
      }
      return undefined;
    });
  }
})();
