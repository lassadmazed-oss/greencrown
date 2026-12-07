/* Green Crown · the profitability study of GREEN CROWN Super Intensif (#returns, styled by assets/roi.css).
   One farming system for every contract; the three offers differ only by how long the client gets the harvest.

   The study's tariff (Green Crown 2.0, set by the company; the admin validates the prices):
     GREEN 10 · 50 د.ت · GREEN 20 · 100 د.ت · GREEN 30 · 150 د.ت: the right to the harvest, paid once, fixed at signing;
     the full care: 10 د.ت a tree a year (water, ploughing, fertiliser, treatments, pruning, upkeep, harvest, press,
     basic transport), revised once a year on the real costs.
   The farming (the study's central values; the visitor moves them):
     1,250 trees a hectare · 9,000 kg of olives a hectare when grown (7.2 kg a tree) · 18% of oil (1.296 kg a tree)
     · 12 د.ت a kilo of oil · each year the oil's price and the care rise by their own rate (3% and 3% to start).
     A young tree gives 10%, 35% then 65% of its full harvest in its first three campaigns, then all of it; or, ticked,
     the contract counts from the first full campaign (the company carries the years before).
   With the central values, 10 trees on GREEN 20 come out at +190.01 د.ت (5.15%), back in campaign 19: the study's
   own example. Nominal dinars, before tax and before discounting: an estimate for a study, never a promise.

   The words are the page's: Arabic here, put in the visitor's language by assets/i18n.js. The numbers are written
   here, in the visitor's way, and carry translate="no". */
