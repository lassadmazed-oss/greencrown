/* Green Crown · the hero switcher: the numbers 1 to 8 in the header swap the hero's design.
   Design 8 (the orchard photo) is the page's own hero and the default. Designs 1 to 7 are
   <template id="hv-N"> blocks copied into #heroArt. The choice is kept in ?hero=N and localStorage. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement;
  const heroSec = $('.hero'), art = $('#heroArt'), pick = $('#pick');
  if (!heroSec || !art || !pick) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const HEROES = { 1: 'crown', 2: 'branch', 3: 'orbit', 4: 'fan', 5: 'bento', 6: 'field', 7: 'map', 8: 'cine' };

  const fmt = n => Math.round(n).toLocaleString((window.GCI18N && GCI18N.locale) || 'en-US');
  const countUp = el => {
    const to = +el.dataset.to, plain = el.dataset.plain !== undefined;
    if (reduce) { el.textContent = plain ? to : fmt(to); return; }
    const start = plain ? to - 27 : 0, dur = 1600, t0 = performance.now();
    const tick = now => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 4), v = start + (to - start) * e;
      el.textContent = plain ? Math.round(v) : fmt(v);
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  /* the hero's counters run from zero, each at its own pace (data-dur) */
  const countTo = el => {
    const to = +el.dataset.to, plain = el.dataset.plain !== undefined, dur = +(el.dataset.dur || 1800), t0 = performance.now();
    if (reduce) { el.textContent = plain ? to : fmt(to); return; }
    const tick = now => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      el.textContent = plain ? Math.round(to * e) : fmt(to * e);
      if (p < 1 && el.isConnected) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  /* 6 · an illustrated field: hills, then rows of olive trees that pop up one by one */
  const buildField = svg => {
    const tree = (dk, lt) => `<ellipse cx="0" cy="1" rx="13" ry="3" fill="rgba(30,60,20,.25)"/><path d="M-3 0C-2-8-5-14-8-20L-5-21C-2-16 0-12 1-16 2-19 4-21 6-22L8-20C4-16 3-8 3 0Z" fill="#6b4f2e"/><ellipse cx="-9" cy="-27" rx="11" ry="8" fill="${dk}"/><ellipse cx="8" cy="-28" rx="12" ry="9" fill="${dk}"/><ellipse cx="-1" cy="-37" rx="12" ry="9" fill="${dk}"/><ellipse cx="-3" cy="-37" rx="7" ry="4.5" fill="${lt}"/><ellipse cx="8" cy="-30" rx="6" ry="4" fill="${lt}"/>`;
    const W = 500, H = 600;
    let h = `<defs>
      <linearGradient id="fSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3c47e"/><stop offset=".55" stop-color="#fbe6bf"/><stop offset="1" stop-color="#f7efdc"/></linearGradient>
      <radialGradient id="fSun"><stop offset="0" stop-color="#fff4cf"/><stop offset=".6" stop-color="#ffd27a"/><stop offset="1" stop-color="#f6b04d"/></radialGradient>
      <radialGradient id="fGlow"><stop offset="0" stop-color="#ffe3a0" stop-opacity=".95"/><stop offset="1" stop-color="#ffe3a0" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#fSky)"/>
    <circle class="f-glow" cx="300" cy="300" r="170" fill="url(#fGlow)"/>
    <circle class="f-sun" cx="300" cy="300" r="64" fill="url(#fSun)"/>
    <g class="f-cloud" fill="#fff" opacity=".75"><ellipse cx="120" cy="170" rx="46" ry="13"/><ellipse cx="146" cy="160" rx="28" ry="14"/><ellipse cx="380" cy="120" rx="38" ry="10"/><ellipse cx="398" cy="112" rx="22" ry="11"/></g>`;
    const hills = [
      { base: 332, amp: 16, f: .013, ph: .6, fill: '#c9e2a8', dk: '#8fae6e', lt: '#b4cc98', s: .42, gap: 30, off: 3 },
      { base: 408, amp: 20, f: .011, ph: 2.2, fill: '#9fcb76', dk: '#5f8346', lt: '#8aa874', s: .66, gap: 46, off: 4 },
      { base: 488, amp: 22, f: .009, ph: 4.1, fill: '#6aa843', dk: '#3d6630', lt: '#7d9d68', s: .98, gap: 66, off: 6, row2: { dy: 66, s: 1.32, gap: 96 } }
    ];
    const yOf = (hl, x) => hl.base + hl.amp * Math.sin(x * hl.f + hl.ph);
    let n = 0;
    hills.forEach((hl, i) => {
      let p = `M0 ${H}`;
      for (let x = 0; x <= W; x += 10) p += `L${x} ${yOf(hl, x).toFixed(1)}`;
      h += `<path d="${p}L${W} ${H}Z" fill="${hl.fill}"/>`;
      if (i === 2) for (let k = 1; k < 6; k++) {
        let q = '';
        for (let x = 0; x <= W; x += 20) q += `${x ? 'L' : 'M'}${x} ${(yOf(hl, x) + k * 22).toFixed(1)}`;
        h += `<path d="${q}" fill="none" stroke="rgba(255,255,255,.13)" stroke-width="2"/>`;
      }
      const rows = [{ dy: 0, s: hl.s, gap: hl.gap }];
      if (hl.row2) rows.push(hl.row2);
      rows.forEach((r, j) => {
        for (let x = r.gap / 2 + (i % 2 ? 12 : 0) + j * 20; x < W; x += r.gap) {
          const ty = yOf(hl, x) + hl.off + r.dy;
          h += `<g transform="translate(${x.toFixed(1)} ${ty.toFixed(1)}) scale(${r.s})"><g class="f-tree" style="--d:${(.5 + n * .085).toFixed(2)}s">${tree(hl.dk, hl.lt)}</g></g>`;
          n++;
        }
      });
    });
    svg.innerHTML = h;
  };

  /* 7 · a grid of dots inside the map of Tunisia, lit north to south */
  const buildMap = svg => {
    const land = [$('.tn-main', svg), $('.tn-dj', svg)];
    const pt = svg.createSVGPoint();
    let out = '';
    for (let y = 12, r = 0; y < 752; y += 12, r++) {
      for (let x = r % 2 ? 8 : 14; x < 372; x += 12) {
        pt.x = x; pt.y = y;
        if (land.some(l => l.isPointInFill(pt))) {
          const d = .9 + (y / 760) * 3 + Math.random() * 1.4;
          out += `<circle class="tn-dot" cx="${x}" cy="${y}" r="3" style="--d:${d.toFixed(2)}s"/>`;
        }
      }
    }
    $('.tn-dots', svg).innerHTML = out;
  };

  const pickItems = $$('#pickList li');
  const setHero = (n, replay) => {
    n = HEROES[n] ? +n : 8;
    root.dataset.hero = n;
    root.classList.toggle('hl', n !== 8);
    heroSec.classList.remove('hv-on');
    art.className = 'hero-visual ' + HEROES[n];
    if (n === 8) art.replaceChildren();
    else {
      art.replaceChildren($('#hv-' + n).content.cloneNode(true));
      if (n === 6) buildField($('.field-svg', art));
      if (n === 7) buildMap($('.tn', art));
    }
    void art.offsetWidth;                          // restart the entry animations
    heroSec.classList.add('hv-on');
    $$('.count', art).forEach(c => setTimeout(() => countTo(c), 700));
    if (replay) {                                  // the headline rises again with the new design
      const t = $('.hero-title');
      t.replaceWith(t.cloneNode(true));
      if (n === 8) {                               // and the glass bar of figures comes back up
        const bar = $('.hero-stats');
        bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = '';
        $$('.num', bar).forEach(el => setTimeout(() => countUp(el), 500));
      }
    }
    $('#pickN').textContent = n;
    pickItems.forEach(li => li.setAttribute('aria-selected', li.dataset.hero == n));
  };
  setHero(root.dataset.hero);

  /* the dropdown */
  const btn = $('button', pick);
  const setOpen = open => { pick.classList.toggle('open', open); btn.setAttribute('aria-expanded', open); };
  btn.addEventListener('click', e => { e.stopPropagation(); setOpen(!pick.classList.contains('open')); });
  document.addEventListener('click', e => { if (!pick.contains(e.target)) setOpen(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') setOpen(false); });
  pickItems.forEach(li => li.addEventListener('click', () => {
    const n = li.dataset.hero;
    try { localStorage.setItem('gc-hero', n); } catch (e) {}
    const u = new URL(location.href);
    u.searchParams.set('hero', n);
    history.replaceState(null, '', u);
    setHero(n, true);
    setOpen(false);
    if (scrollY > 10) scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  }));

  /* the light hero's row of figure cards counts up when it comes into view */
  const nums = $$('.stat .num');
  if (!reduce) nums.forEach(n => { n.textContent = n.dataset.plain !== undefined ? n.dataset.to : '0'; });
  const io = new IntersectionObserver(entries => entries.forEach(en => {
    if (!en.isIntersecting) return;
    $$('.num', en.target).forEach(countUp);
    io.unobserve(en.target);
  }), { threshold: .3 });
  $$('.stat').forEach(s => io.observe(s));
})();
