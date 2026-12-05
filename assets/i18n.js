/* Green Crown · languages: Arabic (Tunisian Derja) and French. English, German and Italian are marked «قريبًا».
   The pages are written in Arabic. Every other language is a dictionary keyed by that Arabic text
   (assets/i18n/<lang>.js), so the markup and the scripts keep one language and the dictionary follows them.

   This file runs in the <head>, before the first paint:
   1. it picks the language: ?lang=xx in the address, then the visitor's last choice, then Arabic;
   2. it sets lang and dir on <html>, so the layout is right from the first frame;
   3. it loads the dictionary, then translates the page (text, alt, aria-label, title, placeholder, <meta>),
      the <template>s, and everything the scripts add or change later.

   In code:  GCI18N.t('النص')                the text in the page's language
             GCI18N.t('زيتونة', n)            a dictionary entry can pick its words by a count
             GCI18N.t('نصيبك', null, 'ch')    'ch|نصيبك' first: the same Arabic can mean two things
             GCI18N.ready.then(…)             once the dictionary is in
   Leave a part alone with translate="no". Add ?i18n=debug to list every Arabic text with no translation. */
(() => {
  const LANGS = {
    ar: { name: 'عربي', short: 'ع', dir: 'rtl', loc: 'en-US' },          // Arabic pages write 1,250 with Latin digits
    fr: { name: 'Français', short: 'FR', dir: 'ltr', loc: 'fr-FR' },
    en: { name: 'English', short: 'EN', dir: 'ltr', soon: true },
    de: { name: 'Deutsch', short: 'DE', dir: 'ltr', soon: true },
    it: { name: 'Italiano', short: 'IT', dir: 'ltr', soon: true },
  };
  const SRC = 'ar', KEY = 'gc-lang';
  const root = document.documentElement;
  const here = new URL(location.href);
  const usable = l => !!LANGS[l] && !LANGS[l].soon;

  let lang = here.searchParams.get('lang');
  try {
    if (usable(lang)) localStorage.setItem(KEY, lang);
    else lang = localStorage.getItem(KEY);
  } catch (e) {}
  if (!usable(lang)) lang = SRC;
  root.lang = lang;
  root.dir = LANGS[lang].dir;

  const AR = /[؀-ۿ]/;
  const ATTRS = ['alt', 'aria-label', 'title', 'placeholder'];
  const norm = s => String(s).replace(/\s+/g, ' ').trim();
  const debug = here.searchParams.get('i18n') === 'debug';

  let words = null;                          // Map: Arabic → text, or a function of a count
  let patterns = [];                          // [RegExp, text or function]: Arabic with {0}, {1}… slots
  let numFmt = s => s;                        // numbers are written 1,250.5 in the Arabic; each language rewrites them
  const cache = new Map(), missing = new Set();

  /* ───────── words ───────── */
  const slot = s => AR.test(s) ? t(s) : /^[\d,]+(\.\d+)?$/.test(s) ? numFmt(s) : s;
  const fromPatterns = k => {
    if (cache.has(k)) return cache.get(k);
    let out;
    for (const [re, v] of patterns) {
      const m = k.match(re);
      if (!m) continue;
      const args = m.slice(1).map(slot);
      out = typeof v === 'function' ? v(...args) : v.replace(/\{(\d)\}/g, (_, i) => args[i]);
      break;
    }
    cache.set(k, out);
    return out;
  };
  function t(s, n, ctx) {
    if (!words || s == null || !AR.test(s)) return s;
    const k = norm(s);
    let v = ctx != null ? words.get(`${ctx}|${k}`) : undefined;
    if (v === undefined) v = words.get(k);
    if (v === undefined) v = fromPatterns(k);
    if (v === undefined) {
      if (debug && !missing.has(k)) { missing.add(k); console.warn('[i18n] no ' + lang + ':', k); }
      return s;
    }
    return typeof v === 'function' ? v(n) : v;
  }

  /* ───────── the page ───────── */
  const skip = el => el.closest('script, style, [translate="no"]');
  const doText = node => {
    const s = node.data;
    if (!AR.test(s) || !node.parentElement || skip(node.parentElement)) return;
    const v = t(s);
    if (v === s) return;
    const el = node.parentElement;   // a choice in a list keeps its Arabic value: what is sent stays the same
    if (el.tagName === 'OPTION' && !el.hasAttribute('value')) el.setAttribute('value', norm(s));
    node.data = s.match(/^\s*/)[0] + v + s.match(/\s*$/)[0];   // keep the spaces around it
  };
  const doAttr = (el, a) => {
    const s = el.getAttribute(a);
    if (s && AR.test(s) && !skip(el)) { const v = t(s); if (v !== s) el.setAttribute(a, v); }
  };
  const walk = node => {
    if (node.nodeType === 3) return doText(node);
    if (node.nodeType === 1) {
      if (skip(node)) return;
      ATTRS.forEach(a => doAttr(node, a));
      if (node.tagName === 'TEMPLATE') walk(node.content);
    } else if (node.nodeType !== 11) return;
    const it = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: n => n.nodeType === 1 && n.matches('script, style, [translate="no"]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
    });
    for (let n = it.nextNode(); n; n = it.nextNode()) {
      if (n.nodeType === 3) doText(n);
      else { ATTRS.forEach(a => doAttr(n, a)); if (n.tagName === 'TEMPLATE') walk(n.content); }
    }
  };
  // whatever scripts add or change later; a change it makes itself is French already, so it stops there
  const watch = new MutationObserver(recs => recs.forEach(r => {
    if (r.type === 'childList') r.addedNodes.forEach(walk);
    else if (r.type === 'characterData') doText(r.target);
    else doAttr(r.target, r.attributeName);
  }));

  /* ───────── the switcher: [data-lang] buttons and list items, in the header and the phone menu ───────── */
  const mark = () => {
    document.querySelectorAll('[data-lang]').forEach(el => {
      const l = el.dataset.lang, on = l === lang;
      if (LANGS[l] && LANGS[l].soon) el.setAttribute('aria-disabled', 'true');
      el.setAttribute(el.tagName === 'LI' ? 'aria-selected' : 'aria-pressed', on);
    });
    // the header button names the language; where the header is short of room it shows the short form (assets/i18n.css)
    document.querySelectorAll('[data-lang-now]').forEach(el => { el.textContent = LANGS[lang].name; el.dataset.short = LANGS[lang].short; });
  };
  const set = l => {
    if (!usable(l) || l === lang) return;
    try { localStorage.setItem(KEY, l); } catch (e) {}
    const u = new URL(location.href);
    if (l === SRC) u.searchParams.delete('lang'); else u.searchParams.set('lang', l);
    location.assign(u);
  };

  let done;
  const ready = new Promise(ok => { done = ok; });
  const start = () => {
    if (words) {
      walk(document.head);
      document.querySelectorAll('meta[name="description"], meta[property^="og:"]').forEach(m => doAttr(m, 'content'));
      walk(document.body);
      watch.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
      if (debug) setTimeout(() => console.info(`[i18n] ${missing.size} texts without ${lang}`, [...missing]), 4000);
    }
    mark();
    root.classList.remove('i18n-wait');
    done();
  };
  const whenParsed = fn => document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', fn, { once: true }) : fn();

  window.GCI18N = {
    lang, dir: LANGS[lang].dir, locale: LANGS[lang].loc, langs: LANGS, ready, t, set,
    // the dictionary file calls this: add('fr', { 'عربي': 'français', … }, { num })
    add(l, dict, opt = {}) {
      if (l !== lang) return;
      words = new Map();
      patterns = [];
      Object.entries(dict).forEach(([k, v]) => {
        if (/\{\d\}/.test(k)) {
          const re = '^' + norm(k).replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, '(.+?)') + '$';
          patterns.push([new RegExp(re), v]);
        } else words.set(norm(k), v);
      });
      // the pattern with the most fixed words wins: «المرحلة {0} من {1}» before «المرحلة {0}»
      const fixed = re => re.source.replace(/\(\.\+\?\)/g, '').length;
      patterns.sort((a, b) => fixed(b[0]) - fixed(a[0]));
      if (opt.num) numFmt = opt.num;
      whenParsed(start);
    },
    missing: () => [...missing],
  };

  if (lang === SRC) whenParsed(start);
  else {
    // the page stays hidden until it reads in its language (assets/i18n.css), never more than 2.5 s
    root.classList.add('i18n-wait');
    setTimeout(() => root.classList.remove('i18n-wait'), 2500);
    const s = document.createElement('script');
    // the dictionary carries this file's ?v=: bump the one in the page when either file changes
    s.src = document.currentScript.src.replace(/i18n\.js(\?.*)?$/, `i18n/${lang}.js$1`);
    s.onerror = () => whenParsed(start);
    document.head.append(s);
  }
})();
