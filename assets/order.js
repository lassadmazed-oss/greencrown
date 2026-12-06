/* Green Crown · the order popup: a request in short steps, with a live receipt beside it.
   Sending it files the request with the admin (GC.store, in gc-core.js), where it is reviewed,
   adjusted with the client if needed, then confirmed. Nothing is paid here: the prices are
   estimates, and the contract fixes the real ones. Once sent, the client lands in their space
   (account/), on that request. Until we confirm a request, the popup can open already filled
   with it and save the changes into it (GC.store.send): only into that one, only while it is
   theirs to change, and never over a change of ours they have not seen. Another request is
   always asked for by name. The same popup runs inside the space, where sending never leaves
   the page (the gc:sent event). */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* the price model, the words and the plot are shared with the admin */
  const { TYPES, MODES, GOVS, PLANT, MAXQ, SELF_MAX, oil, price, care, num, dt, kg, olives, years, harvest, phoneTxt,
    ROWS, COLS, PLOT, treeName, fitPicked, store, mine } = window.GC;
  const SELF = document.currentScript || document.querySelector('script[src*="order.js"]');
  const ASSETS = new URL('.', SELF ? SELF.src : new URL('assets/', location.href)).href;   // …/assets/, from any page
  const SPACE = new URL('../account/', ASSETS).href;
  const ic = (n, w = 56) => `<img src="${ASSETS}icons/${n}.png" alt="" width="${w}" height="${w}">`;
  const escH = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const use = (id, cls = '') => `<svg${cls ? ` class="${cls}"` : ''} aria-hidden="true"><use href="#${id}"/></svg>`;
  const tree = `<svg viewBox="0 0 360 345" aria-hidden="true"><use href="#olv"/></svg>`;

  const STEPS = [
    ['qty', 'العدد'], ['type', 'النوع'], ['term', 'المدّة'], ['pick', 'الاختيار'], ['mode', 'الإنتاج'], ['info', 'معلوماتك'], ['review', 'المراجعة'],
  ];
  const LAST = STEPS.length - 1;

  // edit: the request being changed ('' for a new one); seen: that request as it was when the form took it (seenOf)
  const fresh = () => ({ qty: 5, type: 'int', term: 20, pick: 'auto', picked: [], mode: 'receive', name: '', phone: '', email: '', gov: '', ack: false, edit: '', seen: '', anew: false });
  let busy = new Set();                                             // trees that other live requests hold (store.held)
  let S = fresh();
  let cur = 0, reached = 0, sending = false, lastFocus = null;
  const who = () => { const me = window.GC.session && window.GC.session.get(); return me ? me.phone : ''; };
  let filledFor = who();

  /* ───────── the markup ───────── */
  const card = (name, value, inner, extra = '') =>
    `<label class="oc${extra}"><input type="radio" name="${name}" value="${value}"><span class="oc-in">${inner}</span><i class="oc-ck">${use('i-check')}</i></label>`;
  // how close the trees stand: a few rows of little trees, sparse or dense
  const dens = (cols, rows, sc, gap) => {
    const w = 132, h = 64, out = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = 10 + (c + .5 + (r % 2 ? .25 : -.1)) * (w - 20) / cols, y = h - (rows - 1 - r) * gap, tw = 360 * sc, th = 345 * sc;
      out.push(`<use href="#olv" x="${(x - tw / 2).toFixed(1)}" y="${(y - th).toFixed(1)}" width="${tw.toFixed(1)}" height="${th.toFixed(1)}"/>`);
    }
    return `<svg class="oc-dens" viewBox="0 0 ${w} ${h + 4}" aria-hidden="true"><path d="M2 ${h + 1}H${w - 2}" stroke="currentColor" stroke-opacity=".16" stroke-width="2" stroke-linecap="round"/>${out.join('')}</svg>`;
  };

  const HTML = `
<dialog class="order" id="order" aria-labelledby="owTitle">
  <div class="ow" id="ow">
    <div class="ow-main">
      <header class="ow-head">
        <svg class="ow-logo" viewBox="0 0 100 70" aria-hidden="true"><use href="#logo"/></svg>
        <div class="ow-ttl"><h2 id="owTitle">طلب مشاركة</h2><span class="ow-badge"><i></i>ما تخلّص شي اليوم · نأكّدو معاك قبل العقد</span></div>
        <button type="button" class="ow-x" data-close aria-label="سكّر">${use('i-x')}</button>
      </header>

      <nav class="ow-prog" aria-label="مراحل الطلب">
        <ol>${STEPS.map(([, l], k) => `<li><button type="button" class="ow-dot" data-go="${k}" disabled><i></i><span>${l}</span></button></li>`).join('')}</ol>
        <p class="ow-count" id="owCount" aria-live="polite"></p>
        <p class="ow-edit" id="owEdit" hidden>${use('i-info')}<span>طلبك <b dir="ltr" id="owEditId"></b> مازال ما تأكّدش. اللي تبدّلو هنا يتسجّل فيه هو، موش في طلب جديد.</span><button type="button" data-anew>ولا ابدا طلب جديد</button></p>
      </nav>

      <form class="ow-body" id="owForm" novalidate autocomplete="on">

        <section class="ow-step" data-step="qty">
          <h3 class="ow-q" tabindex="-1">قدّاش من زيتونة تحب؟</h3>
          <p class="ow-hint">زيتونة وحدة تكفي باش تبدأ. اختار العدد، وتنجم تزيد وقت ما تحب.</p>
          <div class="oq">
            <button type="button" class="oq-b plus" data-q="1" aria-label="زيد زيتونة">${use('i-plus')}</button>
            <label class="oq-n"><input id="owQty" type="number" inputmode="numeric" min="1" max="${MAXQ}" step="1" aria-label="عدد الزيتونات"><span id="owQtyW">زيتونات</span></label>
            <button type="button" class="oq-b" data-q="-1" aria-label="نقّص زيتونة">${use('i-minus')}</button>
          </div>
          <div class="oq-chips" role="group" aria-label="أعداد حاضرة">${[1, 3, 5, 10, 20, 50, 100].map(n => `<button type="button" data-set="${n}">${n}</button>`).join('')}</div>
          <p class="of-err" id="qtyErr">العدد لازم يكون بين 1 و${num(MAXQ)}.</p>
          <div class="og" id="owGrove" aria-hidden="true"></div>
        </section>

        <section class="ow-step" data-step="type">
          <h3 class="ow-q" tabindex="-1">أناهي الغراسة اللي تناسبك؟</h3>
          <p class="ow-hint">الزوز زيتون تونسي سقوي. الفرق في المسافة بين الشجر، ووقتاش يجي أوّل جني.</p>
          <div class="ocs two" role="radiogroup" aria-label="نوع الغراسة">
            ${['int', 'super'].map(k => card('type', k, `
              ${k === 'int' ? dens(4, 2, .078, 27) : dens(8, 3, .047, 18)}
              <b class="oc-t">${TYPES[k].t}</b>
              <span class="oc-s">${TYPES[k].s}</span>
              <span class="oc-facts">
                <span><small>في الهكتار</small><b>${num(TYPES[k].d)} زيتونة</b></span>
                <span><small>أوّل جني</small><b>بعد ${TYPES[k].first[0]} – ${TYPES[k].first[1]} سنين</b></span>
                <span><small>زيت الزيتونة في العام</small><b>${kg(oil(k)[0])} – ${kg(oil(k)[1])} كغ</b></span>
              </span>
              <span class="oc-price"><b data-tprice="${k}"></b><small data-tsub="${k}"></small></span>`)).join('')}
          </div>
        </section>

        <section class="ow-step" data-step="term">
          <h3 class="ow-q" tabindex="-1">قدّاش من عام تحب تاخو نصيبك من الصابة؟</h3>
          <p class="ow-hint">سنين إنتاج، وتاريخ بدايتها يتكتب في العقد. اختار اللي يناسبك.</p>
          <div class="ocs two" role="radiogroup" aria-label="المدّة متاع المشاركة">
            ${[10, 20].map(y => card('term', y, `
              <span class="ot-n"><b>${y}</b><span>${y === 10 ? 'سنين' : 'سنة'} إنتاجية</span></span>
              <span class="ot-row"><small>للزيتونة</small><b data-yp="${y}"></b></span>
              <span class="ot-row"><small data-yxl="${y}"></small><b data-yx="${y}"></b></span>
              <span class="ot-per" data-yper="${y}"></span>`)).join('')}
          </div>
        </section>

        <section class="ow-step" data-step="pick">
          <h3 class="ow-q" tabindex="-1">كيفاش نختارو زيتوناتك؟</h3>
          <p class="ow-hint">كل زيتونة عندها رقم وبلاصة. نختاروهملك بحذا بعضهم، ولا تختارهم إنت بروحك من خريطة القطعة.</p>
          <div class="ocs two row" role="radiogroup" aria-label="طريقة الاختيار">
            ${card('pick', 'auto', `<span class="oc-tile">${ic('badge')}</span><b class="oc-t">اختارولي إنتوما</b><span class="oc-s">زيتونات بحذا بعضهم في الضيعة النموذجية، وتوصلك أرقامهم.</span><span class="oc-tag">ننصحوك بيه</span>`)}
            ${card('pick', 'self', `<span class="oc-tile">${ic('pin')}</span><b class="oc-t">نختار بروحي</b><span class="oc-s">من خريطة القطعة، زيتونة زيتونة.</span><span class="oc-lim">حتى ${SELF_MAX} زيتونة</span>`, ' oc-self')}
          </div>
          <div class="op" id="owPlot" hidden>
            <div class="op-head">
              <div><b>القطعة A – E · الضيعة النموذجية</b><span id="owPicked" aria-live="polite"></span></div>
              <button type="button" class="op-fill" id="owFill">كمّلّي الباقي</button>
            </div>
            <div class="op-grid" role="group" aria-label="خريطة القطعة">
              ${ROWS.split('').map((r, ri) => `<span class="op-r">${r}</span>` + PLOT.slice(ri * COLS, ri * COLS + COLS).map(t =>
                `<button type="button" class="op-t" data-i="${t.i}" aria-pressed="false" ${t.taken ? 'disabled' : ''} aria-label="${treeName(t)}، رقم ${t.no}${t.taken ? '، محجوزة' : ''}">${tree}</button>`).join('')).join('')}
            </div>
            <div class="op-foot">
              <span class="op-leg"><i class="free"></i>متوفّرة</span><span class="op-leg"><i class="mine"></i>اخترتها</span><span class="op-leg"><i class="taken"></i>محجوزة</span>
              <span class="op-tip" id="owTip"></span>
            </div>
          </div>
          <p class="of-err" id="pickErr"></p>
        </section>

        <section class="ow-step" data-step="mode">
          <h3 class="ow-q" tabindex="-1">شنوّة تعمل بإنتاجك؟</h3>
          <p class="ow-hint">نصيبك من الإنتاج الفعلي متاع كل موسم. اختار كيفاش يوصلك.</p>
          <div class="ocs three" role="radiogroup" aria-label="الإنتاج">
            ${Object.entries(MODES).map(([k, m]) => card('mode', k, `<span class="oc-tile">${ic(m.i)}</span><b class="oc-t">${m.t}</b><span class="oc-s">${m.s}</span>`)).join('')}
          </div>
        </section>

        <section class="ow-step" data-step="info">
          <h3 class="ow-q" tabindex="-1">كيفاش نتّصلو بيك؟</h3>
          <p class="ow-hint">باش نأكّدو معاك الطلب. ما نطلبو حتى معلومات خلاص.</p>
          <div class="ofs">
            <label class="of" data-f="name"><span class="of-l">الاسم واللقب</span><input name="name" autocomplete="name" maxlength="60"><em class="of-e">اكتب اسمك ولقبك.</em></label>
            <label class="of" data-f="phone"><span class="of-l">رقم التليفون</span><span class="of-tel"><span dir="ltr">+216</span><input name="phone" type="tel" inputmode="numeric" autocomplete="tel-national" dir="ltr" maxlength="11" placeholder="•• ••• •••"></span><em class="of-e">رقم تونسي من 8 أرقام.</em></label>
            <label class="of" data-f="email"><span class="of-l">الإيمايل <small>إذا تحب</small></span><input name="email" type="email" dir="ltr" autocomplete="email" maxlength="80"><em class="of-e">تثبّت من الإيمايل.</em></label>
            <label class="of" data-f="gov"><span class="of-l">الولاية <small>إذا تحب</small></span><span class="of-sel"><select name="gov" autocomplete="address-level1"><option value="">اختار</option>${GOVS.map(g => `<option>${g}</option>`).join('')}<option>برّا تونس</option></select>${use('i-chev')}</span></label>
          </div>
          <div class="ow-pay">
            <span class="oc-tile sm">${ic('card', 40)}</span>
            <p><b>الخلاص بعد التأكيد والعقد</b><span>كان بعد ما تمضي العقد. ما تخلّص حتى شي اليوم، وما نطلبوش كارطة.</span></p>
          </div>
          <p class="ow-note">${use('i-info')}رقم تليفونك هو مفتاحك: بيه نتّصلو بيك، وبيه تحلّ حسابك كي يتأكّد الطلب.</p>
        </section>

        <section class="ow-step" data-step="review">
          <h3 class="ow-q" tabindex="-1">راجع طلبك</h3>
          <p class="ow-hint">كل شي في بلاصة وحدة. بدّل اللي تحب قبل ما تبعث.</p>
          <div class="rv" id="owRev"></div>
          <div class="rv-cost" id="owCost"></div>
          <ul class="rv-rules">
            <li>نصيب من صابة الزيتونات حسب العقد، من غير ما تملك الأرض ولا الشجر.</li>
            <li>كلفة المشاركة تخلّصها مرّة برك، ومعلوم الرعاية كل عام.</li>
            <li>الإنتاج وسوم الزيت في السوق موش مضمونين، وكمية الزيت هنا تقديرية.</li>
            <li>وقتاش يبدأ خلاص الرعاية، والمدّة، والتعديل السنوي للأسوام: نقاط مازالت مفتوحة، والعقد هو اللي يحدّدها.</li>
          </ul>
          <label class="ack"><input type="checkbox" name="ack"><span class="ack-b">${use('i-check')}</span><span>قريت اللي فوق، وفهمت اللي الطلب ما يلزمني بشي قبل ما نمضي العقد.</span></label>
          <p class="of-err" id="ackErr">حطّ العلامة باش تكمّل.</p>
          <p class="of-err" id="sendErr" role="alert"></p>
        </section>
      </form>

      <footer class="ow-foot">
        <button type="button" class="ow-back" id="owBack">${use('i-arrow')}<span>ارجع</span></button>
        <p class="ow-mini"><small>العام الأوّل</small><b id="owMini"></b></p>
        <button type="button" class="btn btn-leaf ow-next" id="owNext"><span>كمّل</span>${use('i-arrow')}</button>
      </footer>
    </div>

    <aside class="ow-side" aria-label="ملخّص طلبك">
      <div class="rc">
        <div class="rc-top"><svg viewBox="0 0 100 70" aria-hidden="true"><use href="#logo"/></svg><p><small>ملخّص طلبك</small><b lang="en">GREEN CROWN</b></p></div>
        <div class="rc-grove" id="rcGrove" aria-hidden="true"></div>
        <dl class="rc-rows">
          <div data-r="0"><dt>الزيتونات</dt><dd id="rcQty"></dd></div>
          <div data-r="1"><dt>النوع</dt><dd id="rcType"></dd></div>
          <div data-r="2"><dt>المدّة</dt><dd id="rcTerm"></dd></div>
          <div data-r="3"><dt>الاختيار</dt><dd id="rcPick"></dd></div>
          <div data-r="4"><dt>الإنتاج</dt><dd id="rcMode"></dd></div>
        </dl>
        <div class="rc-tot">
          <p><span>كلفة المشاركة <small>مرّة برك</small></span><b id="rcPrice"></b></p>
          <p><span>الرعاية <small>كل عام</small></span><b id="rcCare"></b></p>
          <p class="big"><span>العام الأوّل</span><b id="rcTotal"></b></p>
        </div>
        <p class="rc-oil">${ic('oil', 40)}<span>الزيت المتوقّع وقت النضج<b id="rcOil"></b></span></p>
        <p class="rc-foot">ما تخلّص شي اليوم · نأكّدو معاك الأوّل</p>
      </div>
    </aside>
  </div>
</dialog>`;

  document.body.insertAdjacentHTML('beforeend', HTML);
  const dlg = $('#order'), ow = $('#ow'), form = $('#owForm'), steps = $$('.ow-step', form), dots = $$('.ow-dot', dlg);
  const qtyIn = $('#owQty'), nextBtn = $('#owNext'), backBtn = $('#owBack');

  /* ───────── numbers that roll to their new value ───────── */
  const roll = (el, to, f = dt) => {
    const from = +el.dataset.v || 0;
    el.dataset.v = to;
    if (reduce || from === to || !dlg.open) { el.textContent = f(to); return; }
    const t0 = performance.now(), dur = 420;
    cancelAnimationFrame(el._raf);
    const step = now => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      el.textContent = f(from + (to - from) * e);
      if (p < 1) el._raf = requestAnimationFrame(step);
    };
    el._raf = requestAnimationFrame(step);
  };

  /* ───────── the little groves ───────── */
  let groveN = 0;
  const grove = () => {
    const box = $('#owGrove'), n = S.qty, show = Math.min(n, 40);
    box.innerHTML = Array.from({ length: show }, (_, i) => `<span class="og-t${i >= groveN ? ' new' : ''}" style="--i:${Math.max(0, i - groveN)}">${tree}</span>`).join('') +
      (n > show ? `<span class="og-more">+${num(n - show)}</span>` : '');
    groveN = show;
    const rc = $('#rcGrove'), few = Math.min(n, 12);
    rc.innerHTML = Array.from({ length: few }, () => `<span>${tree}</span>`).join('') + (n > few ? `<b>+${num(n - few)}</b>` : '');
  };

  /* ───────── keep every view in step with the choices ───────── */
  const sync = () => {
    const k = S.type, y = S.term, q = S.qty, p = price(k, y), c = care(k), [o1, o2] = oil(k);
    // step 1
    if (document.activeElement !== qtyIn) qtyIn.value = q;
    $('#owQtyW').textContent = q === 1 ? 'زيتونة' : q <= 10 ? 'زيتونات' : 'زيتونة';
    $$('[data-set]', dlg).forEach(b => b.classList.toggle('on', +b.dataset.set === q));
    $('[data-q="-1"]', dlg).disabled = q <= 1;
    $('[data-q="1"]', dlg).disabled = q >= MAXQ;
    // step 2: price of a right for the chosen term
    Object.keys(TYPES).forEach(t => {
      $(`[data-tprice="${t}"]`, dlg).textContent = dt(price(t, y));
      $(`[data-tsub="${t}"]`, dlg).textContent = `للزيتونة · ${years(y)} + ${dt(care(t))} رعاية في العام`;
    });
    // step 3
    [10, 20].forEach(t => {
      $(`[data-yp="${t}"]`, dlg).textContent = dt(price(k, t));
      $(`[data-yxl="${t}"]`, dlg).textContent = `× ${olives(q)}`;
      $(`[data-yx="${t}"]`, dlg).textContent = dt(price(k, t) * q);
      $(`[data-yper="${t}"]`, dlg).textContent = `≈ ${kg(price(k, t) / t)} د.ت للزيتونة في العام`;
    });
    // step 4
    const off = t => t.taken || busy.has(t.i), selfOk = q <= SELF_MAX && q <= PLOT.filter(t => !off(t)).length;
    const lost = i => busy.has(i) || PLOT[i].taken;                 // taken by another request meanwhile, or given to one
    if (S.picked.some(lost)) S.picked = S.picked.filter(i => !lost(i));
    $('.oc-self', dlg).classList.toggle('off', !selfOk);
    $('.oc-self input', dlg).disabled = !selfOk;
    if (!selfOk && S.pick === 'self') S.pick = 'auto';
    if (S.picked.length > q) S.picked = S.picked.slice(0, q);
    $('#owPlot').hidden = S.pick !== 'self';
    $$('.op-t', dlg).forEach(b => {
      const t = PLOT[+b.dataset.i], on = S.picked.includes(t.i);
      if (b.disabled !== off(t)) { b.disabled = off(t); b.setAttribute('aria-label', `${treeName(t)}، رقم ${t.no}${off(t) ? '، محجوزة' : ''}`); }
      b.setAttribute('aria-pressed', on);
      b.classList.toggle('mine', on);
    });
    const left = q - S.picked.length;
    $('#owPicked').textContent = `اخترت ${S.picked.length} من ${q}`;
    $('#owFill').disabled = left <= 0;
    $('#owPlot').classList.toggle('full', left <= 0);
    // radios
    $$('input[type=radio]', form).forEach(r => { r.checked = String(S[r.name]) === r.value; });
    // receipt
    $('#rcQty').textContent = olives(q);
    $('#rcType').textContent = TYPES[k].t;
    $('#rcTerm').textContent = `${years(y)} إنتاجية`;
    $('#rcPick').textContent = S.pick === 'auto' ? 'نختاروهملك' : `بروحك · ${S.picked.length} من ${q}`;
    $('#rcMode').textContent = MODES[S.mode].t;
    $$('.rc-rows [data-r]', dlg).forEach(r => r.classList.toggle('pend', +r.dataset.r > reached));
    roll($('#rcPrice'), p * q);
    roll($('#rcCare'), c * q);
    roll($('#rcTotal'), p * q + c * q);
    roll($('#owMini'), p * q + c * q);
    $('#rcOil').textContent = ` ${kg(o1 * q)} – ${kg(o2 * q)} كغ في العام`;
  };

  /* ───────── the review and the confirmation ───────── */
  const myPlaces =() => S.picked.slice().sort((a, b) => a - b).map(i => treeName(PLOT[i]));

  const costRows = () => {
    const k = S.type, q = S.qty, p = price(k, S.term), c = care(k);
    return `<p><span>كلفة المشاركة <small>مرّة برك · ${num(q)} × ${dt(p)}</small></span><b>${dt(p * q)}</b></p>
      <p><span>معلوم الرعاية <small>كل عام · ${num(q)} × ${dt(c)}</small></span><b>${dt(c * q)}</b></p>
      <p class="tot"><span>العام الأوّل <small>ما تخلّص شي اليوم</small></span><b>${dt(p * q + c * q)}</b></p>`;
  };

  const review = () => {
    const k = S.type, [o1, o2] = oil(k);
    const row = (icon, l, v, go) => `<div class="rv-i"><span class="oc-tile sm">${ic(icon, 40)}</span><p><small>${l}</small><b>${v}</b></p><button type="button" class="rv-ed" data-go="${go}" aria-label="بدّل ${l}">بدّل</button></div>`;
    const pl = myPlaces(), places = `<span dir="ltr" class="nw">${pl.length > 4 ? `${pl.slice(0, 3).join(', ')} +${pl.length - 3}` : pl.join(', ')}</span>`;
    $('#owRev').innerHTML =
      row('trees', 'الزيتونات', olives(S.qty), 0) +
      row('sapling', 'النوع', TYPES[k].t, 1) +
      row('calendar', 'المدّة', `${years(S.term)} إنتاجية`, 2) +
      row('pin', 'الاختيار', S.pick === 'auto' ? 'نختاروهملك بحذا بعضهم' : `بروحك: ${places}`, 3) +
      row(MODES[S.mode].i, 'الإنتاج', MODES[S.mode].t, 4) +
      row('user', 'معلوماتك', `${escH(S.name)} · <span dir="ltr" class="nw">${phoneTxt(S.phone)}</span>`, 5);
    $('#owCost').innerHTML = `<div class="rv-sum">${costRows()}</div>
      <div class="rv-prod">
        <p>${ic('oil', 40)}<span><small>الزيت المتوقّع وقت النضج <em>موش مضمون</em></small><b>${kg(o1 * S.qty)} – ${kg(o2 * S.qty)} كغ في العام</b></span></p>
        <p>${ic('calendar', 40)}<span><small>أوّل جني متوقَّع <em>غراسة ${PLANT}</em></small><b>${harvest(k)}</b></span></p>
      </div>`;
  };

  /* ───────── checks before moving on ───────── */
  const err = (el, on, text) => { el.classList.toggle('on', on); if (text) el.textContent = text; };
  const field = (name, bad) => { $(`.of[data-f="${name}"]`, dlg).classList.toggle('bad', bad); return !bad; };
  const valid = (k, show = true) => {
    const id = STEPS[k][0];
    if (id === 'qty') { const ok = S.qty >= 1 && S.qty <= MAXQ; if (show) err($('#qtyErr'), !ok); return ok; }
    if (id === 'pick') {
      const left = S.pick === 'self' ? S.qty - S.picked.length : 0;
      if (show) err($('#pickErr'), left > 0, left > 0 ? `اختار ${olives(left)} زادة، ولا اضغط على «كمّلّي الباقي».` : '');
      return left <= 0;
    }
    if (id === 'info') {
      const a = field('name', S.name.trim().length < 2), b = field('phone', !/^[2-9]\d{7}$/.test(S.phone)),
        c = field('email', !!S.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(S.email));
      if (!show) $$('.of', dlg).forEach(f => f.classList.remove('bad'));
      if (show && !(a && b && c)) $('.of.bad input', dlg)?.focus();
      return a && b && c;
    }
    if (id === 'review') { if (show) err($('#ackErr'), !S.ack); return S.ack; }
    return true;
  };

  /* ───────── moving between steps ───────── */
  const show = (k, focus = true) => {
    const back = k < cur;
    cur = k;
    reached = Math.max(reached, k);
    err($('#sendErr'), false);                                       // what stopped a send is said once, on that try
    if (STEPS[k] && STEPS[k][0] === 'review') review();
    steps.forEach((s, j) => {
      const on = j === k;
      s.classList.toggle('on', on);
      s.classList.toggle('back', on && back);
      s.hidden = !on;
    });
    dots.forEach((d, j) => {
      d.disabled = j > reached || j === k;
      d.classList.toggle('on', j === k);
      d.classList.toggle('ok', j < k || (j <= reached && j !== k));
      d.setAttribute('aria-current', j === k ? 'step' : 'false');
    });
    $('#owCount').textContent = `المرحلة ${k + 1} من ${STEPS.length} · ${STEPS[k][1]}`;
    backBtn.hidden = k === 0;
    nextBtn.firstElementChild.textContent = k === LAST ? (S.edit ? 'سجّل التبديل' : 'ابعث الطلب') : 'كمّل';
    nextBtn.classList.toggle('send', k === LAST);
    form.scrollTop = 0;
    sync();
    if (focus) requestAnimationFrame(() => $('.ow-q', steps[k])?.focus({ preventScroll: true }));
  };
  const toErr = () => {
    const e = $('.ow-step:not([hidden]) .of-err.on, .ow-step:not([hidden]) .of.bad', dlg);
    if (e) e.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
  };
  const next = () => {
    if (!valid(cur)) return toErr();                                // show what is missing, where it is
    if (cur === LAST) return submit();
    show(cur + 1);
  };
  /* trees chosen by hand in other live requests (anyone's, and this client's other ones) are reserved here too. A tree
     that another request took while this one was being filled leaves the choice, and the client picks again */
  const hold = () => { busy = store.held(S.edit); };
  const clashed = () => {
    hold();
    sync();
    show(STEPS.findIndex(s => s[0] === 'pick'));
    err($('#pickErr'), true, 'زيتونة من اللي اخترتهم تحجزت توّا. اختار غيرها، ولا اضغط على «كمّلّي الباقي».');
    toErr();
  };
  /* that phone already has as many requests waiting for us as it may: nothing is sent. The way to change one of them
     is their space */
  // as many requests already wait as may. A number that was only typed is not proven: nothing is said of how many, or as if to its owner
  const full = () => sayErr(window.GC.session && window.GC.session.get()
    ? `عندك طلبات مازالو يستنّاو التأكيد، وما تنجّمش تزيد طلب آخر توّا. <a href="${SPACE}">ادخل لفضاءك</a> باش تشوفهم ولا تبدّل فيهم.`
    : `الرقم هذا عندو طلبات مازالو يستنّاو التأكيد، وما ينجّمش يزيد طلب آخر توّا. رقمك إنت؟ <a href="${SPACE}">ادخل لفضاءك</a> باش تشوفهم ولا تبدّل فيهم.`);
  // what stopped a send, said under the form's last line (html: it may carry the link to the space)
  const sayErr = html => {
    const e = $('#sendErr');
    e.innerHTML = html;
    err(e, true);
    // scrolled once the text is in its language: the page turns it into French right after this, and French runs longer
    requestAnimationFrame(() => e.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' }));
  };
  /* the request this form was opened on is not the visitor's to change (signed out meanwhile, or an account stands
     behind it now), or the phone's account is stopped: nothing is sent, and no new request is filed in its place */
  const denied = blocked => sayErr(blocked ? `الرقم هذا حسابو موقوف عندنا، وما تسجّل شي. <a href="${SPACE}">ادخل لفضاءك</a> تلقى رقمنا: كلّمنا ونحلّوه مع بعضنا.`
    : `التبديل ما تسجّلش. باش تبدّل طلبك، <a href="${SPACE}">ادخل لفضاءك</a>`);
  /* the request was changed while this form was open on it, or since it last took it (by us, or by the client from
     another tab): nothing is saved over a change the form has not shown. It takes the request as it is now, on the
     last step, and says so */
  const seenOf = r => r ? JSON.stringify([r.order, r.client]) : '';
  const stale = () => !!S.edit && seenOf(store.get(S.edit)) !== S.seen;
  const refreshed = () => {
    const id = S.edit;
    reset();
    known(id);
    hold();
    show(LAST);
    sayErr('طلبك تبدّل وإنت تعمّر. هاذي تفاصيلو توّا: ثبّت فيها، وبدّل اللي تحب من جديد.');
  };
  // the server said no for now: too many today, too busy, or no answer at all. Nothing was sent; the form stays as it is
  const later = () => sayErr(S.edit ? 'بدّلت في طلبك برشا مرّات اليوم. تنجم تبدّل فيه غدوة.' : 'بعثت برشا طلبات اليوم. تنجم تزيد طلب آخر غدوة.');
  const submit = async () => {
    if (sending) return;
    if (stale() && openReq(S.edit)) return refreshed();
    /* every step is checked again before sending, not only the last one: the number raised after the trees were chosen
       (the steps above can be opened in any order), or a tree another request took meanwhile */
    const bad = STEPS.findIndex((s, k) => k < LAST && !valid(k, false));
    if (bad >= 0) { show(bad); valid(bad); return toErr(); }
    // the button says it is on its way while the server answers: nothing is said done before it is
    sending = true;
    const label = nextBtn.firstElementChild.textContent;
    nextBtn.classList.add('sending');
    nextBtn.firstElementChild.textContent = S.edit ? 'نسجّلو…' : 'نبعثو…';
    nextBtn.setAttribute('aria-busy', 'true');
    // one door: opened on a request that still waits for us, the popup changes that one; otherwise it files a new one
    const res = await store.send({
      id: S.edit,
      client: { name: S.name.trim(), phone: S.phone, email: S.email, gov: S.gov },
      order: { qty: S.qty, type: S.type, term: S.term, pick: S.pick, picked: S.picked, mode: S.mode },
    });
    if (!res.rec) {
      sending = false;
      nextBtn.classList.remove('sending');
      nextBtn.removeAttribute('aria-busy');
      nextBtn.firstElementChild.textContent = label;
      if (res.denied) return denied(res.blocked);
      if (res.full) return full();
      if (res.clash) return clashed();
      if (res.later) return later();
      if (res.busy) return sayErr('الموقع عليه برشا ضغط توّا. استنّى دقيقة وعاود ابعث.');
      return sayErr('طلبك ما وصلش: الاتصال تقطع. ثبّت من الإنترنت وعاود ابعث.');
    }
    const sent = { id: res.rec.id, edited: res.edited, same: res.edited && !res.changes.length, closed: !!res.closed };
    setTimeout(() => {
      // inside the client's space the request shows up right there (the space takes the event);
      // from the site, the client moves to their space, on that request
      if (!document.dispatchEvent(new CustomEvent('gc:sent', { detail: sent, cancelable: true }))) return close();
      try { sessionStorage.setItem('gc-sent', JSON.stringify(sent)); } catch (e) {}
      location.assign(`${SPACE}#home/${encodeURIComponent(sent.id)}`);
    }, reduce ? 0 : 650);
  };
  const reset = () => {
    S = fresh(); sending = false; reached = 0; groveN = 0; cur = 0;
    nextBtn.classList.remove('sending');
    nextBtn.removeAttribute('aria-busy');
    form.reset();
    $$('.of-err', dlg).forEach(e => e.classList.remove('on'));
    $$('.of', dlg).forEach(f => f.classList.remove('bad'));
    mark();
    grove();
    show(0, false);
  };

  /* ───────── opening and closing ───────── */
  const mark = () => {
    $('#owEdit').hidden = !S.edit;
    $('#owEditId').textContent = S.edit;
    $('#owTitle').textContent = S.edit ? 'تبديل طلبك' : 'طلب مشاركة';
  };
  // a request the visitor can change: theirs (their account's, or sent from here with no account behind it), and not confirmed yet
  const openReq = id => { const r = id && store.get(id); return r && store.canEdit(r) && store.theirs(r) ? r : null; };
  const fillWho = () => {
    const f = n => $(`[name="${n}"]`, dlg);
    f('name').value = S.name;
    f('phone').value = S.phone.replace(/^(\d{2})(\d{3})(\d{3})$/, '$1 $2 $3');
    f('email').value = S.email;
    f('gov').value = S.gov;
  };
  /* what we already know is filled in, and stays editable: a signed-in client's name and phone, and, when a request of
     theirs still waits for our confirmation, that request itself (id: the one asked for, from the space). Not when
     they asked for a new request (S.anew): that one starts empty, next to the first */
  const known = id => {
    if (reached > 0 && !id) return;                                  // already started here: what was chosen stays
    const me = window.GC.session && window.GC.session.get();
    const ed = S.anew ? null : openReq(id) || (me ? store.openOf(me.phone) : openReq(mine.last()));
    if (ed) {
      const o = ed.order, c = ed.client;
      S = { ...fresh(), qty: o.qty, type: o.type, term: o.term, pick: o.pick, picked: o.picked.slice(), mode: o.mode,
        name: c.name || '', phone: c.phone, email: c.email || '', gov: c.gov || '', edit: ed.id, seen: seenOf(ed) };
      reached = LAST;                                                // everything is chosen already: any step can be opened
      $('[name="ack"]', dlg).checked = false;                         // the box follows the state: a change is agreed to each time
    } else if (me && !S.name && !S.phone) { S.name = me.name || ''; S.phone = me.phone; S.email = me.email || ''; S.gov = me.gov || ''; }
    fillWho();
    mark();
  };
  // from the change banner: another request instead. Who they are stays filled in; the choices start again
  const startNew = () => {
    const who_ = { name: S.name, phone: S.phone, email: S.email, gov: S.gov };
    reset();
    S = { ...S, ...who_, anew: true };
    hold();
    fillWho();
    show(0);
  };
  /* asked to change a request we confirmed or closed meanwhile (a button drawn before): it stays as it is, and no new
     request starts by mistake. The space says so on that request; from the site, the client goes there */
  const gone = id => {
    const sent = { id, edited: false, same: false, closed: true };
    if (!document.dispatchEvent(new CustomEvent('gc:sent', { detail: sent, cancelable: true }))) return;
    try { sessionStorage.setItem('gc-sent', JSON.stringify(sent)); } catch (e) {}
    location.assign(`${SPACE}#home/${encodeURIComponent(id)}`);
  };
  // arg: a number of trees to start from; { edit: 'GC-…' } to change that request; { anew: true } for another request
  const open = arg => {
    if (dlg.open) return;
    const o = arg && typeof arg === 'object' ? arg : { qty: +arg || 0 };
    if (o.edit && !openReq(o.edit)) return gone(o.edit);
    /* start clean when someone else signed in, when another request is asked for (to change, or a new one after a
       change), when the one being changed is no longer theirs to change, or when we changed it since the form took it
       (the form then takes it again, as it is now: an old copy is never saved over our change) */
    if (filledFor !== who() || (S.edit && !openReq(S.edit)) || stale() || (o.edit && o.edit !== S.edit) || (o.anew && S.edit)) reset();
    filledFor = who();
    /* a signed-in client starts another request while as many as may already wait for us: the page they are on can
       say so at once (the space does, gc:full), before anything is filled in. Elsewhere it is said on sending */
    const me = window.GC.session && window.GC.session.get();
    const isNew = !o.edit && !S.edit && (o.anew || S.anew || reached > 0 || !(me && store.openOf(me.phone)));
    if (isNew && me && store.over() && !document.dispatchEvent(new CustomEvent('gc:full', { cancelable: true }))) return;
    if (o.anew) S.anew = true;
    known(o.edit);
    hold();
    if (o.qty > 0) S.qty = Math.min(MAXQ, o.qty);
    lastFocus = document.activeElement;
    dlg.classList.remove('closing');
    dlg.showModal();
    root.classList.add('modal-open');
    document.dispatchEvent(new CustomEvent('gc:order', { detail: true }));
    grove();
    show(cur);
  };
  const close = () => {
    if (!dlg.open || dlg.classList.contains('closing')) return;
    const end = () => { dlg.classList.remove('closing'); dlg.close(); };
    if (reduce) return end();
    dlg.classList.add('closing');
    setTimeout(end, 280);
  };

  document.addEventListener('click', e => {
    const a = e.target.closest('[data-order]');
    if (!a || dlg.contains(a)) return;
    e.preventDefault();
    open(a.hasAttribute('data-new') ? { anew: true } : a.dataset.edit ? { edit: a.dataset.edit } : +a.dataset.order || 0);
  });
  /* the request being changed was confirmed or closed while the popup was open on it (by us, or from another tab): the
     form goes at once, and the page says where the request stands. It never offers a change that would not be kept */
  document.addEventListener('gc:requests', () => {
    if (dlg.open && !sending) { hold(); sync(); }
    if (!dlg.open || sending || !S.edit || openReq(S.edit)) return;
    const id = S.edit;
    dlg.close();
    reset();
    gone(id);
  });
  // the admin changed the prices (here, or the server's came in): the open popup shows them at once
  document.addEventListener('gc:prices', () => { if (dlg.open && !sending) sync(); });
  dlg.addEventListener('close', () => {
    dlg.classList.remove('closing');
    root.classList.remove('modal-open');
    document.dispatchEvent(new CustomEvent('gc:order', { detail: false }));
    if (sending) reset();                                           // sent from inside the space: the next opening starts clean
    else if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  });
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  let downOut = false;                                              // a press that starts and ends on the dimmed page closes
  dlg.addEventListener('pointerdown', e => { downOut = e.target === dlg; });
  dlg.addEventListener('click', e => {
    if (e.target === dlg) { if (downOut) close(); return; }
    const t = e.target.closest('button');
    if (!t) return;
    if (t.hasAttribute('data-anew')) return startNew();
    if (t.hasAttribute('data-close')) return close();
    if (t.dataset.go !== undefined) return show(+t.dataset.go);
    if (t.dataset.q) { S.qty = Math.min(MAXQ, Math.max(1, S.qty + +t.dataset.q)); grove(); sync(); err($('#qtyErr'), false); return; }
    if (t.dataset.set) { S.qty = +t.dataset.set; grove(); sync(); err($('#qtyErr'), false); return; }
    if (t.classList.contains('op-t')) {
      const i = +t.dataset.i, at = S.picked.indexOf(i);
      if (at >= 0) S.picked.splice(at, 1);
      else if (S.picked.length < S.qty) S.picked.push(i);
      else { t.classList.remove('nope'); void t.offsetWidth; t.classList.add('nope'); }
      sync(); valid(cur, S.picked.length >= S.qty || $('#pickErr').classList.contains('on'));
      return;
    }
    if (t.id === 'owFill') {
      S.picked = fitPicked(S.picked, S.qty, busy);                  // the nearest free trees first
      sync(); valid(cur);
      return;
    }
  });
  nextBtn.addEventListener('click', next);
  backBtn.addEventListener('click', () => show(Math.max(0, cur - 1)));
  form.addEventListener('submit', e => { e.preventDefault(); next(); });

  /* a choice never moves on by itself: it waits for «كمّل», which glows once to show the way */
  const nudge = () => {
    if (reduce) return;
    nextBtn.classList.remove('nudge');
    void nextBtn.offsetWidth;
    nextBtn.classList.add('nudge');
  };
  nextBtn.addEventListener('animationend', e => { if (e.target === nextBtn) nextBtn.classList.remove('nudge'); });
  form.addEventListener('change', e => {
    const r = e.target;
    if (r.type === 'radio') {
      S[r.name] = r.name === 'term' ? +r.value : r.value;
      if (r.name === 'pick') err($('#pickErr'), false);
      sync();
      if (r.name === 'pick' && r.value === 'self') requestAnimationFrame(() => $('#owPlot').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest' }));
      else nudge();
    }
    if (r.name === 'ack') { S.ack = r.checked; if (S.ack) err($('#ackErr'), false); }
    if (r.name === 'gov') S.gov = r.value;
  });
  form.addEventListener('input', e => {
    const r = e.target;
    if (r === qtyIn) {
      const v = parseInt(qtyIn.value.replace(/\D/g, ''), 10);
      if (v >= 1) { S.qty = Math.min(MAXQ, v); grove(); sync(); err($('#qtyErr'), false); }
      return;
    }
    if (r.name === 'phone') {
      const d = r.value.replace(/\D/g, '').replace(/^216(?=\d{8})/, '').slice(0, 8);
      r.value = d.replace(/^(\d{2})(\d{0,3})(\d{0,3}).*/, (m, a, b, c) => [a, b, c].filter(Boolean).join(' '));
      S.phone = d;
    } else if (r.name === 'name') S.name = r.value;
    else if (r.name === 'email') S.email = r.value.trim();
    const f = r.closest('.of');
    if (f && f.classList.contains('bad')) valid(cur);
  });
  qtyIn.addEventListener('blur', () => { qtyIn.value = S.qty; });

  /* the plot names the tree under the pointer or the focus */
  const tip = e => {
    const b = e.target.closest('.op-t');
    if (!b) return;
    const t = PLOT[+b.dataset.i];
    $('#owTip').innerHTML = `<b dir="ltr">${treeName(t)}</b> · <span dir="ltr">GC · ${PLANT} · ${t.no}</span> · ${t.taken || busy.has(t.i) ? 'محجوزة' : S.picked.includes(t.i) ? 'اخترتها' : 'متوفّرة'}`;
  };
  $('.op-grid', dlg).addEventListener('pointerover', tip);
  $('.op-grid', dlg).addEventListener('focusin', tip);

  /* the header keeps a way back to the client's last request */
  const myLink = () => {
    const id = mine.last(), rec = id && store.get(id), was = $('#myReq');
    if (was) was.remove();
    // the way back is the client's own space, where every request is: signed in, straight in; otherwise on their request
    const me = window.GC.session && window.GC.session.get();
    if (me) {
      const first = String(me.name || '').trim().split(/\s+/)[0].replace(/[&<>"']/g, '');
      $('.head-tools')?.insertAdjacentHTML('afterbegin', `<a class="my-req ok" id="myReq" href="account/" aria-label="فضاءك"><i aria-hidden="true"></i><span>فضاءك</span>${first ? `<b>${first}</b>` : ''}</a>`);
      return;
    }
    if (!rec) return;
    const st = rec.status === 'confirmed' ? 'ok' : rec.status === 'rejected' ? 'off' : 'wait';
    $('.head-tools')?.insertAdjacentHTML('afterbegin', `<a class="my-req ${st}" id="myReq" href="account/#home/${encodeURIComponent(rec.id)}" aria-label="طلبك ${rec.id}"><i aria-hidden="true"></i><span>طلبك</span><b dir="ltr">${rec.id}</b></a>`);
  };
  document.addEventListener('gc:requests', myLink);
  document.addEventListener('gc:data', e => { if (/session|accounts|all/.test(e.detail && e.detail.key || '')) myLink(); });
  // back from the space (the browser kept this page as it was): start clean
  addEventListener('pageshow', e => {
    if (e.persisted && sending) { dlg.close(); reset(); }
    myLink();
  });

  sync();
  // the plot, this visitor's requests and their sign-in come from the server: the popup opens on them once they are here
  window.GC.ready.then(() => {
    filledFor = who();
    hold(); sync(); myLink();
    if (location.hash === '#order') { history.replaceState(null, '', location.pathname + location.search); open(0); }
  });
})();