(() => {
  const root = document.querySelector('[data-roi]');
  if (!root) return;
  const sec = root.closest('section');

  const G = window.GC || {};
  const FR = (window.GCI18N || {}).lang === 'fr';
  const RTL = document.documentElement.dir === 'rtl';
  const NB = ' ';

  /* ───────── the model ───────── */
  const DENSITY = 1250;
  const TARIFF = { 10: 50, 20: 100, 30: 150 };
  const CARE0 = 10;
  const RAMP = [.10, .35, .65];
  const MARKET = [10.2, 13.3];                                         // د.ت a kilo in 2026: mills' reference, export average
  const INDEX_YEARS = [1, 5, 10, 15, 20, 30];

  const study = ({ term, qty, yieldT, ext, px0, oilG, careG, full }) => {
    const kgTree = yieldT * 1000 / DENSITY, right = TARIFF[term] * qty;
    const rows = [];
    let paid = 0, value = 0, oil = 0, care = 0;
    for (let y = 1; y <= term; y++) {
      const f = full ? 1 : (RAMP[y - 1] ?? 1);
      const careTree = CARE0 * (1 + careG) ** (y - 1), px = px0 * (1 + oilG) ** (y - 1);
      const o = kgTree * ext * f * qty, v = o * px, c = careTree * qty + (y === 1 ? right : 0);
      paid += c; value += v; oil += o; care += careTree * qty;
      rows.push({ y, careTree, px, oil: o, value: v, paid: c, cumPaid: paid, cumValue: value, bal: value - paid });
    }
    const back = rows.find(r => r.bal >= 0);
    return { term, qty, kgTree, right, care, paid, value, oil, rows, net: value - paid, roi: (value - paid) / paid,
      perTree: (value - paid) / qty, payback: back ? back.y : null };
  };

  /* ───────── numbers, in the visitor's way ───────── */
  const fmt = (v, max = 0, min = 0) => {
    const s = (+v).toLocaleString('en-US', { minimumFractionDigits: min, maximumFractionDigits: max });
    return FR ? s.replace(/,/g, NB).replace('.', ',') : s;
  };
  const dt = v => fmt(v, 2);                                          // dinars: 1,000 · 2,687.04
  const sign = v => (v < 0 ? '−' : '+') + dt(Math.abs(v));
  const pct = (v, signed) => (signed ? (v < 0 ? '−' : '+') : '') + fmt(Math.abs(v) * 100, 2) + (FR ? NB + '%' : '%');
  const years = y => (G.years ? G.years(y) : y <= 10 ? `${y} سنين` : `${y} سنة`);
  const olives = n => (G.olives ? G.olives(n) : `${n} زيتونة`);

  /* ───────── the page's pieces ───────── */
  const $ = s => root.querySelector(s);
  const out = k => sec.querySelector(`[data-o="${k}"]`);
  const set = (k, v) => { const el = out(k); if (el && el.textContent !== v) el.textContent = v; };
  const neg = (k, on) => { const el = out(k); if (el) el.classList.toggle('neg', on); };
  const offers = [...root.querySelectorAll('[data-term]')];
  const qtyBox = $('#roiQty'), qtyR = $('#roiQtyR'), full = $('#roiFull');
  const ranges = { yieldT: $('#roiYield'), ext: $('#roiExt'), px0: $('#roiPx'), oilG: $('#roiOilG'), careG: $('#roiCareG') };
  const plot = $('[data-plot]'), svg = plot.querySelector('svg'), tip = plot.querySelector('.roi-tip'), pin = plot.querySelector('.roi-pin');
  const tbody = root.querySelector('.roi-table tbody'), idxBody = sec.querySelector('.roi-idx tbody');

  const S = { term: 20, qty: 10, yieldT: 9, ext: .18, px0: 12, oilG: .03, careG: .03, full: false };
  const fill = r => r.style.setProperty('--p', `${(r.value - r.min) / (r.max - r.min) * 100}%`);
  root.querySelectorAll('.roi-tick').forEach(t => t.style.setProperty('--t', (t.dataset.at - ranges.px0.min) / (ranges.px0.max - ranges.px0.min)));

  /* ───────── draw ───────── */
  let cur = null;
  const render = () => {
    const r = cur = study(S);

    // the three offers, each with what one tree gives on it, with the values of the moment
    offers.forEach(b => {
      const t = +b.dataset.term, one = study({ ...S, term: t, qty: 1 });
      b.setAttribute('aria-pressed', String(t === S.term));
      set('p' + t, fmt(TARIFF[t]));
      set('c' + t, fmt(CARE0));
      set('n' + t, sign(one.net));
      neg('n' + t, one.net < 0);
    });

    // what is moved
    set('yieldT', fmt(S.yieldT, 1));
    set('kgTree', fmt(r.kgTree, 2));
    set('ext', pct(S.ext));
    set('px', fmt(S.px0, 1));
    set('oilG', pct(S.oilG));
    set('careG', pct(S.careG));

    // what it gives
    set('net', sign(r.net));
    out('net').closest('.rh-v').classList.toggle('neg', r.net < 0);
    set('scope', `${olives(r.qty)} على ${years(r.term)} إنتاجية`);
    set('roi', pct(r.roi, true));
    neg('roi', r.roi < 0);
    out('pbYes').hidden = !r.payback;
    out('pbNo').hidden = !!r.payback;
    if (r.payback) set('pb', fmt(r.payback));
    set('perTree', sign(r.perTree));
    set('right', dt(r.right));
    set('care', dt(r.care));
    set('paid', dt(r.paid));
    set('value', dt(r.value));
    set('oil', fmt(r.oil, 2));

    // campaign by campaign (numbers only: the words are in the head)
    const td = (v, n) => `<td${n ? ' class="neg"' : ''}><bdi dir="ltr">${v}</bdi></td>`;
    tbody.innerHTML = r.rows.map(x => `<tr${x.y === r.payback ? ' class="meet"' : ''}>${td(x.y)}${td(fmt(x.careTree, 2, 2))}${td(fmt(x.px, 2, 2))}` +
      `${td(fmt(x.oil, 2))}${td(dt(x.value))}${td(dt(x.paid))}${td(sign(x.bal), x.bal < 0)}</tr>`).join('');
    set('tOil', fmt(r.oil, 2)); set('tVal', dt(r.value)); set('tPaid', dt(r.paid)); set('tNet', sign(r.net));
    neg('tNet', r.net < 0);

    // the care and the oil's price over the years, at the rates of the moment
    set('care0', fmt(CARE0));
    set('xCare', pct(S.careG));
    set('xOil', pct(S.oilG));
    idxBody.innerHTML = INDEX_YEARS.map(y => `<tr>${td(y)}${td(fmt(CARE0 * (1 + S.careG) ** (y - 1), 2, 2))}${td(fmt(S.px0 * (1 + S.oilG) ** (y - 1), 2, 2))}</tr>`).join('');

    // the study's reference numbers, with the values of the moment
    const oilTree = r.kgTree * S.ext, valTree = oilTree * S.px0;
    set('rDen', fmt(DENSITY));
    set('rYield', fmt(S.yieldT * 1000));
    set('rKg', fmt(r.kgTree, 2));
    set('rExt', pct(S.ext));
    set('rOil', fmt(oilTree, 3));
    set('rPx', fmt(S.px0, 1));
    set('rVal', fmt(valTree, 3));
    set('rCare', fmt(CARE0));
    set('rLeft', (valTree - CARE0 < 0 ? '−' : '') + fmt(Math.abs(valTree - CARE0), 3));
    neg('rLeft', valTree - CARE0 < 0);

    draw();
  };

  /* the chart: two sums over the campaigns, the first at the start of the line (on the right in Arabic) */
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, text) => {
    const e = document.createElementNS(NS, tag);
    Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v));
    if (text != null) e.textContent = text;
    return e;
  };
  const niceStep = v => {
    const raw = v / 4, mag = 10 ** Math.floor(Math.log10(raw || 1)), f = raw / mag;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
  };
  let geo = null, at = null;

  const draw = () => {
    const r = cur;
    if (!r) return;
    const W = plot.clientWidth, H = plot.clientHeight;
    if (!W || !H) return;
    const max = Math.max(r.value, r.paid) * 1.04 || 1, step = niceStep(max), top = Math.ceil(max / step) * step;
    const padS = Math.max(36, fmt(top).length * 7.2 + 14), padE = 70, padT = 14, padB = 30;
    const iw = W - padS - padE, ih = H - padT - padB, N = r.term;
    const xAt = y => padS + (N === 1 ? iw / 2 : (y - 1) / (N - 1) * iw);
    const x = y => (RTL ? W - xAt(y) : xAt(y));
    const yy = v => padT + ih - v / top * ih;
    geo = { x, yy, N, W, padS, iw };

    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren();
    for (let v = 0; v <= top + 1e-9; v += step) {
      const yv = yy(v);
      svg.append(el('line', { class: v === 0 ? 'base' : 'grid', x1: RTL ? padE : padS, x2: RTL ? W - padS : W - padE, y1: yv, y2: yv }));
      svg.append(el('text', { class: 'tick', x: RTL ? W - padS + 10 : padS - 10, y: yv + 4, 'text-anchor': RTL ? 'start' : 'end' }, fmt(v)));
    }
    const every = N <= 10 ? 1 : 5;
    for (let y = 1; y <= N; y++) {
      if (y !== 1 && y % every) continue;
      svg.append(el('text', { class: 'tick', x: x(y), y: H - 8, 'text-anchor': 'middle' }, String(y)));
    }
    svg.append(el('text', { class: 'axis-t', x: RTL ? padE - 26 : W - padE + 26, y: H - 8, 'text-anchor': RTL ? 'end' : 'start' }, 'الحملة'));

    const pts = k => r.rows.map(row => `${x(row.y).toFixed(1)},${yy(row[k]).toFixed(1)}`);
    const pv = pts('cumValue'), pp = pts('cumPaid');
    svg.append(el('path', { class: 'area', d: `M${x(1)},${yy(0)} L${pv.join(' L')} L${x(N)},${yy(0)} Z` }));
    svg.append(el('path', { class: 'ln ln-paid', d: `M${pp.join(' L')}` }));
    svg.append(el('path', { class: 'ln ln-val', d: `M${pv.join(' L')}` }));

    // the two ends, with their sums (the gray one steps aside when they would touch)
    const last = r.rows[N - 1], ev = yy(last.cumValue), ep = yy(last.cumPaid), ex = x(N), off = RTL ? -10 : 10, anchor = RTL ? 'end' : 'start';
    const lp = Math.abs(ev - ep) >= 16 ? ep : ev + (ep >= ev ? 16 : -16);
    svg.append(el('circle', { class: 'dot', cx: ex, cy: ep, r: 4.5, fill: 'var(--paid)' }));
    svg.append(el('circle', { class: 'dot', cx: ex, cy: ev, r: 4.5, fill: 'var(--val)' }));
    svg.append(el('text', { class: 'end', x: ex + off, y: ev + 4, 'text-anchor': anchor }, fmt(last.cumValue)));
    svg.append(el('text', { class: 'end paid', x: ex + off, y: lp + 4, 'text-anchor': anchor }, fmt(last.cumPaid)));

    // where the oil passes what was paid: the money is back
    pin.hidden = true;
    if (r.payback) {
      const k = r.payback, b = r.rows[k - 1], a = k > 1 ? r.rows[k - 2] : null;
      const t = a ? -a.bal / (b.bal - a.bal) : 0;
      const yr = a ? (k - 1) + t : 1, vv = a ? a.cumPaid + (b.cumPaid - a.cumPaid) * t : b.cumPaid;
      const mx = RTL ? W - xAt(yr) : xAt(yr);
      svg.append(el('circle', { class: 'meet', cx: mx, cy: yy(vv), r: 6 }));
      // the label stays between the axis and the end sums; its arrow keeps pointing at the dot
      pin.hidden = false;
      const half = pin.offsetWidth / 2, lo = RTL ? ex + 4 + half : half, hi = RTL ? W - half : ex - 4 - half;
      const px = Math.max(lo, Math.min(hi, mx));
      pin.style.left = `${px}px`;
      pin.style.top = `${yy(vv)}px`;
      pin.style.setProperty('--ax', `${mx - px}px`);
    }

    // the hover layer: a hairline and a dot on each line, at the nearest campaign
    svg.append(el('line', { class: 'xhair', x1: 0, x2: 0, y1: padT, y2: padT + ih, visibility: 'hidden' }));
    svg.append(el('circle', { class: 'dot hv-paid', r: 5, fill: 'var(--paid)', visibility: 'hidden' }));
    svg.append(el('circle', { class: 'dot hv-val', r: 5, fill: 'var(--val)', visibility: 'hidden' }));
    if (at) show(at);
  };

  const show = y => {
    const r = cur;
    if (!r || !geo) return;
    at = Math.min(Math.max(1, y), r.term);
    const row = r.rows[at - 1], cx = geo.x(at);
    const h = svg.querySelector('.xhair'), dv = svg.querySelector('.hv-val'), dp = svg.querySelector('.hv-paid');
    h.setAttribute('x1', cx); h.setAttribute('x2', cx); h.setAttribute('visibility', 'visible');
    dv.setAttribute('cx', cx); dv.setAttribute('cy', geo.yy(row.cumValue)); dv.setAttribute('visibility', 'visible');
    dp.setAttribute('cx', cx); dp.setAttribute('cy', geo.yy(row.cumPaid)); dp.setAttribute('visibility', 'visible');
    tip.querySelector('[data-t="y"]').textContent = fmt(at);
    tip.querySelector('[data-t="val"]').textContent = dt(row.cumValue);
    tip.querySelector('[data-t="paid"]').textContent = dt(row.cumPaid);
    tip.querySelector('[data-t="bal"]').textContent = sign(row.bal);
    tip.classList.add('on');
    plot.classList.add('hov');
    // beside the hairline, on the side with room, inside the plot
    const tw = tip.offsetWidth, th = tip.offsetHeight, W = plot.clientWidth;
    let left = cx + 14;
    if (left + tw > W) left = cx - 14 - tw;
    left = Math.max(0, Math.min(W - tw, left));
    const top = Math.max(0, Math.min(plot.clientHeight - th, geo.yy(row.cumValue) - th / 2));
    tip.style.translate = `${left}px ${top}px`;
  };
  const hide = () => {
    at = null;
    tip.classList.remove('on');
    plot.classList.remove('hov');
    svg.querySelectorAll('.xhair, .hv-val, .hv-paid').forEach(e => e.setAttribute('visibility', 'hidden'));
  };
  const yearAt = clientX => {
    const b = plot.getBoundingClientRect(), px = clientX - b.left, l = RTL ? geo.W - px : px;
    return Math.round((l - geo.padS) / (geo.iw || 1) * (geo.N - 1)) + 1;
  };
  plot.addEventListener('pointermove', e => { if (geo) show(yearAt(e.clientX)); });
  plot.addEventListener('pointerdown', e => { if (geo) show(yearAt(e.clientX)); });
  plot.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
  plot.addEventListener('focus', () => show(at || (cur && cur.payback) || 1));
  plot.addEventListener('blur', hide);
  plot.addEventListener('keydown', e => {
    const fwd = RTL ? 'ArrowLeft' : 'ArrowRight', back = RTL ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === fwd) show((at || 0) + 1);
    else if (e.key === back) show((at || 2) - 1);
    else if (e.key === 'Home') show(1);
    else if (e.key === 'End') show(cur.term);
    else if (e.key === 'Escape') hide();
    else return;
    e.preventDefault();
  });

  /* ───────── what the visitor moves ───────── */
  offers.forEach(b => b.addEventListener('click', () => { S.term = +b.dataset.term; render(); }));
  const setQty = (v, from) => {
    S.qty = Math.max(1, Math.min(1000, Math.round(+v) || 1));
    if (from !== qtyBox) qtyBox.value = S.qty;
    qtyR.value = Math.min(S.qty, +qtyR.max);
    fill(qtyR);
    render();
  };
  qtyR.addEventListener('input', () => setQty(qtyR.value, qtyR));
  qtyBox.addEventListener('input', () => { if (qtyBox.value !== '') setQty(qtyBox.value, qtyBox); });
  qtyBox.addEventListener('change', () => setQty(qtyBox.value));
  const PCT = { ext: 1, oilG: 1, careG: 1 };                         // these sliders show percents, the model wants shares
  Object.entries(ranges).forEach(([k, r]) => r.addEventListener('input', () => { S[k] = PCT[k] ? r.value / 100 : +r.value; fill(r); render(); }));
  full.addEventListener('change', () => { S.full = full.checked; render(); });

  [qtyR, ...Object.values(ranges)].forEach(fill);
  new ResizeObserver(() => draw()).observe(plot);
  render();
})();
