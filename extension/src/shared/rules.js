/* Rule engine: turns a site-neutral record into a decision with reasons.
   Design goals
   -------------
   * deterministic and explainable (every block carries the terms that caused it)
   * tier-aware so precision can be traded for recall with one slider
   * cheap enough to run on every DOM node (no allocation-heavy regex per node:
     compiled patterns are cached)
   * never makes network calls; the LLM layer in llm.js sits above this. */
(function () {
  'use strict';
  var CYP = (globalThis.CYP = globalThis.CYP || {});
  var U = CYP.util;
  var LEX = CYP.LEX;

  var WEIGHTS = {
    ads: { t1: 100, t2: 40 },
    spam: { t1: 46, t2: 24 },
    scam: { t1: 52, t2: 26 },
    bot: { t1: 100, t2: 40 },
    labeled: { t1: 100, t2: 60 },
    abuse: { t1: 46, t2: 26, t3: 12 },
    sexual: { t1: 46, t2: 20 },
    politics: { t1: 46, t2: 26, t3: 12 },
    ai: { t1: 34, t2: 18 },
    course: { t1: 46, t2: 24, t3: 12 },
    extreme: { t1: 52, t2: 26, t3: 12 },
    persona: { t1: 52, t2: 26, t3: 14 },
    nsfw: { t1: 100, t2: 46, t3: 24 }
  };

  var CJK_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;
  var patternCache = new Map();

  function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /* One compiled matcher per term. CJK terms are substring matches on the
     collapsed form (defeats "傻 逼" / "傻*逼"); latin terms get word-ish
     boundaries so "sex" never fires inside "Sussex". */
  function matcher(term) {
    var t = String(term).toLowerCase();
    var cached = patternCache.get(t);
    if (cached) return cached;
    var fn;
    if (CJK_RE.test(t)) {
      // Simplified-folded needle so 「肥魚」 matches 「肥鱼」.
      var needle = U.toSimp(U.compact(t));
      fn = function (texts) {
        return needle.length > 0 && texts.fold.indexOf(needle) !== -1;
      };
    } else {
      var body = escapeRe(t).replace(/\\?\s+/g, '\\s+');
      var re;
      try {
        re = new RegExp('(?<![a-z0-9])' + body + '(?![a-z0-9])', 'i');
      } catch (e) {
        re = new RegExp('(^|[^a-z0-9])' + body + '([^a-z0-9]|$)', 'i');
      }
      fn = function (texts) {
        return re.test(texts.folded) || re.test(texts.raw);
      };
    }
    patternCache.set(t, fn);
    return fn;
  }

  function texts(text) {
    var comp = U.compact(text);
    return {
      raw: U.normalize(text),
      compact: comp,
      folded: U.foldLeet(text),
      fold: U.toSimp(comp)
    };
  }

  /* Returns the distinct terms of `list` that appear, capped so one very long
     comment cannot dominate the score. */
  function hits(list, tx, cap) {
    var found = [];
    if (!list) return found;
    for (var i = 0; i < list.length; i++) {
      if (matcher(list[i])(tx)) {
        found.push(list[i]);
        if (cap && found.length >= cap) break;
      }
    }
    return found;
  }

  function tierScore(weights, hitMap) {
    var score = 0;
    var reasons = [];
    for (var tier in hitMap) {
      if (!Object.prototype.hasOwnProperty.call(hitMap, tier)) continue;
      var list = hitMap[tier];
      if (!list.length) continue;
      var w = weights[tier] || 0;
      // A second occurrence of the same tier is worth half: repetition is a
      // weaker signal than a second independent cue.
      var n = Math.min(list.length, 3);
      score += w + (n - 1) * (w / 2);
      reasons.push({ tier: tier, terms: list.slice(0, 3), weight: w });
    }
    return { score: Math.min(100, Math.round(score)), reasons: reasons };
  }

  function userIds(record) {
    var out = [];
    var a = U.compact(record.author || '');
    var h = U.compact((record.handle || '').replace(/^@/, ''));
    if (a) out.push(a);
    if (h) out.push(h);
    return out;
  }

  function listIncludesAuthor(list, ids) {
    if (!list || !list.length) return false;
    for (var i = 0; i < list.length; i++) {
      var k = U.compact(list[i].replace(/^@/, ''));
      if (!k) continue;
      if (ids.indexOf(k) !== -1) return true;
    }
    return false;
  }

  function learnedAuthor(learned, ids) {
    if (!learned || !learned.authors) return false;
    for (var i = 0; i < ids.length; i++) {
      if (learned.authors[ids[i]] && learned.authors[ids[i]].block) return true;
    }
    return false;
  }

  /* ---- public: evaluate -------------------------------------------------- */
  function evaluate(record, profile, ctx) {
    ctx = ctx || {};
    var settings = ctx.settings || {};
    var learned = ctx.learned || null;
    var user = settings.user || {};

    var label = function (cat) {
      return (LEX.reasons && LEX.reasons[cat]) || cat;
    };

    var composed = [record.title || '', record.text || ''].join('\n');
    var tx = texts(composed);
    var flags = record.flags || {};
    var ids = userIds(record);
    var result = {
      block: false,
      category: 'none',
      score: 0,
      threshold: profile.threshold,
      hard: false,
      allow: false,
      reasons: [],
      ambiguous: false,
      suppressed: [],
      signals: {}
    };

    if (!profile.enabled) return result;

    // A comment the uploader pinned is part of the video's own content; hiding it
    // would silently remove context the creator chose to show.
    if (flags.pinned) {
      result.allow = true;
      result.suppressed.push({ cat: 'pinned' });
      return result;
    }

    // 1. explicit allow lists win over everything.
    if (listIncludesAuthor(user.allowAuthors, ids)) {
      result.allow = true;
      return result;
    }
    if (user.allowTerms && user.allowTerms.length) {
      for (var ai = 0; ai < user.allowTerms.length; ai++) {
        var needle = U.toSimp(U.compact(user.allowTerms[ai]));
        if (needle && tx.fold.indexOf(needle) !== -1) {
          result.allow = true;
          return result;
        }
      }
    }
    if (profile.minChars && tx.compact.length && tx.compact.length < profile.minChars) {
      return result;
    }

    var hasMedia = !!flags.hasMedia;

    // 2. hard rules, in priority order.
    var hard = [];
    if (listIncludesAuthor(user.blockAuthors, ids)) {
      hard.push({ cat: 'author', label: label('author') });
    } else if (learnedAuthor(learned, ids)) {
      hard.push({ cat: 'learned', label: label('learned') });
    }
    if (!hard.length) {
      if (profile.ads && (flags.promoted || flags.sponsored)) {
        hard.push({ cat: 'ad', label: label('ad') });
      }
      if (profile.bots && (flags.bot || flags.botLabel)) {
        hard.push({ cat: 'bot', label: label('bot') });
      }
      if (profile.labeled.enabled && flags.accountLabel) {
        var kinds = profile.labeled.kinds || [];
        if (!kinds.length || kinds.indexOf(flags.accountLabel) !== -1) {
          hard.push({ cat: 'labeled', label: label('labeled') + '：' + flags.accountLabel });
        } else {
          result.suppressed.push({ cat: 'labeled', detail: flags.accountLabel });
        }
      }
      if (profile.ai.enabled && flags.aiAccount) {
        hard.push({ cat: 'ai', label: label('ai') });
      }
      if (profile.persona && profile.persona.enabled && flags.persona) {
        hard.push({
          cat: 'persona',
          label: label('persona') + (flags.personaWhy ? '：' + flags.personaWhy : '')
        });
      }
    }

    // 3. NSFW: platform marker first, then text/media heuristics per strength.
    var nsfwHit = null;
    if (profile.nsfw.enabled) {
      if (flags.nsfw || flags.sensitive) nsfwHit = { cat: 'nsfw', label: label('nsfw') };
      else if (profile.nsfw.aggressiveness !== 'strict') {
        var explicit = hits(LEX.sexual.t1, tx, 2);
        var suggestive = hits(LEX.sexual.t2, tx, 2);
        if (explicit.length && (hasMedia || profile.nsfw.aggressiveness === 'aggressive')) {
          nsfwHit = { cat: 'nsfw', label: label('nsfw'), terms: explicit };
        } else if (profile.nsfw.aggressiveness === 'aggressive' && suggestive.length >= 2) {
          nsfwHit = { cat: 'nsfw', label: label('nsfw'), terms: suggestive };
        }
      }
    }
    if (nsfwHit) hard.push(nsfwHit);

    if (hard.length) {
      result.block = true;
      result.hard = true;
      result.score = 100;
      result.category = hard[0].cat;
      result.reasons = hard.slice(0, 3);
      return result;
    }

    // 4. soft scoring, one bucket per category the user kept enabled.
    var buckets = {};
    var addBucket = function (cat, enabled, table, gate) {
      if (!enabled) return;
      var map = {};
      for (var tier in table) {
        if (!Object.prototype.hasOwnProperty.call(table, tier)) continue;
        if (!table[tier] || !table[tier].length) continue;
        if (gate && !gate(tier)) {
          var skipped = hits(table[tier], tx, 3);
          if (skipped.length) result.suppressed.push({ cat: cat, tier: tier, terms: skipped });
          continue;
        }
        var found = hits(table[tier], tx, 3);
        if (found.length) map[tier] = found;
      }
      var scored = tierScore(WEIGHTS[cat] || {}, map);
      if (!scored.score) return;
      if (!buckets[cat]) buckets[cat] = { score: 0, reasons: [] };
      buckets[cat].score = Math.min(100, buckets[cat].score + scored.score);
      buckets[cat].reasons = buckets[cat].reasons.concat(scored.reasons);
    };

    var maxTier = profile.maxTier || 2;
    var tierGate = function (tier) { return Number(tier.slice(1)) <= maxTier; };
    var politicsGate = function (tier) {
      return Number(tier.slice(1)) <= Math.min(profile.politics.tier || 2, maxTier);
    };

    addBucket('spam', profile.spam, { t1: LEX.spam.t1, t2: LEX.spam.t2 }, tierGate);
    addBucket('scam', profile.spam, { t1: LEX.scam.t1, t2: LEX.scam.t2 }, tierGate);
    addBucket('abuse', profile.abuse, { t1: LEX.abuse.t1, t2: LEX.abuse.t2, t3: LEX.abuse.t3 }, tierGate);
    addBucket('sexual', profile.sexual, { t1: LEX.sexual.t1, t2: LEX.sexual.t2 }, tierGate);
    addBucket('course', profile.course, { t1: LEX.course.t1, t2: LEX.course.t2, t3: LEX.course.t3 }, tierGate);
    addBucket('extreme', profile.extreme, { t1: LEX.extreme.t1, t2: LEX.extreme.t2, t3: LEX.extreme.t3 }, tierGate);
    addBucket('politics', profile.politics.enabled, {
      t1: LEX.politics.t1,
      t2: LEX.politics.t2,
      t3: LEX.politics.t3
    }, politicsGate);

    // User-supplied terms ride the same scoring path, so the sensitivity slider
    // and per-term learning apply to them too.
    var custom = {};
    var extra = user.extraTerms || [];
    for (var ei = 0; ei < extra.length; ei++) {
      var term = extra[ei];
      if (!term || !term.text) continue;
      var catName = String(term.cat || 'spam').toLowerCase();
      var tierName = 't' + U.clamp(Number(term.tier) || 2, 1, 3);
      custom[catName] = custom[catName] || {};
      custom[catName][tierName] = custom[catName][tierName] || [];
      custom[catName][tierName].push(term.text);
    }
    var ENABLED = {
      ads: profile.ads,
      spam: profile.spam,
      scam: profile.spam,
      bot: profile.bots,
      abuse: profile.abuse,
      sexual: profile.sexual,
      politics: profile.politics.enabled,
      ai: profile.ai.enabled,
      labeled: profile.labeled.enabled,
      course: profile.course,
      extreme: profile.extreme,
      persona: !!(profile.persona && profile.persona.enabled)
    };
    Object.keys(custom).forEach(function (cat) {
      addBucket(cat, ENABLED[cat] !== false, custom[cat], cat === 'politics' ? politicsGate : tierGate);
    });

    // 5. per-term learning: terms the user keeps un-hiding fade out.
    var terms = learned && learned.terms ? learned.terms : null;
    var muted = [];
    if (terms) {
      for (var cat in buckets) {
        if (!Object.prototype.hasOwnProperty.call(buckets, cat)) continue;
        var catReasons = buckets[cat].reasons;
        for (var r = 0; r < catReasons.length; r++) {
          var keep = [];
          for (var t = 0; t < catReasons[r].terms.length; t++) {
            var tkey = U.compact(catReasons[r].terms[t]);
            var stat = terms[tkey];
            if (stat && stat.a >= 3 && stat.a > (stat.b || 0) * 2) {
              muted.push(catReasons[r].terms[t]);
              continue;
            }
            keep.push(catReasons[r].terms[t]);
          }
          if (!keep.length) catReasons[r].weight = 0;
          catReasons[r].terms = keep;
        }
        var recalculated = 0;
        for (var rr = 0; rr < catReasons.length; rr++) {
          var n = Math.min(catReasons[rr].terms.length, 3);
          if (n === 0) continue;
          recalculated += catReasons[rr].weight + (n - 1) * (catReasons[rr].weight / 2);
        }
        buckets[cat].score = Math.min(100, Math.round(recalculated));
        buckets[cat].reasons = catReasons.filter(function (x) { return x.terms.length; });
        if (!buckets[cat].score) delete buckets[cat];
      }
    }
    if (muted.length) result.suppressed.push({ cat: 'muted', terms: muted.slice(0, 4) });

    var best = null;
    for (var c in buckets) {
      if (!Object.prototype.hasOwnProperty.call(buckets, c)) continue;
      var b = buckets[c];
      var weightMul = 1;
      if (learned && learned.rules && learned.rules[c] && typeof learned.rules[c].w === 'number') {
        weightMul = U.clamp(learned.rules[c].w, 0.4, 1.6);
      }
      var adjusted = U.clamp(Math.round(b.score * weightMul), 0, 100);
      b.adjusted = adjusted;
      if (!best || adjusted > best.adjusted) best = Object.assign({ cat: c }, b);
    }

    result.signals = buckets;
    if (best) {
      result.score = best.adjusted;
      result.category = best.cat;
      result.reasons = best.reasons.map(function (r) {
        return { cat: best.cat, label: label(best.cat) + '·' + r.tier, terms: r.terms, weight: r.weight };
      });
      if (result.score >= profile.threshold) {
        result.block = true;
      }
    }

    // 6. ambiguous → candidate for the model. A weak structural hint (adapter
    //    said "looks promotional") also promotes to ambiguous.
    var floor = Math.max(12, profile.threshold - 26);
    result.ambiguous = !result.block && (result.score >= floor || !!flags.ambiguous);
    return result;
  }

  function describe(verdict) {
    if (!verdict.reasons || !verdict.reasons.length) return '规则命中';
    var r = verdict.reasons[0];
    var terms = (r.terms || []).slice(0, 2).join(' / ');
    return terms ? r.label + '：' + terms : r.label;
  }

  /* Cheap predicate used by adapters that must decide whether a node is worth
     extracting at all (avoid building records for obviously clean nodes). */
  function hasAnySignal(text, profile) {
    var tx = texts(text);
    var cats = [
      profile.spam ? LEX.spam.t1 : null,
      profile.abuse ? LEX.abuse.t1 : null,
      profile.abuse ? LEX.abuse.t2 : null,
      profile.sexual ? LEX.sexual.t1 : null,
      profile.politics.enabled && Math.min(profile.politics.tier || 2, profile.maxTier || 2) >= 2 ? LEX.politics.t2 : null,
      profile.ai.enabled ? LEX.aiContent : null,
      profile.course ? LEX.course.t1 : null,
      profile.extreme ? LEX.extreme.t1 : null
    ];
    for (var i = 0; i < cats.length; i++) {
      if (cats[i] && hits(cats[i], tx, 1).length) return true;
    }
    return false;
  }

  CYP.Rules = {
    evaluate: evaluate,
    describe: describe,
    hasAnySignal: hasAnySignal,
    matcher: matcher,
    texts: texts,
    WEIGHTS: WEIGHTS
  };
})();
