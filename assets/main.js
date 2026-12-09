/* Green Crown landing page: motion and small UI only, no business logic. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp01 = v => Math.max(0, Math.min(1, v));

  /* header: glass after the top, hides on the way down, comes back on the way up */
  const head = $('#head');
  let lastY = scrollY;
  const onScrollHead = () => {
    const y = scrollY;
    head.classList.toggle('scrolled', y > 24);
    const goingDown = y > lastY + 4, goingUp = y < lastY - 4;
    if (goingDown && y > 420 && !root.classList.contains('menu-open')) head.classList.add('hide');
    else if (goingUp || y < 420) head.classList.remove('hide');
    lastY = y;
  };

  /* phone menu: a full-screen layer that opens as a circle from the burger */
  const burger = $('#burger'), mnav = $('#mnav');
  const isOpen = () => root.classList.contains('menu-open');
  const setMenu = open => {
    if (open === isOpen()) return;
    const r = burger.getBoundingClientRect();
    mnav.style.setProperty('--bx', `${r.left + r.width / 2}px`);
    mnav.style.setProperty('--by', `${r.top + r.height / 2}px`);
    root.classList.toggle('menu-open', open);
    burger.setAttribute('aria-expanded', open);
    burger.setAttribute('aria-label', open ? 'سكّر القائمة' : 'حلّ القائمة');
    mnav.setAttribute('aria-hidden', !open);
    mnav.inert = !open;
    if (open) head.classList.remove('hide');
    else if (mnav.contains(document.activeElement)) burger.focus({ preventScroll: true });
  };
  burger.addEventListener('click', () => setMenu(!isOpen()));
  $$('a', mnav).forEach(a => a.addEventListener('click', () => setMenu(false)));
  matchMedia('(min-width: 1181px)').addEventListener('change', e => { if (e.matches) setMenu(false); });

  /* a laptop header short of room: French is longer, and a request chip may join the tools. It tightens one step at
     a time (fit-1, fit-2, fit-3 in assets/styles.css), only as far as it needs; under 1181 px the burger takes over.
     Widths come from offsetWidth: the chip pops in with a scale, which a measured box would include */
  const wide = matchMedia('(min-width: 1181px)'), FIT = ['fit-1', 'fit-2', 'fit-3'];
  const roomy = () => {
    const cs = getComputedStyle(head), kids = [...head.children].filter(el => el.offsetWidth);
    const need = kids.reduce((s, el) => s + el.offsetWidth, 0) + parseFloat(cs.columnGap) * (kids.length - 1)
      + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    return need + 24 <= head.clientWidth;   // and a little air between the menu and the tools
  };
  let fitting = 0;
  const fit = () => {
    fitting = 0;
    head.classList.remove(...FIT);
    if (wide.matches) for (const step of FIT) { if (roomy()) break; head.classList.add(step); }
  };
  const refit = () => { if (!fitting) fitting = requestAnimationFrame(fit); };
  new ResizeObserver(refit).observe(head);
  new MutationObserver(refit).observe(head, { subtree: true, childList: true, characterData: true });   // the chip, the French
  if (document.fonts) document.fonts.ready.then(refit);
  /* the language (assets/i18n.js): a choice reloads the page in it; the ones marked «قريبًا» do nothing yet */
  const pickLang = el => { if (el.getAttribute('aria-disabled') !== 'true' && window.GCI18N) GCI18N.set(el.dataset.lang); };
  $$('.mnav-langs button').forEach(b => b.addEventListener('click', () => pickLang(b)));

  /* header dropdown: the language */
  const dropdown = (box, onPick) => {
    const btn = $('button', box), items = $$('li', box);
    const set = open => { box.classList.toggle('open', open); btn.setAttribute('aria-expanded', open); };
    btn.addEventListener('click', e => { e.stopPropagation(); set(!box.classList.contains('open')); });
    items.forEach(li => li.addEventListener('click', () => { onPick(li, items); set(false); }));
    document.addEventListener('click', e => { if (!box.contains(e.target)) set(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') set(false); });
  };
  dropdown($('#lang'), pickLang);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });

  /* count-up numbers */
  const fmt = n => Math.round(n).toLocaleString((window.GCI18N && GCI18N.locale) || 'en-US');
  const countUp = el => {
    const to = +el.dataset.to, plain = el.dataset.plain !== undefined;
    if (reduce) { el.textContent = plain ? to : fmt(to); return; }
    const start = plain ? to - 27 : 0, dur = 1600, t0 = performance.now();
    const tick = now => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 4);
      const v = start + (to - start) * e;
      el.textContent = plain ? Math.round(v) : fmt(v);
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  /* the hero's figures count up once the glass bar has risen in */
  const heroNums = $$('.hero-stats .num');
  if (!reduce) heroNums.forEach(n => { n.textContent = n.dataset.plain !== undefined ? n.dataset.to - 27 : '0'; });
  /* the intro waits for our fonts (see the <head>), so nothing ever shows in a stand-in font */
  const fontsIn = window.gcFonts || Promise.resolve();
  fontsIn.then(() => setTimeout(() => heroNums.forEach(countUp), 900));

  /* reveal on scroll */
  const io = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (!en.isIntersecting) return;
      const el = en.target;
      el.classList.add('in');
      if (el.id === 'timeline') $$('.tl-n', el).forEach((n, i) => setTimeout(() => countUp(n), 500 + i * 160));
      io.unobserve(el);
    });
  }, { threshold: .18, rootMargin: '0px 0px -6% 0px' });
  fontsIn.then(() => $$('.reveal, .reveal-clip, #timeline, .wins, .seam, #split').forEach(el => io.observe(el)));
  if (!reduce) $$('.tl-n').forEach(n => { n.textContent = '0'; });

  /* impact: one thread from under the title splits into three, one line to the top of each card */
  const split = $('#split'), wins = $$('.win');
  const drawSplit = () => {
    if (!split || !split.getClientRects().length) return;
    const sr = split.getBoundingClientRect(), W = sr.width, H = sr.height, x0 = W / 2;
    let h = '';
    wins.forEach((w, i) => {
      const r = w.getBoundingClientRect(), cx = r.left + r.width / 2 - sr.left;
      const d = `M${x0} 0C${x0} ${H * .58} ${cx} ${H * .42} ${cx} ${H}`;
      h += `<path class="sp-base" d="${d}"/><path class="sp-run" pathLength="1" d="${d}" style="animation-delay:${1 + i * .35}s"/><circle class="sp-dot" cx="${cx}" cy="${H}" r="4.5"/>`;
    });
    split.setAttribute('viewBox', `0 0 ${W} ${H}`);
    split.innerHTML = h + `<circle class="sp-root" cx="${x0}" cy="0" r="6"/>`;
  };
  drawSplit();
  if (split) new ResizeObserver(drawSplit).observe(split);

  /* impact on a tablet or a phone: the cards scroll sideways, with arrows and dots to move between them */
  const winBox = $('.wins');
  if (winBox && wins.length > 1) {
    const box = document.createElement('div');
    box.className = 'wins-box';
    winBox.before(box);
    box.append(winBox);
    const arrow = '<svg aria-hidden="true"><use href="#i-arrow"/></svg>';
    box.insertAdjacentHTML('beforeend', `
      <button type="button" class="wn-b wn-prev" data-dir="-1" aria-label="البطاقة اللي قبل">${arrow}</button>
      <button type="button" class="wn-b wn-next" data-dir="1" aria-label="البطاقة الجاية">${arrow}</button>
      <div class="wn-dots">${wins.map((_, i) => `<button type="button" data-i="${i}" aria-label="البطاقة ${i + 1} من ${wins.length}"></button>`).join('')}</div>`);
    const dots = $$('.wn-dots button', box), prev = $('.wn-prev', box), next = $('.wn-next', box);
    const step = () => Math.abs(wins[1].offsetLeft - wins[0].offsetLeft) || winBox.clientWidth;
    const go = i => winBox.scrollTo({ left: -i * step() * (getComputedStyle(winBox).direction === 'rtl' ? 1 : -1), behavior: reduce ? 'auto' : 'smooth' });
    const state = () => {
      const max = winBox.scrollWidth - winBox.clientWidth, x = Math.abs(winBox.scrollLeft);
      const i = x > max - 4 ? wins.length - 1 : Math.min(wins.length - 1, Math.round(x / step()));
      box.classList.toggle('can', max > 4);
      prev.disabled = x < 4;
      next.disabled = x > max - 4;
      dots.forEach((d, j) => d.setAttribute('aria-current', j === i ? 'true' : 'false'));
      return i;
    };
    box.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.dir) go(state() + +b.dataset.dir);
      else if (b.dataset.i) go(+b.dataset.i);
    });
    winBox.addEventListener('scroll', () => requestAnimationFrame(state), { passive: true });
    new ResizeObserver(state).observe(winBox);
  }

  /* scroll-linked: photos drift in their frames, the journey's thread fills, steps light up */
  const para = $$('.plan-img, .win');
  const journey = $('#journey'), jLine = $('.jr-line', journey), jSteps = $$('.jr-step', journey);
  const onScrollLinked = () => {
    const vh = innerHeight;
    if (!reduce) para.forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.bottom < -100 || r.top > vh + 100) return;
      const p = ((r.top + r.height / 2) - vh / 2) / (vh / 2 + r.height / 2);
      el.style.setProperty('--p', Math.max(-1, Math.min(1, p)).toFixed(3));
    });
    if (journey) {
      const r = jLine.getBoundingClientRect(), at = vh * .58;
      if (r.bottom > -vh && r.top < vh * 2) {
        journey.style.setProperty('--prog', clamp01((at - r.top) / r.height).toFixed(4));
        jSteps.forEach(s => {
          const n = $('.jr-node', s).getBoundingClientRect();
          s.classList.toggle('lit', n.top + n.height / 2 < at);
        });
      }
    }
  };

  /* menu highlight follows the section on screen */
  const links = $$('.menu a, .mnav-links a');
  const spy = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (!en.isIntersecting) return;
      links.forEach(a => a.classList.toggle('is-on', a.getAttribute('href') === '#' + en.target.id));
    });
  }, { rootMargin: '-45% 0px -50% 0px' });
  ['top', 'model', 'returns', 'plan', 'how', 'impact', 'why', 'space'].forEach(id => { const s = document.getElementById(id); if (s) spy.observe(s); });

  let ticking = false;
  addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { onScrollHead(); onScrollLinked(); ticking = false; });
  }, { passive: true });
  addEventListener('resize', onScrollLinked, { passive: true });
  onScrollHead(); onScrollLinked();

  /* Android visitors in the browser: a small bar to get the app (app/greencrown.apk, built by android/build-apk.mjs)
     and a link in the footer. Never inside the app itself: it adds «GreenCrownApp/» to its user agent. */
  (() => {
    const ua = navigator.userAgent;
    if (!/Android/i.test(ua) || /GreenCrownApp\//.test(ua)) return;
    const APK = 'app/greencrown.apk', KEY = 'gc-app-bar';
    const foot = $('.foot-bottom');
    if (foot) foot.insertAdjacentHTML('beforeend', `<a class="foot-app" href="${APK}" download>حمّل تطبيق أندرويد</a>`);

    let closed = false;
    try { closed = localStorage.getItem(KEY) === 'closed'; } catch (e) {}
    if (closed) return;
    const bar = document.createElement('div');
    bar.className = 'app-bar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'تطبيق أندرويد');
    bar.innerHTML = `<svg class="app-bar-mark" viewBox="0 0 100 70" aria-hidden="true"><use href="#logo"/></svg>
      <span class="app-bar-text"><b>تطبيق التاج الأخضر</b><small>لأندرويد · خفيف ياسر</small></span>
      <a class="app-bar-get" href="${APK}" download>حمّل</a>
      <button class="app-bar-x" type="button" aria-label="سكّر"><svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>`;
    document.body.append(bar);
    setTimeout(() => bar.classList.add('on'), 2500);
    const hide = () => {
      bar.classList.remove('on');
      try { localStorage.setItem(KEY, 'closed'); } catch (e) {}
      setTimeout(() => bar.remove(), 500);
    };
    bar.querySelector('.app-bar-x').addEventListener('click', hide);
    bar.querySelector('.app-bar-get').addEventListener('click', () => setTimeout(hide, 800));
  })();
})();
