/* Green Crown · the admin (الإدارة): every request the site receives, from the moment it arrives to the
   moment its trees are in the ground. A request is opened (جديد → في المراجعة), adjusted with the client when
   they ask (the number of trees, the term, …, each change kept in its history), then confirmed or refused.
   The client can open their account at any time, with their phone number and an SMS code; once a request is
   confirmed we can also open it for them (an SMS tells them it is ready). The request moves on, one step at a time: the contract is
   ready, signed, paid, planted. Each step is said to the client in their space, and by SMS when the admin
   leaves «ابعثلو SMS زادة» on (as for the confirmation). The clients, their messages and the news are
   on clients.html (admin-hub.js). Reads and writes through GC (gc-core.js). */
(() => {
  const G = window.GC, store = G.store;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const use = id => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
  const ic = (n, w = 40) => `<img src="../assets/icons/${n}.png" alt="" width="${w}" height="${w}">`;
  const tree = `<svg viewBox="0 0 360 345" aria-hidden="true"><use href="#olv"/></svg>`;
  const ltr = s => `<span dir="ltr" class="nw">${esc(s)}</span>`;
  const dirOf = v => /[\u0600-\u06FF]/.test(v) ? '' : ' dir="ltr"';   // a value with no Arabic letter (a phone, an email, tree places) reads left to right
  const chip = st => `<span class="st st-${st}"><i></i>${G.STATUS[st].t}</span>`;
  const short = iso => `${G.dateTxt(iso, { day: 'numeric', month: 'short' })} · ${G.timeTxt(iso)}`;
  const many = (n, one, two, few, lots) => n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${lots}`;

  const TABS = [['all', 'الكل'], ['new', 'جداد'], ['review', 'في المراجعة'], ['confirmed', 'مأكّدين'], ['rejected', 'مرفوضين']];
  const EDIT_WHY = ['الحريف طلب', 'تصحيح منّا', 'توفّر الشجر'];
  const REJECT_WHY = ['الحريف حب يبطّل', 'ما نجمناش نتّصلو بيه', 'الشجر ما يكفيش', 'معلومات غالطة', 'سبب آخر'];
  const OTHER = REJECT_WHY[REJECT_WHY.length - 1];

  let list = [], sel = null, tab = 'all', query = '', draft = null, known = new Set(), edits = new Map(), started = false;   // edits: each request's last change by its client; started: the server said we are staff
  const cur = () => list.find(r => r.id === sel) || null;
  /* a confirmed request with a step done (the contract ready, signed, paid, planted) no longer goes back to review, where it
     could be changed or closed over a contract: the steps are taken back first, one by one («رجّع الخطوة اللي فاتت») */
  const stepped = r => !!r && Object.values(r.steps || {}).some(Boolean);
  const load = () => { list = store.all(); };

  /* ───────── the top: four figures ───────── */
  const kpis = () => {
    const of = s => list.filter(r => r.status === s), conf = of('confirmed');
    const trees = conf.reduce((a, r) => a + r.order.qty, 0), value = conf.reduce((a, r) => a + G.totals(r.order).first, 0);
    const k = (key, v, l, s) => `<button type="button" class="kpi k-${key}${tab === key ? ' on' : ''}" data-tab="${key}" aria-pressed="${tab === key}"><b>${v}</b><span>${l}<small>${s}</small></span></button>`;
    $('#kpis').innerHTML =
      k('new', of('new').length, 'جداد', 'يستنّاو اللي يحلّهم') +
      k('review', of('review').length, 'في المراجعة', 'نتّصلو ونضبطو') +
      k('confirmed', conf.length, 'مأكّدين', G.olives(trees)) +
      `<div class="kpi k-value"><b>${G.dt(value)}</b><span>قيمة المأكّد<small>العام الأوّل</small></span></div>`;
    const n = of('new').length, badge = $('#navNew');
    badge.hidden = !n; badge.textContent = n;
    navBadges();
    document.title = `${n ? `(${n}) ` : ''}الطلبات · إدارة التاج الأخضر`;
  };

  // the open messages from clients, on the sidebar
  const navBadges = () => {
    const n = G.asks.all().filter(q => q.status === 'open').length, b = $('#navAsk');
    if (b) { b.hidden = !n; b.textContent = n; }
    $$('.tabAsk').forEach(x => { x.hidden = !n; x.textContent = n; });
  };

  /* ───────── the inbox ───────── */
  const matches = r => {
    if (tab !== 'all' && r.status !== tab) return false;
    if (!query) return true;
    const q = query.trim().toLowerCase(), d = q.replace(/\D/g, '');
    return r.client.name.toLowerCase().includes(q) || r.id.toLowerCase().includes(q) || (d.length >= 2 && (r.client.phone.includes(d) || r.id.includes(d)));
  };
  const tabs = () => {
    $('#tabs').innerHTML = TABS.map(([k, l]) => {
      const n = k === 'all' ? list.length : list.filter(r => r.status === k).length;
      return `<button type="button" role="tab" aria-selected="${tab === k}" data-tab="${k}">${l}<b>${n}</b></button>`;
    }).join('');
  };
  const rows = (fresh = []) => {
    const shown = list.filter(matches);
    $('#rows').innerHTML = shown.length ? shown.map(r => {
      const o = r.order;
      return `<li><button type="button" class="rq rq-${r.status}${r.id === sel ? ' on' : ''}${r.seen && !r.clientEdit ? '' : ' unseen'}${fresh.includes(r.id) ? ' fresh' : ''}" data-id="${r.id}" aria-current="${r.id === sel}">
        <span class="rq-a"><b>${esc(r.client.name)}</b><small>${G.olives(o.qty)} · ${G.TYPES[o.type].short} · ${G.years(o.term)}</small></span>
        <span class="rq-b"><b>${G.dt(G.totals(o).first)}</b><small>${G.rel(r.created)}</small></span>
        <span class="rq-c">${chip(r.status)}<span class="rq-id" dir="ltr">${r.id}</span>${!r.seen ? '<em>مازال ما تحلّش</em>' : r.clientEdit ? '<em>الحريف بدّل فيه</em>' : ''}</span>
      </button></li>`;
    }).join('') : `<li class="rq-none">${tree}<b>ما فمّا حتى طلب هنا</b><span>${query ? 'جرّب كلمة أخرى، ولا نحّي الفلتر.' : 'الطلبات يظهرو هنا وحدهم وقت ما يوصلو من الموقع.'}</span></li>`;
    $('#listCount').textContent = many(shown.length, 'طلب واحد', 'زوز طلبات', 'طلبات', 'طلب');
  };

  /* ───────── one request ───────── */
  const pathHTML = r => {
    const st = r.status, when = to => { const e = r.history.filter(x => x.kind === 'status' && x.to === to).pop(); return e ? short(e.at) : ''; };
    if (st === 'confirmed') {
      const acc = G.accounts.get(r.client.phone), nx = G.nextStep(r), done = r.steps || {};
      const P = [
        { t: 'التأكيد', d: when('confirmed'), s: 'ok' },
        { t: 'حساب الحريف', d: acc ? (acc.hash ? 'محلول' : 'يستنّى الكود') : 'مازال', s: acc && acc.hash ? 'ok' : 'wait' },
        ...G.STEPS.map(x => ({ t: x.done, d: done[x.k] ? short(done[x.k]) : nx && nx.k === x.k ? 'الخطوة الجاية' : '', s: done[x.k] ? 'ok' : nx && nx.k === x.k ? 'now' : 'todo' })),
      ];
      return `<ol class="path" style="--n:${P.length}" aria-label="مسار الطلب">${P.map((p, i) => `<li class="p-${p.s}"${p.s === 'now' ? ' aria-current="step"' : ''}><i>${p.s === 'ok' ? use('i-check') : i + 1}</i><b>${p.t}</b><small>${p.d}</small></li>`).join('')}</ol>`;
    }
    const steps = [
      { t: 'وصل الطلب', d: short(r.created), s: 'ok' },
      { t: 'المراجعة', d: st === 'new' ? 'مازال' : when('review') || 'بدات', s: st === 'new' ? 'todo' : st === 'review' ? 'now' : 'ok' },
      st === 'rejected' ? { t: 'مرفوض', d: when('rejected'), s: 'bad' } : { t: 'التأكيد', d: st === 'confirmed' ? when('confirmed') : st === 'review' ? 'الخطوة الجاية' : '', s: st === 'confirmed' ? 'ok' : 'todo' },
      // the client can open their account before the confirmation, too
      G.accounts.get(r.client.phone) ? { t: 'حساب الحريف', d: 'محلول', s: 'ok' } : { t: 'حساب الحريف', d: '', s: 'todo' },
      { t: 'العقد، الخلاص والغراسة', d: 'بعد التأكيد', s: 'soon' },
    ];
    return `<ol class="path" style="--n:5" aria-label="مسار الطلب">${steps.map((p, i) => `<li class="p-${p.s}"${p.s === 'now' ? ' aria-current="step"' : ''}><i>${p.s === 'ok' ? use('i-check') : p.s === 'bad' ? use('i-x') : i + 1}</i><b>${p.t}</b><small>${p.d}</small></li>`).join('')}</ol>`;
  };

  // what to do now, for each state
  const nextHTML = r => {
    const ph = ltr(G.phoneTxt(r.client.phone));
    if (r.status === 'review' || r.status === 'new') return `<div class="dt-next">${use('i-phone')}<p><small>الخطوة الجاية</small><b>كلّم الحريف على ${ph}، أكّد معاه التفاصيل، وبعد أكّد الطلب ولا ارفضو.</b></p></div>`;
    if (r.status === 'confirmed') {
      const nx = G.nextStep(r), t = G.totals(r.order), undo = Object.values(r.steps || {}).some(Boolean)
        ? `<button type="button" class="lnk" data-unstep>${use('i-undo')}رجّع الخطوة اللي فاتت</button>` : '';
      // the appointment a client chose is still theirs once we answered and closed its message; a payment said is one that still waits for us
      const q = !nx ? null : nx.k === 'signed' ? G.asks.lastFor(r.id, 'sign') : nx.k === 'paid' ? G.asks.openFor(r.id, 'paid') : null;
      const seeQ = q ? `<a class="b b-ghost" href="clients.html#inbox/${q.id}">${use('i-note')}شوف رسالتو</a>` : '';
      const go = (k, label) => `<button type="button" class="b b-ok" data-step="${k}">${use('i-check')}${label}</button>`;
      let small, text, acts;
      if (!nx) { small = 'الزيتونات مغروسة'; text = 'كل الخطوات تمّت. ابعث للحريف أخبار العناية والجني من «الأخبار».'; acts = `<a class="b b-ok" href="clients.html#news/${esc(r.client.phone)}">${use('i-note')}ابعثلو خبر</a>`; }
      else if (nx.k === 'contract') { small = 'الخطوة الجاية · العقد'; text = 'حضّر العقد متاع الحريف. كي يكون حاضر علّم عليه: الحريف يشوف «عقدك حاضر» ويختار موعد للإمضاء.'; acts = go('contract', 'العقد حاضر'); }
      else if (nx.k === 'signed') {
        small = 'الخطوة الجاية · الإمضاء';
        text = q ? `الحريف اختار موعد: <em>${esc(G.PLACES[q.data.office] || '')} · ${G.dateTxt(`${q.data.day}T12:00`, { weekday: 'long', day: 'numeric', month: 'long' })}</em>. ${q.status === 'open' ? 'أكّدو معاه، وبعد الإمضاء علّم عليه.' : 'جاوبناه عليه. بعد الإمضاء علّم عليه.'}` : 'العقد حاضر، والحريف مازال ما اختارش موعد من فضاءو. كي يمضي، علّم عليه.';
        acts = seeQ + go('signed', 'العقد تمضى');
      } else if (nx.k === 'paid') {
        small = 'الخطوة الجاية · الخلاص';
        text = q ? `الحريف قال خلّص <em>${esc(G.PAYS[q.data.method] || '')} · ${G.dt(q.data.amount || t.first)}</em>. ثبّت في الحساب ولا الصندوق، وبعد علّم عليه.` : `يستنّى خلاص العام الأوّل: <em>${G.dt(t.first)}</em>. الحريف ينجم يعلّمنا من فضاءو كي يخلّص.`;
        acts = seeQ + go('paid', 'الخلاص وصل');
      } else { small = 'الخطوة الجاية · الغراسة'; text = `كل شي واضح. الزيتونات تتغرس في موسم ${G.PLANT}؛ كي تتغرس، علّم عليها والحريف يوصلو الخبر.`; acts = go('planted', 'تغرسو'); }
      return `<div class="dt-next has-go">${ic(nx ? nx.i : 'sapling', 30)}<p><small>${small}</small><b>${text}</b>${undo}</p><div class="dt-go">${acts}</div></div>`;
    }
    const e = r.history.filter(x => x.kind === 'status' && x.to === 'rejected').pop() || {};
    return `<div class="dt-next bad">${use('i-info')}<p><small>الطلب مرفوض${e.reason ? ` · ${esc(e.reason)}` : ''}</small><b>تسكّر ${e.at ? G.rel(e.at) : ''}. تنجم ترجّعو للمراجعة وقت ما تحب.</b>${e.note ? `<q>${esc(e.note)}</q>` : ''}</p></div>`;
  };

  const orderView = r => {
    const o = r.order, T = G.TYPES[o.type], ts = G.trees(r), N = 14;
    const line = (icon, l, v, s = '') => `<div class="ln"><span class="ln-ic">${ic(icon, 30)}</span><span class="ln-l">${l}</span><b class="ln-v">${v}${s ? `<small>${s}</small>` : ''}</b></div>`;
    return line('trees', 'الزيتونات', G.olives(o.qty)) +
      line('sapling', 'النوع', T.t, `${G.num(T.d)} زيتونة في الهكتار`) +
      line('calendar', 'المدّة', `${G.years(o.term)} إنتاجية`, `أوّل جني متوقّع ${G.harvest(o.type)}`) +
      line('pin', 'الاختيار', G.FIELDS.pick.v(o)) +
      line(G.MODES[o.mode].i, 'الإنتاج', G.MODES[o.mode].t) +
      `<div class="trees"><p>الشجر<small>${o.pick === 'self' ? 'اختارهم بروحو من القطعة A – E' : ts.length ? 'أرقامهم تعطاو كي تأكّد الطلب · بلايصهم تتحدّد وقت الغراسة' : 'نختاروهملو إحنا · أرقامهم يتعطاو كي يتأكّد الطلب'}</small></p>
        ${ts.length ? `<div class="tr-list">${ts.slice(0, N).map(t => `<span>${t.place ? `<small dir="ltr">${t.place}</small>` : tree}<b dir="ltr">${t.no}</b></span>`).join('')}${ts.length > N ? `<span class="more">+${G.num(ts.length - N)}</span>` : ''}</div>` : ''}</div>`;
  };

  const was = (k, a, b) => G.FIELDS[k].v(a) !== G.FIELDS[k].v(b) ? `<em class="was">كان: ${esc(G.FIELDS[k].v(a))}</em>` : '';
  const seg = (name, opts, val, off = {}) => `<div class="seg" role="radiogroup">${opts.map(([v, l]) =>
    `<label class="${off[v] ? 'off' : ''}"><input type="radio" name="${name}" value="${v}"${String(val) === String(v) ? ' checked' : ''}${off[v] ? ' disabled' : ''}><span>${l}</span></label>`).join('')}</div>`;
  const orderEdit = r => {
    const o = draft.order, big = o.qty > G.SELF_MAX;
    const row = (k, inner, tip = '') => `<div class="ed-row${G.FIELDS[k].v(r.order) !== G.FIELDS[k].v(o) ? ' changed' : ''}"><span class="ed-l">${G.FIELDS[k].l}${was(k, r.order, o)}</span>${inner}${tip ? `<small class="ed-tip">${tip}</small>` : ''}</div>`;
    return row('qty', `<div class="stp"><button type="button" data-dq="-1"${o.qty <= 1 ? ' disabled' : ''} aria-label="نقّص زيتونة">${use('i-minus')}</button><input id="edQty" type="number" inputmode="numeric" min="1" max="${G.MAXQ}" value="${o.qty}" aria-label="عدد الزيتونات"><button type="button" data-dq="1"${o.qty >= G.MAXQ ? ' disabled' : ''} aria-label="زيد زيتونة">${use('i-plus')}</button></div>`) +
      row('type', seg('type', Object.entries(G.TYPES).map(([k, t]) => [k, t.t]), o.type)) +
      row('term', seg('term', G.TERMS.map(y => [y, G.years(y)]), o.term)) +
      row('pick', seg('pick', [['auto', 'نختاروهملو'], ['self', 'اختارهم بروحو']], o.pick, { self: big }),
        big ? `فوق ${G.SELF_MAX} زيتونة، نختاروهم إحنا.` : o.pick === 'self' && o.qty !== r.order.qty ? 'الشجر اللي اختارو يتكمّل بالأقرب ليه، ولا ينقص من الآخر.' : '') +
      row('mode', seg('mode', Object.entries(G.MODES).map(([k, m]) => [k, m.t]), o.mode));
  };

  const clientView = r => {
    const c = r.client, ph = G.phoneTxt(c.phone), a = G.accounts.get(c.phone), conf = r.status === 'confirmed';
    const seeB = `<a class="mini-b" href="clients.html#clients/${esc(c.phone)}">${use('i-out')}شوف الحريف</a>`;
    const acct = a
      ? a.blocked ? ['off', 'الحساب موقوف', 'الحريف ما ينجمش يدخل.', seeB]
        : a.hash ? ['', 'الحساب محلول', a.seen ? `آخر دخول ${G.rel(a.seen)}.` : 'الحريف يتبّع طلبو من فضاءو.', seeB]
        : ['wait', 'حلّينالو الحساب', 'مازال ما دخلش. كي يدخل برقمو، يوصلو كود في SMS ويختار كلمة سرّ.', seeB]
      : conf ? ['wait', 'حساب الحريف يستنّى', `يحلّو برقم ${ltr(ph)} وكود يوصلو في SMS. ولا حلّهولو إنت.`, `<button type="button" class="mini-b" data-openacc="${esc(c.phone)}">${use('i-plus')}حلّلو الحساب</button>`]
      : r.status === 'rejected' ? ['off', 'ما فمّاش حساب', 'الطلب مرفوض.', ''] : ['', 'ما حلّش حساب', `ينجم يحلّو برقم ${ltr(ph)} من «فضاءك» وقتلّي يحب، بكود يوصلو في SMS.`, ''];
    return `<dl class="kv">
        <div><dt>الاسم</dt><dd>${esc(c.name)}</dd></div>
        <div><dt>التليفون</dt><dd><a href="tel:+216${esc(c.phone)}">${ltr(ph)}</a><button type="button" class="mini" data-copy="+216${esc(c.phone)}" aria-label="انسخ الرقم" title="انسخ الرقم">${use('i-copy')}</button></dd></div>
        <div><dt>الإيمايل</dt><dd>${c.email ? `<a href="mailto:${esc(c.email)}" dir="ltr">${esc(c.email)}</a>` : '—'}</dd></div>
        <div><dt>الولاية</dt><dd>${esc(c.gov) || '—'}</dd></div>
      </dl>
      <div class="acct ${acct[0]}">${ic('user', 32)}<p><b>${acct[1]}</b><span>${acct[2]}</span></p>${acct[3]}</div>`;
  };
  const clientEdit = r => {
    const c = draft.client, bad = draft.bad || {};
    const f = (k, inner) => `<label class="ed-f${G.FIELDS[k].v(r.client) !== G.FIELDS[k].v(c) ? ' changed' : ''}${bad[k] ? ' bad' : ''}"><span>${G.FIELDS[k].l}${was(k, r.client, c)}</span>${inner}<em class="ed-e">${bad[k] || ''}</em></label>`;
    return `<div class="ed-fs">
      ${f('name', `<input name="name" value="${esc(c.name)}" maxlength="60" autocomplete="off">`)}
      ${f('phone', `<span class="tel"><span>+216</span><input name="phone" value="${esc(c.phone)}" inputmode="numeric" maxlength="8" autocomplete="off" aria-label="رقم التليفون"></span>`)}
      ${f('email', `<input name="email" type="email" dir="ltr" value="${esc(c.email)}" maxlength="80" autocomplete="off">`)}
      ${f('gov', `<select name="gov"><option value="">—</option>${[...G.GOVS, 'برّا تونس'].map(g => `<option${g === c.gov ? ' selected' : ''}>${g}</option>`).join('')}</select>`)}
    </div>`;
  };

  const costView = r => {
    // an edit is priced as its save will price it (store.priced: the day's prices while it was never confirmed)
    const o = draft ? draft.order : r.order, now = G.totals(r.order), t = G.totals(draft ? store.priced(r, o) : o), moved = draft && t.first !== now.first;
    const v = (a, b) => `<span class="cs-v"><b>${G.dt(b)}</b>${a !== b ? `<s>كان ${G.dt(a)}</s>` : ''}</span>`;
    return `<h3 class="cd-h">${ic('calculator', 26)}الكلفة${moved ? '<span class="tag">بعد التبديل</span>' : ''}</h3>
      <p class="cs"><span>كلفة المشاركة<small>مرّة برك · ${G.num(o.qty)} × ${G.dt(t.p)}</small></span>${v(now.price, t.price)}</p>
      <p class="cs"><span>الرعاية<small>كل عام · ${G.num(o.qty)} × ${G.dt(t.c)}</small></span>${v(now.care, t.care)}</p>
      <p class="cs tot"><span>العام الأوّل<small>يتخلّص بعد العقد</small></span>${v(now.first, t.first)}</p>
      <div class="cs-x">
        <p>${ic('oil', 28)}<span><small>زيت في العام وقت النضج</small><b>${G.kg(t.oil[0])} – ${G.kg(t.oil[1])} كغ</b></span></p>
        <p>${ic('sapling', 28)}<span><small>أوّل جني متوقّع</small><b>${G.harvest(o.type)}</b></span></p>
      </div>`;
  };

  const logView = r => {
    const why = e => `${e.reason ? ` <span class="lg-r">${esc(e.reason)}</span>` : ''}${e.sms ? ` <span class="lg-r lg-sms">${use('i-phone')}وصلو SMS</span>` : ''}`;
    const item = e => {
      let head, icon = 'i-note', extra = '';
      if (e.kind === 'created') { icon = 'i-inbox'; head = `<b>${esc(r.client.name)}</b> ${esc(e.text)}`; }
      else if (e.kind === 'status') { icon = e.to === 'confirmed' ? 'i-check' : e.to === 'rejected' ? 'i-x' : 'i-undo'; head = `<b>الإدارة</b> · ${esc(e.text)}${why(e)}`; }
      else if (e.kind === 'account') { icon = 'i-key'; head = `<b>${e.by === 'client' ? esc(r.client.name) : 'الإدارة'}</b> · ${esc(e.text)}`; }
      else if (e.kind === 'step') { icon = e.undo ? 'i-undo' : 'i-check'; head = `<b>الإدارة</b> · ${esc(e.text)}${why(e)}`; }
      else if (e.kind === 'edit') {
        // the client changes their own request from the site until we confirm it (GC.store.send); after that, only we do
        icon = 'i-edit'; head = e.by === 'client' ? `<b>${esc(r.client.name)}</b> بدّل طلبو من الموقع` : `<b>الإدارة</b> بدّلت الطلب${why(e)}`;
        extra = `<ul class="lg-ch">${(e.changes || []).map(c => `<li>${G.FIELDS[c.k] ? G.FIELDS[c.k].l : esc(c.k)}: <s${dirOf(c.from)}>${esc(c.from)}</s> ← <b${dirOf(c.to)}>${esc(c.to)}</b></li>`).join('')}</ul>`;
      } else head = '<b>الإدارة</b> · ملاحظة';
      const note = e.kind === 'note' ? e.text : e.note;
      return `<li class="lg lg-${e.kind}${e.to ? ` to-${e.to}` : ''}${e.kind === 'step' && !e.undo ? ' to-confirmed' : ''}"><i>${use(icon)}</i><div><p>${head}</p>${extra}${note ? `<blockquote>${esc(note)}</blockquote>` : ''}<time datetime="${e.at}" title="${esc(G.dateTxt(e.at))} · ${G.timeTxt(e.at)}">${G.rel(e.at)}</time></div></li>`;
    };
    return `<ol class="log">${r.history.map(item).join('')}</ol>
      <form class="note-f" id="noteF"><textarea name="note" rows="1" maxlength="500" placeholder="زيد ملاحظة داخلية… الحريف ما يشوفهاش" aria-label="ملاحظة داخلية"></textarea><button type="submit" aria-label="زيد الملاحظة" disabled>${use('i-arrow')}</button></form>`;
  };

  const editBar = n => `<div class="edbar" role="region" aria-label="تسجيل التبديلات">
      <div class="edbar-why"><span>علاش؟</span>${EDIT_WHY.map(x => `<label><input type="radio" name="why" value="${x}"${draft.reason === x ? ' checked' : ''}><span>${x}</span></label>`).join('')}
        <input name="whyNote" value="${esc(draft.note)}" placeholder="زيد كلمة (إذا تحب)" maxlength="200" aria-label="كلمة على التبديل"></div>
      <div class="edbar-go"><b>${n ? many(n, 'تبديل واحد', 'زوز تبديلات', 'تبديلات', 'تبديل') : 'مازلت ما بدّلت شي'}</b>
        <button type="button" class="b b-ghost" data-cancel>بطّل</button>
        <button type="button" class="b b-leaf" data-save${n ? '' : ' disabled'}>${use('i-check')}سجّل</button></div>
    </div>`;

  const emptyHTML = () => {
    const fresh = list.filter(r => r.status === 'new'), oldest = fresh[fresh.length - 1];
    const flow = ['new', 'review', 'confirmed'].map(s => `<span class="st-${s}"><i></i>${G.STATUS[s].t}</span>`).join(use('i-arrow'));
    return `<div class="dt-empty">${tree}
      <h2>${fresh.length ? `عندك ${many(fresh.length, 'طلب جديد يستنّى', 'زوز طلبات جداد يستنّاو', 'طلبات جداد يستنّاو', 'طلب جديد يستنّاو')}` : 'كل شي محلول'}</h2>
      <p>${fresh.length ? 'حلّ طلب من الليستة. كي تحلّو يولّي «في المراجعة»: كلّم الحريف، بدّل اللي يلزم، وبعد أكّد ولا ارفض.' : 'ما فمّا حتى طلب جديد. الطلبات اللي توصل من الموقع يظهرو هنا وحدهم.'}</p>
      ${oldest ? `<button type="button" class="b b-ok" data-open="${oldest.id}">حلّ أقدم طلب جديد ${use('i-arrow')}</button>` : ''}
      <div class="dt-flow">${flow}</div></div>`;
  };

  const detail = () => {
    const box = $('#det'), r = cur();
    document.body.classList.toggle('has-sel', !!r);
    if (!r) { box.innerHTML = emptyHTML(); return; }
    const st = r.status, live = st === 'new' || st === 'review', ed = !!draft, n = ed ? changes(r).length : 0;
    box.innerHTML = `<article class="dt${ed ? ' editing' : ''}">
      <header class="dt-head">
        <button type="button" class="dt-back" data-back aria-label="ارجع للطلبات">${use('i-arrow')}</button>
        <div class="dt-who">
          <p class="dt-id">${chip(st)}${ltr(r.id)}<span>وصل ${G.rel(r.created)}</span></p>
          <h2>${esc(r.client.name)}</h2>
          <p class="dt-sub"><a href="tel:+216${esc(r.client.phone)}">${use('i-phone')}${ltr(G.phoneTxt(r.client.phone))}</a>${r.client.gov ? `<span>${esc(r.client.gov)}</span>` : ''}${r.client.email ? `<span dir="ltr">${esc(r.client.email)}</span>` : ''}</p>
        </div>
        ${ed ? '' : `<div class="dt-act">${live
          ? `<button type="button" class="b b-ghost" data-edit>${use('i-edit')}بدّل</button>
             <button type="button" class="b b-ghost b-bad" data-reject>${use('i-x')}ارفض</button>
             <button type="button" class="b b-ok" data-confirm>${use('i-check')}أكّد الطلب</button>`
          : stepped(r) ? '' : `<button type="button" class="b b-ghost" data-reopen>${use('i-undo')}رجّعو للمراجعة</button>`}</div>`}
      </header>
      ${pathHTML(r)}
      ${ed ? '' : nextHTML(r)}
      <div class="dt-cols">
        <div class="dt-col">
          <section class="cd"><h3 class="cd-h">${ic('contract', 26)}الطلب${ed ? '<span class="tag">تبديل</span>' : ''}</h3>${ed ? orderEdit(r) : orderView(r)}</section>
          <section class="cd"><h3 class="cd-h">${ic('user', 26)}الحريف${ed ? '<span class="tag">تبديل</span>' : ''}</h3>${ed ? clientEdit(r) : clientView(r)}</section>
        </div>
        <div class="dt-col">
          <section class="cd cd-dark">${costView(r)}</section>
          <section class="cd"><h3 class="cd-h">${ic('report', 26)}السجلّ</h3>${logView(r)}</section>
        </div>
      </div>
      ${ed ? editBar(n) : ''}
    </article>`;
  };

  // redraw the request, keeping the caret where it was
  const redraw = () => {
    const a = document.activeElement, key = a && $('#det').contains(a) ? (a.id || a.name) : null;
    let s = null, e = null;
    try { s = a.selectionStart; e = a.selectionEnd; } catch (x) {}
    detail();
    if (!key) return;
    const b = document.getElementById(key) || $(`#det [name="${key}"]${a.type === 'radio' ? `[value="${a.value}"]` : ''}`);
    if (!b) return;
    b.focus({ preventScroll: true });
    try { if (s !== null) b.setSelectionRange(s, e); } catch (x) {}
  };
  const render = (fresh = []) => { kpis(); tabs(); rows(fresh); detail(); };

  /* ───────── edits ───────── */
  const changes = r => {
    const out = [];
    ['qty', 'type', 'term', 'pick', 'mode'].forEach(k => { const a = G.FIELDS[k].v(r.order), b = G.FIELDS[k].v(draft.order); if (a !== b) out.push({ k, from: a, to: b }); });
    ['name', 'phone', 'email', 'gov'].forEach(k => { const a = G.FIELDS[k].v(r.client), b = G.FIELDS[k].v({ ...draft.client, name: draft.client.name.trim(), email: draft.client.email.trim() }); if (a !== b) out.push({ k, from: a, to: b }); });
    return out;
  };
  const startEdit = () => {
    const r = cur();
    if (!r || !store.isOpen(r)) return;
    draft = { order: { ...r.order, picked: r.order.picked.slice() }, client: { ...r.client }, reason: EDIT_WHY[0], note: '', sig: sig(r) };
    detail();
    requestAnimationFrame(() => $('#edQty')?.focus({ preventScroll: true }));
  };
  const setQty = q => {
    const o = draft.order;
    o.qty = Math.min(G.MAXQ, Math.max(1, q | 0 || 1));
    if (o.qty > G.SELF_MAX && o.pick === 'self') o.pick = 'auto';
  };
  const save = async () => {
    if (!draft) return;                                               // sent already: the answer is on its way
    // the request as the store has it this instant. Confirmed, closed or changed while the edit was open (another tab): nothing is saved over it
    const r = sel ? store.get(sel) : null, gone = !r || !store.isOpen(r);
    if (gone || sig(r) !== draft.sig) { draft = null; load(); render(); return toast(gone ? 'الطلب ما عادش يستنّى فينا. التبديل ما تسجّلش' : MOVED); }
    const ch = changes(r), c = draft.client, bad = {};
    if (c.name.trim().length < 2) bad.name = 'اكتب الاسم واللقب.';
    if (!/^[2-9]\d{7}$/.test(c.phone)) bad.phone = 'رقم تونسي من 8 أرقام.';
    if (c.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c.email.trim())) bad.email = 'تثبّت من الإيمايل.';
    draft.bad = bad;
    if (Object.keys(bad).length) { detail(); $('#det .ed-f.bad input')?.focus(); return; }
    if (!ch.length) { draft = null; detail(); return; }
    const { order: o, reason, note } = draft, keep = draft, id = sel;
    draft = null;                                                     // before the store redraws the page
    $('#det [data-save]')?.setAttribute('disabled', '');             // the edit stays on screen until the server answers
    erred = false;
    const done = await safe(() => store.update(id, rec => {
      // the prices: the day's while it was never confirmed, else its own (store.priced)
      rec.order = store.priced(r, { qty: o.qty, type: o.type, term: o.term, mode: o.mode, pick: o.pick, picked: o.pick === 'self' ? G.fitPicked(o.picked, o.qty, store.held(sel)) : [] });
      rec.client = { name: c.name.trim(), phone: c.phone, email: c.email.trim(), gov: c.gov };
      return { kind: 'edit', reason, note: note.trim(), changes: ch };
    }));
    if (done) return toast(`تسجّل ${many(ch.length, 'تبديل واحد', 'زوز تبديلات', 'تبديلات', 'تبديل')} في السجلّ`);
    // not written. Cut off on the way: the edit comes back as it was, to send again. Refused: the request changed meanwhile
    const now = sel === id && !draft ? cur() : null;
    if (erred && now && store.isOpen(now) && sig(now) === keep.sig) draft = keep;
    else if (!erred) toast(MOVED, null, true);
    load();
    render();
  };

  /* ───────── opening a request ───────── */
  const select = id => {
    if (draft && id !== sel && changes(cur()).length && !confirm('عندك تبديلات ما تسجّلتش. نخرجو من غير ما نسجّلوها؟')) return;
    draft = null;
    sel = id;
    const r = cur();
    history.replaceState(null, '', id ? `#${id}` : location.pathname);
    render();
    $('#det').scrollTop = 0;
    /* opening it: a new one starts its review, and one not seen yet, or changed by its client since we last looked, is now
       seen (the change stays in the history). The store's event redraws once the server has it */
    if (r && (r.status === 'new' || r.clientEdit || r.seen === false)) safe(() => store.open(id));
  };

  /* ───────── confirm, refuse, a step, an account: one dialog ───────── */
  const dlg = $('#dlg');
  const sumHTML = r => { const o = r.order; return `<div class="dg-sum"><span>${G.olives(o.qty)}</span><span>${G.TYPES[o.type].t}</span><span>${G.years(o.term)}</span><span>${G.MODES[o.mode].t}</span><b>${G.dt(G.totals(o).first)}<small>العام الأوّل</small></b></div>`; };
  /* the SMS as it lands on the client's phone, under the gateway's sender name; with a box, «ابعثلو SMS زادة», on by default.
     The admin can still word it: what it costs (characters, parts) is counted as they type, with a word past two parts */
  const smsCost = t => { const c = G.sms.count(G.sms.sign(t)); return { c, txt: `${c.chars}/${c.max} · ${c.parts} SMS` }; };
  const smsSee = text => { const { c, txt } = smsCost(text); return `<div class="sms-see${c.parts > 2 ? ' over' : ''}"><p class="sms-from">${use('i-phone')}<b dir="ltr">${esc(G.sms.FROM)}</b><small data-sms-n dir="ltr">${txt}</small></p>
        <textarea class="sms-b sms-ed" name="smstext" rows="3" maxlength="500" aria-label="نصّ الـ SMS (تنجم تبدّلو)">${esc(text)}</textarea>
        <p class="sms-warn" data-sms-w${c.parts > 2 ? '' : ' hidden'}>${use('i-info')}<span>أكثر من زوز SMS، وكل جزء بفلوسو. قصّرو شويّة.</span></p></div>`; };
  const smsLive = t => { const box = t.closest('.sms-see'), { c, txt } = smsCost(t.value); box.querySelector('[data-sms-n]').textContent = txt; box.querySelector('[data-sms-w]').hidden = c.parts <= 2; box.classList.toggle('over', c.parts > 2); };
  const smsOut = (f, dflt) => { const t = f.elements.namedItem('smstext'); return (t && t.value.trim()) || dflt; };
  const smsCk = (phone, text) => `<div class="sms-ck">
        <label class="ck"><input type="checkbox" name="sms" checked><span class="ck-b">${use('i-check')}</span><span>ابعثلو SMS زادة</span><small>${ltr(G.phoneTxt(phone))}</small></label>
        ${smsSee(text)}
      </div>`;
  /* a box is about the request as it was when the box opened. If the request changes under it (the client changes it,
     another tab moves it on), the box closes and nothing is done: we never confirm what we did not see */
  const sig = r => JSON.stringify([r.status, r.order, r.client, r.steps || {}]);
  const STALE = 'الطلب تبدّل وإنت تثبّت. شوفو من جديد قبل ما تكمّل', MOVED = 'الطلب تبدّل وإنت تبدّل فيه. التبديل ما تسجّلش: شوف التفاصيل الجديدة وعاودو';
  const NET = 'ما وصلش: الاتصال بالسيرفر تقطع. ثبّت من الإنترنت وعاود', REFUSED = 'السيرفر ما قبلش العملية هذي. حدّث الصفحة وعاود';
  // what became of an SMS the admin asked for, as the server says it: sent · failed · skipped (SMS off for now, or not needed)
  const smsOf = res => (res && (res.status || res.sms)) || (res && res.ok ? 'sent' : 'failed');
  const smsNo = st => st === 'skipped' ? 'الـ SMS ما تبعثش' : 'الـ SMS ما خرجش: كلّمو بالتليفون';
  const ask = (kind, arg) => {
    const r = cur();
    if (kind === 'confirm') dlg.innerHTML = `<form class="dg" data-kind="confirm">
        <span class="dg-ic ok">${use('i-check')}</span>
        <h2 id="dlgT">نأكّدو الطلب ${ltr(r.id)}؟</h2>
        <p>${esc(r.client.name)} · ${ltr(G.phoneTxt(r.client.phone))}</p>
        ${sumHTML(r)}
        <p class="dg-next">${use('i-info')}<span>${G.accounts.get(r.client.phone) ? 'عندو حساب: كي تأكّد، يلقى طلبو مأكّد في فضاءو، والخطوة الجاية (العقد) تبانلو.' : 'كي تأكّد، الحريف ينجم يحلّ حسابو برقم تليفونو، ويلقى طلبو مأكّد بالتفاصيل هاذي.'}</span></p>
        <label class="ck"><input type="checkbox" name="called"><span class="ck-b">${use('i-check')}</span><span>كلّمنا الحريف، وأكّد معانا التفاصيل</span></label>
        <textarea name="note" rows="2" maxlength="300" placeholder="ملاحظة (إذا تحب)"></textarea>
        ${smsCk(r.client.phone, G.sms.text('confirmed', r))}
        <div class="dg-act"><button type="button" class="b b-ghost" data-x autofocus>بطّل</button><button type="submit" class="b b-ok" disabled>${use('i-check')}أكّد الطلب</button></div>
      </form>`;
    else if (kind === 'openacc') dlg.innerHTML = `<form class="dg" data-kind="openacc">
        <span class="dg-ic ok dg-img">${ic('user', 30)}</span>
        <h2 id="dlgT">نحلّو حساب لـ ${esc(r.client.name)}؟</h2>
        <p>${ltr(G.phoneTxt(r.client.phone))} · ${ltr(r.id)}</p>
        <div class="dg-see"><small>${use('i-phone')}يوصلو SMS هكّا</small>${smsSee(G.sms.text('account', r))}</div>
        <p class="dg-next">${use('i-info')}<span>كي يدخل لـ «فضاءك» برقمو، يوصلو كود في SMS ويختار كلمة سرّ. ما تعطيه حتى شي في التليفون.</span></p>
        <div class="dg-act"><button type="button" class="b b-ghost" data-x autofocus>بطّل</button><button type="submit" class="b b-ok">${use('i-send')}حلّ الحساب وابعث SMS</button></div>
      </form>`;
    else if (kind === 'reject') dlg.innerHTML = `<form class="dg" data-kind="reject">
        <span class="dg-ic bad">${use('i-x')}</span>
        <h2 id="dlgT">نرفضو الطلب ${ltr(r.id)}؟</h2>
        <p>${esc(r.client.name)} · ${ltr(G.phoneTxt(r.client.phone))}</p>
        <fieldset class="dg-why"><legend>علاش؟</legend>${REJECT_WHY.map(x => `<label><input type="radio" name="why" value="${x}"><span>${x}</span></label>`).join('')}</fieldset>
        <textarea name="note" rows="2" maxlength="300" placeholder="زيد التفاصيل (لازم إذا اخترت «${OTHER}»)"></textarea>
        <p class="dg-next">${use('i-info')}<span>الطلب يتسكّر، والتفاصيل تقعد في السجلّ. تنجم ترجّعو للمراجعة وقت ما تحب.</span></p>
        <div class="dg-act"><button type="button" class="b b-ghost" data-x autofocus>بطّل</button><button type="submit" class="b b-danger" disabled>${use('i-x')}ارفض الطلب</button></div>
      </form>`;
    else if (kind === 'step') {
      const k = arg, S = G.STEPS.find(x => x.k === k), t = G.totals(r.order), today = new Date().toISOString().slice(0, 10);
      const [title, body] = G.stepNews(r, k);
      const Q = { contract: 'العقد حاضر؟', signed: 'العقد تمضى؟', paid: 'الخلاص وصل؟', planted: 'الزيتونات تغرسو؟' }[k];
      const extra = k === 'paid'
        ? `<div class="dg-row"><div class="seg" role="radiogroup" aria-label="كيفاش خلّص">${Object.entries(G.PAYS).map(([v, l], i) => `<label><input type="radio" name="method" value="${v}"${i === 0 ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>
             <label class="dg-amt"><span>المبلغ</span><input name="amount" type="number" inputmode="numeric" min="1" value="${t.first}"><b>د.ت</b></label></div>
           <label class="ck"><input type="checkbox" name="called"><span class="ck-b">${use('i-check')}</span><span>تثبّتت، والفلوس وصلت فعلًا</span></label>`
        : k === 'planted' ? `<label class="dg-date"><span>نهار الغراسة</span><input name="day" type="date" value="${today}" max="${today}"></label>` : '';
      dlg.innerHTML = `<form class="dg" data-kind="step" data-step="${k}">
        <span class="dg-ic ok dg-img">${ic(S.i, 30)}</span>
        <h2 id="dlgT">${Q}</h2>
        <p>${esc(r.client.name)} · ${ltr(r.id)} · ${G.olives(r.order.qty)}</p>
        ${extra}
        <div class="dg-see"><small>${use('i-out')}الحريف يلقى في فضاءو</small>
          <div class="see"><span>${ic(k === 'planted' ? 'sapling' : 'contract', 26)}</span><div><b>${esc(title)}</b><p>${esc(body)}</p></div></div></div>
        <textarea name="note" rows="2" maxlength="300" placeholder="كلمة زايدة للحريف (تبان معاه، إذا تحب)"></textarea>
        ${smsCk(r.client.phone, G.sms.text(k, r))}
        <div class="dg-act"><button type="button" class="b b-ghost" data-x autofocus>بطّل</button><button type="submit" class="b b-ok"${k === 'paid' ? ' disabled' : ''}>${use('i-check')}${S.done}</button></div>
      </form>`;
    }
    dlg.dataset.sig = !r ? '' : sig(r);
    dlg.showModal();
  };
  const dlgReady = f => {
    const k = f.dataset.kind, go = $('[type=submit]', f);
    if (k === 'confirm') go.disabled = !f.called.checked;
    if (k === 'step' && f.dataset.step === 'paid') go.disabled = !f.called.checked || !(+f.amount.value > 0);
    if (k === 'reject') { const why = (f.querySelector('[name=why]:checked') || {}).value; go.disabled = !why || (why === OTHER && !f.note.value.trim()); }
  };
  dlg.addEventListener('change', e => dlgReady(e.target.form));
  dlg.addEventListener('input', e => e.target.form && dlgReady(e.target.form));
  dlg.addEventListener('input', e => { if (e.target.name === 'smstext') smsLive(e.target); });
  dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-x]')) dlg.close(); });
  /* the box waits for the server's answer before it closes: the toast says what was written, and whether the SMS went
     out. A change that came in meanwhile (another admin, the client) refuses it, and the box says so */
  dlg.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, k = f.dataset.kind, note = f.note ? f.note.value.trim() : '', sms = !!(f.sms && f.sms.checked), go = $('[type=submit]', f);
    if (go.disabled || f.dataset.busy) return;
    // the request as the store has it this instant, not as the page last drew it (another tab's change may still be on its way)
    const live = sel ? store.get(sel) : null;
    if (dlg.dataset.sig && (!live || sig(live) !== dlg.dataset.sig)) { dlg.close(); load(); render(); return toast(STALE, null, true); }
    dlg.dataset.sig = '';                                             // from here the box itself changes the request
    f.dataset.busy = '1';
    go.disabled = true;
    erred = false;
    const id = sel, r = cur(), no = () => erred || toast(STALE, null, true);
    if (k === 'confirm') {
      const res = await safe(() => store.move(id, 'confirmed', { text: 'الطلب تأكّد بعد ما كلّمنا الحريف', note, ...(sms ? { sms: true } : {}) }));
      if (!res) no();
      else if (!sms) toast(G.accounts.get(r.client.phone) ? 'الطلب تأكّد. الخطوة الجاية: العقد' : 'الطلب تأكّد. الخطوة الجاية: الحريف يحلّ حسابو');
      else {
        const st = smsOf(await G.sms.send(r.client.phone, 'confirmed', smsOut(f, G.sms.text('confirmed', r)), id).catch(() => null));
        toast(st === 'sent' ? 'الطلب تأكّد، والحريف وصلو SMS' : `الطلب تأكّد. ${smsNo(st)}`, null, st !== 'sent');
      }
    } else if (k === 'openacc') {
      const res = await safe(() => G.accounts.openFor(r.client.phone, smsOut(f, '')));
      const st = res && res.ok ? smsOf(res) : '';
      if (st) toast(st === 'sent' ? 'الحساب تحلّ، والحريف وصلو SMS باش يدخل' : `الحساب تحلّ. ${smsNo(st)}`, null, st !== 'sent');
      else if (res && res.why === 'exists') toast('الحريف عندو حساب من قبل', null, true);
      else if (res && res.why === 'none') toast('ما نجمناش نحلّو الحساب: الطلب موش مأكّد', null, true);
      else if (!erred) toast(NET, null, true);
    } else if (k === 'reject') {
      const why = f.querySelector('[name=why]:checked').value;
      if (await safe(() => store.move(id, 'rejected', { reason: why, text: 'الطلب تسكّر', note }))) toast('الطلب ترفض، والسبب تسجّل في السجلّ');
      else no();
    } else if (k === 'step') {
      const s = f.dataset.step, S = G.STEPS.find(x => x.k === s);
      const at = s === 'planted' && f.day.value ? new Date(`${f.day.value}T12:00`).toISOString() : undefined;
      const pay = s === 'paid' ? { method: f.querySelector('[name=method]:checked').value, amount: +f.amount.value } : null;
      // only the next step can be marked: one marked meanwhile (another tab) is not marked, or told, twice
      const res = await safe(() => store.step(id, s, { note, at, pay, sms: sms && smsOut(f, true) }));
      const st = res && sms ? smsOf({ status: res.sms || 'sent' }) : '';
      if (!res) no();
      else toast(`${S.done}. الحريف وصلو الخبر في فضاءو${!st ? '' : st === 'sent' ? '، والـ SMS' : `. ${smsNo(st)}`}`, null, !!st && st !== 'sent');
    }
    delete f.dataset.busy;
    if (dlg.open) dlg.close();
  });

  /* ───────── the toast ───────── */
  // bad: something was not done (its icon says so). A long line stays long enough to be read
  const toast = (msg, act, bad) => {
    const t = $('#toast');
    t.innerHTML = `${use(act ? 'i-inbox' : bad ? 'i-info' : 'i-check')}<span>${msg}</span>${act ? `<button type="button" data-open="${act}">حلّو</button>` : ''}`;
    t.classList.add('on');
    clearTimeout(t._t);
    t._t = setTimeout(() => t.classList.remove('on'), act ? 7000 : Math.max(2800, String(msg).replace(/<[^>]+>/g, '').length * 80));
  };
  /* the server could not be reached, or refused what the page did not see coming (gc-live.js says so): said here, and the
     lists on screen are the server's again. erred: the action under way has already said why it was not done */
  let erred = false;
  document.addEventListener('gc:error', e => {
    const d = e.detail || {};
    if (d.what === 'write') erred = true;
    toast(d.code === 'offline' ? NET : REFUSED, null, true);
  });
  const safe = async fn => { try { return await fn(); } catch (x) { erred = true; toast(NET, null, true); return null; } };

  /* ───────── events ───────── */
  document.addEventListener('click', async e => {
    const b = e.target.closest('button, [data-id]');
    if (!b || dlg.contains(b)) return;
    if (b.dataset.tab) { tab = tab === b.dataset.tab && b.classList.contains('kpi') ? 'all' : b.dataset.tab; kpis(); tabs(); rows(); return; }
    if (b.dataset.id) return select(b.dataset.id);
    if (b.dataset.open) { $('#toast').classList.remove('on'); tab = 'all'; return select(b.dataset.open); }
    if (b.hasAttribute('data-back')) return select(null);
    if (b.hasAttribute('data-edit')) return startEdit();
    if (b.hasAttribute('data-cancel')) { draft = null; return detail(); }
    if (b.hasAttribute('data-save')) return save();
    if (b.hasAttribute('data-confirm')) return ask('confirm');
    if (b.hasAttribute('data-reject')) return ask('reject');
    if (b.hasAttribute('data-reopen')) {
      if (stepped(cur())) return toast('الأوّل رجّع الخطوات اللي تعدّات، ومن بعد رجّعو للمراجعة');
      if (b.disabled) return;
      b.disabled = true;
      erred = false;
      const res = await safe(() => store.move(sel, 'review', { text: 'رجع للمراجعة' }));
      b.disabled = false;
      if (!res) return erred || toast(STALE, null, true);
      return toast(!res.lost ? 'الطلب رجع للمراجعة' : `الطلب رجع للمراجعة. ${many(res.lost, 'زيتونة وحدة', 'زوز زيتونات', 'زيتونات', 'زيتونة')} من اللي اختارهم محجوزة لغيرو توّا، ${res.rec.order.pick === 'self' ? 'وكمّلنالو بالأقرب' : 'والشجر المتوفّر ما عادش يكفي: الاختيار رجع لينا'}. ثبّت معاه`);
    }
    if (b.dataset.step) return ask('step', b.dataset.step);
    if (b.hasAttribute('data-unstep')) {
      if (b.disabled) return;
      b.disabled = true;
      erred = false;
      const l = await safe(() => store.unstep(sel));
      b.disabled = false;
      return l ? toast(`رجّعنا «${l.done}»، والخبر تنحّى من عند الحريف`) : erred || toast(STALE, null, true);
    }
    if (b.dataset.openacc) return ask('openacc');
    if (b.dataset.dq) { setQty(draft.order.qty + +b.dataset.dq); return redraw(); }
    if (b.dataset.copy) { navigator.clipboard?.writeText(b.dataset.copy).then(() => toast('الرقم تنسخ'), () => {}); }
  });

  const det = $('#det');
  det.addEventListener('change', e => {
    const t = e.target;
    if (!draft) return;
    if (t.type === 'radio' && t.name === 'why') { draft.reason = t.value; return; }
    if (t.type === 'radio') {
      const o = draft.order;
      o[t.name] = t.name === 'term' ? +t.value : t.value;
      if (t.name === 'pick' && t.value === 'self') o.picked = G.fitPicked(o.picked, o.qty, store.held(sel));
      return redraw();
    }
    if (t.name === 'gov') { draft.client.gov = t.value; return redraw(); }
    if (t.id === 'edQty') { setQty(+t.value); return redraw(); }
  });
  det.addEventListener('input', e => {
    const t = e.target;
    if (t.name === 'note' && t.form && t.form.id === 'noteF') { $('button', t.form).disabled = !t.value.trim(); return; }
    if (!draft) return;
    if (t.name === 'whyNote') { draft.note = t.value; return; }
    if (t.id === 'edQty') { const v = parseInt(t.value, 10); if (v >= 1) { setQty(v); redraw(); } return; }
    if (t.name === 'phone') { t.value = t.value.replace(/\D/g, '').replace(/^216(?=\d{8})/, '').slice(0, 8); draft.client.phone = t.value; }
    else if (t.name === 'name' || t.name === 'email') draft.client[t.name] = t.value;
    else return;
    if (draft.bad) delete draft.bad[t.name];
    redraw();
  });
  det.addEventListener('submit', async e => {
    if (e.target.id !== 'noteF') return;
    e.preventDefault();
    const text = e.target.note.value.trim(), go = $('button', e.target);
    if (!text || go.dataset.busy) return;
    go.dataset.busy = '1';
    go.disabled = true;
    erred = false;
    const rec = await safe(() => store.update(sel, () => ({ kind: 'note', text })));
    delete go.dataset.busy;
    if (rec) return toast('الملاحظة تسجّلت');                        // the page is drawn again from the server's answer: the box is empty
    go.disabled = false;                                              // not written: the words stay, to send again
    if (!erred) toast(STALE, null, true);
  });
  det.addEventListener('keydown', e => {
    if (e.target.name === 'note' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.target.form.requestSubmit(); }
    if (draft && e.key === 'Enter' && e.target.matches('.ed-f input, #edQty, [name=whyNote]')) { e.preventDefault(); save(); }
  });
  $('#q').addEventListener('input', e => { query = e.target.value; rows(); });
  addEventListener('keydown', e => {
    if (e.key === '/' && !e.target.closest('input, textarea, select')) { e.preventDefault(); $('#q').focus(); }
    if (e.key === 'Escape' && !dlg.open && document.body.classList.contains('has-sel') && matchMedia('(max-width:860px)').matches) select(null);
  });
  addEventListener('beforeunload', e => { if (draft && cur() && changes(cur()).length) e.preventDefault(); });

  // the store changed: here, or in another tab (a request just came in from the site)
  document.addEventListener('gc:requests', () => {
    if (!started) return;
    load();
    if (dlg.open && dlg.dataset.sig && (!cur() || sig(cur()) !== dlg.dataset.sig)) { dlg.close(); toast(STALE); }
    // an edit started on a request that was confirmed, closed or changed meanwhile is dropped: it was written on what is no longer there
    if (draft && !(cur() && store.isOpen(cur()) && sig(cur()) === draft.sig)) { draft = null; toast(MOVED); }
    const fresh = list.filter(r => !known.has(r.id)).map(r => r.id);
    if (known.size && fresh.length) {
      const r = list.find(x => x.id === fresh[0]);
      toast(`وصل طلب جديد من ${esc(r.client.name)} · ${G.olives(r.order.qty)}`, r.id);
    }
    // a client changed their own request from the site (before the confirmation): say it, and never save an old draft over it
    const ed = list.find(r => r.clientEdit && known.has(r.id) && edits.get(r.id) !== r.clientEdit);
    edits = new Map(list.map(r => [r.id, r.clientEdit || '']));
    if (ed && !fresh.length) {
      const here = ed.id === sel;
      if (here && draft) draft = null;
      toast(`${esc(ed.client.name)} بدّل طلبو <span dir="ltr">${ed.id}</span>${here ? ': شوف التاريخ تحت' : ''}`, here ? null : ed.id);
    }
    known = new Set(list.map(r => r.id));
    if (sel) history.replaceState(null, '', `#${sel}`);
    render(known.size ? fresh : []);
  });
  // an account opened, a message from a client: the request's client card and the sidebar follow
  document.addEventListener('gc:data', () => { if (started) { navBadges(); if (!draft && cur() && !dlg.open) redraw(); } });
  // times like "قبل 3 دق" stay true
  setInterval(() => { if (started && !draft) { rows(); if (cur() && !dlg.open && !det.contains(document.activeElement)) detail(); } }, 60000);

  /* ───────── start: once the server has said who is here, and only for one of us (admin-gate.js shows anyone else the way
     in). The lists are the server's: nothing is drawn before them ───────── */
  G.ready.then(() => {
    if (!G.staff.is()) return;
    started = true;
    load();
    known = new Set(list.map(r => r.id));
    edits = new Map(list.map(r => [r.id, r.clientEdit || '']));
    const fromHash = decodeURIComponent(location.hash.slice(1));
    render();
    if (fromHash && list.some(r => r.id === fromHash)) select(fromHash);
  });
})();
