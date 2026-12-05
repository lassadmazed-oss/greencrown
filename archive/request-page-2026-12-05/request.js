/* Green Crown · the request's own page (request/?id=GC-…), where the order popup sends the client.
   It stays: the client can come back to it any time (the site's header keeps a link), and it follows
   the request live as the admin moves it (GC.store's event). It says what happens next, shows the
   request, where our offices are, and where to follow us. */
(() => {
  const G = window.GC, store = G.store, root = document.documentElement;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const use = (id, cls = '') => `<svg${cls ? ` class="${cls}"` : ''} aria-hidden="true"><use href="#${id}"/></svg>`;
  const ic = (n, w = 40) => `<img src="../assets/icons/${n}.png" alt="" width="${w}" height="${w}">`;
  const ltr = s => `<span dir="ltr" class="nw">${esc(s)}</span>`;
  const tree = `<svg viewBox="0 0 360 345" aria-hidden="true"><use href="#olv"/></svg>`;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const tel = n => `+216 ${n.slice(0, 2)} ${n.slice(2, 5)} ${n.slice(5)}`;

  /* ───────── our side: placeholders until the real offices, numbers and pages are set ───────── */
  const CALL = { tel: '71000000', hours: 'من الاثنين للسبت · 8:00 – 18:00', within: 'نهار ولا زوز' };
  const OFFICES = [
    { id: 'tn', city: 'تونس', kind: 'المقرّ', addr: 'ضفاف البحيرة 2، تونس 1053', hours: 'الاثنين – السبت · 8:00 – 18:00', tel: '71000000', lat: 36.8355, lon: 10.2412 },
    { id: 'ss', city: 'سوسة', kind: 'مكتب', addr: 'شارع الحبيب بورقيبة، سوسة 4000', hours: 'الاثنين – الجمعة · 8:30 – 17:30', tel: '73000000', lat: 35.8278, lon: 10.6386 },
    { id: 'sf', city: 'صفاقس', kind: 'مكتب', addr: 'طريق تونس كلم 3، صفاقس 3027', hours: 'الاثنين – الجمعة · 8:30 – 17:30', tel: '74000000', lat: 34.765, lon: 10.738 },
    { id: 'kr', city: 'القيروان', kind: 'الضيعة', addr: 'طريق سبيطلة، القيروان 3100', hours: 'زيارات بموعد · نهار السبت', tel: '77000000', lat: 35.61, lon: 9.96 },
  ];
  const SOCIAL = [
    { k: 'fb', n: 'Facebook', s: 'أخبار المشروع', c: '#1877f2', url: '' },
    { k: 'ig', n: 'Instagram', s: 'صور من الضيعة', c: '#e1306c', bg: 'linear-gradient(45deg,#f9a33a,#e1306c 50%,#8a3ab9)', url: '' },
    { k: 'tt', n: 'TikTok', s: 'الغراسة في دقيقة', c: '#25f4ee', bg: '#111', url: '' },
    { k: 'yt', n: 'YouTube', s: 'فيديوهات من الحقل', c: '#ff0033', url: '' },
    { k: 'wa', n: 'WhatsApp', s: 'اسألنا مباشرة', c: '#25d366', url: '' },
    { k: 'in', n: 'LinkedIn', s: 'للشركاء والخدمة', c: '#0a66c2', url: '' },
  ];

  /* ───────── which request ───────── */
  const params = new URLSearchParams(location.search);
  const id = params.get('id') || G.mine.last();
  const get = () => (id && store.get(id)) || null;
  let lastStatus = null, first = true;

  /* ───────── the top: what just happened, and the receipt ───────── */
  const STAMP = { new: 'وصل', review: 'وصل', confirmed: 'مأكّد', rejected: 'تسكّر' };
  const CHIP = { new: ['wait', 'يستنّى في التأكيد'], review: ['wait', 'نراجعو فيه'], confirmed: ['ok', 'مأكّد'], rejected: ['off', 'تسكّر'] };
  const bars = s => {                                                // a little barcode, drawn from the request's number
    let h = 7, out = '';
    for (let i = 0; i < 46; i++) { h = (h * 31 + s.charCodeAt(i % s.length) + i) % 997; out += `<i style="--w:${1 + h % 3}px"></i>`; }
    return out;
  };
  const leaves = n => Array.from({ length: n }, (_, i) =>
    `<i class="lf" style="--x:${(i * 37 + 9) % 100}%;--w:${14 + (i * 7) % 16}px;--t:${11 + (i * 5) % 9}s;--d:${-((i * 2.3) % 12).toFixed(1)}s;--dx:${(i % 2 ? 1 : -1) * (40 + (i * 13) % 70)}px">${use('leaf-f')}</i>`).join('');
  const burst = () => `<span class="tk-burst" aria-hidden="true">${Array.from({ length: 18 }, (_, i) =>
    `<i style="--a:${(i * 20).toFixed(0)}deg;--r:${90 + (i * 41) % 90}px;--s:${(.6 + (i * 7 % 5) / 10).toFixed(2)};--d:${(i % 4) * .05}s">${use('leaf-f')}</i>`).join('')}</span>`;

  const ticket = r => {
    const o = r.order, [cls, chip] = CHIP[r.status];
    return `<div class="tk" id="tk">
      <span class="tk-slot" aria-hidden="true"></span>
      <article class="tk-paper" aria-label="وصل الطلب ${r.id}">
        <header class="tk-head">
          <svg viewBox="0 0 100 70" aria-hidden="true"><use href="#logo"/></svg>
          <p><b lang="en">GREEN CROWN</b><small>وصل طلب مشاركة</small></p>
          <span class="tk-st ${cls}"><i></i>${chip}</span>
        </header>
        <div class="tk-no">
          <p><small>رقم الطلب</small><b dir="ltr">${r.id}</b></p>
          <button type="button" class="tk-copy" data-copy="${r.id}" aria-label="انسخ رقم الطلب" title="انسخ رقم الطلب">${use('i-copy')}</button>
        </div>
        <dl class="tk-grid">
          <div><dt>الزيتونات</dt><dd>${G.num(o.qty)}</dd></div>
          <div><dt>النوع</dt><dd>${G.TYPES[o.type].short}</dd></div>
          <div><dt>المدّة</dt><dd>${G.years(o.term)}</dd></div>
          <div><dt>العام الأوّل</dt><dd>${G.dt(G.totals(o).first)}</dd></div>
        </dl>
        <div class="tk-cut" aria-hidden="true"></div>
        <footer class="tk-foot">
          <div><small>باسم</small><b>${esc(r.client.name)}</b></div>
          <div><small>نهار</small><b>${G.dateTxt(r.created)}</b></div>
          <div class="tk-code" aria-hidden="true">${bars(r.id)}</div>
        </footer>
      </article>
      <span class="tk-stamp ${cls}" aria-hidden="true">${use(r.status === 'rejected' ? 'i-x' : 'i-check')}${STAMP[r.status]}</span>
      ${r.status === 'rejected' ? '' : burst()}
    </div>`;
  };

  const topHTML = r => {
    const firstName = esc(r.client.name.trim().split(/\s+/)[0]);
    const ph = ltr(G.phoneTxt(r.client.phone));
    let hi, big, lead, act;
    if (r.status === 'confirmed') {
      const acc = G.accounts.get(r.client.phone), me = G.session.get(), inside = me && me.phone === r.client.phone;
      hi = `مبروك يا ${firstName}،`; big = 'طلبك <em>تأكّد!</em>';
      lead = acc
        ? `حسابك محلول برقم ${ph}. ${inside ? 'ادخل لفضاءك' : 'ادخل بيه'}، تلقى زيتوناتك وطلبك، وتتبّع الخطوة الجاية: <b>${(G.nextStep(r) || { t: 'الغراسة' }).t}</b>.`
        : `الخطوة الجاية: <b>تحلّ حسابك برقم تليفونك</b> ${ph}، وتلقى فيه زيتوناتك وطلبك. ومن بعد نمضيو العقد.`;
      act = `<a class="btn btn-leaf" href="../account/" data-hint="${esc(r.client.phone)}">${use(acc ? 'i-arrow' : 'i-check')}<span>${acc ? 'ادخل لفضاءك' : 'حلّ حسابك'}</span></a>`;
    } else if (r.status === 'rejected') {
      hi = `يا ${firstName}،`; big = 'الطلب هذا <em>تسكّر</em>';
      lead = 'ما نجمناش نكمّلو الطلب هذا. إذا تحب نعاودو نحكيو عليه، كلّمنا ولا ابعث طلب جديد وقت ما تحب.';
      act = `<a class="btn btn-leaf" href="../#order"><span>ابعث طلب جديد</span>${use('i-arrow')}</a>
        <a class="btn btn-ghost-light" href="tel:+216${CALL.tel}">${use('i-phone')}<span>كلّمنا</span></a>`;
    } else {
      hi = `يعطيك الصحّة يا ${firstName}،`; big = 'طلبك <em>وصلنا!</em>';
      lead = `توّا نراجعوه، وفي <b>${CALL.within}</b> نكلّموك على ${ph} باش نأكّدو معاك العدد والمدّة والاختيارات. ما تخلّص حتى مليم قبل العقد.`;
      const me = G.session.get(), inside = me && me.phone === r.client.phone;
      act = `<a class="btn btn-leaf" href="#next"><span>شنوّة الجاي؟</span>${use('i-down')}</a>${inside ? `<a class="btn btn-ghost-light" href="../account/">${use('i-arrow')}<span>فضاءك</span></a>` : ''}`;
    }
    return `<section class="rh${r.status === 'rejected' ? ' is-off' : ''}">
      <div class="rh-bg" aria-hidden="true"><i class="b1"></i><i class="b2"></i><i class="b3"></i><span class="rh-dots"></span>${leaves(12)}</div>
      <div class="wrap rh-grid">
        <div class="rh-say">
          <p class="rh-eye up" style="--d:.05s"><span class="live"><i></i>مباشر</span>الصفحة هاذي تتبدّل وحدها كي يتحرّك طلبك</p>
          <h1><span class="rh-hi up" style="--d:.15s">${hi}</span><span class="rh-big up" style="--d:.28s">${big}</span></h1>
          <p class="rh-lead up" style="--d:.42s">${lead}</p>
          <div class="rh-act up" style="--d:.55s">${act}
            <button type="button" class="btn btn-ghost-light" data-print>${use('i-print')}<span>احفظ الوصل</span></button>
          </div>
        </div>
        ${ticket(r)}
      </div>
    </section>`;
  };

  const lostHTML = () => `<section class="rh is-lost">
      <div class="rh-bg" aria-hidden="true"><i class="b1"></i><i class="b2"></i><i class="b3"></i><span class="rh-dots"></span>${leaves(10)}</div>
      <div class="wrap rh-grid">
        <div class="rh-say">
          <h1><span class="rh-hi up" style="--d:.1s">آسفين،</span><span class="rh-big up" style="--d:.22s">ما لقيناش <em>الطلب هذا</em></span></h1>
          <p class="rh-lead up" style="--d:.36s">إذا بعثتو من تليفون ولا كمبيوتر آخر، حلّ الرابط من غادي. ولا كلّمنا على ${ltr(tel(CALL.tel))} ونلقاوهولك في دقيقة.</p>
          <div class="rh-act up" style="--d:.5s">
            <a class="btn btn-leaf" href="../#order"><span>ابعث طلب جديد</span>${use('i-arrow')}</a>
            <a class="btn btn-ghost-light" href="tel:+216${CALL.tel}">${use('i-phone')}<span>كلّمنا</span></a>
          </div>
        </div>
        <div class="rh-tree up" style="--d:.3s" aria-hidden="true">${tree}<span></span></div>
      </div>
    </section>`;

  /* ───────── what comes next: four stations ───────── */
  const flowHTML = r => {
    const st = r.status, made = G.rel(r.created), acc = st === 'confirmed' && !!G.accounts.get(r.client.phone);
    const S = [
      { i: 'contract', t: 'وصل طلبك', s: `${made} · رقمو ${r.id}` },
      { i: 'phone', t: 'نكلّموك', s: `في ${CALL.within}: نأكّدو العدد والمدّة والاختيارات.` },
      { i: 'user', t: 'تحلّ حسابك', s: acc ? 'حسابك محلول: زيتوناتك وطلبك فيه.' : 'برقم تليفونك، وتتبّع فيه زيتوناتك.' },
      { i: 'certificate', t: 'العقد والغراسة', s: `تمضي، تخلّص، ونغرسو في ${G.PLANT}.` },
    ];
    const at = st === 'confirmed' ? (acc ? 3 : 2) : 1;
    const cls = k => st === 'rejected' ? (k === 0 ? 'ok' : k === 1 ? 'bad' : 'off') : k < at ? 'ok' : k === at ? 'now' : 'todo';
    const tag = k => { const c = cls(k); return c === 'now' ? `<em>${st === 'review' && k === 1 ? 'بدينا' : 'الجاي'}</em>` : c === 'bad' ? '<em>تسكّر</em>' : ''; };
    const o = r.order, t = G.totals(o), T = G.TYPES[o.type], ts = G.trees(o), N = 12;
    const row = (icon, l, v, s = '') => `<li>${ic(icon, 34)}<span><small>${l}</small><b>${v}</b>${s ? `<em>${s}</em>` : ''}</span></li>`;
    return `<section class="sec tr" id="next" aria-labelledby="trT">
      <div class="wrap">
        <div class="sec-t rv">
          <p class="kick">${use('i-clock')}شنوّة الجاي؟</p>
          <h2 id="trT">${st === 'rejected' ? 'وين وقف طلبك' : 'أربعة خطوات، <em>وإحنا معاك فيهم الكل</em>'}</h2>
        </div>
        <ol class="trk rv" style="--p:${st === 'rejected' ? 1 / 3 : at / 3}">
          ${S.map((x, k) => `<li class="${cls(k)}"${cls(k) === 'now' ? ' aria-current="step"' : ''}><span class="trk-ic">${ic(x.i, 40)}<i>${use(cls(k) === 'bad' ? 'i-x' : 'i-check')}</i></span><b>${x.t}${tag(k)}</b><small>${x.s}</small></li>`).join('')}
        </ol>
      </div>
    </section>

    <section class="sec bn-sec" id="details" aria-labelledby="dtT">
      <div class="wrap">
        <div class="sec-t rv">
          <p class="kick">${use('i-info')}طلبك بالتفصيل</p>
          <h2 id="dtT">كل شي اخترتو، <em>في بلاصة وحدة</em></h2>
        </div>
        <div class="bn">
          <article class="bx bx-order rv">
            <h3>${ic('trees', 30)}زيتوناتك</h3>
            <ul class="bx-rows">
              ${row('trees', 'العدد', G.olives(o.qty))}
              ${row('sapling', 'النوع', T.t, `${G.num(T.d)} زيتونة في الهكتار`)}
              ${row('calendar', 'المدّة', `${G.years(o.term)} إنتاجية`, `أوّل جني ${G.harvest(o.type)}`)}
              ${row('pin', 'الاختيار', o.pick === 'self' ? 'اخترتهم بروحك' : 'نختاروهملك')}
              ${row(G.MODES[o.mode].i, 'الإنتاج', G.MODES[o.mode].t)}
              ${row('oil', 'زيت في العام', `${G.kg(t.oil[0])} – ${G.kg(t.oil[1])} كغ`, 'وقت النضج · موش مضمون')}
            </ul>
            <div class="bx-trees"><p>أرقام زيتوناتك<small>${o.pick === 'self' ? 'من القطعة A – E' : 'مقترحة، بحذا بعضهم · تتثبّت وقت الغراسة'}</small></p>
              <div>${ts.slice(0, N).map((x, i) => `<span style="--i:${i}">${x.place ? `<small dir="ltr">${x.place}</small>` : tree}<b dir="ltr">${x.no}</b></span>`).join('')}${ts.length > N ? `<span class="more">+${G.num(ts.length - N)}</span>` : ''}</div>
            </div>
            <dl class="bx-you">
              <div><dt>الاسم</dt><dd>${esc(r.client.name)}</dd></div>
              <div><dt>التليفون</dt><dd>${ltr(G.phoneTxt(r.client.phone))}</dd></div>
              <div><dt>الإيمايل</dt><dd>${r.client.email ? `<span dir="ltr">${esc(r.client.email)}</span>` : '—'}</dd></div>
              <div><dt>الولاية</dt><dd>${esc(r.client.gov) || '—'}</dd></div>
            </dl>
            <div class="bx-docs"><p>أوراقك<small>${st === 'confirmed' ? 'توصلك في حسابك، مع العقد' : 'توصلك كي يتأكّد الطلب'}</small></p>
              <ul>${[['certificate', 'شهادة المشاركة'], ['contract', 'العقد'], ['report', 'تقرير كل موسم']].map(([i, t], k) => `<li style="--i:${k}">${ic(i, 34)}<b>${t}</b></li>`).join('')}</ul>
            </div>
          </article>

          <article class="bx bx-cost rv">
            <span class="bx-tree" aria-hidden="true">${tree}</span>
            <h3>${ic('calculator', 30)}الكلفة التقريبية</h3>
            <p class="bx-big"><small>العام الأوّل</small><b data-count="${t.first}">${G.dt(t.first)}</b></p>
            <p class="bx-ln"><span>كلفة المشاركة<small>مرّة برك · ${G.num(o.qty)} × ${G.dt(t.p)}</small></span><b>${G.dt(t.price)}</b></p>
            <p class="bx-ln"><span>الرعاية<small>كل عام · ${G.num(o.qty)} × ${G.dt(t.c)}</small></span><b>${G.dt(t.care)}</b></p>
            <p class="bx-note">${use('i-info')}ما تخلّص شي توّا. الكلفة النهائية تتثبّت في العقد.</p>
          </article>

          <article class="bx bx-call rv">
            <span class="ring" aria-hidden="true"><i></i><i></i><i></i>${use('i-phone')}</span>
            <h3>${st === 'confirmed' ? 'كلّمناك، وتأكّد كل شي' : st === 'rejected' ? 'تحب نعاودو نحكيو؟' : 'نكلّموك إحنا'}</h3>
            <p>${st === 'rejected' ? 'كلّمنا وقت ما تحب، ونشوفو مع بعضنا.' : `على ${ltr(G.phoneTxt(r.client.phone))}، ${st === 'confirmed' ? 'وكي يتحلّ حسابك نبعثولك الخطوات الجاية.' : `في ${CALL.within}.`}`}</p>
            <p class="bx-hours">${use('i-clock')}${CALL.hours}</p>
            <a class="bx-link" href="tel:+216${CALL.tel}">${st === 'rejected' ? 'كلّمنا على' : 'الرقم غالط؟ كلّمنا على'} ${ltr(tel(CALL.tel))}</a>
          </article>
        </div>
      </div>
    </section>`;
  };

  const endHTML = r => `<div class="end rv">
      <span class="end-tree" aria-hidden="true">${tree}</span>
      <div><h2>${r && r.status !== 'rejected' ? 'تحب تزيد زيتونات لعايلتك؟' : 'زيتونة وحدة تكفي باش تبدأ'}</h2>
        <p>كل زيتونة تساهم في ثلاثة حاجات: فايدة ليك، خدمة للناس، وخير لتونس.</p></div>
      <div class="end-act">
        <a class="btn btn-dark" href="../#order">${use('i-plus')}<span>${r ? 'طلب آخر' : 'ابعث طلب'}</span></a>
        <a class="btn btn-line" href="../"><span>ارجع للموقع</span>${use('i-arrow')}</a>
      </div>
    </div>`;

  /* ───────── the offices: Tunisia drawn in dots, a pin on each office ───────── */
  const TN = [[8.62, 36.94], [9.05, 37.12], [9.55, 37.25], [9.87, 37.33], [10.2, 37.2], [10.3, 36.98], [10.35, 36.88], [10.27, 36.78], [10.45, 36.74],
    [10.75, 36.9], [11.04, 37.07], [11.12, 36.84], [10.92, 36.6], [10.72, 36.45], [10.55, 36.37], [10.47, 36.1], [10.6, 35.87], [10.82, 35.76],
    [11.04, 35.6], [11.08, 35.45], [11.12, 35.24], [10.96, 35.05], [10.78, 34.8], [10.55, 34.5], [10.25, 34.25], [10.03, 34.15], [10.1, 33.9],
    [10.38, 33.68], [10.72, 33.62], [10.95, 33.55], [11.12, 33.42], [11.3, 33.3], [11.56, 33.17], [11.3, 32.75], [11.05, 32.45], [10.75, 32.05],
    [10.45, 31.65], [10.25, 31.2], [10.05, 30.85], [9.55, 30.23], [9.3, 30.75], [9.05, 31.4], [8.7, 31.9], [8.3, 32.45], [7.85, 32.95], [7.55, 33.35],
    [7.5, 33.85], [7.75, 34.2], [8.25, 34.6], [8.28, 35.15], [8.35, 35.7], [8.4, 36.2], [8.2, 36.5], [8.45, 36.75]];
  const DJERBA = [[10.75, 33.85], [11.05, 33.88], [11.08, 33.7], [10.9, 33.64], [10.72, 33.72]];
  const KERKENNAH = [[11.05, 34.68], [11.3, 34.8], [11.26, 34.86], [11.04, 34.75]];
  const inside = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  const K = Math.cos(34 * Math.PI / 180), LON0 = 7.35, LON1 = 11.75, LAT0 = 37.45, LAT1 = 30.1, U = 100, STEP = .15;
  const W = (LON1 - LON0) * K * U, H = (LAT0 - LAT1) * U;
  const px = lon => (lon - LON0) * K * U, py = lat => (LAT0 - lat) * U;
  let office = OFFICES[0].id;

  const drawMap = () => {
    let dots = '';
    for (let y = STEP * U / 2; y < H; y += STEP * U) for (let x = STEP * U / 2; x < W; x += STEP * U) {
      const lon = LON0 + x / (K * U), lat = LAT0 - y / U;
      if (inside(lon, lat, TN) || inside(lon, lat, DJERBA) || inside(lon, lat, KERKENNAH))
        dots += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.3" style="--d:${(y / H * 1.1 + (x / W) * .25).toFixed(2)}s"/>`;
    }
    $('#map').innerHTML = `<div class="map-in"><svg viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}">${dots}</svg>
      ${OFFICES.map((o, i) => `<button type="button" class="pin" data-o="${o.id}" style="left:${(px(o.lon) / W * 100).toFixed(2)}%;top:${(py(o.lat) / H * 100).toFixed(2)}%;--i:${i}" tabindex="-1"><i></i>${use('i-pin')}<span>${o.city}</span></button>`).join('')}</div>
      <p class="map-cap"><b>تونس</b><span>${OFFICES.length} نقاط</span></p>`;
    $('#offList').innerHTML = OFFICES.map((o, i) => `<li class="ofc rv" data-o="${o.id}" style="--d:${i * .08}s">
        <span class="ofc-n" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span>
        <div class="ofc-t">
          <p><span class="ofc-k${o.kind === 'الضيعة' ? ' farm' : o.kind === 'المقرّ' ? ' hq' : ''}">${o.kind}</span></p>
          <h3>${o.city}</h3>
          <p class="ofc-a">${use('i-pin')}${o.addr}</p>
          <p class="ofc-a">${use('i-clock')}${o.hours}</p>
        </div>
        <div class="ofc-go">
          <a class="btn btn-dark" href="https://www.google.com/maps/dir/?api=1&amp;destination=${o.lat},${o.lon}" target="_blank" rel="noopener">${use('i-nav')}<span>وجّهني</span></a>
          <a class="ofc-tel" href="tel:+216${o.tel}" aria-label="كلّم ${o.kind} ${o.city}">${use('i-phone')}<span dir="ltr">${tel(o.tel)}</span></a>
        </div>
      </li>`).join('');
    pick(office);
  };
  const pick = idk => {
    office = idk;
    $$('#map .pin, #offList .ofc').forEach(e => e.classList.toggle('on', e.dataset.o === idk));
  };

  const socialHTML = () => SOCIAL.map((s, i) => `<a class="so-t rv" href="${s.url || '#social'}"${s.url ? ' target="_blank" rel="noopener"' : ' data-soon'} style="--c:${s.c};--bg:${s.bg || s.c};--i:${i};--d:${i * .06}s">
      <span class="so-ic">${use(`s-${s.k}`)}</span><b lang="en">${s.n}</b><small>${s.s}</small><i class="so-go">${use('i-arrow')}</i></a>`).join('');

  /* ───────── drawing the page ───────── */
  const render = () => {
    const r = get();
    if (r && !params.get('id')) history.replaceState(null, '', `?id=${encodeURIComponent(r.id)}${location.hash}`);
    if (r && lastStatus && r.status !== lastStatus) toast(r.status === 'confirmed' ? 'طلبك تأكّد! شوف الخطوة الجاية' : r.status === 'rejected' ? 'طلبك تسكّر' : 'طلبك تحرّك');
    lastStatus = r ? r.status : null;
    $('#top').innerHTML = r ? topHTML(r) : lostHTML();
    $('#flow').innerHTML = r ? flowHTML(r) : '';
    $('#end').innerHTML = endHTML(r);
    document.title = r ? `طلبك ${r.id} · التاج الأخضر` : 'طلبك · التاج الأخضر';
    $$('.rp-nav a[href="#next"], .rp-nav a[href="#details"]').forEach(a => { a.hidden = !r; });
    if (!first) root.classList.add('calm');                           // a live change: no opening show again
    first = false;
    watch();
  };

  /* things come in as they are reached */
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    e.target.classList.add('in');
    io.unobserve(e.target);
    const n = e.target.querySelector('[data-count]');
    if (n) count(n);
  }), { threshold: .18, rootMargin: '0px 0px -6% 0px' });
  const watch = () => $$('.rv:not(.in), .map:not(.in)').forEach(el => io.observe(el));
  const count = el => {
    const to = +el.dataset.count;
    if (reduce || root.classList.contains('calm')) return;
    const t0 = performance.now(), dur = 1400;
    const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 4); el.textContent = G.dt(to * e); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };

  /* the receipt leans toward the pointer */
  const tilt = e => {
    const tk = e.target.closest && e.target.closest('#tk');
    const p = $('#tk .tk-paper');
    if (!p) return;
    if (!tk) { p.style.removeProperty('--rx'); p.style.removeProperty('--ry'); return; }
    const b = tk.getBoundingClientRect(), x = (e.clientX - b.left) / b.width - .5, y = (e.clientY - b.top) / b.height - .5;
    p.style.setProperty('--ry', `${(x * 12).toFixed(2)}deg`);
    p.style.setProperty('--rx', `${(-y * 10).toFixed(2)}deg`);
  };
  if (!reduce && matchMedia('(hover:hover) and (pointer:fine)').matches) document.addEventListener('pointermove', tilt, { passive: true });

  /* the toast */
  const toast = msg => {
    const t = $('#toast');
    t.innerHTML = `${use('i-check')}<span>${msg}</span>`;
    t.classList.add('on');
    clearTimeout(t._t);
    t._t = setTimeout(() => t.classList.remove('on'), 2800);
  };

  /* ───────── events ───────── */
  document.addEventListener('click', e => {
    const b = e.target.closest('button, a');
    if (!b) return;
    if (b.dataset.copy) { navigator.clipboard?.writeText(b.dataset.copy).then(() => { toast(`الرقم ${b.dataset.copy} تنسخ`); b.classList.add('ok'); setTimeout(() => b.classList.remove('ok'), 1600); }, () => {}); return; }
    if (b.hasAttribute('data-print')) return print();
    // the phone goes to the account page in this tab only, never in the address
    if (b.dataset.hint) { try { sessionStorage.setItem('gc-hint', b.dataset.hint); } catch (x) {} return; }
    if (b.hasAttribute('data-share')) return share();
    if (b.hasAttribute('data-soon')) { e.preventDefault(); return toast('الصفحة متاعنا تتحلّ قريب'); }
    if (b.classList.contains('pin')) { pick(b.dataset.o); $(`#offList .ofc[data-o="${b.dataset.o}"]`).scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest' }); }
  });
  const offList = $('#offList');
  offList.addEventListener('pointerover', e => { const c = e.target.closest('.ofc'); if (c) pick(c.dataset.o); });
  offList.addEventListener('focusin', e => { const c = e.target.closest('.ofc'); if (c) pick(c.dataset.o); });

  const share = async () => {
    const url = new URL('../', location.href).href;
    const data = { title: 'التاج الأخضر', text: 'عشرة ملايين زيتونة، نغرسوهم مع بعضنا. شارك معانا!', url };
    if (navigator.share) { try { await navigator.share(data); } catch (e) {} return; }
    navigator.clipboard?.writeText(url).then(() => toast('رابط الموقع تنسخ. ابعثو لصحابك!'), () => {});
  };

  // the header turns solid once the top is passed
  const head = $('#head');
  const onScroll = () => head.classList.toggle('solid', scrollY > 40);
  addEventListener('scroll', onScroll, { passive: true });

  // the admin moved the request (another tab, same browser): follow it
  document.addEventListener('gc:requests', () => { const r = get(); if (r && r.status !== lastStatus) render(); });
  // an account opened for this phone, here or in another tab: the button follows
  document.addEventListener('gc:data', e => { if (/accounts|session|all/.test(e.detail && e.detail.key || '')) render(); });

  /* ───────── start ───────── */
  $('#soGrid').innerHTML = socialHTML();
  drawMap();
  render();
  onScroll();
  if (!reduce) root.classList.add('motion');
  (window.gcFonts || Promise.resolve()).then(() => root.classList.add('ready'));
})();
