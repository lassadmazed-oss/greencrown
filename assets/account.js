/* Green Crown · the client's space (فضاءك), at account/.
   The client comes in with their phone number: the page says what that number can do. With a password, they
   sign in with it. Anyone can open an account, before or after sending a request: an SMS code proves the phone
   is theirs, then they choose a password (and tell us their name, when we have no request of theirs yet).
   The same SMS code finishes an account we opened for them, or gives a new password when it is forgotten.
   Inside, the home follows where they are: no request yet (send one), a request in review, or a confirmed one.
   The request lives here and nowhere else: its details, what it costs, the button that changes it until we confirm
   it (the order popup, order.js, runs inside this page; once confirmed, it is locked), and one row of tabs: their
   requests, and the button that starts another.
   Someone not signed in who sent a request from this browser is shown it at the door, with the way in.
   The page is also the client's phone: an SMS from us slides in from the top (gc:sms, from GC.sms).
   Inside: the next step of their request, their trees on the plot, the news from the farm, their messages
   with us, and their profile. What they ask goes to the admin (admin/clients.html); what the admin does
   shows up here, live. Reads and writes through GC (gc-core.js). */
(() => {
  const G = window.GC, store = G.store, A = G.accounts, S = G.session, Q = G.asks;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const use = id => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
  const ic = (n, w = 40) => `<img src="../assets/icons/${n}.png" alt="" width="${w}" height="${w}">`;
  const ltr = s => `<span dir="ltr" class="nw">${esc(s)}</span>`;
  const dirOf = v => /[؀-ۿ]/.test(v) ? '' : ' dir="ltr"';   // a value with no Arabic letter (a phone, an email, tree places) reads left to right
  const olive = `<svg viewBox="0 0 360 345" aria-hidden="true"><use href="#olv"/></svg>`;
  const sprout = `<svg viewBox="0 0 60 60" aria-hidden="true"><use href="#sprout"/></svg>`;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const app = $('#app'), sheet = $('#sheet');
  const CALL = '71000000';                                           // placeholder: our number
  const first = n => esc(String(n || '').trim().split(/\s+/)[0]);
  const many = (n, one, two, few, lots) => n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${G.num(n)} ${lots}`;
  const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const SLOTS = { am: 'الصباح', pm: 'العشية' };
  const day = iso => new Date(`${String(iso).slice(0, 10)}T12:00:00`);
  const dayTxt = iso => `${DAYS[day(iso).getDay()]} ${G.dateTxt(day(iso), { day: 'numeric', month: 'long' })}`;
  const iso10 = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const nextDays = (n, ok) => { const out = [], d = new Date(); d.setHours(12, 0, 0, 0); while (out.length < n) { d.setDate(d.getDate() + 1); if (ok(d)) out.push(iso10(d)); } return out; };
  const daysTo = iso => Math.max(0, Math.ceil((new Date(`${iso}T00:00:00`) - Date.now()) / 864e5));
  const clean = v => String(v).replace(/\D/g, '').replace(/^216(?=\d{8})/, '').slice(0, 8);

  /* ───────── state ───────── */
  const VIEWS = { home: ['الرئيسية', 'i-home'], trees: ['زيتوناتي', 'i-tree'], news: ['الأخبار', 'i-bell'], messages: ['رسايلي', 'i-chat'], profile: ['حسابي', 'i-user'] };
  // pickId: the request the home is on (#home/GC-…: a tab, a link, or the one just sent)
  let me = null, view = 'home', sub = '', pickId = '', newsKind = 'all', allTrees = false, fresh = new Set(), snap = null;
  // purpose: why the SMS code is asked (signup, claim: an account we opened, reset); proof: what a good code gives, in memory only
  // req: a request sent from this browser, shown at the door; sent: it was just sent ('new') or changed ('edit')
  let auth = { step: 'phone', phone: '', check: null, remember: true, note: '', purpose: '', proof: '', many: '', req: null, sent: '' };
  const readHash = () => {
    const [v, s] = decodeURIComponent(location.hash.slice(1)).split('/');
    view = VIEWS[v] ? v : 'home'; sub = s || '';
    if (view === 'home' && /^GC-\d+$/.test(sub)) pickId = sub;
  };

  /* ───────── the client's things ───────── */
  // their requests: sent with their phone, or sent while signed in to this account
  const mine = () => store.all().filter(r => r.client.phone === me.phone || r.owner === me.phone);
  const open = () => mine().filter(store.isOpen);
  const confirmed = () => mine().filter(r => r.status === 'confirmed').sort((a, b) => new Date(a.created) - new Date(b.created));
  const stepIx = r => { const s = G.nextStep(r); return s ? G.STEPS.indexOf(s) : G.STEPS.length; };
  const behind = () => confirmed().sort((a, b) => stepIx(a) - stepIx(b));
  /* a confirmed request waits for the client: a contract to sign with no appointment chosen (one we answered and closed
     still stands), or a payment to make with no word about it waiting for us */
  const needsMe = r => { const s = G.nextStep(r); return !!s && ((s.k === 'signed' && !Q.lastFor(r.id, 'sign')) || (s.k === 'paid' && !Q.openFor(r.id, 'paid'))); };
  /* the request the home talks about: the one picked; otherwise the one that waits for the client, then the one that
     waits for our confirmation, then the confirmed one furthest behind */
  const selReq = () => mine().find(r => r.id === pickId) || behind().find(needsMe) || open()[0] || behind()[0] || null;
  // the steps after the confirmation (signing, paying, how the harvest comes) are a confirmed request's: the one picked, or the furthest behind
  const curReq = () => { const s = selReq(); return s && s.status === 'confirmed' ? s : behind()[0] || null; };
  // where a request stands, in a word or two, and its colour
  const stand = r => r.status === 'confirmed' ? (G.nextStep(r) ? G.nextStep(r).wait : 'مغروس') : r.status === 'new' ? 'وصلنا' : r.status === 'review' ? 'في المراجعة' : 'تسكّر';
  const standCls = r => r.status === 'confirmed' ? 'done' : r.status === 'rejected' ? 'no' : 'open';
  /* the order popup (order.js) opens here; the link is the way without it. A request is added only by asking for a new
     one (NEW), and changed only from its own button (ORDER with data-edit="GC-…"): the two never mix */
  const ORDER = 'href="../#order" data-order';
  const NEW = `${ORDER} data-new`;
  const newWord = () => mine().length ? 'طلب جديد' : 'اطلب زيتونتك';
  /* the trees of the confirmed requests, as the requests hold them (G.trees): the ones chosen by hand, on the plot, and
     the ones we gave at the confirmation, in the plots after it. The same numbers the admin reads, and they never move */
  const myTrees = () => confirmed().flatMap(r => G.trees(r).map(t => { const p = G.PLOT.find(x => x.no === t.no); return { ...t, plot: p, r, planted: (r.steps || {}).planted || '' }; }));
  // news and messages: theirs, and the ones about a request that is theirs (sent from this account under another phone)
  const myNews = () => G.updates.forClient(me.phone);
  const unreadNews = () => myNews().filter(u => !(me.read || []).includes(u.id));
  const myAsks = () => Q.forClient(me.phone);
  const unreadAsks = () => myAsks().filter(q => Q.unread(q, 'client'));

  /* ═════════════════ signing in ═════════════════ */
  const leaves = n => Array.from({ length: n }, (_, i) =>
    `<i class="lf" style="--x:${(i * 37 + 9) % 100}%;--w:${12 + (i * 7) % 14}px;--t:${12 + (i * 5) % 9}s;--d:${-((i * 2.3) % 12).toFixed(1)}s;--dx:${(i % 2 ? 1 : -1) * (40 + (i * 13) % 60)}px">${use('leaf-f')}</i>`).join('');
  const peek = `<button type="button" class="peek" data-a="peek" aria-label="ورّي كلمة السرّ" aria-pressed="false">${use('i-eye')}</button>`;
  const remember = () => `<label class="ck"><input type="checkbox" name="remember"${auth.remember ? ' checked' : ''}><span class="ck-b">${use('i-check')}</span><span>تفكّرني في الجهاز هذا</span></label>`;
  const who = () => `<button type="button" class="au-who" data-a="change" aria-label="بدّل الرقم">${use('i-phone')}${ltr(G.phoneTxt(auth.phone))}<span>${use('i-edit')}بدّل الرقم</span></button>`;
  const hidden = () => `<input class="sr" type="text" name="username" autocomplete="username" value="${auth.phone}" tabindex="-1" aria-hidden="true">`;
  const pwField = (name, label, ac) => `<label class="fld" data-fld="${name}"><span>${label}</span><span class="pw"><input type="password" name="${name}" autocomplete="${ac}" required minlength="${ac === 'current-password' ? 1 : 8}" maxlength="64">${peek}</span><em class="err"></em></label>`;
  const meter = () => `<div class="meter" data-s="0" aria-live="polite"><i></i><i></i><i></i><span></span></div>
      <ul class="rules"><li data-r="len">${use('i-check')}8 حروف على الأقل</li><li data-r="mix">${use('i-check')}فيها أرقام وحروف</li></ul>`;
  const strength = p => !p ? 0 : p.length < 8 || !/\d/.test(p) || !/\D/.test(p) ? 1 : p.length >= 11 || /[^A-Za-z0-9؀-ۿ]/.test(p) ? 3 : 2;
  const pwOk = p => p.length >= 8 && /\d/.test(p) && /\D/.test(p);
  const otp = () => `<div class="otp" dir="ltr">${Array.from({ length: 6 }, (_, i) => `<input inputmode="numeric" autocomplete="${i ? 'off' : 'one-time-code'}" aria-label="الرقم ${i + 1} من الكود" data-o="${i}">`).join('')}</div>`;

  const reqCard = r => `<div class="au-req">
          <span class="au-req-t">${sprout}</span>
          <p><b>${G.olives(r.order.qty)}</b><small>${G.TYPES[r.order.type].t} · ${G.years(r.order.term)}</small></p>
          ${ltr(r.id)}
        </div>`;
  /* before the number is proven, the page says nothing it knows about it: no name, no request. Unless that request was
     sent from this browser: then the visitor knows it already */
  const seen = r => (r && G.mine.all().includes(r.id) ? r : null);
  const seenName = () => { const r = store.all().find(x => x.client.phone === auth.phone && G.mine.all().includes(x.id)); return r ? first(r.client.name) : ''; };
  // under the code boxes: how long before another code can go, then the button that sends it
  const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const leftOf = () => { const i = G.sms.codeInfo(auth.phone); return i ? Math.max(0, Math.ceil((new Date(i.again) - Date.now()) / 1000)) : 0; };
  const againHTML = () => {
    if (auth.many && new Date(auth.many) > Date.now()) return `<p class="au-again">${use('i-clock')}<span>بعثنالك برشا أكواد في ساعة. تنجم تطلب واحد جديد بعد ${Math.max(1, Math.ceil((new Date(auth.many) - Date.now()) / 60000))} دق.</span></p>`;
    const left = leftOf();
    if (left) return `<p class="au-again">${use('i-clock')}<span>ما وصلكش؟ تنجم تطلب كود جديد بعد <b dir="ltr" data-left>${mmss(left)}</b></span></p>`;
    return `<button type="button" class="au-link au-resend" data-a="resend">${use('i-send')}ما وصلكش الكود؟ <b>ابعثلي واحد جديد</b></button>`;
  };

  const steps = {
    phone: () => `<form class="au-f" data-f="phone" novalidate>
        <p class="au-kick"><i></i>فضاء الحرفاء</p>
        <h1>مرحبا بيك <em>في فضاءك</em></h1>
        <p class="au-lead">دخّل رقم تليفونك. عندك حساب؟ تدخل بكلمة السرّ. ما عندكش؟ تحلّو توّا بكود يوصلك في SMS.</p>
        <label class="fld" data-fld="phone"><span>رقم التليفون</span>
          <span class="tel"><b>+216</b><input name="phone" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="11" placeholder="22 123 456" value="${auth.phone}" required></span>
          <em class="err"></em></label>
        <button class="go" type="submit"><span>كمّل</span>${use('i-arrow')}</button>
        <p class="au-alt">مازلت ما طلبتش؟ <a ${ORDER}>اطلب زيتونتك</a></p>
      </form>`,

    /* arriving with a request sent from this browser, just now or earlier: the door shows it, says what happens next,
       and leads into the space where it is followed: with the password when the number has an account, with an SMS
       code to open one otherwise. Nothing is asked before the request is safe with us */
    req: () => {
      const r = auth.req, st = auth.check.state, ok = r.status === 'confirmed', nm = first(r.client.name);
      const [tag, h1] = auth.sent === 'new' ? ['طلبك وصلنا', `يعطيك الصحّة يا ${nm}، <em>طلبك وصلنا!</em>`]
        : auth.sent === 'edit' ? ['تبديلك تسجّل', `تمّ يا ${nm}، <em>طلبك تبدّل</em>`]
        : ok ? ['طلبك تأكّد', `مبروك يا ${nm}، <em>طلبك تأكّد!</em>`]
        : ['طلبك عندنا', `أهلا ${nm}، <em>طلبك عندنا</em>`];
      const top = `${who()}<p class="au-found">${use('i-check')}${tag}</p>
        <h1>${h1}</h1>
        ${reqCard(r)}
        <p class="au-lead">${ok ? 'الخطوات الجاية في فضاءك: العقد، الإمضاء، الخلاص، ومن بعد الغراسة.' : 'نكلّموك في نهار ولا زوز على الرقم هذا باش نأكّدوه معاك. ما تخلّص حتى مليم قبل العقد.'}</p>`;
      const why = `تتبّع طلبك خطوة بخطوة${store.canEdit(r) ? '، تبدّل فيه قبل ما يتأكّد،' : ''} وتلقى زيتوناتك.`;
      if (st === 'login') return `<form class="au-f" data-f="login" novalidate>${hidden()}${top}
        <p class="au-next">${use('i-arrow')}<span><b>الخطوة الجاية: ادخل لفضاءك.</b> فيه ${why}</span></p>
        ${pwField('pw', 'كلمة السرّ', 'current-password')}
        ${remember()}
        <button class="go" type="submit"><span>ادخل لفضاءك</span>${use('i-arrow')}</button>
        <button type="button" class="au-link" data-a="forgot">نسيت كلمة السرّ؟</button>
      </form>`;
      return `<form class="au-f" data-f="reqgo" novalidate>${top}
        <p class="au-next">${use('i-arrow')}<span><b>الخطوة الجاية: حلّ فضاءك.</b> كود يوصلك في SMS، تختار كلمة سرّ، وفي دقيقة ${why}</span></p>
        <button class="go" type="submit"><span>حلّ فضاءك</span>${use('i-arrow')}</button>
        <a class="au-link" href="../">موش توّا، ارجع للموقع</a>
      </form>`;
    },

    login: () => `<form class="au-f" data-f="login" novalidate>${who()}${hidden()}
        <h1>${seenName() ? `مرحبا بيك من جديد، <em>${seenName()}</em>` : 'مرحبا بيك <em>من جديد</em>'}</h1>
        <p class="au-lead">دخّل كلمة السرّ متاعك.</p>
        ${pwField('pw', 'كلمة السرّ', 'current-password')}
        ${remember()}
        <button class="go" type="submit"><span>ادخل</span>${use('i-arrow')}</button>
        <button type="button" class="au-link" data-a="forgot">نسيت كلمة السرّ؟</button>
      </form>`,

    // the SMS code: it proves the phone is theirs, to open the account, to finish the one we opened, or for a new password
    otp: () => {
      const p = auth.purpose, c = auth.check, ph = ltr(G.phoneTxt(auth.phone)), r = seen(c.req), phIc = `<span class="au-ic">${ic('phone', 40)}</span>`;
      // a new account: with a request of theirs sent from this browser, we greet them by name; otherwise we start from zero
      const found = !r ? '' : r.status === 'confirmed' ? 'لقينا طلبك المأكّد' : r.status === 'rejected' ? '' : `لقينا طلبك ${ltr(r.id)}`;
      const T = {
        signup: r
          ? [found ? `<p class="au-found">${use('i-check')}${found}</p>` : phIc, `أهلا ${first(r.client.name)}! <em>نثبّتو من رقمك</em>`, `باش نحلّو حسابك، بعثنالك كود في SMS على ${ph}.`]
          : [phIc, 'نحلّو <em>حسابك</em>', `مرحبا بيك! باش نثبّتو إلّي الرقم متاعك، بعثنالك كود في SMS على ${ph}.`],
        claim: [`<span class="au-ic">${ic('phone', 40)}</span>`, seenName() ? `حسابك حاضر، <em>${seenName()}</em>` : 'حسابك <em>حاضر</em>', `ما ناقصو كان كلمة السرّ. باش نتأكّدو إلّي الرقم متاعك، بعثنالك كود في SMS على ${ph}.`],
        reset: [`<span class="au-ic">${ic('phone', 40)}</span>`, 'نختارو <em>كلمة سرّ جديدة</em>', `ولا يهمّك. بعثنالك كود في SMS على ${ph}.`],
      }[p];
      return `<form class="au-f" data-f="otp" novalidate>${who()}
        ${T[0]}
        <h1>${T[1]}</h1>
        <p class="au-lead">${T[2]} دخّل الستّة أرقام اللي فيه.</p>
        <p class="au-from">${use('i-sms')}<span>يوصلك SMS من <b dir="ltr">${esc(G.sms.FROM)}</b>، يبدا بـ «التاج الأخضر»</span></p>
        <div class="fld" data-fld="code">${otp()}<em class="err"></em></div>
        <button class="go" type="submit"><span>كمّل</span>${use('i-arrow')}</button>
        <div class="au-ask" id="auAgain">${againHTML()}</div>
        ${p === 'reset' ? '<button type="button" class="au-link" data-a="tologin">تفكّرت كلمة السرّ؟ <b>ادخل بيها</b></button>' : ''}
      </form>`;
    },

    // the phone is proven: now the password (and, for a new account, the request it opens)
    setpw: () => {
      const p = auth.purpose, c = auth.check, r = c.req;
      /* the name is always theirs to say: a request under this phone may have been typed by anyone, so its name is only
         what the box starts with (and they are greeted by it only when the request left from this browser) */
      const head = {
        signup: () => `${r
          ? `<h1>${seen(r) ? `أهلا ${first(r.client.name)}! ` : ''}<em>حلّ حسابك</em></h1>${r.status === 'rejected' ? '' : reqCard(r)}`
          : `<h1>آخر خطوة: <em>اسمك وكلمة سرّ</em></h1><p class="au-lead">اسمك باش نعرفوك كي نكلّموك، وكلمة السرّ باش تدخل بيها لفضاءك.</p>`}
        <label class="fld" data-fld="name"><span>اسمك ولقبك</span><input name="name" type="text" autocomplete="name" maxlength="60" value="${r ? esc(r.client.name) : ''}" required><em class="err"></em></label>`,
        claim: () => '<h1>آخر خطوة: <em>كلمة سرّ</em></h1><p class="au-lead">اختار كلمة سرّ، باش تدخل بيها لفضاءك المرّات الجاية.</p>',
        reset: () => '<h1>كلمة سرّ <em>جديدة</em></h1><p class="au-lead">اختار كلمة سرّ جديدة. القديمة ما عادش تخدم.</p>',
      }[p]();
      return `<form class="au-f" data-f="setpw" novalidate>${who()}${hidden()}
        <p class="au-found">${use('i-check')}رقمك تثبّت</p>
        ${head}
        ${pwField('pw', p === 'reset' ? 'كلمة السرّ الجديدة' : 'اختار كلمة سرّ', 'new-password')}
        ${meter()}
        ${remember()}
        <button class="go" type="submit"><span>${{ signup: 'حلّ حسابي', claim: 'سجّل وادخل', reset: 'بدّل وادخل' }[p]}</span>${use('i-arrow')}</button>
        <p class="au-fine">${use('i-lock')}ديما تدخل برقم تليفونك وكلمة السرّ هاذي. ما نطلبوهالك حتى مرّة، لا في التليفون لا في SMS.</p>
      </form>`;
    },

    // the number can't come in right now: the account is stopped, or too many wrong passwords
    info: () => {
      const c = auth.check, call = `<a class="go go-ghost" href="tel:+216${CALL}">${use('i-phone')}<span>كلّمنا</span></a>`;
      const I = {
        blocked: ['shield', 'الحساب هذا <em>موقوف</em>', 'وقّفناه مؤقتًا. كلّمنا ونحلّوه مع بعضنا.', call],
        // too many tries with this number in a short while (the server counts them): the way in opens again by itself
        wait: c.door ? ['hourglass', 'استنّى <em>شويّة</em>', 'حاولت برشا مرّات بالرقم هذا في وقت قصير، فوقّفنا شويّة باش نحميو حسابك. عاود بعد ربع ساعة.',
          `<button type="button" class="go go-ghost" data-a="change"><span>رجعت</span></button>`]
          : ['hourglass', 'استنّى <em>شويّة</em>', `حاولت برشا مرّات بكلمة سرّ غالطة، فوقّفنا الدخول بيها ${Math.max(1, Math.ceil((new Date(c.acc ? c.acc.waitUntil : 0) - Date.now()) / 60000))} دقايق، باش نحميو حسابك. نسيتها؟ نبعثولك كود في SMS وتختار وحدة جديدة.`,
            `<button type="button" class="go" data-a="forgot"><span>ابعثلي كود في SMS</span>${use('i-arrow')}</button><button type="button" class="go go-ghost" data-a="change"><span>رجعت</span></button>`],
      }[c.state];
      return `<div class="au-f au-info">${who()}
        <span class="au-ic">${ic(I[0], 40)}</span>
        <h1>${I[1]}</h1>
        <p class="au-lead">${I[2]}</p>
        <div class="au-acts">${I[3]}</div>
      </div>`;
    },
  };

  const authHTML = () => `<div class="au">
      <aside class="au-side" aria-hidden="true">
        <div class="au-bg"><i class="b1"></i><i class="b2"></i>${leaves(10)}</div>
        <a class="au-brand" href="../" tabindex="-1"><svg viewBox="0 0 100 70"><use href="#logo"/></svg><span lang="en">GREEN<br>CROWN</span></a>
        <div class="au-pitch">
          <h2>زيتوناتك، <em>في جيبك</em></h2>
          <ul><li>${use('i-check')}تتبّع طلبك خطوة بخطوة</li><li>${use('i-check')}شوف زيتوناتك في الضيعة</li><li>${use('i-check')}أخبار الغراسة والجني، أوّل بأوّل</li></ul>
        </div>
        <div class="au-art">
          <span class="au-glow"></span><span class="au-tree">${olive}</span><span class="au-ground"></span>
          <div class="au-fl f1">${ic('trees', 30)}<p><small>زيتوناتك</small><b>12 · القيروان</b></p></div>
          <div class="au-fl f2"><i>${use('i-check')}</i><p><b>عقدك حاضر</b><small>اختار موعد</small></p></div>
          <div class="au-fl f3">${ic('oil', 30)}<p><small>زيت في العام</small><b>18 – 24 كغ</b></p></div>
        </div>
      </aside>
      <main class="au-main" id="main">
        <a class="au-mbrand" href="../" aria-label="Green Crown · الصفحة الرئيسية"><svg viewBox="0 0 100 70" aria-hidden="true"><use href="#logo"/></svg><span lang="en">GREEN CROWN</span></a>
        <div class="au-card"><div class="au-step" id="auStep"></div></div>
        <p class="au-foot"><a href="../">${use('i-arrow')}ارجع للموقع</a><span>محتاج معاونة؟ <a href="tel:+216${CALL}">${ltr(G.phoneTxt(CALL))}</a></span></p>
      </main>
    </div>`;

  const renderAuth = (focus = true) => {
    if (!$('.au')) { app.innerHTML = authHTML(); document.title = 'ادخل لفضاءك · التاج الأخضر'; }
    const box = $('#auStep');
    box.innerHTML = steps[auth.step]();
    box.classList.remove('in'); void box.offsetWidth; box.classList.add('in');
    if (auth.note) { setErr(box.querySelector('form'), Object.keys(auth.note)[0], Object.values(auth.note)[0]); auth.note = ''; }
    if (focus) requestAnimationFrame(() => (box.querySelector('.otp input, input:not(.sr):not([type=checkbox]), .go') || box).focus({ preventScroll: true }));
  };

  const setErr = (f, k, msg) => {
    if (!f) return;
    const fl = f.querySelector(`[data-fld="${k}"]`);
    if (!fl) return;
    fl.classList.toggle('bad', !!msg);
    fl.querySelector('.err').textContent = msg || '';
    if (msg) { fl.classList.remove('shake'); void fl.offsetWidth; fl.classList.add('shake'); (fl.querySelector('input:not(.sr)') || fl).focus({ preventScroll: true }); }
  };
  const busy = (f, on, label) => {
    const b = f.querySelector('.go[type=submit]');
    if (!b) return;
    b.disabled = on; b.classList.toggle('busy', on); b.setAttribute('aria-busy', on);
    if (label) b.firstElementChild.textContent = label;
  };
  const wait = ms => new Promise(ok => setTimeout(ok, reduce ? 0 : ms));

  // what the number can do decides the next screen; opening or finishing an account starts with an SMS code
  const route = () => {
    const st = auth.check.state;
    auth.proof = '';
    if (st === 'error') { auth.step = 'phone'; auth.note = { phone: 'الاتصال تقطع. ثبّت من الإنترنت وعاود.' }; return renderAuth(); }
    if (st === 'signup' || st === 'claim') return startOtp(st);
    auth.step = st === 'login' ? 'login' : 'info';
    renderAuth();
  };
  const check = async f => {
    if (f) busy(f, true, 'نلوّجو…');
    await wait(450);
    auth.check = await A.check(auth.phone);
    route();
  };
  // the code boxes, and the SMS goes out at once (a code sent less than a minute ago still counts)
  const startOtp = purpose => {
    auth.purpose = purpose; auth.step = 'otp'; auth.proof = ''; auth.many = '';
    renderAuth();
    sendCode();
  };
  const paintAgain = () => { const b = $('#auAgain'); if (b) b.innerHTML = againHTML(); };
  const sendCode = async again => {
    const box = $('#auAgain');
    if (again && box) box.innerHTML = `<p class="au-again">${use('i-send')}<span>نبعثولك في كود جديد…</span></p>`;
    const res = await G.sms.send(auth.phone, 'code');
    if (!res.ok && res.why === 'none') { auth.check = await A.check(auth.phone); return route(); }
    if (!res.ok && res.why === 'many') auth.many = res.again;
    if (auth.step !== 'otp') return;
    paintAgain();
    // the code did not go out (no answer, or the SMS service is down): said under the boxes, with the way to ask again
    if (!res.ok && res.why === 'error' && $('#auAgain')) $('#auAgain').innerHTML = `<p class="au-again">${use('i-info')}<span>الكود ما تبعثش. عاود بعد شويّة.</span></p><button type="button" class="au-link au-resend" data-a="resend">${use('i-send')}<b>ابعثلي الكود من جديد</b></button>`;
    if (again && res.ok) { setErr($('form[data-f="otp"]'), 'code', ''); $$('.otp input').forEach(i => { i.value = ''; }); const f = $('.otp input'); if (f) f.focus({ preventScroll: true }); }
  };
  const tooMany = n => n <= 2 ? ` باقيلك ${many(n, 'محاولة وحدة', 'زوز محاولات', 'محاولات', 'محاولة')}.` : '';

  const authSubmit = async f => {
    const k = f.dataset.f;
    auth.remember = f.remember ? f.remember.checked : auth.remember;
    if (k === 'phone') {
      const p = clean(f.phone.value);
      if (!/^[2-9]\d{7}$/.test(p)) return setErr(f, 'phone', p ? 'الرقم التونسي فيه 8 أرقام.' : 'اكتب رقم تليفونك.');
      auth.phone = p;
      return check(f);
    }
    if (k === 'reqgo') return startOtp(auth.check.state === 'claim' ? 'claim' : 'signup');
    if (k === 'login') {
      const pw = f.pw.value;
      if (!pw) return setErr(f, 'pw', 'اكتب كلمة السرّ.');
      busy(f, true, 'ندخلو…');
      const res = await A.login(auth.phone, pw);
      if (!res.ok) {
        busy(f, false, 'ادخل');
        if (res.why === 'many') return setErr(f, 'pw', 'حاولت برشا مرّات. استنّى خمس دقايق وعاود، ولا اختار «نسيت كلمة السرّ؟».');
        if (res.why === 'error') return setErr(f, 'pw', 'الاتصال تقطع. ثبّت من الإنترنت وعاود.');
        if (res.why !== 'wrong') return check();
        return setErr(f, 'pw', `كلمة السرّ غالطة.${tooMany(res.left)}`);
      }
      S.start(auth.phone, auth.remember);
      return enter();
    }
    if (k === 'otp') {
      const code = $$('.otp input', f).map(i => i.value).join('');
      if (!/^\d{6}$/.test(code)) return setErr(f, 'code', 'الكود فيه 6 أرقام.');
      busy(f, true, 'نثبّتو…');
      const res = await G.sms.verifyCode(auth.phone, code);
      if (!res.ok) {
        busy(f, false, 'كمّل');
        $$('.otp input', f).forEach(i => { i.value = ''; });
        paintAgain();
        if (res.why === 'blocked') { auth.check = { state: 'blocked' }; auth.step = 'info'; return renderAuth(); }
        return setErr(f, 'code', {
          wrong: `الكود غالط.${tooMany(res.left)}`,
          tries: 'غلطت برشا مرّات، فالكود هذا ما عادش يخدم. اطلب كود جديد.',
          expired: 'الكود فات وقتو: يخدم 10 دقايق برك. اطلب كود جديد.',
          none: 'ما عندكش كود يخدم توّا. اطلب كود جديد.',
          many: 'جرّبت برشا أكواد. استنّى خمس دقايق وعاود.',
          error: 'الاتصال تقطع. ثبّت من الإنترنت وعاود.',
        }[res.why] || 'الكود غالط.');
      }
      // the phone is proven: its main request is now theirs to see, and an account with no name yet asks for it
      if ('req' in res) auth.check = { ...auth.check, req: res.req };
      if (res.purpose) auth.purpose = res.purpose;
      auth.proof = res.proof;
      smsHide();
      auth.step = 'setpw';
      return renderAuth();
    }
    if (k === 'setpw') {
      const pw = f.pw.value, p = auth.purpose, nm = f.elements.namedItem('name'), name = nm ? nm.value.trim().replace(/\s+/g, ' ') : '';
      if (nm && name.length < 2) return setErr(f, 'name', 'اكتب اسمك، باش نعرفوك.');
      if (!pwOk(pw)) return setErr(f, 'pw', 'كلمة السرّ: 8 حروف على الأقل، فيها أرقام وحروف.');
      busy(f, true, p === 'signup' ? 'نحلّو في حسابك…' : 'نسجّلو…');
      const res = p === 'signup' ? await A.signup(auth.phone, pw, auth.proof, { name }) : await A.resetPassword(auth.phone, pw, auth.proof);
      auth.proof = '';
      if (!res.ok) {
        // the proof ran out (15 minutes): a fresh code, and the same road
        if (res.why === 'proof') { auth.check = await A.check(auth.phone); auth.note = { code: 'طوّلت شويّة، فبعثنالك كود جديد.' }; return startOtp(p); }
        const again = { signup: 'حلّ حسابي', claim: 'سجّل وادخل', reset: 'بدّل وادخل' }[p];
        if (res.why === 'same') { busy(f, false, again); return setErr(f, 'pw', 'هاذي كلمة السرّ القديمة. اختار وحدة جديدة.'); }
        if (res.why === 'weak') { busy(f, false, again); return setErr(f, 'pw', 'كلمة السرّ هاذي ساهلة برشا. اختار وحدة أصعب.'); }
        if (res.why === 'error' || res.why === 'name') { busy(f, false, again); return setErr(f, res.why === 'name' ? 'name' : 'pw', res.why === 'name' ? 'اكتب اسمك، باش نعرفوك.' : 'الاتصال تقطع. ثبّت من الإنترنت وعاود.'); }
        return check();
      }
      S.start(auth.phone, auth.remember);
      await wait(300);
      return enter(p === 'signup' ? 'welcome' : p);
    }
  };

  /* ═════════════════ the space ═════════════════ */
  const navHTML = () => Object.entries(VIEWS).map(([k, [t, i]]) => {
    const n = k === 'news' ? unreadNews().length : k === 'messages' ? unreadAsks().length : 0;
    return `<a class="nv${view === k ? ' on' : ''}" href="#${k}"${view === k ? ' aria-current="page"' : ''}>${use(i)}<span>${t}</span>${n ? `<b>${n}</b>` : ''}</a>`;
  }).join('');
  const shellHTML = () => `<div class="sp">
      <aside class="sp-side">
        <a class="sp-brand" href="../"><svg viewBox="0 0 100 70" aria-hidden="true"><use href="#logo"/></svg><span><b lang="en">GREEN CROWN</b><small>فضاء الحرفاء</small></span></a>
        <nav class="sp-nav" id="nav" aria-label="فضاءك"></nav>
        <a class="sp-more" ${NEW}></a>
        <div class="sp-me" id="meBox"></div>
      </aside>
      <div class="sp-main">
        <header class="sp-top">
          <a class="sp-mbrand" href="../" aria-label="Green Crown · الصفحة الرئيسية"><svg viewBox="0 0 100 70" aria-hidden="true"><use href="#logo"/></svg></a>
          <p class="sp-ttl" id="ttl"></p>
          <a class="sp-bell" href="#news" aria-label="الأخبار">${use('i-bell')}<b id="bellN" hidden></b></a>
          <a class="sp-av" href="#profile" aria-label="حسابي" id="av"></a>
        </header>
        <main class="sp-view" id="view" tabindex="-1"></main>
      </div>
      <nav class="sp-tabs" id="tabs" aria-label="فضاءك"></nav>
    </div>`;
  const chrome = () => {
    $('#nav').innerHTML = navHTML();
    $('#tabs').innerHTML = navHTML();
    const ini = esc(String(me.name).trim().charAt(0));
    $('#meBox').innerHTML = `<i>${ini}</i><div><b dir="auto">${esc(me.name)}</b><small dir="ltr">${esc(G.phoneTxt(me.phone))}</small></div><button type="button" data-a="logout" aria-label="اخرج" title="اخرج">${use('i-out')}</button>`;
    $('#av').textContent = String(me.name).trim().charAt(0);
    $('.sp-more').innerHTML = `${use('i-plus')}<span>${newWord()}</span>`;
    const n = unreadNews().length, bell = $('#bellN');
    bell.hidden = !n; bell.textContent = n;
    $('#ttl').textContent = VIEWS[view][0];
    document.title = `${VIEWS[view][0]} · فضاءك · التاج الأخضر`;
  };

  /* ───────── home ───────── */
  const greet = () => { const h = new Date().getHours(); return h < 5 ? 'تصبح على خير' : h < 12 ? 'صباح الخير' : h < 18 ? 'نهارك زين' : 'مساء الخير'; };
  const b = (label, attrs, cls = 'b-leaf', icon = 'i-arrow') => attrs.startsWith('href')
    ? `<a class="b ${cls}" ${attrs}><span>${label}</span>${use(icon)}</a>`
    : `<button type="button" class="b ${cls}" ${attrs}><span>${label}</span>${use(icon)}</button>`;

  // what the client does next, said plainly, with the one button that does it
  const nextFor = r => {
    const s = G.nextStep(r), t = G.totals(r.order), st = r.steps || {};
    if (!s) {
      const m = Math.max(0, Math.floor((Date.now() - new Date(st.planted)) / (30.4 * 864e5)));
      return { k: 'grow', kick: 'زيتوناتك في الأرض', big: 'زيتوناتك <em>تكبر</em>',
        lead: `تغرسو ${G.dateTxt(st.planted)}${m ? `، وعمرهم توّا ${many(m, 'شهر', 'شهرين', 'شهور', 'شهر')}` : ''}. أوّل جني متوقّع ${G.harvest(r.order.type)}. الأخبار من الضيعة توصلك هنا.`,
        act: b('شوف زيتوناتك', 'href="#trees"') + b('زور الضيعة', 'data-a="visit"', 'b-glass', 'i-pin') };
    }
    if (s.k === 'contract') return { k: 'contract', kick: 'نخدمو عليه توّا', big: 'نحضّرو في <em>عقدك</em>',
      lead: 'كي يكون العقد حاضر، نعلموك هنا وتختار وين ووقتاش تمضيه. ما عندك حتى شي تعملو توّا.',
      act: b('عندك سؤال؟', 'data-a="question"', 'b-glass', 'i-chat'), wait: true };
    if (s.k === 'signed') {
      // the appointment they chose stands until the contract is signed, whether its message is still open or we answered and closed it
      const q = Q.lastFor(r.id, 'sign'), open = !!q && q.status === 'open';
      if (q) return { k: 'signed', kick: 'موعد الإمضاء', big: open ? 'موعدك <em>وصلنا</em>' : 'موعدك <em>مسجّل</em>',
        lead: `${esc(G.PLACES[q.data.office])} · ${dayTxt(q.data.day)} · ${SLOTS[q.data.slot]}. ${open ? 'نكلّموك باش نأكّدوه.' : 'نستنّاوك.'} جيب معاك بطاقة التعريف.`,
        act: b('بدّل الموعد', 'data-a="sign"', 'b-glass', 'i-cal') + b('شوف الرسالة', `href="#messages/${q.id}"`, 'b-glass', 'i-chat'), wait: true };
      return { k: 'signed', kick: 'الخطوة الجاية', big: 'عقدك <em>حاضر!</em>',
        lead: 'اختار المكتب والنهار اللي يناسبوك، وتعدّى تمضي. يلزمك بطاقة التعريف برك، والإمضاء ياخذ ربع ساعة.',
        act: b('اختار موعد', 'data-a="sign"', 'b-leaf', 'i-cal'), go: true };
    }
    if (s.k === 'paid') {
      const q = Q.openFor(r.id, 'paid');
      if (q) return { k: 'paid', kick: 'الخلاص', big: 'نثبّتو في <em>خلاصك</em>',
        lead: `قلتلنا خلّصت ${esc(G.PAYS[q.data.method] || '')} نهار ${dayTxt(q.data.day)}. كي نثبّتو، تتبدّل الحالة هنا وحدها.`,
        act: b('شوف الرسالة', `href="#messages/${q.id}"`, 'b-glass', 'i-chat'), wait: true };
      return { k: 'paid', kick: 'الخطوة الجاية', big: `باقي <em>الخلاص</em>`,
        lead: `العام الأوّل: <b>${G.dt(t.first)}</b> (كلفة المشاركة والرعاية). تخلّص في المكتب ولا بتحويل بنكي، والتفاصيل في عقدك. كي تخلّص، علّمنا.`,
        act: b('خلّصت', 'data-a="paid"', 'b-leaf', 'i-check') + b('كيفاش نخلّص؟', 'data-a="howpay"', 'b-glass', 'i-info'), go: true };
    }
    const d = daysTo(G.SEASON);
    return { k: 'planted', kick: 'كل شي واضح', big: `زيتوناتك <em>محجوزة</em>`,
      lead: `خلاصك وصل، والعقد ممضي. زيتوناتك تتغرس في موسم ${G.PLANT}${d ? `: باقي <b>${G.num(d)}</b> يوم` : ''}. نعلموك نهار الغراسة.`,
      act: b('زور الضيعة', 'data-a="visit"', 'b-leaf', 'i-pin') + b('شوف زيتوناتك', 'href="#trees"', 'b-glass'), wait: true };
  };

  // r: the request the hero talks about (none yet: no tag on the sprout)
  const growArt = (r, k) => {
    const lvl = { start: 1, review: 1, contract: 1, signed: 2, paid: 3, planted: 4, grow: 5 }[k];
    return `<div class="gr gr-${lvl}" aria-hidden="true">
        <span class="gr-sun"></span><span class="gr-ring r1"></span><span class="gr-ring r2"></span>
        <span class="gr-plant">${lvl >= 5 ? olive : sprout}</span><span class="gr-soil"></span>
        ${r ? `<span class="gr-tag">${use('i-tree')}${G.olives(r.order.qty)}</span>` : ''}
      </div>`;
  };

  // the whole road, from the request to the first harvest; with no request yet (r null), it starts at sending one
  const journey = r => {
    const st = (r && r.steps) || {}, ok = !!r && r.status === 'confirmed';
    const conf = r && r.history.filter(e => e.kind === 'status' && e.to === 'confirmed').pop();
    // the account can come before the request, between the request and its confirmation, or after: the first steps follow the dates
    const when = n => n.at ? +new Date(n.at) : Infinity;
    const head = [
      { t: r ? 'طلبت' : 'ابعث طلبك', at: r ? r.created : '' },
      { t: 'تأكّد', at: ok ? (conf ? conf.at : r.created) : '', soon: r ? 'نراجعو فيه' : '' },
      { t: 'حلّيت حسابك', at: me.created },
    ].sort((a, b) => when(a) - when(b) || 0);
    const N = [
      ...head,
      ...G.STEPS.map(s => ({ t: { contract: 'العقد حاضر', signed: 'مضيت', paid: 'خلّصت', planted: 'تغرسو' }[s.k], at: st[s.k] || '', i: s.i })),
      { t: 'أوّل جني', at: '', far: r ? G.harvest(r.order.type) : '' },
    ];
    const now = N.findIndex(n => !n.at);
    return `<section class="card jr" aria-label="الطريق متاع طلبك">
        <header class="card-h"><h2>${use('i-tree')}الطريق متاع زيتوناتك</h2>${r ? `<p class="jr-x"><button type="button" class="card-more" data-a="story">شنوّة صار؟ ${use('i-arrow')}</button><span class="pill">${ltr(r.id)}</span></p>` : ''}</header>
        <ol class="jr-l" style="--p:${Math.max(0, now) / (N.length - 1)}">${N.map((n, i) => {
          const s = n.at ? 'ok' : i === now ? 'now' : 'todo';
          return `<li class="j-${s}"${s === 'now' ? ' aria-current="step"' : ''}><i>${s === 'ok' ? use('i-check') : i + 1}</i><b>${n.t}</b><small>${n.at ? G.dateTxt(n.at, { day: 'numeric', month: 'short' }) : n.far || (s === 'now' ? n.soon || 'الجاي' : '')}</small></li>`;
        }).join('')}</ol>
      </section>`;
  };

  /* the story of a request: everything that happened on it, the newest first. What we did, what the client did, and
     their messages about it, each with its day. The admin's own notes stay with the admin (kind 'note', and the note on a
     status or an edit); a step marked by mistake and taken back leaves no trace. Said to the client, not about them */
  const WHY = {                                                      // the admin's reasons, as we say them to the client
    'الحريف طلب': 'كيما طلبت', 'تصحيح منّا': 'تصحيح منّا', 'توفّر الشجر': 'على حساب الشجر المتوفّر',
    'الحريف حب يبطّل': 'سكّرناه كيما طلبت.', 'ما نجمناش نتّصلو بيه': 'كلّمناك وما نجمناش نوصلولك.', 'الشجر ما يكفيش': 'الشجر المتوفّر ما يكفيش للطلب هذا توّا.', 'معلومات غالطة': 'المعلومات اللي فيه ما كانتش صحيحة.',
  };
  const STEP_SAY = { contract: 'عقدك حاضر', signed: 'العقد تمضى', paid: 'خلاصك وصل', planted: 'زيتوناتك تغرسو' };
  const ASK_SAY = { sign: 'بعثت موعد الإمضاء', paid: 'علّمتنا إلّي خلّصت', mode: 'طلبت تبدّل كيفاش تاخو نصيبك', visit: 'طلبت تزور الضيعة', question: 'بعثتلنا سؤال' };
  const story = r => {
    const out = [];
    let back = false;                                                // confirmed or closed once already: a review after that is a way back
    r.history.forEach(e => {
      const ch = (e.changes || []).map(c => ({ l: G.FIELDS[c.k] ? G.FIELDS[c.k].l : '', from: YOU[c.from] || c.from, to: YOU[c.to] || c.to }));
      if (e.kind === 'created') out.push({ at: e.at, me: true, i: use('i-send'), t: 'بعثت طلبك' });
      else if (e.kind === 'status' && e.to === 'review') out.push({ at: e.at, i: use('i-eye'), t: back ? 'طلبك رجع للمراجعة' : 'بدينا نراجعو في طلبك', b: back ? 'نثبّتو في حاجة معاك، ونرجعولك.' : '' });
      else if (e.kind === 'status' && e.to === 'confirmed') { back = true; out.push({ at: e.at, ok: true, i: use('i-check'), t: 'طلبك تأكّد', b: 'كلّمناك، وتأكّد كل شي.' }); }
      else if (e.kind === 'status' && e.to === 'rejected') { back = true; out.push({ at: e.at, off: true, i: use('i-x'), t: 'الطلب تسكّر', b: WHY[e.reason] || '' }); }
      else if (e.kind === 'edit' && ch.length) out.push({ at: e.at, me: e.by === 'client', i: use('i-edit'), t: e.by === 'client' ? 'بدّلت في طلبك' : `بدّلنا في طلبك${WHY[e.reason] ? `، ${WHY[e.reason]}` : ''}`, ch });
      else if (e.kind === 'account') out.push({ at: e.at, me: e.by === 'client', i: use('i-user'), t: e.by === 'client' ? 'حلّيت حسابك' : 'حلّينالك حساب', b: e.by === 'client' ? '' : 'باش تتبّع طلبك من هنا.' });
      else if (e.kind === 'step' && e.undo) { const i = out.map(x => x.step).lastIndexOf(e.step); if (i >= 0) out.splice(i, 1); }
      else if (e.kind === 'step' && STEP_SAY[e.step]) out.push({ at: e.at, ok: true, step: e.step, i: ic(G.STEPS.find(s => s.k === e.step).i, 24), t: STEP_SAY[e.step], b: [e.reason, e.note].filter(Boolean).join('\n') });
    });
    myAsks().filter(q => q.req === r.id).forEach(q => out.push({ at: q.at, me: true, q, i: ic((G.ASKS[q.kind] || G.ASKS.question).i, 24), t: ASK_SAY[q.kind] || (G.ASKS[q.kind] || {}).t || '' }));
    return out.map((x, n) => ({ ...x, n })).sort((a, b) => new Date(b.at) - new Date(a.at) || b.n - a.n);
  };
  // the first line is today: what the home's hero says, and whose turn it is
  const storyHTML = r => {
    const year = new Date().getFullYear(), when = at => `${G.dateTxt(at, new Date(at).getFullYear() === year ? { day: 'numeric', month: 'long' } : undefined)} · ${G.timeTxt(at)}`;
    const ltrIf = v => /[؀-ۿ]/.test(v) ? '' : ' dir="ltr"';   // a phone number, an email or a tree's place reads left to right, here too
    const nx = r.status === 'rejected' ? null : store.isOpen(r) ? waitFor(r) : nextFor(r);
    const now = nx ? `<li class="sy-i sy-now"><i class="sy-n"></i><div class="sy-c"><p class="sy-h"><b>توّا: ${nx.big}</b></p>
          <p class="sy-b">${nx.go ? 'الخطوة الجاية عندك إنت.' : nx.k === 'grow' ? 'زيتوناتك في الأرض. الأخبار من الضيعة توصلك في «الأخبار».' : 'الخطوة الجاية عندنا إحنا، ونعلموك هنا.'}</p></div></li>` : '';
    return `<ol class="sy">${now}${story(r).map(x => `<li class="sy-i${x.me ? ' sy-me' : ''}${x.ok ? ' sy-ok' : ''}${x.off ? ' sy-off' : ''}">
        <i class="sy-n">${x.i}</i>
        <div class="sy-c"><p class="sy-h"><b>${x.t}</b><time datetime="${x.at}">${x.me ? 'إنت' : 'إحنا'} · ${when(x.at)}</time></p>
          ${x.b ? `<p class="sy-b">${esc(x.b)}</p>` : ''}
          ${x.ch ? `<ul class="sy-ch">${x.ch.map(c => `<li><span>${c.l}</span><s${ltrIf(c.from)}>${esc(c.from)}</s><i aria-hidden="true">←</i><b${ltrIf(c.to)}>${esc(c.to)}</b></li>`).join('')}</ul>` : ''}
          ${x.q ? `${askCtx(x.q) ? `<p class="sy-ctx">${askCtx(x.q)}</p>` : `<p class="sy-b sy-clip">${esc((x.q.thread[0] || {}).text)}</p>`}
            <p class="sy-q">${stChip(x.q)}${Q.unread(x.q, 'client') ? '<em>جاوبناك</em>' : ''}<a href="#messages/${x.q.id}">شوف الرسالة ${use('i-arrow')}</a></p>` : ''}
        </div></li>`).join('')}</ol>`;
  };

  const tiles = r => {
    const o = r.order, t = G.totals(o), st = r.steps || {};
    const grow = st.planted
      ? { l: 'عمر زيتوناتك', v: `${Math.max(0, Math.floor((Date.now() - new Date(st.planted)) / 864e5))}`, u: 'يوم', i: 'sapling' }
      : { l: 'باقي على الغراسة', v: `${daysTo(G.SEASON)}`, u: 'يوم', i: 'calendar' };
    const T = [
      { l: 'زيتوناتك', v: o.qty, u: G.TYPES[o.type].short, i: 'trees' },
      grow,
      { l: 'أوّل جني متوقّع', v: G.harvest(o.type), u: 'موسم', i: 'branch', raw: true },
      { l: 'زيت في العام', v: `${G.kg(t.oil[0])} – ${G.kg(t.oil[1])}`, u: 'كغ وقت النضج', i: 'oil', raw: true },
    ];
    return `<section class="tiles">${T.map((x, i) => `<div class="tile" style="--i:${i}">${ic(x.i, 34)}<p><small>${x.l}</small><b>${x.raw ? `<span dir="ltr">${x.v}</span>` : `<span data-count="${x.v}">${G.num(+x.v)}</span>`}</b><span>${x.u}</span></p></div>`).join('')}</section>`;
  };

  const newsItem = (u, mini) => {
    const K = G.NEWS[u.kind] || G.NEWS.news, isNew = fresh.has(u.id) || (mini && !(me.read || []).includes(u.id));
    return `<article class="nw-i k-${u.kind}${isNew ? ' new' : ''}">
        <span class="nw-ic">${ic(K.i, mini ? 26 : 30)}</span>
        <div><p class="nw-m"><span>${K.t}</span>${u.to === 'all' ? '' : '<span class="nw-you">ليك إنت</span>'}<time datetime="${u.at}">${G.rel(u.at)}</time>${isNew ? '<em>جديد</em>' : ''}</p>
          <h3>${esc(u.title)}</h3>${mini ? '' : `<p class="nw-b">${esc(u.body)}</p>`}</div>
      </article>`;
  };

  /* before any confirmed request: with one in review, we say so and call them; with none yet, the one thing to do is send it.
     The same hero as the steps after, so the road looks the same from the first day */
  const waitFor = r => {
    const back = r.history.some(e => e.kind === 'status' && e.to === 'confirmed'), ph = ltr(G.phoneTxt(r.client.phone));
    const last = r.history[r.history.length - 1], mineEdit = last.kind === 'edit' && last.by === 'client', can = store.canEdit(r);
    const what = `${ltr(r.id)}: ${G.olives(r.order.qty)}`;
    return { k: 'review', kick: 'الخطوة الجاية: نكلّموك', wait: true,
      big: mineEdit ? 'طلبك <em>تبدّل</em>' : back ? 'نثبّتو في <em>طلبك</em>' : r.status === 'new' ? 'طلبك <em>وصلنا</em>' : 'طلبك <em>في المراجعة</em>',
      lead: `${mineEdit ? `سجّلنا تبديلك في طلبك ${what}.` : back ? 'طلبك رجع للمراجعة: نثبّتو في حاجة معاك.' : r.status === 'new' ? `وصلنا طلبك ${what}.` : `نراجعو في طلبك ${what}.`} نكلّموك قريب على ${ph} باش نأكّدوه معاك، والعقد يظهر هنا وحدو.${can ? ' حتى لوقتها، تنجم تبدّل فيه اللي تحب. كي يتأكّد، ما عادش يتبدّل.' : ''}`,
      act: (can ? b('بدّل طلبك', `${ORDER} data-edit="${r.id}"`, 'b-leaf', 'i-edit') : '') + b('عندك سؤال؟', 'data-a="question"', can ? 'b-glass' : 'b-leaf', 'i-chat') };
  };
  const startFor = () => {
    const shut = mine().find(x => x.status === 'rejected');
    return { k: 'start', kick: 'الخطوة الجاية', go: true, big: `ابعث <em>طلبك</em>`,
      lead: `${shut ? `طلبك ${ltr(shut.id)} تسكّر، أما الباب مازال محلول. ` : 'حسابك حاضر. '}اختار قدّاش من زيتونة، النوع والمدّة، وابعث طلبك في دقيقتين. نكلّموك باش نأكّدو معاك، وتتبّع كل شي من هنا.`,
      act: b('ابعث طلبك', NEW) + b('عندك سؤال؟', 'data-a="question"', 'b-glass', 'i-chat') };
  };
  // a request we closed, opened from «طلباتي»: said plainly, with the way to send another
  const shutFor = r => ({ k: 'start', kick: 'الطلب هذا تسكّر', wait: true, big: 'طلبك <em>تسكّر</em>',
    lead: `ما كمّلناش الطلب ${ltr(r.id)}. الباب مازال محلول: ابعث طلب جديد وقت ما تحب، ولا اسألنا ونشوفو مع بعضنا.`,
    act: b('ابعث طلب جديد', NEW) + b('شنوّة صار؟', 'data-a="story"', 'b-glass', 'i-clock') + b('عندك سؤال؟', 'data-a="question"', 'b-glass', 'i-chat') });

  /* the client's requests, in one row at the top of the home: each is a tab, and the whole home follows the one picked.
     At the end of the row, outside what scrolls so it is always in view, the button that starts another request.
     A request whose next move is the client's (a contract to sign, a payment to make) says so: «دورك» */
  const reqTabs = r => {
    const L = mine().filter(x => x.status !== 'rejected' || (r && x.id === r.id)).sort((a, b) => new Date(a.created) - new Date(b.created));
    if (!L.length) return '';
    return `<div class="sw-w"><nav class="sw" aria-label="طلباتك">${L.map(x => `<a href="#home/${x.id}"${r && x.id === r.id ? ' aria-current="true"' : ''}>
          <i class="sw-d d-${standCls(x)}" aria-hidden="true"></i><span><b>${G.olives(x.order.qty)}</b><small>${stand(x)}</small></span>${ltr(x.id)}${x.status === 'confirmed' && needsMe(x) ? '<em class="sw-me">دورك</em>' : ''}</a>`).join('')}</nav>
        <a class="sw-new" ${NEW} aria-label="طلب جديد">${use('i-plus')}<span><i>طلب </i>جديد</span></a></div>`;
  };

  /* the request itself, where it is followed: what was chosen, what the first year costs, the last change, and, until we
     confirm it, the button that changes it. Once confirmed it is locked, and says so: it is what the contract is made from */
  const YOU = { 'نختاروهملو': 'نختاروهملك', 'اختارهم بروحو': 'تختارهم بروحك' };   // the admin's words for a choice, said to the client
  const orderBox = r => {
    const o = r.order, t = G.totals(o), st = r.steps || {}, can = store.canEdit(r);
    const pl = G.trees(r).map(x => x.place).filter(Boolean);
    const ed = r.history.filter(e => e.kind === 'edit' && (e.changes || []).length).pop();
    const row = (icon, l, v, s = '') => `<li>${ic(icon, 30)}<span><small>${l}</small><b>${v}</b>${s ? `<em>${s}</em>` : ''}</span></li>`;
    return `<section class="card ob" id="req" aria-label="طلبك ${r.id} بالتفصيل">
        <p class="ob-paper" aria-hidden="true"><svg viewBox="0 0 100 70"><use href="#logo"/></svg><b lang="en">GREEN CROWN</b><span>وصل طلب مشاركة · ${G.dateTxt(r.created)}</span></p>
        <header class="card-h"><h2>${use('i-info')}طلبك بالتفصيل</h2><p class="ob-tags"><span class="qs qs-${standCls(r)}">${stand(r)}</span><span class="pill">${ltr(r.id)}</span></p></header>
        <div class="ob-g">
          <ul class="ob-rows">
            ${row('trees', 'العدد', G.olives(o.qty))}
            ${row('sapling', 'النوع', G.TYPES[o.type].t, `أوّل جني ${G.harvest(o.type)}`)}
            ${row('calendar', 'المدّة', `${G.years(o.term)} إنتاجية`)}
            ${row('pin', 'الاختيار', o.pick === 'self' ? 'اخترتهم بروحك' : 'نختاروهملك', o.pick === 'self' ? `<span dir="ltr">${pl.length > 6 ? `${pl.slice(0, 6).join(' ')} +${pl.length - 6}` : pl.join(' ')}</span>` : 'بحذا بعضهم في الضيعة')}
            ${row(G.MODES[o.mode].i, 'الإنتاج', G.MODES[o.mode].t)}
            ${row('oil', 'زيت في العام', `${G.kg(t.oil[0])} – ${G.kg(t.oil[1])} كغ`, 'وقت النضج · موش مضمون')}
          </ul>
          <div class="ob-cost">
            <p class="ob-big"><small>العام الأوّل</small><b>${G.dt(t.first)}</b></p>
            <p class="ob-ln"><span>كلفة المشاركة<small>مرّة برك · ${G.num(o.qty)} × ${G.dt(t.p)}</small></span><b>${G.dt(t.price)}</b></p>
            <p class="ob-ln"><span>الرعاية<small>كل عام · ${G.num(o.qty)} × ${G.dt(t.c)}</small></span><b>${G.dt(t.care)}</b></p>
            <p class="ob-note">${use(st.paid ? 'i-check' : 'i-info')}${st.paid ? `خلاصك وصل ${G.dateTxt(st.paid)}.` : st.contract ? 'الكلفة هاذي هي اللي في عقدك.' : 'ما تخلّص شي قبل العقد. الكلفة النهائية تتثبّت فيه.'}</p>
          </div>
        </div>
        ${ed ? `<p class="ob-ed">${use('i-edit')}<span><b>${ed.by === 'client' ? 'آخر تبديل منّك' : 'بدّلناه معاك'}</b> ${G.rel(ed.at)}: ${ed.changes.map(c => `${G.FIELDS[c.k] ? G.FIELDS[c.k].l : ''} <s${dirOf(YOU[c.from] || c.from)}>${esc(YOU[c.from] || c.from)}</s> ← <b${dirOf(YOU[c.to] || c.to)}>${esc(YOU[c.to] || c.to)}</b>`).join('، ')}</span></p>` : ''}
        <footer class="ob-f">
          <p>بعثتو ${G.dateTxt(r.created)} · باسم ${esc(r.client.name)}${can || r.status === 'rejected' ? '' : `<span class="ob-ask"> · ${r.status === 'confirmed' ? 'تأكّد معاك، وما عادش يتبدّل' : 'رجع للمراجعة: التبديل يتعمل معانا في التليفون'}</span>`}</p>
          ${can ? b('بدّل طلبك', `${ORDER} data-edit="${r.id}"`, 'b-ghost', 'i-edit') : ''}
          ${b('احفظ الوصل', 'data-a="print"', 'b-ghost', 'i-print')}
        </footer>
      </section>`;
  };

  const homeHTML = () => {
    const r = selReq(), shut = !!r && r.status === 'rejected', wait = !!r && store.isOpen(r);
    const nx = !r ? startFor() : shut ? shutFor(r) : wait ? waitFor(r) : nextFor(r), news = myNews().slice(0, 3);
    return `${reqTabs(r)}
      <section class="hm-hero k-${nx.k}${nx.go ? ' is-go' : ''}">
        <div class="hm-bg" aria-hidden="true"><i class="b1"></i><i class="b2"></i>${leaves(7)}</div>
        <div class="hm-say">
          <p class="hm-hi">${greet()}، ${first(me.name)}</p>
          <p class="hm-kick">${nx.go ? '<i></i>' : use(nx.wait ? 'i-clock' : 'i-spark')}${nx.kick}</p>
          <h1>${nx.big}</h1>
          <p class="hm-lead">${nx.lead}</p>
          <div class="hm-act">${nx.act}</div>
        </div>
        ${growArt(r, nx.k)}
      </section>
      ${wait ? orderBox(r) : ''}
      ${shut ? '' : journey(r)}
      ${r && !shut && !wait ? tiles(r) : ''}
      ${r && !wait ? orderBox(r) : ''}
      <div class="hm-cols">
        <section class="card">
          <header class="card-h"><h2>${use('i-bell')}آخر الأخبار</h2><a class="card-more" href="#news">الكل ${use('i-arrow')}</a></header>
          <div class="nw-l mini">${news.length ? news.map(u => newsItem(u, true)).join('') : '<p class="none">مازال ما فمّا حتى خبر.</p>'}</div>
        </section>
        <section class="card qa">
          <header class="card-h"><h2>${use('i-spark')}نعاونوك في حاجة؟</h2></header>
          <div class="qa-g">
            <button type="button" data-a="visit">${ic('pin', 34)}<b>زور الضيعة</b><small>بموعد، نهار السبت</small></button>
            <button type="button" data-a="question">${ic('hand', 34)}<b>اسألنا</b><small>نجاوبوك هنا</small></button>
            <a ${NEW}>${ic('sapling', 34)}<b>${newWord()}</b><small>لعايلتك ولا ليك</small></a>
            <a href="tel:+216${CALL}">${ic('phone', 34)}<b>كلّمنا</b><small dir="ltr">${G.phoneTxt(CALL)}</small></a>
          </div>
        </section>
      </div>`;
  };

  /* ───────── the trees ───────── */
  // how the share comes is chosen per request: with several confirmed ones, each has its row and its own button
  const modeRows = () => `<section class="card mds">
        <header class="card-h"><h2>${use('i-spark')}كيفاش تاخو نصيبك</h2><span class="pill">كل طلب وحدو</span></header>
        <ul class="md-l">${confirmed().map(x => {
          const q = Q.openFor(x.id, 'mode'), M = G.MODES[x.order.mode];
          return `<li>${ic(M.i, 30)}<span class="md-t"><b>${M.t}</b><small>${ltr(x.id)} · ${G.olives(x.order.qty)}</small>${q ? `<em>${use('i-clock')}طلبت تبدّلها لـ «${G.MODES[q.data.to].t}». نثبّتو ونجاوبوك.</em>` : ''}</span>
            ${q ? `<a class="b b-ghost" href="#messages/${q.id}"><span>شوف الطلب</span>${use('i-arrow')}</a>` : `<button type="button" class="b b-ghost" data-a="mode" data-pick="${x.id}"><span>بدّل الطريقة</span>${use('i-edit')}</button>`}</li>`;
        }).join('')}</ul>
      </section>`;

  const treesHTML = () => {
    const T = myTrees(), r = curReq();
    if (!T.length || !r) {
      const p = open()[0];
      return `<header class="vw-h"><h1>زيتوناتي</h1></header><div class="card none-big">${sprout}${p
        ? `<b>زيتوناتك يظهرو هنا كي يتأكّد طلبك.</b><p>طلبك ${ltr(p.id)} ${p.status === 'new' ? 'وصلنا' : 'في المراجعة'}: ${G.olives(p.order.qty)}. نكلّموك باش نأكّدوه.</p>${b('شوف طلبك', `href="#home/${p.id}"`)}`
        : `<b>مازلت ما طلبتش زيتونات</b><p>ابعث طلبك، وكي يتأكّد تلقى زيتوناتك هنا، كل وحدة ببلاصتها في الضيعة.</p>${b('ابعث طلبك', NEW)}`}</div>`;
    }
    // out: the trees we gave, in the plots after A – E (their places come with the planting). The map is drawn when one of theirs is on it
    const mineNo = new Map(T.map(t => [t.no, t])), out = T.filter(t => !t.plot), onPlot = out.length < T.length, planted = T.filter(t => t.planted).length, busy = store.held();
    const held = t => !!(t.r.steps || {}).paid, allHeld = T.every(held);
    const st = t => t.planted ? 'مغروسة' : held(t) ? 'محجوزة' : 'مأكّدة';
    const types = [...new Set(confirmed().map(x => G.TYPES[x.order.type].t))].join(' و');
    const q = Q.openFor(r.id, 'mode'), M = G.MODES[r.order.mode];
    const shown = allTrees ? T : T.slice(0, 24), name = t => (me.names || {})[t.no];
    return `<header class="vw-h">
        <div><h1>زيتوناتي</h1><p>${G.olives(T.length)} · ${types} · ضيعة القيروان</p></div>
        <div class="vw-chips"><span class="pill ok">${use('i-tree')}${planted ? `${G.num(planted)} مغروسة` : allHeld ? `محجوزة · الغراسة في ${G.PLANT}` : 'مأكّدة · تتحجز كي تخلّص'}</span></div>
      </header>
      ${onPlot ? `<section class="card plot">
        <header class="card-h"><h2>${use('i-pin')}بلايصهم في القطعة</h2>
          <p class="lgd"><span class="l-me">زيتوناتك</span><span class="l-tk">محجوزة لغيرك</span><span class="l-fr">فارغة</span></p></header>
        <div class="pl-wrap"><div class="pl" style="--c:${G.COLS}">
          <span></span>${Array.from({ length: G.COLS }, (_, i) => `<span class="pl-n">${i + 1}</span>`).join('')}
          ${[...G.ROWS].map(row => `<span class="pl-r">${row}</span>${G.PLOT.filter(p => p.row === row).map(p => {
            const t = mineNo.get(p.no);
            return t ? `<button type="button" class="pc me${t.planted ? ' up' : ''}" data-tree="${t.no}" style="--d:${(p.i % 12) * 30 + Math.floor(p.i / 12) * 60}ms" aria-label="زيتونتك ${G.treeName(p)}${name(t) ? ` · ${esc(name(t))}` : ''}">${t.planted ? olive : sprout}</button>`
              : `<span class="pc ${p.taken || busy.has(p.i) ? 'tk' : 'fr'}"></span>`;
          }).join('')}`).join('')}
        </div></div>
        ${out.length ? `<p class="pl-out">${use('i-info')}${many(out.length, 'زيتونة وحدة', 'زوز زيتونات', 'زيتونات', 'زيتونة')} في القطعة الجاية، وبلاصتها تتحدّد وقت الغراسة.</p>` : ''}
      </section>` : `<section class="card plot">
        <header class="card-h"><h2>${use('i-pin')}بلايصهم في الضيعة</h2></header>
        <p class="pl-out">${use('i-info')}زيتوناتك في القطعة الجاية من الضيعة، بحذا بعضهم. بلاصة كل وحدة تتحدّد وقت الغراسة، وتظهرلك هنا.</p>
      </section>`}
      ${confirmed().length > 1 ? modeRows() : `<section class="card mode">
        <span class="mode-ic">${ic(M.i, 40)}</span>
        <div><small>كيفاش تاخو نصيبك</small><h2>${M.t}</h2><p>${M.s}</p>
          ${q ? `<p class="mode-wait">${use('i-clock')}طلبت تبدّلها لـ «${G.MODES[q.data.to].t}». نثبّتو ونجاوبوك.</p>` : ''}</div>
        ${q ? `<a class="b b-ghost" href="#messages/${q.id}"><span>شوف الطلب</span>${use('i-arrow')}</a>` : `<button type="button" class="b b-ghost" data-a="mode"><span>بدّل الطريقة</span>${use('i-edit')}</button>`}
      </section>`}
      <section class="tr-g">${shown.map((t, i) => `<button type="button" class="tc${t.planted ? ' up' : ''}" data-tree="${t.no}" style="--i:${Math.min(i, 16)}">
          <span class="tc-art">${t.planted ? olive : sprout}</span>
          <span class="tc-no" dir="ltr">#${t.no}</span>
          <b class="tc-name${name(t) ? '' : ' empty'}">${name(t) ? esc(name(t)) : `سمّيها ${use('i-edit')}`}</b>
          <small>${t.place ? `بلاصتها ${t.place}` : 'بلاصتها وقت الغراسة'}</small>
          <span class="tc-st${held(t) || t.planted ? '' : ' soft'}">${st(t)}</span>
        </button>`).join('')}</section>
      ${T.length > 24 ? `<button type="button" class="b b-ghost more-t" data-a="alltrees"><span>${allTrees ? 'ورّيني أقل' : `ورّيني الكل (${G.num(T.length)})`}</span>${use(allTrees ? 'i-minus' : 'i-plus')}</button>` : ''}`;
  };

  /* ───────── news ───────── */
  const newsHTML = () => {
    const all = myNews(), kinds = [...new Set(all.map(u => u.kind))], list = newsKind === 'all' ? all : all.filter(u => u.kind === newsKind);
    return `<header class="vw-h"><div><h1>الأخبار</h1><p>من الضيعة، ومن طلبك. كل جديد يوصلك هنا.</p></div></header>
      <div class="chips" role="tablist" aria-label="نوع الخبر">${[['all', 'الكل'], ...kinds.map(k => [k, (G.NEWS[k] || G.NEWS.news).t])].map(([k, t]) =>
        `<button type="button" role="tab" data-kind="${k}" aria-selected="${newsKind === k}">${t}</button>`).join('')}</div>
      <div class="nw-l">${list.length ? list.map(u => newsItem(u)).join('') : `<div class="card none-big">${sprout}<b>ما فمّا حتى خبر هنا.</b></div>`}</div>`;
  };

  /* ───────── messages ───────── */
  const askCtx = q => {
    const d = q.data || {};
    if (q.kind === 'sign') return `${use('i-cal')}<span>${esc(G.PLACES[d.office] || '')} · ${dayTxt(d.day)} · ${SLOTS[d.slot] || ''}</span>`;
    if (q.kind === 'paid') return `${use('i-check')}<span>${esc(G.PAYS[d.method] || '')} · ${dayTxt(d.day)}${d.amount ? ` · ${G.dt(d.amount)}` : ''}</span>`;
    if (q.kind === 'mode') return `${use('i-edit')}<span>${G.MODES[d.from] ? G.MODES[d.from].t : ''} ← <b>${G.MODES[d.to] ? G.MODES[d.to].t : ''}</b></span>`;
    if (q.kind === 'visit') return `${use('i-pin')}<span>${dayTxt(d.day)} · ${many(+d.people || 1, 'شخص واحد', 'زوز أشخاص', 'أشخاص', 'شخص')}</span>`;
    return '';
  };
  const stChip = q => `<span class="qs qs-${q.status}">${G.ASK_STATUS[q.status]}</span>`;
  const msgsHTML = () => {
    const list = myAsks(), q = sub ? list.find(x => x.id === sub) : null;
    const items = list.map(x => {
      const last = x.thread[x.thread.length - 1] || {}, un = Q.unread(x, 'client');
      return `<li><a class="mi${x.id === sub ? ' on' : ''}${un ? ' un' : ''}" href="#messages/${x.id}">
          <span class="mi-ic">${ic(G.ASKS[x.kind].i, 30)}</span>
          <span class="mi-t"><b>${G.ASKS[x.kind].t}</b><small>${last.by === 'admin' ? 'إحنا: ' : ''}${esc(last.text || (last.end ? 'تسكّر' : ''))}</small></span>
          <span class="mi-m"><time>${G.rel(last.at || x.at)}</time>${un ? '<i></i>' : stChip(x)}</span>
        </a></li>`;
    }).join('');
    const thread = q ? `<div class="th">
        <header class="th-h"><a class="th-back" href="#messages" aria-label="ارجع للرسايل">${use('i-arrow')}</a>
          <span class="mi-ic">${ic(G.ASKS[q.kind].i, 30)}</span><div><h2>${G.ASKS[q.kind].t}</h2><p>${stChip(q)}${q.req ? (mine().some(x => x.id === q.req) ? `<a href="#home/${q.req}">${ltr(q.req)}</a>` : ltr(q.req)) : ''}<span>${G.dateTxt(q.at, { day: 'numeric', month: 'short' })}</span></p></div></header>
        ${askCtx(q) ? `<p class="th-ctx">${askCtx(q)}</p>` : ''}
        <ol class="bub" id="bub">${q.thread.map(m => m.end && !m.text ? `<li class="sys">${m.end === 'no' ? 'ما نجمناش نقبلو الطلب هذا' : 'الموضوع تسكّر'} · ${G.rel(m.at)}</li>`
          : `<li class="${m.by === 'client' ? 'me' : 'us'}${m.end ? ` end-${m.end}` : ''}">${m.by === 'admin' ? '<i class="us-av"><svg viewBox="0 0 100 70" aria-hidden="true"><use href="#logo"/></svg></i>' : ''}<div><p>${esc(m.text)}</p><time datetime="${m.at}">${m.by === 'admin' ? 'التاج الأخضر · ' : ''}${G.rel(m.at)}${m.end ? ` · ${m.end === 'no' ? 'ما تقبلش' : 'تسكّر'}` : ''}</time></div></li>`).join('')}</ol>
        ${q.status === 'open'
          ? `<form class="cmp" data-f="reply" data-id="${q.id}"><textarea name="text" rows="1" maxlength="600" placeholder="اكتب رسالتك…" aria-label="رسالتك"></textarea><button type="submit" aria-label="ابعث" disabled>${use('i-send')}</button></form>`
          : `<p class="th-end">${use('i-info')}<span>الموضوع هذا تسكّر. عندك حاجة أخرى؟</span><button type="button" class="b b-leaf" data-a="new"><span>رسالة جديدة</span>${use('i-plus')}</button></p>`}
      </div>` : `<div class="th th-none">${ic('hand', 56)}<b>اختار رسالة، ولا ابعث وحدة جديدة</b><p>نجاوبوك هنا، وتوصلك علامة في «رسايلي».</p><button type="button" class="b b-leaf" data-a="new"><span>رسالة جديدة</span>${use('i-plus')}</button></div>`;
    return `<div class="ms${q ? ' has-q' : ''}">
        <section class="ms-l">
          <header class="vw-h"><div><h1>رسايلي</h1><p>أسئلتك، مواعيدك، وطلباتك معانا.</p></div><button type="button" class="b b-leaf" data-a="new"><span>جديدة</span>${use('i-plus')}</button></header>
          ${list.length ? `<ul class="mis">${items}</ul>` : `<div class="card none-big">${ic('hand', 56)}<b>ما بعثت حتى رسالة</b><p>عندك سؤال على زيتوناتك، ولا تحب تزور الضيعة؟ ابعثلنا.</p></div>`}
        </section>
        ${thread}
      </div>`;
  };

  /* ───────── profile ───────── */
  const profileHTML = () => {
    const reqs = mine();
    return `<header class="vw-h"><div><h1>حسابي</h1><p>معلوماتك، كلمة السرّ، وطلباتك.</p></div></header>
      <section class="card pf">
        <i class="pf-av">${esc(String(me.name).trim().charAt(0))}</i>
        <div><h2>${esc(me.name)}</h2><p>${ltr(G.phoneTxt(me.phone))}<span>معانا من ${G.dateTxt(me.created, { month: 'long', year: 'numeric' })}</span></p></div>
        <button type="button" class="b b-ghost" data-a="namechange"><span>تبدّل اسمك ولا رقمك؟</span>${use('i-chat')}</button>
      </section>
      <div class="pf-cols">
        <form class="card fm" data-f="profile" novalidate>
          <header class="card-h"><h2>${use('i-user')}معلوماتك</h2></header>
          <label class="fld" data-fld="email"><span>الإيمايل <small>(إذا تحب)</small></span><input name="email" type="email" dir="ltr" value="${esc(me.email)}" maxlength="80" autocomplete="email"><em class="err"></em></label>
          <label class="fld"><span>الولاية</span><select name="gov"><option value="">—</option>${[...G.GOVS, 'برّا تونس'].map(g => `<option${g === me.gov ? ' selected' : ''}>${g}</option>`).join('')}</select></label>
          <button type="submit" class="b b-ok"><span>سجّل</span>${use('i-check')}</button>
        </form>
        <form class="card fm" data-f="password" novalidate>
          <header class="card-h"><h2>${use('i-lock')}كلمة السرّ</h2></header>
          <input class="sr" type="text" name="username" autocomplete="username" value="${me.phone}" tabindex="-1" aria-hidden="true">
          ${pwField('cur', 'كلمة السرّ الحالية', 'current-password')}
          ${pwField('pw', 'كلمة السرّ الجديدة', 'new-password')}
          ${meter()}
          <button type="submit" class="b b-ok"><span>بدّل كلمة السرّ</span>${use('i-check')}</button>
        </form>
      </div>
      <section class="card">
        <header class="card-h"><h2>${use('i-tree')}طلباتي</h2><a class="card-more" ${NEW}>${newWord()} ${use('i-plus')}</a></header>
        <ul class="rq-l">${reqs.map(r => `<li><a href="#home/${r.id}">
            <span class="rq-id">${ltr(r.id)}</span><b>${G.olives(r.order.qty)}<small>${G.TYPES[r.order.type].short} · ${G.years(r.order.term)}</small></b>
            <span class="qs qs-${standCls(r)}">${stand(r)}</span>${use('i-arrow')}</a></li>`).join('')}</ul>
        ${reqs.length ? '' : `<p class="none">مازلت ما بعثت حتى طلب. <a ${NEW}>ابعث طلبك</a></p>`}
      </section>
      <button type="button" class="b b-ghost b-bad pf-out" data-a="logout"><span>اخرج من حسابك</span>${use('i-out')}</button>`;
  };

  /* ───────── drawing a view, and keeping what was being typed ───────── */
  const FN = { home: homeHTML, trees: treesHTML, news: newsHTML, messages: msgsHTML, profile: profileHTML };
  const keyOf = el => `${(el.form && el.form.dataset.f) || ''}:${(el.form && el.form.dataset.id) || ''}:${el.name}`;
  const grab = root => {
    const a = document.activeElement, vals = {};
    $$('input:not([type=checkbox]):not([type=radio]):not(.sr), textarea, select', root).forEach(el => { if (el.name) vals[keyOf(el)] = el.value; });
    let s = null, e = null;
    try { s = a.selectionStart; e = a.selectionEnd; } catch (x) {}
    return { vals, focus: a && root.contains(a) && a.name ? keyOf(a) : null, s, e, y: scrollY, bub: ($('#bub') || {}).scrollTop };
  };
  const restore = (root, k) => {
    $$('input:not([type=checkbox]):not([type=radio]):not(.sr), textarea, select', root).forEach(el => { const v = k.vals[keyOf(el)]; if (v !== undefined && el.value !== v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } });
    if (k.focus) { const el = $$('[name]', root).find(x => keyOf(x) === k.focus); if (el) { el.focus({ preventScroll: true }); try { if (k.s !== null) el.setSelectionRange(k.s, k.e); } catch (x) {} } }
    scrollTo(0, k.y);
  };

  const paint = (isNew = true) => {
    if (!me) return;
    if (!$('.sp')) { app.innerHTML = shellHTML(); isNew = true; }
    if (isNew) fresh = new Set();
    // what was unread when you looked keeps its «جديد», even if it landed while you were on the page
    if (view === 'news') unreadNews().forEach(u => fresh.add(u.id));
    // the home stays on the request it is showing: it doesn't jump to another one under the client's eyes
    if (view === 'home' && !pickId) { const p = selReq(); if (p) pickId = p.id; }
    chrome();
    const v = $('#view'), keep = isNew ? null : grab(v);
    v.classList.toggle('calm', !isNew);
    v.innerHTML = FN[view]();
    if (keep) restore(v, keep);
    else { scrollTo(0, 0); countUps(v); }
    // on a phone the road scrolls sideways: bring today's step to the middle (and, in the row of requests, the one picked)
    $$('.jr-l, .sw', v).forEach(row => {
      const cur = $('[aria-current]', row);
      if (!cur || row.scrollWidth <= row.clientWidth + 4) return;
      const a = cur.getBoundingClientRect(), b = row.getBoundingClientRect();
      row.scrollLeft += (a.left + a.width / 2) - (b.left + b.width / 2);
    });
    // what this view has now been seen
    if (view === 'news' && unreadNews().length) A.markRead(me.phone, unreadNews().map(u => u.id));
    if (view === 'messages' && sub) {
      const q = Q.get(sub);
      if (q && myAsks().some(x => x.id === q.id) && Q.unread(q, 'client')) Q.seen(q.id, 'client');
      const bub = $('#bub');
      if (bub) bub.scrollTop = keep && keep.bub != null && !isNew ? keep.bub : bub.scrollHeight;
      if (isNew) requestAnimationFrame(() => { const t = $('.cmp textarea'); if (t && matchMedia('(min-width:981px)').matches) t.focus({ preventScroll: true }); });
    }
  };

  const countUps = root => {
    if (reduce) return;
    $$('[data-count]', root).forEach(el => {
      const to = +el.dataset.count, t0 = performance.now(), dur = 1100;
      if (!(to > 0)) return;
      const tick = now => { const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 4); el.textContent = G.num(to * e); if (p < 1) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    });
  };

  /* ───────── sheets: one dialog for every small form ───────── */
  const sh = (f, icon, title, sub, body, go, cls = '') => {
    sheet.className = `sh ${cls}`;
    sheet.innerHTML = `<form class="sf" data-f="${f}" novalidate>
        <span class="sf-grab" aria-hidden="true"></span>
        <header class="sf-h"><span class="sf-ic">${ic(icon, 34)}</span><div><h2 id="shT">${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div>
          <button type="button" class="sf-x" data-x aria-label="سكّر">${use('i-x')}</button></header>
        <div class="sf-b">${body}</div>
        ${go ? `<footer class="sf-f"><button type="button" class="b b-ghost" data-x>بطّل</button>${go}</footer>` : ''}
      </form>`;
    sheet.showModal();
  };
  const radios = (name, opts, val, cls = 'opt') => `<div class="${cls}s">${opts.map(([v, l, s]) => `<label class="${cls}"><input type="radio" name="${name}" value="${v}"${v === val ? ' checked' : ''}><span>${l}${s ? `<small>${s}</small>` : ''}</span></label>`).join('')}</div>`;
  const dayChips = (name, days, val) => radios(name, days.map(d => [d, `${DAYS[day(d).getDay()]}`, G.dateTxt(day(d), { day: 'numeric', month: 'short' })]), val, 'dch');

  /* signing, paying and how the share comes belong to one confirmed request, at one step. Asked for late (a button
     drawn before we moved the request on, or the same thing sent twice), the form says where things stand instead of
     sending something nobody waits for. Each form carries the request it was opened for */
  const stepIs = (r, k) => { const s = r && G.nextStep(r); return !!s && s.k === k; };
  const forReq = r => `<input type="hidden" name="req" value="${r.id}">`;
  const late = (msg = 'الحالة تبدّلت. شوف طلبك وين وصل توّا') => { if (sheet.open) sheet.close(); toast(msg); paint(false); };
  const PAID_SENT = 'علّمتنا بخلاصك قبل. نثبّتو ونعلموك', MODE_SENT = 'طلبك باش تبدّل الطريقة وصلنا قبل. نثبّتو ونجاوبوك';
  const SHEETS = {
    // everything that happened on the request the home is on
    story: () => {
      const r = selReq();
      if (r) sh('story', 'checklist', 'شنوّة صار في طلبك', `${ltr(r.id)} · ${G.olives(r.order.qty)} · الجديد الفوق`, storyHTML(r), '', 'sh-story');
    },
    sign: () => {
      const r = curReq();
      if (!stepIs(r, 'signed')) return late();
      const q = Q.lastFor(r.id, 'sign'), d = (q && q.data) || {};     // the appointment already chosen, to start from
      sh('sign', 'contract', q ? 'نبدّلو الموعد' : 'وقتاش تجي تمضي؟', 'الإمضاء ياخذ ربع ساعة. جيب معاك بطاقة التعريف.',
        `${forReq(r)}<fieldset><legend>وين؟</legend>${radios('office', Object.entries(G.PLACES).map(([k, t]) => [k, t]), d.office || 'tn', 'pch')}</fieldset>
         <fieldset><legend>أي نهار؟</legend>${dayChips('day', nextDays(8, x => x.getDay() !== 0), d.day)}<em class="err" data-err="day"></em></fieldset>
         <fieldset><legend>وقتاش؟</legend>${radios('slot', [['am', 'الصباح', '9:00 – 12:00'], ['pm', 'العشية', '14:00 – 17:00']], d.slot || 'am', 'seg')}</fieldset>
         <textarea name="note" rows="2" maxlength="300" placeholder="كلمة زايدة (إذا تحب)"></textarea>`,
        `<button type="submit" class="b b-ok"><span>${q ? 'بدّل الموعد' : 'ابعث الموعد'}</span>${use('i-send')}</button>`);
    },
    paid: () => {
      const r = curReq();
      if (!stepIs(r, 'paid')) return late();
      if (Q.openFor(r.id, 'paid')) return late(PAID_SENT);
      const t = G.totals(r.order);
      sh('paid', 'card', 'خلّصت؟ علّمنا', `العام الأوّل: ${G.dt(t.first)}`,
        `${forReq(r)}<fieldset><legend>كيفاش خلّصت؟</legend>${radios('method', Object.entries(G.PAYS).map(([k, l]) => [k, l]), 'bank', 'seg')}</fieldset>
         <label class="fld"><span>نهار الخلاص</span><input type="date" name="day" value="${iso10(new Date())}" max="${iso10(new Date())}" required></label>
         <textarea name="note" rows="2" maxlength="300" placeholder="مرجع التحويل ولا كلمة (إذا تحب)"></textarea>
         <p class="sf-warn">${use('i-lock')}<span>ما تكتبش هنا أرقام بطاقتك ولا حسابك البنكي. ما نطلبوهم منك حتى مرّة.</span></p>`,
        `<button type="submit" class="b b-ok"><span>علّمهم</span>${use('i-send')}</button>`);
    },
    howpay: () => sh('howpay', 'card', 'كيفاش نخلّص؟', '',
      `<ol class="how"><li><b>في المكتب</b><span>كاش ولا شيك، في أي مكتب من مكاتبنا، ونعطيوك وصل.</span></li>
        <li><b>بتحويل بنكي</b><span>المعلومات متاعنا مكتوبة في عقدك. اكتب رقم طلبك في التحويل.</span></li>
        <li><b>علّمنا</b><span>اضغط «خلّصت» هنا، ونثبّتو. كي يوصل، تتبدّل الحالة وحدها.</span></li></ol>
       <p class="sf-warn">${use('i-lock')}<span>ما نطلبو منك حتى مرّة أرقام بطاقتك، لا في التليفون لا هنا.</span></p>`,
      `<button type="button" class="b b-ok" data-a="paid"><span>خلّصت</span>${use('i-check')}</button>`),
    mode: () => {
      const r = curReq();
      if (!r) return late();
      if (Q.openFor(r.id, 'mode')) return late(MODE_SENT);
      sh('mode', 'handshake', 'كيفاش تحب تاخو نصيبك؟', `${confirmed().length > 1 ? `هذا لطلبك ${ltr(r.id)} (${G.olives(r.order.qty)}) برك. ` : ''}نثبّتو الطلب ونجاوبوك. تنجم تبدّل قبل كل موسم.`,
        forReq(r) + radios('mode', Object.entries(G.MODES).map(([k, m]) => [k, `${ic(m.i, 30)}<b>${m.t}${k === r.order.mode ? '<em>توّا</em>' : ''}</b>`, m.s]), r.order.mode, 'card-o') +
        '<em class="err" data-err="mode"></em><textarea name="note" rows="2" maxlength="300" placeholder="علاش؟ (إذا تحب)"></textarea>',
        `<button type="submit" class="b b-ok"><span>ابعث الطلب</span>${use('i-send')}</button>`);
    },
    visit: () => sh('visit', 'pin', 'نزورو الضيعة', 'ضيعة القيروان، نهار السبت بموعد. نوّرولك الزيتونات متاعك.',
      `<fieldset><legend>أي سبت؟</legend>${dayChips('day', nextDays(4, x => x.getDay() === 6), '')}<em class="err" data-err="day"></em></fieldset>
       <fieldset><legend>قدّاش من واحد؟</legend><div class="stp"><button type="button" data-st="-1" aria-label="نقّص">${use('i-minus')}</button><input name="people" type="number" min="1" max="10" value="2" inputmode="numeric" aria-label="عدد الأشخاص"><button type="button" data-st="1" aria-label="زيد">${use('i-plus')}</button></div></fieldset>
       <textarea name="note" rows="2" maxlength="300" placeholder="كلمة زايدة (إذا تحب)"></textarea>`,
      `<button type="submit" class="b b-ok"><span>ابعث الطلب</span>${use('i-send')}</button>`),
    question: (pre = '') => sh('msg', 'hand', 'ابعثلنا', 'نجاوبوك هنا في «رسايلي»، عادةً في نفس النهار.',
      `<label class="fld" data-fld="text"><span>رسالتك</span><textarea name="text" rows="4" maxlength="600" placeholder="اكتب سؤالك…" required>${esc(pre)}</textarea><em class="err"></em></label>`,
      `<button type="submit" class="b b-ok"><span>ابعث</span>${use('i-send')}</button>`),
    tree: no => {
      const t = myTrees().find(x => x.no === no);
      if (!t) return;
      const o = t.r.order, [a, z] = G.oil(o.type), nm = (me.names || {})[no] || '';
      sh('tree', 'trees', nm ? esc(nm) : `زيتونة ${t.place || ''}`, `#${no}`,
        `<div class="tz">
           <span class="tz-art">${t.planted ? olive : sprout}</span>
           <dl><div><dt>النوع</dt><dd>${G.TYPES[o.type].t}</dd></div><div><dt>البلاصة</dt><dd>${t.place ? `القطعة ${t.place}` : 'وقت الغراسة'}</dd></div>
             <div><dt>${t.planted ? 'تغرست' : 'الغراسة'}</dt><dd>${t.planted ? G.dateTxt(t.planted) : `موسم ${G.PLANT}`}</dd></div><div><dt>أوّل جني</dt><dd>${G.harvest(o.type)}</dd></div>
             <div><dt>زيت في العام</dt><dd>${G.kg(a)} – ${G.kg(z)} كغ</dd></div><div><dt>المدّة</dt><dd>${G.years(o.term)}</dd></div></dl>
         </div>
         <input type="hidden" name="no" value="${no}">
         <label class="fld"><span>سمّيها <small>(تبان ليك إنت برك)</small></span><input name="name" value="${esc(nm)}" maxlength="24" placeholder="مثلًا: زيتونة بابا" autocomplete="off"></label>`,
        `<button type="submit" class="b b-ok"><span>سجّل الاسم</span>${use('i-check')}</button>`, 'sh-tree');
    },
  };

  // a form sent once at a time; whatever the server did not take keeps the form open and says so
  const sheetSubmit = async f => {
    if (f.dataset.busy) return;
    f.dataset.busy = '1';
    try { await sheetSend(f); } finally { delete f.dataset.busy; }
  };
  const failed = () => toast('ما وصلش: الاتصال تقطع. ثبّت من الإنترنت وعاود.');
  const sheetSend = async f => {
    const k = f.dataset.f, base = { phone: me.phone, name: me.name }, at = f.elements.namedItem('req');
    // the request the form was opened for, if it is still a confirmed one of theirs
    const r = at ? mine().find(x => x.id === at.value && x.status === 'confirmed') || null : curReq();
    // a question or a visit is about the request on screen; asked from another page, about their only request, or about none
    const about = () => { const s = view === 'home' ? selReq() : null, live = mine().filter(x => x.status !== 'rejected'); return s ? s.id : live.length === 1 ? live[0].id : ''; };
    const bad = (key, msg) => { const e = f.querySelector(`[data-err="${key}"]`) || f.querySelector(`[data-fld="${key}"] .err`); if (e) { e.textContent = msg; e.closest('.fld')?.classList.add('bad'); } };
    const done = msg => { sheet.close(); toast(msg); };
    if (k === 'sign') {
      if (!stepIs(r, 'signed')) return late();
      const day_ = (f.querySelector('[name=day]:checked') || {}).value, office = f.office.value, slot = f.slot.value, note = f.note.value.trim();
      if (!day_) return bad('day', 'اختار نهار.');
      const data = { office, day: day_, slot }, txt = `${G.PLACES[office]}، نهار ${dayTxt(day_)} ${SLOTS[slot]}.`;
      // one message about the appointment at a time: the open one takes the change; after we closed it, a new one says the change
      const q = Q.openFor(r.id, 'sign');
      const ok = q ? await Q.edit(q.id, x => { x.data = data; }) && await Q.reply(q.id, 'client', `بدّلت الموعد: ${txt}${note ? `\n${note}` : ''}`)
        : await Q.create({ ...base, kind: 'sign', req: r.id, data, text: `${Q.lastFor(r.id, 'sign') ? 'نحب نبدّل موعد الإمضاء: ' : 'نحب نمضي العقد في '}${txt}${note ? `\n${note}` : ''}` });
      if (!ok) return failed();
      return done('الموعد وصلنا. نكلّموك باش نأكّدوه');
    }
    if (k === 'paid') {
      if (!stepIs(r, 'paid')) return late();
      if (Q.openFor(r.id, 'paid')) return late(PAID_SENT);
      const method = f.method.value, d = f.day.value || iso10(new Date()), note = f.note.value.trim(), amount = G.totals(r.order).first;
      if (!(await Q.create({ ...base, kind: 'paid', req: r.id, data: { method, day: d, amount }, text: `خلّصت ${G.dt(amount)}، ${G.PAYS[method]}، نهار ${dayTxt(d)}.${note ? `\n${note}` : ''}` }))) return failed();
      return done('شكرًا! نثبّتو ونعلموك');
    }
    if (k === 'mode') {
      if (!r) return late();
      if (Q.openFor(r.id, 'mode')) return late(MODE_SENT);
      const to = (f.querySelector('[name=mode]:checked') || {}).value, from = r.order.mode, note = f.note.value.trim();
      if (!to || to === from) return bad('mode', 'هاذي طريقتك توّا. اختار وحدة أخرى.');
      if (!(await Q.create({ ...base, kind: 'mode', req: r.id, data: { from, to }, text: `نحب نبدّل من «${G.MODES[from].t}» لـ «${G.MODES[to].t}».${note ? `\n${note}` : ''}` }))) return failed();
      return done('طلبك وصل. نثبّتو ونجاوبوك');
    }
    if (k === 'visit') {
      const d = (f.querySelector('[name=day]:checked') || {}).value, people = Math.min(10, Math.max(1, +f.people.value || 1)), note = f.note.value.trim();
      if (!d) return bad('day', 'اختار نهار.');
      if (!(await Q.create({ ...base, kind: 'visit', req: about(), data: { day: d, people }, text: `نحب نزورو الضيعة نهار ${dayTxt(d)}، ${many(people, 'وحدي', 'زوز', 'أشخاص', 'شخص')}.${note ? `\n${note}` : ''}` }))) return failed();
      return done('طلب الزيارة وصل. نأكّدولك الموعد');
    }
    if (k === 'msg') {
      const text = f.text.value.trim();
      if (text.length < 3) return bad('text', 'اكتب رسالتك.');
      const q = await Q.create({ ...base, kind: 'question', req: about(), text });
      if (!q) return failed();
      sheet.close();
      location.hash = `#messages/${q.id}`;
      return toast('رسالتك وصلت');
    }
    if (k === 'tree') {
      const no = f.no.value, nm = f.name.value.trim();
      if (!(await A.update(me.phone, a => { a.names = { ...(a.names || {}) }; if (nm) a.names[no] = nm; else delete a.names[no]; }))) return failed();
      return done(nm ? `زيتونتك ولّى اسمها «${esc(nm)}»` : 'الاسم تنحّى');
    }
  };

  /* ───────── forms inside the space ───────── */
  const viewSubmit = async f => {
    const k = f.dataset.f;
    if (k === 'reply') {
      const text = f.text.value.trim();
      if (!text) return;
      f.text.value = '';                                               // before the store redraws the page
      // closed while they were writing (we answered and closed it): the page shows it closed, with the way to a new message
      if (myAsks().some(q => q.id === f.dataset.id) && await Q.reply(f.dataset.id, 'client', text)) return;
      if ((Q.get(f.dataset.id) || {}).status === 'open') { f.text.value = text; return toast('رسالتك ما وصلتش: الاتصال تقطع. عاود.'); }
      paint(false); toast('الموضوع هذا تسكّر توّا. ابعث رسالة جديدة');
      return;
    }
    if (k === 'profile') {
      const email = f.email.value.trim();
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return setErr(f, 'email', 'تثبّت من الإيمايل.');
      setErr(f, 'email', '');
      if (!(await A.update(me.phone, a => { a.email = email; a.gov = f.gov.value; }))) return toast('معلوماتك ما تسجّلوش: الاتصال تقطع. عاود.');
      return toast('معلوماتك تسجّلت');
    }
    if (k === 'password') {
      const cur = f.cur.value, pw = f.pw.value;
      setErr(f, 'cur', ''); setErr(f, 'pw', '');
      if (!cur) return setErr(f, 'cur', 'اكتب كلمة السرّ الحالية.');
      if (!pwOk(pw)) return setErr(f, 'pw', '8 حروف على الأقل، فيها أرقام وحروف.');
      if (!(await A.verify(me.phone, cur))) return setErr(f, 'cur', 'كلمة السرّ الحالية غالطة.');
      if (!(await A.setPassword(me.phone, pw))) { if (me && S.get()) toast('كلمة السرّ ما تبدّلتش: الاتصال تقطع. عاود.'); return; }   // signed out meanwhile: the page already says so
      f.reset();
      f.querySelector('.meter').dataset.s = '0';
      f.querySelector('.meter span').textContent = '';
      $$('.rules .ok', f).forEach(x => x.classList.remove('ok'));
      return toast('كلمة السرّ تبدّلت');
    }
  };

  /* ───────── the toast, and a handful of leaves for good news ───────── */
  const toast = (msg, link) => {
    const t = $('#toast');
    t.innerHTML = `${use('i-check')}<span>${msg}</span>${link ? `<a href="${link[0]}">${link[1]}</a>` : ''}`;
    t.classList.add('on');
    clearTimeout(t._t);
    t._t = setTimeout(() => t.classList.remove('on'), link ? 6500 : 3000);
  };
  const confetti = () => {
    if (reduce) return;
    const box = document.createElement('div');
    box.className = 'cf';
    box.setAttribute('aria-hidden', 'true');
    box.innerHTML = Array.from({ length: 28 }, (_, i) => `<i style="--a:${(i * 360 / 28).toFixed(0)}deg;--r:${120 + (i * 53) % 160}px;--s:${(.6 + (i * 7 % 6) / 10).toFixed(2)};--d:${(i % 5) * .04}s;--c:${['#7cbc4f', '#a8d77a', '#f0b54a', '#4e9a2e'][i % 4]}">${use('leaf-f')}</i>`).join('');
    document.body.append(box);
    setTimeout(() => box.remove(), 1900);
  };

  /* ───────── the phone: an SMS from us slides in from the top, as it lands on the client's phone ─────────
     Only the texts sent to the number on this page (signed in, or typed on the sign-in page). A code SMS
     carries the action phones offer under it: one tap puts the code in the boxes. */
  let smsBox = null, smsT = 0, smsCode = '';
  const smsLate = [];
  const smsHide = () => { if (!smsBox) return; clearTimeout(smsT); smsBox.classList.remove('on'); smsCode = ''; };
  const smsFill = () => {
    const boxes = $$('.otp input'), c = smsCode;
    smsHide();
    if (boxes.length !== 6 || !/^\d{6}$/.test(c)) return;
    c.split('').forEach((d, i) => { boxes[i].value = d; });
    boxes[5].closest('.fld').classList.remove('bad');
    boxes[5].focus({ preventScroll: true });
    boxes[5].form.requestSubmit();
  };
  const smsShow = m => {
    if (!smsBox) {
      smsBox = document.createElement('div');
      smsBox.className = 'smsn';
      smsBox.setAttribute('role', 'status');
      smsBox.setAttribute('aria-live', 'polite');
      smsBox.addEventListener('click', e => { if (!e.target.closest('[data-a]')) smsHide(); });
      smsBox.addEventListener('pointerenter', () => clearTimeout(smsT));
      smsBox.addEventListener('pointerleave', () => { if (smsBox.classList.contains('on')) smsT = setTimeout(smsHide, 4000); });
      document.body.append(smsBox);
    }
    smsCode = m.code || '';
    const fill = !!smsCode && !me && auth.step === 'otp';
    smsBox.innerHTML = `<div class="smsn-c">
        <span class="smsn-app">${use('i-sms')}</span>
        <div class="smsn-b">
          <p class="smsn-h"><b>${esc(m.from || G.sms.FROM)}</b><time datetime="${esc(m.at)}">توّا</time></p>
          <p class="smsn-t">${esc(m.text)}</p>
          ${fill ? `<button type="button" class="smsn-go" data-a="smsfill">${use('i-check')}<span>عمّر الكود</span></button>` : ''}
        </div>
      </div>`;
    smsBox.classList.remove('on'); void smsBox.offsetWidth; smsBox.classList.add('on');
    clearTimeout(smsT);
    smsT = setTimeout(smsHide, smsCode ? 30000 : 9000);
  };
  document.addEventListener('gc:sms', e => {
    const m = e.detail, mine = me ? me.phone : auth.phone;
    if (!m || !mine || m.phone !== mine) return;
    if (document.hidden) { smsLate.push(m); return; }                  // it waits on the lock screen, so to speak
    smsShow(m);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !smsLate.length) return;
    const m = smsLate.pop();
    smsLate.length = 0;
    setTimeout(() => smsShow(m), 450);
  });
  // the countdown under the code boxes
  setInterval(() => {
    if (me || auth.step !== 'otp') return;
    const el = $('#auAgain [data-left]');
    if (el) { const left = leftOf(); if (left) el.textContent = mmss(left); else paintAgain(); }
    else if (auth.many && new Date(auth.many) <= Date.now()) { auth.many = ''; paintAgain(); }
  }, 1000);

  /* ───────── coming in, going out ───────── */
  const takeSnap = () => {
    const s = { steps: {}, status: {}, replies: {}, news: new Set(myNews().map(u => u.id)) };
    mine().forEach(r => { s.steps[r.id] = Object.keys(r.steps || {}).filter(k => r.steps[k]); s.status[r.id] = r.status; });
    myAsks().forEach(q => { s.replies[q.id] = q.thread.filter(m => m.by === 'admin').length + '|' + q.status; });
    return s;
  };
  // what changed since the client last looked: said once, in a toast
  let loud = 0;                                                       // a step's news is not covered by a smaller one
  const announce = () => {
    const old = snap;
    snap = takeSnap();
    if (!old) return;
    const big = (msg, link) => { loud = Date.now(); confetti(); toast(msg, link); };
    const small = (msg, link) => { if (Date.now() - loud > 5000) toast(msg, link); };
    for (const r of mine()) {
      const was = old.steps[r.id] || [], now = snap.steps[r.id], got = now.find(k => !was.includes(k));
      const here = view === 'home' && (selReq() || {}).id === r.id, see = here ? null : [`#home/${r.id}`, 'شوف'];
      if (got) { const S_ = G.STEPS.find(x => x.k === got); return big(`${S_.done}! ${{ contract: 'اختار موعد باش تمضي.', signed: 'الخطوة الجاية: الخلاص.', paid: 'زيتوناتك محجوزة.', planted: 'زيتوناتك في الأرض.' }[got]}`, see); }
      if (old.status[r.id] && old.status[r.id] !== r.status && r.status === 'confirmed') return big(`طلبك ${r.id} تأكّد!`, see);
    }
    for (const q of myAsks()) {
      if (old.replies[q.id] && old.replies[q.id] !== snap.replies[q.id] && !(view === 'messages' && sub === q.id))
        return small(`جاوبناك على «${G.ASKS[q.kind].t}»`, [`#messages/${q.id}`, 'اقرا']);
    }
    const nu = myNews().find(u => !old.news.has(u.id) && u.kind !== 'step');
    if (nu && view !== 'news') small(`خبر جديد: ${esc(nu.title)}`, ['#news', 'اقرا']);
  };

  const enter = why => {
    me = S.get();
    if (!me) { auth.step = 'phone'; return renderAuth(); }
    auth = { step: 'phone', phone: me.phone, check: null, remember: true, note: '', purpose: '', proof: '', many: '' };
    readHash();
    snap = takeSnap();
    app.innerHTML = '';
    paint(true);
    if (why === 'welcome') { confetti(); toast(`مرحبا بيك في فضاءك، ${first(me.name)}!`); }
    else if (why === 'claim') { confetti(); toast(`كلمة السرّ تسجّلت. مرحبا بيك في فضاءك، ${first(me.name)}!`); }
    else if (why === 'reset') toast('كلمة السرّ تبدّلت. مرحبا بيك من جديد!');
  };
  const logout = () => {
    const phone = me.phone;
    me = null; pickId = '';
    G.mine.forget(phone);                                              // whoever uses this browser next is not shown their requests
    S.end();
    auth = { step: 'phone', phone, check: null, remember: true, note: '', purpose: '', proof: '', many: '' };
    app.innerHTML = '';
    history.replaceState(null, '', location.pathname);
    renderAuth();
    toast('خرجت. نتلاقاو قريب!');
  };

  /* ───────── events ───────── */
  document.addEventListener('submit', e => {
    const f = e.target.closest('form[data-f]');
    if (!f) return;
    e.preventDefault();
    if (sheet.contains(f)) return sheetSubmit(f);
    if (!me) { if (auth.busy) return; auth.busy = true; return authSubmit(f).finally(() => { auth.busy = false; }); }
    viewSubmit(f);
  });

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-a], [data-tree], [data-kind], [data-x], [data-st]');
    if (!el) return;
    if (el.hasAttribute('data-x')) return sheet.close();
    if (el.dataset.st) { const i = $('[name=people]', sheet); i.value = Math.min(10, Math.max(1, (+i.value || 1) + +el.dataset.st)); return; }
    if (el.dataset.tree) return SHEETS.tree(el.dataset.tree);
    if (el.dataset.kind) { newsKind = el.dataset.kind; return paint(false); }
    const a = el.dataset.a;
    if (el.dataset.pick) pickId = el.dataset.pick;                     // a button that speaks for one request picks it first
    if (a === 'print') return print();
    if (a === 'peek') {
      const i = el.previousElementSibling, show = i.type === 'password';
      i.type = show ? 'text' : 'password';
      el.setAttribute('aria-pressed', show);
      el.innerHTML = use(show ? 'i-eye-off' : 'i-eye');
      return i.focus({ preventScroll: true });
    }
    if (a === 'change') { auth.step = 'phone'; auth.check = null; auth.proof = ''; smsHide(); return renderAuth(); }
    if (a === 'forgot') return startOtp('reset');
    if (a === 'tologin') return A.check(auth.phone).then(c => { auth.check = c; route(); });
    if (a === 'resend') return sendCode(true);
    if (a === 'smsfill') return smsFill();
    if (a === 'logout') return logout();
    if (a === 'alltrees') { allTrees = !allTrees; return paint(false); }
    if (a === 'new' || a === 'question') return SHEETS.question();
    if (a === 'namechange') return SHEETS.question('نحب نبدّل ');
    if (SHEETS[a]) { if (sheet.open) sheet.close(); return SHEETS[a](); }
  });

  // the phone box keeps digits only; the code boxes move along by themselves; the meter follows the password
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.closest('#order')) return;                                   // the order popup keeps its own boxes (order.js)
    if (t.name === 'phone' && !me) { t.value = clean(t.value); t.closest('.fld').classList.remove('bad'); return; }
    if (t.dataset.o !== undefined) {
      const boxes = $$('.otp input'), digits = t.value.replace(/\D/g, '');
      // a whole code, pasted or filled in by the phone from the SMS, spreads over the boxes (no maxlength, so it arrives whole)
      if (digits.length > 1) { const from = digits.length >= 6 ? 0 : +t.dataset.o; digits.slice(0, 6 - from).split('').forEach((d, i) => { boxes[from + i].value = d; }); boxes[Math.min(5, from + digits.length - 1)].focus(); }
      else { t.value = digits; if (digits && boxes[+t.dataset.o + 1]) boxes[+t.dataset.o + 1].focus(); }
      t.closest('.fld').classList.remove('bad');
      if (boxes.every(x => x.value)) t.form.requestSubmit();
      return;
    }
    if (t.name === 'pw') {
      const f = t.form, m = f && f.querySelector('.meter');
      t.closest('.fld').classList.remove('bad');
      if (!m) return;
      const s = strength(t.value);
      m.dataset.s = s;
      m.querySelector('span').textContent = ['', 'ضعيفة', 'مقبولة', 'قوية'][s];
      f.querySelector('[data-r=len]').classList.toggle('ok', t.value.length >= 8);
      f.querySelector('[data-r=mix]').classList.toggle('ok', /\d/.test(t.value) && /\D/.test(t.value));
      return;
    }
    if (t.form && t.form.dataset.f === 'reply') { t.form.querySelector('button').disabled = !t.value.trim(); return; }
    if (t.closest && t.closest('.fld.bad')) t.closest('.fld').classList.remove('bad');
  });
  document.addEventListener('keydown', e => {
    const t = e.target;
    if (t.dataset && t.dataset.o !== undefined && e.key === 'Backspace' && !t.value) { const p = $$('.otp input')[+t.dataset.o - 1]; if (p) { e.preventDefault(); p.value = ''; p.focus(); } }
    if (t.form && t.form.dataset.f === 'reply' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); t.form.requestSubmit(); }
  });
  sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
  sheet.addEventListener('change', e => { const er = e.target.closest('fieldset')?.querySelector('.err'); if (er) er.textContent = ''; });

  addEventListener('hashchange', () => { if (!me) return; const was = view + sub; readHash(); if (was !== view + sub) { if (sheet.open) sheet.close(); paint(true); } });

  // anything changed: here, in another tab, or by the admin
  const live = () => {
    if (!me) {
      if (S.get() && !auth.busy && auth.step !== 'setpw') return enter();  // signed in from another tab
      // at the door, the request shown follows what we do with it (nothing typed is lost: it waits for an empty password box)
      const r = auth.step === 'req' && !auth.busy && store.get(auth.req.id);
      if (r && r.status !== auth.req.status && !($('#auStep input[type=password]') || {}).value) {
        auth.req = r; auth.sent = '';
        if (r.status === 'rejected') auth.step = 'phone';
        renderAuth(false);
      }
      return;
    }
    const now = S.get();
    if (!now) {
      /* the way in ran out, or the account was stopped, while the page was open: what was open closes, and the page
         leads back in (the address stays, so they land where they were) */
      if (!me) return;                                                 // already said (asking for the session is what ended it)
      me = null;
      if (sheet.open) sheet.close();
      const pop = $('#order');
      if (pop && pop.open) pop.close();
      app.innerHTML = ''; auth.step = 'phone';
      renderAuth(false);
      toast('لازمك تدخل من جديد باش تكمّل');
      return;
    }
    me = now;
    announce();
    paint(false);
  };
  document.addEventListener('gc:data', live);
  document.addEventListener('gc:requests', live);
  /* a session can run out while the page is open (a day, without «تفكّرني»). The next thing the client does then leads
     to the way in and does nothing else: asking for the session is what ends a run-out one (GC.session.get), and the
     page follows (live). The page also checks by itself, every minute */
  const out = () => !!me && !S.get();
  ['click', 'submit'].forEach(t => document.addEventListener(t, e => { if (out()) { e.preventDefault(); e.stopImmediatePropagation(); } }, true));
  setInterval(() => { if (!me || out()) return; if (!sheet.open && !$('#view').contains(document.activeElement)) paint(false); }, 60000);

  /* ───────── the order popup, inside the space ─────────
     A request sent or changed from here shows up at once: the space takes the popup's event, so nothing leaves the page */
  const sentToast = d => {
    // settled while the popup was open: nothing was changed, and the home says where the request stands
    if (d.closed) return toast((store.get(d.id) || {}).status === 'rejected' ? 'طلبك تسكّر، والتبديل ما تسجّلش. تنجم تبعث طلب جديد' : 'طلبك تأكّد قبل ما يتسجّل التبديل، وما عادش يتبدّل من هنا. تحب تبدّل حاجة؟ كلّمنا');
    if (!d.edited) confetti();
    toast(d.same ? 'طلبك كيف ما هو: ما تبدّل فيه شي' : d.edited ? 'طلبك تبدّل. نثبّتو فيه معاك كي نكلّموك' : 'طلبك وصلنا! نكلّموك قريب باش نأكّدوه');
  };
  // not signed in: the door shows the request (sent: what the popup just did with it), with the way into the space
  const door = async (r, sent) => {
    auth.phone = r.client.phone; auth.check = await A.check(auth.phone); auth.req = r; pickId = r.id;
    auth.sent = !sent || sent.id !== r.id || sent.same || sent.closed ? '' : sent.edited ? 'edit' : 'new';
    auth.step = /^(blocked|wait)$/.test(auth.check.state) ? 'info' : 'req';
    renderAuth();
  };
  document.addEventListener('gc:sent', e => {
    const d = e.detail, r = store.get(d.id), to = `#home/${d.id}`;
    if (!r) return;
    e.preventDefault();
    if (!me) { smsHide(); return door(r, d); }
    pickId = d.id;
    sentToast(d);
    if (location.hash === to) paint(true); else location.hash = to;
  });
  // a new request asked for while as many as may already wait for us: said at once, before anything is filled in
  document.addEventListener('gc:full', e => {
    if (!me) return;
    e.preventDefault();
    toast(`عندك ${many(store.MAX_OPEN, 'طلب واحد يستنّى', 'زوز طلبات يستنّاو', 'طلبات يستنّاو', 'طلب يستنّاو')} التأكيد. نكلّموك قريب باش نأكّدوهم، ومن بعد تزيد اللي تحب`);
  });

  /* ───────── start ───────── */
  // coming from the order popup on the site: the request just sent or changed is handed over in this tab only
  let sent = null;
  try { sent = JSON.parse(sessionStorage.getItem('gc-sent') || 'null'); sessionStorage.removeItem('gc-sent'); } catch (e) {}
  // the space opens once the server has said who is here and what they may read
  G.ready.then(() => {
    if (!sent || !store.get(sent.id)) sent = null;
    readHash();
    me = S.get();
    if (me) {
      enter();
      if (sent && mine().some(r => r.id === sent.id)) sentToast(sent);
    } else {
      // a request sent from this browser is shown at the door, with the way in (its phone never travels in the address)
      const own = id => (id && G.mine.all().includes(id) && store.get(id)) || null;
      const r = own(sent && sent.id) || own(pickId) || own(G.mine.last());
      if (r && r.status !== 'rejected') door(r, sent);
      else renderAuth();
    }
  });
})();
