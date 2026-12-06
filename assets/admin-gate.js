/* Green Crown · the way into the admin. Staff sign in like a client, with their phone number and their own password
   (the account is opened once in «فضاء الحرفاء»; then it is given the admin role on the server). Nothing of the
   admin's pages is drawn before the server says this visitor is staff (GC.staff.is): admin.js and admin-hub.js wait
   for it. Signed in, the sidebar says who is in, with the way out. */
(() => {
  const G = window.GC;
  if (!G) return;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const use = id => `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
  const clean = v => String(v).replace(/\D/g, '').replace(/^216(?=\d{8})/, '').slice(0, 8);
  const NET = 'ما نجمناش نوصلو للسيرفر. ثبّت من الإنترنت وعاود.';
  const SPACE = '../account/';

  // signed in: who it is, in the sidebar (and the way out, there and on a phone's top bar)
  const me = () => {
    const box = $('.ad-me'), name = G.staff.name() || 'الإدارة', ph = G.staff.phone();
    if (box) box.innerHTML = `<i>${use('i-user')}</i><div><b>${esc(name)}</b><small dir="ltr">${esc(G.phoneTxt(ph))}</small></div>`;
    document.querySelectorAll('[data-signout]').forEach(b => { b.hidden = false; });
  };
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-signout]');
    if (!b) return;
    b.disabled = true;
    await G.session.end();
    location.reload();
  });

  /* ───────── the card over the page ───────── */
  let gate = null;
  const card = html => {
    if (!gate) {
      gate = document.createElement('div');
      gate.className = 'gate';
      gate.setAttribute('role', 'dialog');
      gate.setAttribute('aria-modal', 'true');
      gate.setAttribute('aria-labelledby', 'gateT');
      document.body.append(gate);
      document.body.classList.add('gated');
    }
    gate.innerHTML = `<div class="gate-c">
        <p class="gate-brand"><svg viewBox="0 0 100 70" aria-hidden="true"><use href="#logo"/></svg><span><b>التاج الأخضر</b><small>الإدارة</small></span></p>
        ${html}
      </div>`;
    requestAnimationFrame(() => (gate.querySelector('input, .b') || gate).focus({ preventScroll: true }));
  };
  const say = (msg, field) => {
    const e = $('.gate-err', gate);
    if (e) e.textContent = msg || '';
    gate.querySelectorAll('.gate-in').forEach(x => x.classList.toggle('bad', !!msg && x.dataset.f === field));
    if (msg && field) gate.querySelector(`[data-f="${field}"] input`)?.focus();
  };

  const signIn = (phone = '') => card(`
      <h1 id="gateT">ادخل للإدارة</h1>
      <p>برقم تليفونك وكلمة السرّ متاعك.</p>
      <form class="gate-f" novalidate>
        <label class="gate-l"><span>رقم التليفون</span>
          <span class="gate-in" data-f="phone"><b dir="ltr">+216</b><input name="phone" type="tel" inputmode="numeric" autocomplete="username" maxlength="11" dir="ltr" placeholder="22 123 456" value="${esc(phone)}" required></span></label>
        <label class="gate-l"><span>كلمة السرّ</span>
          <span class="gate-in" data-f="pw"><input name="pw" type="password" autocomplete="current-password" maxlength="64" required></span></label>
        <label class="ck"><input type="checkbox" name="remember" checked><span class="ck-b">${use('i-check')}</span><span>تفكّرني في الجهاز هذا</span></label>
        <p class="gate-err" role="alert"></p>
        <button class="b b-ok" type="submit">${use('i-lock')}<span>ادخل</span></button>
      </form>
      <p class="gate-alt">أوّل مرّة؟ حلّ حسابك في <a href="${SPACE}">فضاء الحرفاء</a> برقمك هذا. كي يولّي عندو صلاحية الإدارة، ادخل من هنا.</p>`);

  // signed in, but the account is not one of ours
  const notStaff = acc => card(`
      <span class="dg-ic warn">${use('i-lock')}</span>
      <h1 id="gateT">الحساب هذا ما عندوش صلاحية الإدارة</h1>
      <p>إنت داخل بـ <b dir="ltr">${esc(G.phoneTxt(acc ? acc.phone : ''))}</b>. اخرج منو وادخل بحساب الإدارة.</p>
      <button class="b b-ok" type="button" data-signout>${use('i-arrow')}<span>اخرج وادخل بحساب آخر</span></button>
      <p class="gate-alt"><a href="${SPACE}">ارجع لفضاءك</a></p>`);

  // no server to talk to
  const down = () => card(`
      <span class="dg-ic warn">${use('i-info')}</span>
      <h1 id="gateT">الإدارة ما حلّتش</h1>
      <p>${NET}</p>
      <button class="b b-ok" type="button" data-retry>${use('i-reset')}<span>عاود</span></button>`);

  document.addEventListener('click', e => { if (e.target.closest('.gate [data-retry]')) location.reload(); });
  document.addEventListener('input', e => {
    const t = e.target;
    if (!gate || !gate.contains(t)) return;
    if (t.name === 'phone') t.value = clean(t.value).replace(/^(\d{2})(\d{0,3})(\d{0,3})$/, (m, a, b, c) => [a, b, c].filter(Boolean).join(' '));
    say('');
  });
  document.addEventListener('submit', async e => {
    const f = e.target;
    if (!gate || !gate.contains(f)) return;
    e.preventDefault();
    const phone = clean(f.phone.value), pw = f.pw.value, go = $('[type=submit]', f);
    if (!/^[2-9]\d{7}$/.test(phone)) return say(phone ? 'الرقم التونسي فيه 8 أرقام.' : 'اكتب رقم تليفونك.', 'phone');
    if (!pw) return say('اكتب كلمة السرّ.', 'pw');
    if (go.disabled) return;
    go.disabled = true;
    go.lastElementChild.textContent = 'ندخلو…';
    const res = await G.accounts.login(phone, pw);
    if (!res.ok) {
      go.disabled = false;
      go.lastElementChild.textContent = 'ادخل';
      f.pw.value = '';
      return say({
        wrong: 'الرقم ولا كلمة السرّ غالطين.',
        many: 'حاولت برشا مرّات. استنّى خمس دقايق وعاود.',
        blocked: 'الحساب هذا موقوف.',
      }[res.why] || NET, res.why === 'wrong' || res.why === 'many' ? 'pw' : '');
    }
    G.session.start(phone, f.remember.checked);
    if (G.staff.is()) { location.reload(); return; }                // the page starts again, as staff
    notStaff(G.session.get());
  });

  /* ───────── start: staff go in; anyone else meets the card ───────── */
  G.ready.then(() => {
    if (G.staff.is()) return me();
    if (G.down) return down();
    const s = G.session.get();
    return s ? notStaff(s) : signIn();
  });
})();
