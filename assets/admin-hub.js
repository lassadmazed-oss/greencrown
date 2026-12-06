/* Green Crown · the admin's other side (admin/clients.html): what the clients ask from their space, the
   clients themselves, the news we send them, and the prices. Four views on one page, by the address:
   #inbox[/Q-…]   the messages: each kind comes with the one action that settles it (confirm an appointment,
                  mark a payment, apply a change, confirm a visit), and a reply box.
   #clients[/tel] each client: their account (open it, stop it), their requests and their steps, their messages,
                  and the SMS they were sent (what and when, never a code: the codes go straight to their phone).
   #news[/tel]    write a news item for everyone or for one client, and see who read the ones sent.
   #prices        the price of one tree for 10 and for 20 years, and its care each year (GC.prices): the site, its
                  films, the order popup, the client's space and the requests all count with them.
   Reads and writes through GC (gc-core.js); the requests themselves stay on admin/ (admin.js). */
(() => {
  const G = window.GC, store = G.store, A = G.accounts, Q = G.asks, U = G.updates;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const use = id => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
  const ic = (n, w = 40) => `<img src="../assets/icons/${n}.png" alt="" width="${w}" height="${w}">`;
  const ltr = s => `<span dir="ltr" class="nw">${esc(s)}</span>`;
  const tree = `<svg viewBox="0 0 360 345" aria-hidden="true"><use href="#olv"/></svg>`;
  const many = (n, one, two, few, lots) => n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${lots}`;
  const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const SLOTS = { am: 'الصباح', pm: 'العشية' };
  const dayTxt = d => { const x = new Date(`${String(d).slice(0, 10)}T12:00:00`); return `${DAYS[x.getDay()]} ${G.dateTxt(x, { day: 'numeric', month: 'long' })}`; };
  const ini = n => esc(String(n || '؟').trim().charAt(0));

  const VIEWS = {
    inbox: { t: 'الرسايل', p: 'كل ما يطلبو الحرفاء من فضاءهم. كل رسالة جات مع الحاجة اللي تسكّرها.', q: 'لوّج باسم، تليفون، ولا رقم' },
    clients: { t: 'الحرفاء', p: 'كل حريف بطلباتو وحسابو ورسايلو، والـ SMS اللي وصلوه. من هنا تحلّلو حسابو، ولا تبعثلو خبر.', q: 'لوّج باسم ولا تليفون' },
    news: { t: 'الأخبار', p: 'اللي تنشرو هنا يوصل للحرفاء في فضاءهم: للكل، ولا لحريف واحد.', q: 'لوّج في الأخبار' },
    prices: { t: 'الأسوام', p: 'سوم الزيتونة لـ 10 ولـ 20 سنة، والرعاية متاعها في العام. الموقع كامل يحسب بيهم.', q: '' },
  };
  const TABS = {
    inbox: [['open', 'مفتوحين'], ['all', 'الكل'], ['closed', 'مسكّرين']],
    clients: [['all', 'الكل'], ['todo', 'يستنّاو فينا'], ['acc', 'عندهم حساب'], ['noacc', 'ما حلّوش']],
    news: [['all', 'الكل'], ['public', 'للكل'], ['private', 'لحريف واحد']],
    prices: [],
  };
  let view = 'inbox', sel = '', query = '', tab = { inbox: 'open', clients: 'all', news: 'all' }, draft = { kind: 'news', to: 'all', title: '', body: '' }, pdraft = null, started = false;
  const readHash = () => {
    const [v, s] = decodeURIComponent(location.hash.slice(1)).split('/');
    view = VIEWS[v] ? v : 'inbox';
    sel = s || '';
    // #news/<phone>: write to that client, if we know them (anything else in the address is left out)
    if (view === 'news') { if (sel && G.clients().some(c => c.phone === sel)) draft.to = sel; sel = ''; }
    if (view === 'prices') sel = '';
  };

  /* ───────── a client, read for the admin ───────── */
  const whereIs = c => {
    const conf = c.reqs.filter(r => r.status === 'confirmed');
    if (!conf.length) {
      const open = c.reqs.find(r => r.status === 'new' || r.status === 'review');
      return open ? ['wait', 'طلبو في المراجعة'] : c.reqs.length ? ['off', 'طلبو تسكّر'] : ['off', 'ما بعثش طلب'];
    }
    const r = conf.slice().sort((a, b) => (G.nextStep(a) ? G.STEPS.indexOf(G.nextStep(a)) : 9) - (G.nextStep(b) ? G.STEPS.indexOf(G.nextStep(b)) : 9))[0], nx = G.nextStep(r);
    return nx ? [nx.k === 'contract' || nx.k === 'planted' ? 'us' : 'them', nx.wait] : ['ok', 'مغروس'];
  };
  const accTxt = a => !a ? ['', 'ما حلّش حساب'] : a.blocked ? ['off', 'الحساب موقوف'] : a.hash ? ['ok', 'حساب محلول'] : ['wait', 'مازال ما دخلش'];
  const openAsks = c => c.asks.filter(q => q.status === 'open');
  const todo = c => openAsks(c).length + (whereIs(c)[0] === 'us' ? 1 : 0);

  /* ───────── the inbox ───────── */
  const lastOf = q => q.thread[q.thread.length - 1] || { at: q.at, text: '' };
  const askRows = () => {
    const t = tab.inbox, q0 = query.trim().toLowerCase(), d = q0.replace(/\D/g, '');
    return Q.all().filter(q => (t === 'all' || (t === 'open' ? q.status === 'open' : q.status !== 'open'))
      && (!q0 || q.name.toLowerCase().includes(q0) || q.id.toLowerCase().includes(q0) || (d.length >= 2 && q.phone.includes(d)) || G.ASKS[q.kind].t.includes(q0)));
  };
  const askRow = q => {
    const l = lastOf(q), un = Q.unread(q, 'admin');
    return `<li><a class="rq hq ${q.status === 'open' ? 'rq-new' : q.status === 'done' ? 'rq-confirmed' : 'rq-rejected'}${q.id === sel ? ' on' : ''}${un ? ' unseen' : ''}" href="#inbox/${q.id}" aria-current="${q.id === sel}">
        <span class="hq-ic">${ic(G.ASKS[q.kind].i, 28)}</span>
        <span class="rq-a"><b>${esc(q.name)}</b><small>${G.ASKS[q.kind].t}${q.req ? ` · ${q.req}` : ''}</small></span>
        <span class="rq-b"><small>${G.rel(l.at)}</small><span class="qs qs-${q.status}">${G.ASK_STATUS[q.status]}</span></span>
        <span class="hq-x">${l.by === 'admin' ? 'إحنا: ' : ''}${esc(l.text || (l.end ? 'تسكّر' : ''))}</span>
      </a></li>`;
  };

  // each kind of message comes with what settles it
  const askAct = q => {
    const d = q.data || {}, r = q.req ? store.get(q.req) : null, nx = r && G.nextStep(r), open = q.status === 'open';
    const box = (icon, lines, acts, note = '') => `<div class="hx">${ic(icon, 34)}<div class="hx-b">${lines}${note ? `<p class="hx-n">${note}</p>` : ''}</div>${open && acts ? `<div class="hx-go">${acts}</div>` : ''}</div>`;
    if (q.kind === 'mode') {
      const todo = !!r && r.order.mode !== d.to, can = todo && r.status === 'confirmed' && !!G.MODES[d.to];
      return box('handshake', `<b>${G.MODES[d.from] ? G.MODES[d.from].t : ''} ← ${G.MODES[d.to] ? G.MODES[d.to].t : ''}</b><span>${r ? `الطلب ${ltr(r.id)} · طريقتو توّا: ${G.MODES[r.order.mode].t}` : ''}</span>`,
        todo ? `${can ? `<button type="button" class="b b-ok" data-mode="${q.id}">${use('i-check')}وافق وبدّل</button>` : ''}<button type="button" class="b b-ghost b-bad" data-no="${q.id}">${use('i-x')}ما نقبلوش</button>` : '',
        r && r.order.mode === d.to ? 'الطريقة متبدّلة من قبل. تنجم تسكّر الرسالة.' : can ? 'كي توافق، الطريقة تتبدّل في الطلب وتتسجّل في السجلّ متاعو.' : r ? 'الطلب ما عادش مأكّد: بدّل الطريقة في الطلب نفسو، من صفحة الطلبات.' : '');
    }
    if (q.kind === 'sign') return box('contract', `<b>${esc(G.PLACES[d.office] || '')} · ${dayTxt(d.day)} · ${SLOTS[d.slot] || ''}</b><span>${r ? `الطلب ${ltr(r.id)} · ${nx ? nx.wait : 'مغروس'}` : ''}</span>`,
      `<button type="button" class="b b-ghost" data-tpl="okdate">${use('i-check')}أكّد الموعد</button>${r && nx && nx.k === 'signed' ? `<button type="button" class="b b-ok" data-step="signed" data-req="${r.id}">${use('i-check')}العقد تمضى</button>` : ''}`,
      'كي تعلّم «العقد تمضى»، الحريف يوصلو الخبر والرسالة تتسكّر وحدها.');
    if (q.kind === 'paid') return box('card', `<b>${esc(G.PAYS[d.method] || '')} · ${G.dt(d.amount || 0)}</b><span>نهار ${dayTxt(d.day)}${r ? ` · الطلب ${ltr(r.id)}` : ''}</span>`,
      `${r && nx && nx.k === 'paid' ? `<button type="button" class="b b-ok" data-step="paid" data-req="${r.id}">${use('i-check')}الخلاص وصل</button>` : ''}<button type="button" class="b b-ghost" data-tpl="nopay">ما لقيناهش</button>`,
      'ثبّت في الحساب ولا الصندوق قبل ما تعلّم. ما نطلبو من الحريف حتى رقم بطاقة ولا حساب.');
    if (q.kind === 'visit') return box('pin', `<b>${dayTxt(d.day)} · ${many(+d.people || 1, 'شخص واحد', 'زوز أشخاص', 'أشخاص', 'شخص')}</b><span>ضيعة القيروان</span>`,
      `<button type="button" class="b b-ok" data-visit="${q.id}">${use('i-check')}أكّد الزيارة</button><button type="button" class="b b-ghost" data-tpl="otherday">اقترح نهار آخر</button>`);
    return '';
  };
  const TPL = {
    okdate: q => `موعدك تأكّد: ${G.PLACES[q.data.office]}، ${dayTxt(q.data.day)} ${SLOTS[q.data.slot]}. نستنّاوك، وما تنساش بطاقة التعريف.`,
    nopay: () => 'مازلنا ما لقيناش الخلاص. تنجم تبعثلنا مرجع التحويل، ولا تعدّى للمكتب ونثبّتو مع بعضنا؟',
    otherday: () => 'السبت هذاكا معبّي. يناسبك السبت اللي بعدو؟',
    thanks: () => 'وصلنا، يعطيك الصحّة. نجاوبوك اليوم.',
    call: () => 'نكلّموك في التليفون باش نوضّحولك.',
  };
  const askDetail = () => {
    const q = Q.get(sel);
    if (!q) return emptyHTML('inbox');
    const c = G.clients().find(x => x.phone === q.phone), r = q.req ? store.get(q.req) : null;
    return `<article class="dt hb">
      <header class="dt-head">
        <a class="dt-back" href="#inbox" aria-label="ارجع للرسايل">${use('i-arrow')}</a>
        <div class="dt-who">
          <p class="dt-id"><span class="qs qs-${q.status}">${G.ASK_STATUS[q.status]}</span>${ltr(q.id)}<span>${G.rel(q.at)}</span></p>
          <h2>${G.ASKS[q.kind].t}</h2>
          <p class="dt-sub"><a href="#clients/${q.phone}">${use('i-out')}${esc(q.name)}</a><a href="tel:+216${q.phone}">${use('i-phone')}${ltr(G.phoneTxt(q.phone))}</a>${r ? `<a href="./#${r.id}">${use('i-inbox')}${ltr(r.id)}</a>` : ''}</p>
        </div>
        <div class="dt-act">${q.status === 'open'
          ? `<button type="button" class="b b-ghost b-bad" data-no="${q.id}">${use('i-x')}ارفض</button><button type="button" class="b b-ghost" data-done="${q.id}">${use('i-check')}سكّر</button>`
          : `<button type="button" class="b b-ghost" data-reopen="${q.id}">${use('i-undo')}رجّع حلّها</button>`}</div>
      </header>
      ${askAct(q)}
      <section class="cd th-cd">
        <ol class="bub">${q.thread.map(m => m.end && !m.text ? `<li class="sys">${m.end === 'no' ? 'ترفضت' : 'تسكّرت'} · ${G.rel(m.at)}</li>`
          : `<li class="${m.by === 'admin' ? 'me' : 'them'}${m.end ? ` end-${m.end}` : ''}">${m.by === 'client' ? `<i class="av">${ini(q.name)}</i>` : ''}<div><p>${esc(m.text)}</p><time datetime="${m.at}">${m.by === 'admin' ? 'الإدارة · ' : ''}${G.rel(m.at)}${m.end ? ` · ${m.end === 'no' ? 'ترفضت' : 'تسكّرت'}` : ''}</time></div></li>`).join('')}</ol>
        ${q.status === 'open' ? `<div class="qr">${['thanks', 'call'].map(k => `<button type="button" data-tpl="${k}">${esc(TPL[k](q))}</button>`).join('')}</div>
        <form class="cmp" id="cmp" data-id="${q.id}"><textarea name="text" rows="2" maxlength="600" placeholder="جاوب ${esc(q.name.split(' ')[0])}… (يوصلو في فضاءو)" aria-label="الجواب"></textarea>
          <div class="cmp-go"><button type="submit" name="go" value="send" class="b b-ok" disabled>${use('i-send')}ابعث</button><button type="submit" name="go" value="close" class="b b-ghost" disabled>ابعث وسكّر</button></div></form>`
        : `<p class="th-end">${use('i-info')}الرسالة مسكّرة. الحريف ينجم يبعث وحدة جديدة من فضاءو.</p>`}
      </section>
      ${c ? `<p class="hb-foot">${use('i-out')}<a href="#clients/${c.phone}">كل ما يخصّ ${esc(c.name)}</a>: ${many(c.reqs.length, 'طلب واحد', 'زوز طلبات', 'طلبات', 'طلب')} · ${many(c.asks.length, 'رسالة وحدة', 'زوز رسايل', 'رسايل', 'رسالة')}</p>` : ''}
    </article>`;
  };

  /* ───────── the clients ───────── */
  const clientRows = () => {
    const t = tab.clients, q0 = query.trim().toLowerCase(), d = q0.replace(/\D/g, '');
    return G.clients().filter(c => (t === 'all' || (t === 'todo' ? todo(c) > 0 : t === 'acc' ? !!c.acc : !c.acc && c.reqs.some(r => r.status === 'confirmed')))
      && (!q0 || c.name.toLowerCase().includes(q0) || (d.length >= 2 && c.phone.includes(d))))
      .sort((a, b) => todo(b) - todo(a) || new Date(lastAt(b)) - new Date(lastAt(a)));
  };
  // the last thing a client did with us: their last request, or opening their account
  const lastAt = c => c.reqs[0] ? c.reqs[0].created : c.acc ? c.acc.created : 0;
  const clientRow = c => {
    const [wk, wt] = whereIs(c), [ak, at] = accTxt(c.acc), n = openAsks(c).length, qty = c.reqs.filter(r => r.status === 'confirmed').reduce((s, r) => s + r.order.qty, 0);
    return `<li><a class="rq hc${c.phone === sel ? ' on' : ''}" href="#clients/${c.phone}" aria-current="${c.phone === sel}">
        <i class="av">${ini(c.name)}</i>
        <span class="rq-a"><b>${esc(c.name)}</b><small dir="ltr">${G.phoneTxt(c.phone)}</small></span>
        <span class="rq-b">${n ? `<em class="cnt">${n}</em>` : ''}<small>${qty ? G.olives(qty) : '—'}</small></span>
        <span class="rq-c"><span class="wh wh-${wk}">${wt}</span><span class="ac ac-${ak}">${at}</span></span>
      </a></li>`;
  };
  const clientDetail = () => {
    const c = G.clients().find(x => x.phone === sel);
    if (!c) return emptyHTML('clients');
    const a = c.acc, [ak, at] = accTxt(a), conf = c.reqs.some(r => r.status === 'confirmed');
    const named = a ? Object.entries(a.names || {}) : [];
    const accActs = a
      ? `<button type="button" class="b b-ghost${a.blocked ? '' : ' b-bad'}" data-block="${c.phone}">${use(a.blocked ? 'i-undo' : 'i-lock')}${a.blocked ? 'رجّع حلّ الحساب' : 'وقّف الحساب'}</button>`
      : conf ? `<button type="button" class="b b-ok" data-openacc="${c.phone}">${use('i-plus')}حلّلو الحساب</button>` : '';
    const texts = G.sms.log(c.phone);
    return `<article class="dt hb">
      <header class="dt-head">
        <a class="dt-back" href="#clients" aria-label="ارجع للحرفاء">${use('i-arrow')}</a>
        <i class="av av-big">${ini(c.name)}</i>
        <div class="dt-who">
          <p class="dt-id"><span class="ac ac-${ak}">${at}</span>${a ? `<span>معانا من ${G.dateTxt(a.created, { day: 'numeric', month: 'short' })}</span>` : ''}</p>
          <h2>${esc(c.name)}</h2>
          <p class="dt-sub"><a href="tel:+216${c.phone}">${use('i-phone')}${ltr(G.phoneTxt(c.phone))}</a>${(a && a.gov) || c.gov ? `<span>${esc((a && a.gov) || c.gov)}</span>` : ''}${(a && a.email) || c.email ? `<span dir="ltr">${esc((a && a.email) || c.email)}</span>` : ''}</p>
        </div>
        <div class="dt-act"><a class="b b-ok" href="#news/${c.phone}">${use('i-note')}ابعثلو خبر</a></div>
      </header>
      <div class="dt-cols">
        <div class="dt-col">
          <section class="cd"><h3 class="cd-h">${ic('contract', 26)}طلباتو</h3>
            ${c.reqs.map(r => {
              const nx = G.nextStep(r), done = r.steps || {};
              return `<a class="hr hr-rq" href="./#${r.id}">
                <span class="hr-t"><b>${ltr(r.id)}</b><small>${G.olives(r.order.qty)} · ${G.TYPES[r.order.type].short} · ${G.years(r.order.term)}${r.client.phone !== c.phone ? ` · باسم ${esc(r.client.name)}` : r.owner && r.owner !== c.phone ? ` · بعثو حساب ${ltr(G.phoneTxt(r.owner))}` : ''}</small></span>
                <span class="st st-${r.status}"><i></i>${r.status === 'confirmed' ? (nx ? nx.wait : 'مغروس') : G.STATUS[r.status].t}</span>
                ${r.status === 'confirmed' ? `<span class="hr-dots" aria-label="الخطوات">${G.STEPS.map(s => `<i class="${done[s.k] ? 'ok' : nx && nx.k === s.k ? 'now' : ''}" title="${s.done}"></i>`).join('')}</span>` : ''}
                ${use('i-arrow')}</a>`;
            }).join('') || `<p class="none">ما بعثش حتى طلب. حلّ حسابو${a && a.created ? ` ${G.rel(a.created)}` : ''}، وينجم يبعث طلبو من الموقع.</p>`}
          </section>
          <section class="cd"><h3 class="cd-h">${ic('hand', 26)}رسايلو</h3>
            ${c.asks.length ? c.asks.map(q => `<a class="hr" href="#inbox/${q.id}"><span class="hr-t"><b>${G.ASKS[q.kind].t}</b><small>${esc(lastOf(q).text)}</small></span><span class="qs qs-${q.status}">${G.ASK_STATUS[q.status]}</span>${use('i-arrow')}</a>`).join('') : '<p class="none">ما بعثش حتى رسالة.</p>'}
          </section>
        </div>
        <div class="dt-col">
          <section class="cd"><h3 class="cd-h">${ic('key', 26)}الحساب</h3>
            <div class="acct ${ak === 'ok' ? '' : ak}">${ic('user', 32)}<p><b>${at}</b><span>${!a ? (conf ? 'ينجم يحلّو برقمو من «فضاءك»، ولا تحلّهولو إنت.' : 'ينجم يحلّو برقمو من «فضاءك» وقتلّي يحب، بكود يوصلو في SMS.')
              : a.blocked ? 'ما ينجمش يدخل حتى ترجّع تحلّو.' : a.hash ? (a.seen ? `آخر دخول ${G.rel(a.seen)}.` : 'مازال ما دخلش.') : 'حلّيناهولو. كي يدخل برقمو لـ «فضاءك»، يوصلو كود في SMS ويختار كلمة سرّ.'}</span></p></div>
            ${accActs ? `<div class="hb-acts">${accActs}</div>` : ''}
            ${a && a.log && a.log.length ? `<ol class="log mini-log">${a.log.slice(-5).reverse().map(e => `<li class="lg"><i>${use(e.by === 'client' ? 'i-out' : 'i-key')}</i><div><p><b>${e.by === 'client' ? 'الحريف' : 'الإدارة'}</b> · ${esc(e.text)}</p><time>${G.rel(e.at)}</time></div></li>`).join('')}</ol>` : ''}
          </section>
          <section class="cd"><h3 class="cd-h">${ic('phone', 26)}الـ SMS اللي وصلوه${texts.length ? `<span class="tag">${texts.length}</span>` : ''}</h3>
            ${texts.length ? `<ol class="sms-l">${texts.slice(0, 8).map(m => {
              const K = G.sms.KINDS[m.kind] || { t: 'SMS', i: 'phone' };
              return `<li><p class="sms-k">${ic(K.i, 20)}<b>${K.t}</b><time datetime="${m.at}" title="${esc(G.dateTxt(m.at))} · ${G.timeTxt(m.at)}">${G.rel(m.at)}</time></p><p class="sms-b">${esc(m.text)}</p></li>`;
            }).join('')}</ol>${texts.length > 8 ? `<p class="none">و${G.num(texts.length - 8)} أخرين قبلهم.</p>` : ''}
            <p class="sms-note">${use('i-lock')}الأكواد توصل للحريف وحدها، وما تتسجّلش هنا.</p>` : '<p class="none">مازال ما وصلو حتى SMS.</p>'}
          </section>
          ${named.length ? `<section class="cd"><h3 class="cd-h">${ic('trees', 26)}زيتونات سمّاهم</h3><div class="tr-list">${named.map(([no, nm]) => `<span>${tree}<b dir="ltr">${no}</b><small>${esc(nm)}</small></span>`).join('')}</div></section>` : ''}
        </div>
      </div>
    </article>`;
  };

  /* ───────── the news ───────── */
  const newsRows = () => {
    const t = tab.news, q0 = query.trim().toLowerCase();
    return U.all().filter(u => (t === 'all' || (t === 'public' ? u.to === 'all' : u.to !== 'all')) && (!q0 || u.title.toLowerCase().includes(q0) || u.body.toLowerCase().includes(q0)));
  };
  const audience = u => u.to === 'all' ? 'للحرفاء الكل' : `لـ ${esc((A.get(u.to) || G.clients().find(c => c.phone === u.to) || { name: G.phoneTxt(u.to) }).name)}`;
  const readBy = u => {
    const can = u.to === 'all' ? A.all() : A.all().filter(a => a.phone === u.to);
    return [can.filter(a => (a.read || []).includes(u.id)).length, can.length];
  };
  const newsRow = u => {
    const [r, n] = readBy(u), K = G.NEWS[u.kind] || G.NEWS.news;
    return `<li><div class="rq hn">
        <span class="hq-ic">${ic(K.i, 28)}</span>
        <span class="rq-a"><b>${esc(u.title)}</b><small>${K.t} · ${audience(u)}</small></span>
        <span class="rq-b"><small>${G.rel(u.at)}</small><small class="rd">${n ? `${use('i-check')}قراوه ${r}/${n}` : 'ما فمّا حتى حساب'}</small></span>
        <span class="hq-x">${esc(u.body)}</span>
        <button type="button" class="hn-del" data-del="${u.id}" aria-label="نحّي الخبر" title="نحّي الخبر">${use('i-trash')}</button>
      </div></li>`;
  };
  const composer = () => {
    // who can be written to: the clients with an account or a confirmed request, and the one chosen from their own page
    // (they read it once their account is open). The list always holds the one shown: what is sent goes to who is seen
    const people = G.clients().filter(c => c.acc || c.reqs.some(r => r.status === 'confirmed') || c.phone === draft.to);
    if (draft.to !== 'all' && !people.some(c => c.phone === draft.to)) draft.to = 'all';
    const K = G.NEWS[draft.kind], toName = draft.to === 'all' ? '' : (people.find(c => c.phone === draft.to) || {}).name;
    // in the list of clients, \u2066 … \u2069 (direction isolates) keep a phone number reading left to right (an option holds no dir="ltr" span: «+216 20 000 001» came out as «001 000 20 216+»)
    return `<article class="dt hb">
      <header class="dt-head"><div class="dt-who"><p class="dt-id">${use('i-send')}خبر جديد</p><h2>اكتب للحرفاء</h2><p class="dt-sub"><span>يوصل في «الأخبار» متاع فضاءهم، مع علامة «جديد».</span></p></div></header>
      <div class="dt-cols nw-cols">
        <form class="cd nf" id="nf" novalidate>
          <fieldset><legend>نوع الخبر</legend><div class="seg">${Object.entries(G.NEWS).filter(([k]) => k !== 'step').map(([k, n]) => `<label><input type="radio" name="kind" value="${k}"${draft.kind === k ? ' checked' : ''}><span>${n.t}</span></label>`).join('')}</div></fieldset>
          <fieldset><legend>لشكون؟</legend><div class="seg"><label><input type="radio" name="aud" value="all"${draft.to === 'all' ? ' checked' : ''}><span>الحرفاء الكل</span></label><label><input type="radio" name="aud" value="one"${draft.to !== 'all' ? ' checked' : ''}><span>حريف واحد</span></label></div>
            ${draft.to !== 'all' ? `<select name="to" aria-label="الحريف">${people.map(c => `<option value="${c.phone}"${c.phone === draft.to ? ' selected' : ''}>${esc(c.name)} · \u2066${G.phoneTxt(c.phone)}\u2069${c.acc ? '' : ' (ما حلّش حساب)'}</option>`).join('')}</select>` : ''}</fieldset>
          <label class="ed-f"><span>العنوان</span><input name="title" value="${esc(draft.title)}" maxlength="80" placeholder="مثلًا: بدينا الغراسة في القطعة A" autocomplete="off"></label>
          <label class="ed-f"><span>الخبر</span><textarea name="body" rows="5" maxlength="900" placeholder="احكي للحرفاء شنوّة صار، بكلام بسيط.">${esc(draft.body)}</textarea></label>
          <div class="dg-act"><button type="button" class="b b-ghost" data-clear>فرّغ</button><button type="submit" class="b b-ok"${draft.title.trim().length > 2 && draft.body.trim().length > 5 && (draft.to === 'all' || draft.to) ? '' : ' disabled'}>${use('i-send')}انشر</button></div>
        </form>
        <div class="nf-see">
          <p class="nf-l">${use('i-out')}الحريف يشوفو هكّا</p>
          <article class="see-n"><span class="see-ic">${ic(K.i, 30)}</span><div>
            <p class="see-m"><span>${K.t}</span>${draft.to !== 'all' ? '<span class="you">ليك إنت</span>' : ''}<time>توّا</time><em>جديد</em></p>
            <h3>${esc(draft.title) || '<span class="ph">العنوان يظهر هنا</span>'}</h3>
            <p class="see-b">${esc(draft.body) || '<span class="ph">والخبر هنا.</span>'}</p></div></article>
          <p class="nf-n">${use('i-info')}${draft.to === 'all' ? `يوصل لـ ${many(A.all().length, 'حساب واحد', 'زوز حسابات', 'حسابات', 'حساب')}، وللي يحلّو حسابهم من بعد.` : toName ? `يوصل لـ ${esc(toName)} برك.` : 'اختار الحريف.'}</p>
        </div>
      </div>
    </article>`;
  };

  /* ───────── the prices ───────── */
  /* one tree, whatever its type: the participation for 10 or for 20 years, paid once, and the care each year
     (GC.prices). What is typed waits in pdraft, as typed, until it is saved: a redraw keeps it, and typing redraws only
     the messages, the example and the buttons. Digits typed in Arabic count too. Saving asks first (priceDlg). */
  const PF = { t10: G.years(10), t20: G.years(20), care: 'في العام' }, PMIN = { t10: 1, t20: 1, care: 0 }, PMAX = 100000;
  const saved = () => { const p = G.prices.get(); return { t10: +p.term[10], t20: +p.term[20], care: +p.care, at: p.at || '' }; };
  const typed = () => pdraft || (s => ({ t10: `${s.t10}`, t20: `${s.t20}`, care: `${s.care}` }))(saved());
  const whole = (v, min) => { const d = String(v).replace(/[\s,٬]/g, '').replace(/[٠-٩۰-۹]/g, c => c.charCodeAt(0) % 16); return /^\d{1,6}$/.test(d) && +d >= min && +d <= PMAX ? +d : null; };
  const pstate = () => {
    const s = saved(), v = typed(), n = {}, bad = [], moved = [];
    Object.keys(PF).forEach(k => { n[k] = whole(v[k], PMIN[k]); if (n[k] === null) bad.push(k); else if (n[k] !== s[k]) moved.push(k); });
    return { s, n, bad, moved, can: !bad.length && moved.length > 0 };
  };
  const pfMsg = (k, st) => st.bad.includes(k) ? `<em class="ed-e">اكتب عدد كامل، من ${PMIN[k]} لـ ${G.num(PMAX)}</em>` : st.moved.includes(k) ? `<i class="was">كان ${G.dt(st.s[k])}</i>` : '';
  const pfAt = st => st.s.at ? `آخر تبديل ${G.rel(st.s.at)}` : 'الأسوام متاع البداية';
  // the example the client sees on the site: 5 trees, for each term
  const pfEx = st => {
    const { n } = st, x5 = v => v === null ? '—' : G.dt(v * 5);
    const col = y => { const p = n[`t${y}`], c = n.care; return [x5(p), x5(c), p === null || c === null ? '—' : G.dt((p + c) * 5)]; };
    const a = col(10), b = col(20);
    return `<table class="pf-t"><thead><tr><td></td><th scope="col">${G.years(10)}</th><th scope="col">${G.years(20)}</th></tr></thead><tbody>
      <tr><th scope="row">كلفة المشاركة<small>مرّة برك</small></th><td>${a[0]}</td><td>${b[0]}</td></tr>
      <tr><th scope="row">الرعاية<small>في العام</small></th><td>${a[1]}</td><td>${b[1]}</td></tr>
      <tr class="tot"><th scope="row">المجموع مع أوّل عام</th><td>${a[2]}</td><td>${b[2]}</td></tr></tbody></table>`;
  };
  const priceForm = () => {
    const st = pstate(), v = typed();
    const field = k => `<label class="ed-f pf-f${st.bad.includes(k) ? ' bad' : st.moved.includes(k) ? ' changed' : ''}" data-f="${k}"><span>${PF[k]}</span>
        <span class="pf-in"><input name="${k}" type="text" inputmode="numeric" autocomplete="off" maxlength="9" value="${esc(v[k])}" aria-describedby="pfm-${k}"><b>د.ت</b></span>
        <small class="pf-m" id="pfm-${k}">${pfMsg(k, st)}</small></label>`;
    return `<article class="dt hb pf-dt">
      <header class="dt-head"><div class="dt-who"><p class="dt-id">${use('i-edit')}الأسوام</p><h2>سوم الزيتونة</h2><p class="dt-sub"><span>للزيتونة الوحدة، مهما كان نوعها.</span><span class="pf-at">${pfAt(st)}</span></p></div></header>
      <div class="dt-cols">
        <form class="cd pf" id="pf" novalidate>
          <fieldset><legend>${ic('contract', 26)}<b>كلفة المشاركة</b><small>تتخلّص مرّة برك</small></legend><div class="pf-fs">${field('t10')}${field('t20')}</div></fieldset>
          <fieldset><legend>${ic('watering-can', 26)}<b>الرعاية</b><small>تتخلّص كل عام</small></legend><div class="pf-fs">${field('care')}</div></fieldset>
          <ul class="pf-rules">
            <li>${use('i-check')}<span>الطلبات الجديدة تاخو الأسوام هاذي من وقتلّي تسجّلهم.</span></li>
            <li>${use('i-check')}<span>الطلب اللي وصل يبقى بسومو. كان يتبدّل فيه العدد، النوع ولا المدّة قبل ما يتأكّد، ياخو السوم الجديد.</span></li>
            <li>${use('i-lock')}<span>الطلب المأكّد يبقى بسومو، إلا كان تبدّلت المدّة متاعو: ياخو سوم المدّة الجديدة.</span></li>
          </ul>
          <div class="dg-act"><button type="button" class="b b-ghost" data-pundo${st.moved.length || st.bad.length ? '' : ' disabled'}>${use('i-undo')}رجّعهم كيف ما كانو</button><button type="submit" class="b b-ok"${st.can ? '' : ' disabled'}>${use('i-check')}سجّل الأسوام</button></div>
        </form>
        <div class="nf-see pf-see">
          <p class="nf-l">${use('i-out')}الحريف يشوف هكّا · مثال: 5 زيتونات</p>
          <div class="cd pf-ex">${pfEx(st)}</div>
          <p class="nf-n">${use('i-info')}<span>الأسوام تبان في الموقع (الشرح، الفيديوهات ونافذة الطلب)، في فضاء الحريف، وفي الطلبات هنا.</span></p>
        </div>
      </div>
    </article>`;
  };
  // typing touches only the messages, the example and the buttons: redrawing the form would drop the cursor
  const seePrices = () => {
    const f = $('#pf');
    if (!f) return;
    const st = pstate();
    Object.keys(PF).forEach(k => {
      const box = $(`[data-f="${k}"]`, f);
      box.classList.toggle('bad', st.bad.includes(k));
      box.classList.toggle('changed', st.moved.includes(k));
      $('.pf-m', box).innerHTML = pfMsg(k, st);
    });
    $('#det .pf-ex').innerHTML = pfEx(st);
    $('#det .pf-at').textContent = pfAt(st);
    $('[type=submit]', f).disabled = !st.can;
    $('[data-pundo]', f).disabled = !(st.moved.length || st.bad.length);
  };
  // what changes, from what to what, before it is saved
  const priceDlg = st => {
    const L = { t10: `كلفة المشاركة · ${G.years(10)}`, t20: `كلفة المشاركة · ${G.years(20)}`, care: 'الرعاية · في العام' };
    dlg.innerHTML = `<form class="dg" data-kind="prices" data-t10="${st.n.t10}" data-t20="${st.n.t20}" data-care="${st.n.care}">
        <span class="dg-ic ok dg-img">${ic('coins', 30)}</span>
        <h2 id="dlgT">نسجّلو الأسوام الجديدة؟</h2>
        <ul class="pf-chg">${st.moved.map(k => `<li><span>${L[k]}</span><s>${G.dt(st.s[k])}</s>${use('i-arrow')}<b>${G.dt(st.n[k])}</b></li>`).join('')}</ul>
        <p class="dg-next">${use('i-info')}<span>من توّا، الموقع والطلبات الجديدة يحسبو بيهم. الطلبات اللي وصلت تبقى بسومها، إلا كان يتبدّل فيها العدد، النوع ولا المدّة قبل ما تتأكّد.</span></p>
        <div class="dg-act"><button type="button" class="b b-ghost" data-x autofocus>بطّل</button><button type="submit" class="b b-ok">${use('i-check')}سجّل</button></div>
      </form>`;
    dlg.showModal();
  };

  /* ───────── nothing chosen ───────── */
  const emptyHTML = v => {
    const n = Q.all().filter(q => q.status === 'open'), oldest = n[n.length - 1];
    if (v === 'inbox') return `<div class="dt-empty">${tree}<h2>${n.length ? `عندك ${many(n.length, 'رسالة مفتوحة', 'زوز رسايل مفتوحين', 'رسايل مفتوحين', 'رسالة مفتوحة')}` : 'ما فمّا حتى رسالة تستنّى'}</h2>
        <p>${n.length ? 'حلّ رسالة من الليستة. كل رسالة جات مع الحاجة اللي تسكّرها: موعد، خلاص، تبديل، ولا زيارة.' : 'كي يبعث حريف حاجة من فضاءو، تظهر هنا وحدها.'}</p>
        ${oldest ? `<a class="b b-ok" href="#inbox/${oldest.id}">حلّ أقدم رسالة ${use('i-arrow')}</a>` : ''}</div>`;
    return `<div class="dt-empty">${tree}<h2>اختار حريف</h2><p>تلقى حسابو، طلباتو والخطوات متاعهم، رسايلو، والـ SMS اللي وصلوه. ومن هنا تحلّلو حسابو، ولا تبعثلو خبر.</p></div>`;
  };

  /* ───────── drawing ───────── */
  const render = soft => {
    document.body.classList.toggle('has-sel', !!sel && view !== 'news');
    document.body.dataset.view = view;
    const V = VIEWS[view];
    $('#vTitle').textContent = V.t; $('#vSub').textContent = V.p;
    $('#q').placeholder = V.q;
    $$('.ad-nav [data-v], #hubTabs [data-v]').forEach(a => { const on = a.dataset.v === view; a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
    badges();
    $('#tabs').innerHTML = TABS[view].map(([k, l]) => {
      const n = view === 'inbox' ? Q.all().filter(q => k === 'all' || (k === 'open' ? q.status === 'open' : q.status !== 'open')).length
        : view === 'clients' ? G.clients().filter(c => k === 'all' || (k === 'todo' ? todo(c) > 0 : k === 'acc' ? !!c.acc : !c.acc && c.reqs.some(r => r.status === 'confirmed'))).length
        : U.all().filter(u => k === 'all' || (k === 'public' ? u.to === 'all' : u.to !== 'all')).length;
      return `<button type="button" role="tab" aria-selected="${tab[view] === k}" data-tab="${k}">${l}<b>${n}</b></button>`;
    }).join('');
    // the prices have no list: the form takes the page
    const list = view === 'inbox' ? askRows() : view === 'clients' ? clientRows() : view === 'news' ? newsRows() : [];
    $('#rows').innerHTML = view === 'prices' ? '' : list.length ? list.map(view === 'inbox' ? askRow : view === 'clients' ? clientRow : newsRow).join('')
      : `<li class="rq-none">${tree}<b>${view === 'inbox' ? 'ما فمّا حتى رسالة هنا' : view === 'clients' ? 'ما فمّا حتى حريف هنا' : 'مازلت ما نشرت حتى خبر'}</b><span>${query ? 'جرّب كلمة أخرى، ولا نحّي الفلتر.' : ''}</span></li>`;
    $('#listCount').textContent = view === 'inbox' ? many(list.length, 'رسالة وحدة', 'زوز رسايل', 'رسايل', 'رسالة') : view === 'clients' ? many(list.length, 'حريف واحد', 'زوز حرفاء', 'حرفاء', 'حريف') : view === 'news' ? many(list.length, 'خبر واحد', 'زوز أخبار', 'أخبار', 'خبر') : '';
    if (soft !== true) detail();
  };
  const detail = () => {
    const box = $('#det'), a = document.activeElement, key = a && box.contains(a) ? a.name : null;
    let s = null, e = null;
    try { s = a.selectionStart; e = a.selectionEnd; } catch (x) {}
    const keep = $('#cmp textarea') ? $('#cmp textarea').value : '';
    box.innerHTML = view === 'inbox' ? askDetail() : view === 'clients' ? clientDetail() : view === 'prices' ? priceForm() : composer();
    const t = $('#cmp textarea');
    if (t && keep) { t.value = keep; $$('#cmp [type=submit]').forEach(b => { b.disabled = !keep.trim(); }); }
    if (key) { const el = box.querySelector(`[name="${key}"]`); if (el) { el.focus({ preventScroll: true }); try { if (s !== null) el.setSelectionRange(s, e); } catch (x) {} } }
    // opening a message is reading it
    if (view === 'inbox' && sel) { const q = Q.get(sel); if (q && Q.unread(q, 'admin')) Q.seen(q.id, 'admin'); const bub = $('#det .bub'); if (bub) bub.lastElementChild?.scrollIntoView({ block: 'nearest' }); }
  };
  const badges = () => {
    const n = Q.all().filter(q => q.status === 'open').length;
    ['#navAsk', '#tabAsk'].forEach(id => { const b = $(id); if (b) { b.hidden = !n; b.textContent = n; } });
    const nn = store.all().filter(r => r.status === 'new').length;
    const nb = $('#navNew'); if (nb) { nb.hidden = !nn; nb.textContent = nn; }
    $$('.tabNew').forEach(b => { b.hidden = !nn; b.textContent = nn; });
    document.title = `${n ? `(${n}) ` : ''}${VIEWS[view].t} · إدارة التاج الأخضر`;
  };

  /* ───────── dialogs and the toast ───────── */
  const dlg = $('#dlg');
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
  const openDlg = phone => {
    const c = G.clients().find(x => x.phone === phone), r = c && c.reqs.find(x => x.status === 'confirmed');
    if (!r || A.get(phone)) return toast('ما نجمناش نحلّو الحساب: الطلب موش مأكّد');
    dlg.innerHTML = `<form class="dg" data-kind="openacc" data-phone="${esc(phone)}">
        <span class="dg-ic ok dg-img">${ic('user', 30)}</span>
        <h2 id="dlgT">نحلّو حساب لـ ${esc(c.name)}؟</h2>
        <p>${ltr(G.phoneTxt(phone))} · ${ltr(r.id)}</p>
        <div class="dg-see"><small>${use('i-phone')}يوصلو SMS هكّا</small>${smsSee(G.sms.text('account', r))}</div>
        <p class="dg-next">${use('i-info')}<span>كي يدخل لـ «فضاءك» برقمو، يوصلو كود في SMS ويختار كلمة سرّ. ما تعطيه حتى شي في التليفون.</span></p>
        <div class="dg-act"><button type="button" class="b b-ghost" data-x autofocus>بطّل</button><button type="submit" class="b b-ok">${use('i-send')}حلّ الحساب وابعث SMS</button></div>
      </form>`;
    dlg.showModal();
  };
  const stepDlg = (rid, k) => {
    const r = store.get(rid), nx = r && G.nextStep(r);
    if (!nx || nx.k !== k) { render(); return toast(LATE); }           // marked meanwhile, or the request moved
    const S = G.STEPS.find(x => x.k === k), t = G.totals(r.order), q = Q.openFor(rid, k === 'paid' ? 'paid' : 'sign'), [title, body] = G.stepNews(r, k);
    dlg.innerHTML = `<form class="dg" data-kind="step" data-step="${k}" data-req="${rid}">
        <span class="dg-ic ok dg-img">${ic(S.i, 30)}</span>
        <h2 id="dlgT">${k === 'paid' ? 'الخلاص وصل؟' : 'العقد تمضى؟'}</h2>
        <p>${esc(r.client.name)} · ${ltr(r.id)} · ${G.olives(r.order.qty)}</p>
        ${k === 'paid' ? `<div class="dg-row"><div class="seg" role="radiogroup" aria-label="كيفاش خلّص">${Object.entries(G.PAYS).map(([v, l]) => `<label><input type="radio" name="method" value="${v}"${v === ((q && q.data.method) || 'bank') ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>
            <label class="dg-amt"><span>المبلغ</span><input name="amount" type="number" inputmode="numeric" min="1" value="${(q && q.data.amount) || t.first}"><b>د.ت</b></label></div>
          <label class="ck"><input type="checkbox" name="called"><span class="ck-b">${use('i-check')}</span><span>تثبّتت، والفلوس وصلت فعلًا</span></label>` : ''}
        <div class="dg-see"><small>${use('i-out')}الحريف يلقى في فضاءو</small><div class="see"><span>${ic('contract', 26)}</span><div><b>${esc(title)}</b><p>${esc(body)}</p></div></div></div>
        <textarea name="note" rows="2" maxlength="300" placeholder="كلمة زايدة للحريف (إذا تحب)"></textarea>
        ${smsCk(r.client.phone, G.sms.text(k, r))}
        <div class="dg-act"><button type="button" class="b b-ghost" data-x autofocus>بطّل</button><button type="submit" class="b b-ok"${k === 'paid' ? ' disabled' : ''}>${use('i-check')}${S.done}</button></div>
      </form>`;
    dlg.showModal();
  };
  const noDlg = id => {
    const q = Q.get(id);
    dlg.innerHTML = `<form class="dg" data-kind="no" data-id="${id}">
        <span class="dg-ic bad">${use('i-x')}</span>
        <h2 id="dlgT">نرفضو «${G.ASKS[q.kind].t}»؟</h2>
        <p>${esc(q.name)} يشوف الجواب في فضاءو.</p>
        <textarea name="note" rows="3" maxlength="400" placeholder="قلّو علاش، بكلمة لطيفة (لازم)"></textarea>
        <div class="dg-act"><button type="button" class="b b-ghost" data-x autofocus>بطّل</button><button type="submit" class="b b-danger" disabled>${use('i-x')}ارفض</button></div>
      </form>`;
    dlg.showModal();
  };
  dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-x]')) dlg.close(); });
  const dlgReady = f => {
    const go = $('[type=submit]', f);
    if (f.dataset.kind === 'step' && f.dataset.step === 'paid') go.disabled = !f.called.checked || !(+f.amount.value > 0);
    if (f.dataset.kind === 'no') go.disabled = f.note.value.trim().length < 3;
  };
  dlg.addEventListener('close', () => render());                    // what the dialog did shows at once
  dlg.addEventListener('input', e => e.target.form && dlgReady(e.target.form));
  dlg.addEventListener('input', e => { if (e.target.name === 'smstext') smsLive(e.target); });
  dlg.addEventListener('change', e => e.target.form && dlgReady(e.target.form));
  /* the box waits for the server's answer before it closes: the toast says what was written, and whether the SMS went out */
  dlg.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, k = f.dataset.kind, go = $('[type=submit]', f);
    if (go.disabled || f.dataset.busy) return;
    f.dataset.busy = '1';
    go.disabled = true;
    erred = false;
    if (k === 'openacc') {
      const res = await safe(() => A.openFor(f.dataset.phone, smsOut(f, '')));
      const st = res && res.ok ? smsOf(res) : '';
      if (st) toast(st === 'sent' ? 'الحساب تحلّ، والحريف وصلو SMS باش يدخل' : `الحساب تحلّ. ${smsNo(st)}`, st !== 'sent');
      else if (res && res.why === 'exists') toast('الحريف عندو حساب من قبل', true);
      else if (res && res.why === 'none') toast('ما نجمناش نحلّو الحساب: الطلب موش مأكّد', true);
      else if (!erred) toast(NET, true);
    } else if (k === 'step') {
      const s = f.dataset.step, note = f.note.value.trim(), sms = !!(f.sms && f.sms.checked);
      const pay = s === 'paid' ? { method: f.querySelector('[name=method]:checked').value, amount: +f.amount.value } : null;
      // only the next step can be marked: one marked meanwhile (the requests page, another tab) is not marked, or told, twice
      const res = await safe(() => store.step(f.dataset.req, s, { note, pay, sms: sms && smsOut(f, true) }));
      const st = res && sms ? smsOf({ status: res.sms || 'sent' }) : '';
      if (!res) { if (!erred) toast(LATE, true); }
      else toast(`${G.STEPS.find(x => x.k === s).done}. الحريف وصلو الخبر${st === 'sent' ? ' والـ SMS' : ''}، والرسالة تسكّرت${st && st !== 'sent' ? `. ${smsNo(st)}` : ''}`, !!st && st !== 'sent');
    } else if (k === 'no') {
      const q = await safe(() => Q.close(f.dataset.id, 'no', f.note.value.trim()));
      if (q) toast('الجواب وصل للحريف، والرسالة تسكّرت');
      else if (!erred) toast(SHUT, true);
    } else if (k === 'prices') {
      // the stand-in answers at once; the server (gc-live.js) answers later, or says no: the form keeps what was typed
      const p = { term: { 10: +f.dataset.t10, 20: +f.dataset.t20 }, care: +f.dataset.care };
      Promise.resolve().then(() => G.prices.set(p)).then(ok => {
        if (ok === false) return toast('الأسوام ما تسجّلوش: ثبّت الأرقام');
        pdraft = null;
        if (view === 'prices') detail();
        toast('الأسوام الجديدة تسجّلت. الموقع والطلبات الجديدة يحسبو بيهم توّا');
      }, () => toast('ما نجمناش نسجّلو الأسوام توّا. عاود بعد شويّة'));
    }
    delete f.dataset.busy;
    if (dlg.open) dlg.close();
  });
  // bad: something was not done (its icon says so). A long line stays long enough to be read
  const toast = (msg, bad) => {
    const t = $('#toast');
    t.innerHTML = `${use(bad ? 'i-info' : 'i-check')}<span>${msg}</span>`;
    t.classList.add('on');
    clearTimeout(t._t);
    t._t = setTimeout(() => t.classList.remove('on'), Math.max(3200, String(msg).replace(/<[^>]+>/g, '').length * 80));
  };
  // a button or a box drawn before things changed: said, and nothing is done
  const LATE = 'الحالة تبدّلت توّا. شوف الطلب وين وصل', SHUT = 'الرسالة هاذي تسكّرت من قبل';
  const NET = 'ما وصلش: الاتصال بالسيرفر تقطع. ثبّت من الإنترنت وعاود', REFUSED = 'السيرفر ما قبلش العملية هذي. حدّث الصفحة وعاود';
  // what became of an SMS the admin asked for, as the server says it: sent · failed · skipped (SMS off for now, or not needed)
  const smsOf = res => (res && (res.status || res.sms)) || (res && res.ok ? 'sent' : 'failed');
  const smsNo = st => st === 'skipped' ? 'الـ SMS ما تبعثش' : 'الـ SMS ما خرجش: كلّمو بالتليفون';
  /* the server could not be reached, or refused what the page did not see coming (gc-live.js says so): said here, and the
     lists on screen are the server's again. erred: the action under way has already said why it was not done */
  let erred = false;
  document.addEventListener('gc:error', e => {
    const d = e.detail || {};
    if (d.what === 'write') erred = true;
    toast(d.code === 'offline' ? NET : REFUSED, true);
  });
  const safe = async fn => { try { return await fn(); } catch (x) { erred = true; toast(NET, true); return null; } };
  // a button waits for the server's answer (pressed again meanwhile, it does nothing). null: busy, or not done and said why
  const press = async (b, fn) => {
    if (b.disabled) return null;
    b.disabled = true;
    erred = false;
    const v = await safe(fn);
    b.disabled = false;
    return erred ? null : { v };
  };

  /* ───────── events ───────── */
  document.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b || dlg.contains(b)) return;
    const d = b.dataset, q = sel && view === 'inbox' ? Q.get(sel) : null;
    if (d.tab) { tab[view] = d.tab; return render(); }
    if (d.openacc) return openDlg(d.openacc);
    if (d.block) {
      const a = A.get(d.block);
      if (!a) return;
      if (await press(b, () => A.block(d.block, !a.blocked))) toast(a.blocked ? 'الحساب رجع يخدم' : 'الحساب توقّف. الحريف ما ينجمش يدخل');
      return;
    }
    if (d.step) return stepDlg(d.req, d.step);
    if (d.no) return noDlg(d.no);
    if (d.done) { const p = await press(b, () => Q.close(d.done, 'done')); if (p) toast(p.v ? 'الرسالة تسكّرت' : SHUT, !p.v); return; }
    if (d.reopen) {
      // an appointment, a payment, a change of mode: one open message at a time on a request
      const x = Q.get(d.reopen);
      const p = await press(b, () => Q.reopen(d.reopen));
      if (p) toast(p.v ? 'الرسالة رجعت مفتوحة' : x && x.status === 'open' ? 'الرسالة مفتوحة من قبل' : 'فمّا رسالة أخرى مفتوحة على نفس الحاجة في الطلب هذا: جاوب عليها هي', !p.v);
      return;
    }
    if (d.mode) {
      // only an open message, on a request that is still confirmed, changes how its share comes
      const x = Q.get(d.mode), r = x && x.status === 'open' ? store.get(x.req) : null, to = x && x.data.to;
      if (!r || r.status !== 'confirmed' || !G.MODES[to] || r.order.mode === to) { render(); return toast(LATE); }
      // the request changes and the message closes with our word, both at once on the server
      const p = await press(b, () => store.approveMode(x.id, `بدّلناها لـ «${G.MODES[to].t}». تتطبّق من الموسم الجاي.`));
      if (!p) return;
      if (!p.v) { render(); return toast(LATE, true); }
      return toast('الطريقة تبدّلت في الطلب، والحريف وصلو الجواب');
    }
    if (d.visit) {
      const x = Q.get(d.visit);
      if (!x) return toast(SHUT, true);
      const p = await press(b, () => Q.close(x.id, 'done', `زيارتك تأكّدت: ${dayTxt(x.data.day)} على الساعة العشرة، في ضيعة القيروان. نستنّاوكم!`));
      if (p) toast(p.v ? 'الزيارة تأكّدت' : SHUT, !p.v);
      return;
    }
    if (d.tpl && q) { const t = $('#cmp textarea'); t.value = TPL[d.tpl](q); t.dispatchEvent(new Event('input', { bubbles: true })); t.focus(); return; }
    if (d.del) {
      if (!confirm('نحّيو الخبر هذا؟ يتنحّى حتى من عند الحرفاء.')) return;
      const p = await press(b, () => U.remove(d.del));
      if (p && p.v !== false) toast('الخبر تنحّى');
      return;
    }
    // an attribute with no value: d.clear is '' (it never cleared)
    if (b.hasAttribute('data-clear')) { draft = { kind: 'news', to: draft.to, title: '', body: '' }; return detail(); }
    if (b.hasAttribute('data-pundo')) { pdraft = null; return detail(); }
  });
  const det = $('#det');
  det.addEventListener('input', e => {
    const t = e.target;
    if (t.form && t.form.id === 'pf') { pdraft = { ...typed(), [t.name]: t.value }; return seePrices(); }
    if (t.form && t.form.id === 'cmp') { $$('#cmp [type=submit]').forEach(x => { x.disabled = !t.value.trim(); }); return; }
    if (t.form && t.form.id === 'nf' && (t.name === 'title' || t.name === 'body')) { draft[t.name] = t.value; seeNews(); }
  });
  // typing only touches the preview and the button: redrawing the form would drop the cursor
  const seeNews = () => {
    const h = $('#det .see-n h3'), p = $('#det .see-b'), b = $('#nf [type=submit]');
    if (h) h.innerHTML = esc(draft.title) || '<span class="ph">العنوان يظهر هنا</span>';
    if (p) p.innerHTML = esc(draft.body) || '<span class="ph">والخبر هنا.</span>';
    if (b) b.disabled = !(draft.title.trim().length > 2 && draft.body.trim().length > 5 && (draft.to === 'all' || draft.to));
  };
  det.addEventListener('change', e => {
    const t = e.target;
    if (!t.form || t.form.id !== 'nf') return;
    if (t.name === 'kind') draft.kind = t.value;
    if (t.name === 'aud') { const p = G.clients().find(c => c.acc) || G.clients()[0]; draft.to = t.value === 'all' ? 'all' : (draft.to !== 'all' ? draft.to : (p ? p.phone : '')); }
    if (t.name === 'to') draft.to = t.value;
    detail();
  });
  det.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    if (f.id === 'pf') { const st = pstate(); if (st.can) priceDlg(st); return; }
    if (f.dataset.busy) return;                                       // sent already: the server's answer is on its way
    if (f.id === 'cmp') {
      const text = f.text.value.trim(), close = e.submitter && e.submitter.value === 'close';
      if (!text) return;
      f.dataset.busy = '1';
      $$('#cmp [type=submit]').forEach(x => { x.disabled = true; });
      erred = false;
      // a message closed meanwhile takes no more words: what was typed stays in the box (and so it does when the line is cut)
      const q = await safe(() => close ? Q.close(f.dataset.id, 'done', text) : Q.reply(f.dataset.id, 'admin', text));
      delete f.dataset.busy;
      if (!q) {
        if (erred) $$('#cmp [type=submit]').forEach(x => { x.disabled = false; });
        else { render(); toast(SHUT, true); }
        return;
      }
      f.text.value = '';
      return toast(close ? 'الجواب وصل، والرسالة تسكّرت' : 'الجواب وصل للحريف');
    }
    if (f.id === 'nf') {
      if (draft.title.trim().length < 3 || draft.body.trim().length < 6) return;
      const go = $('[type=submit]', f), to = draft.to;
      f.dataset.busy = '1';
      if (go) go.disabled = true;
      erred = false;
      const u = await safe(() => U.create({ kind: draft.kind, title: draft.title.trim(), body: draft.body.trim(), to }));
      delete f.dataset.busy;
      if (!u) { if (go) go.disabled = false; if (!erred) toast(NET, true); return; }   // not sent: the words stay, to send again
      toast(to === 'all' ? 'الخبر تنشر للحرفاء الكل' : 'الخبر وصل للحريف');
      draft = { kind: draft.kind, to: draft.to, title: '', body: '' };
      render();
    }
  });
  det.addEventListener('keydown', e => {
    if (e.target.form && e.target.form.id === 'cmp' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.target.form.requestSubmit(); }
  });
  $('#q').addEventListener('input', e => { query = e.target.value; render(); });
  addEventListener('hashchange', () => { if (!started) return; readHash(); render(); $('#det').scrollTop = 0; });
  addEventListener('keydown', e => {
    if (e.key === '/' && !e.target.closest('input, textarea, select')) { e.preventDefault(); $('#q').focus(); }
    if (e.key === 'Escape' && !dlg.open && sel && matchMedia('(max-width:860px)').matches) location.hash = `#${view}`;
  });
  // anything changed, here or in another tab: a client just wrote, or an account was opened
  // while the admin writes a news item (or types prices), a client's click elsewhere only refreshes the list
  const live = () => { if (!started) return; if (dlg.open) return badges(); const typing = view === 'news' ? '#nf' : view === 'prices' ? '#pf' : ''; render(!!typing && !!document.activeElement?.closest(typing)); };
  document.addEventListener('gc:data', live);
  document.addEventListener('gc:requests', live);
  // the prices changed (saved here, in another tab, or the server's came in): what is being typed stays, the rest follows
  document.addEventListener('gc:prices', () => { if (!started || view !== 'prices' || dlg.open) return; if (pdraft && $('#pf')) seePrices(); else detail(); });
  setInterval(() => { if (started && !det.contains(document.activeElement) && !dlg.open) render(); }, 60000);

  /* ───────── start: once the server has said who is here, and only for one of us (admin-gate.js shows anyone else the way
     in). The lists are the server's: nothing is drawn before them ───────── */
  G.ready.then(() => {
    if (!G.staff.is()) return;
    started = true;
    readHash();
    render();
  });
})();
