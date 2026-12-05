/* Green Crown · the shared core, used by the site (order.js), the client's space (account.js)
   and the admin (admin.js, admin-hub.js): the price model, the plot of trees, words and numbers, the life of
   a request and its steps after the confirmation, and the stores: requests, accounts, news, messages.
   There is no server yet: requests are kept in this browser (localStorage), so the admin opened in the
   same browser sees every request the site receives, live. The store's API stays the same when a
   server takes over. The words are in Tunisian, like the rest of the site. */
(() => {
  /* ───────── the price model: a right is priced from the oil a tree is expected to give ───────── */
  const TYPES = {
    int: { t: 'مكثّف سقوي', short: 'مكثّف', d: 500, y: 9.5, first: [3, 4], s: 'شجر متباعد: يعيش أكثر وحبّو أكبر.' },
    super: { t: 'فائق الكثافة', short: 'فائق الكثافة', d: 1250, y: 10.6, first: [2, 3], s: 'شجر متقارب في صفوف: تجني بكري.' },
  };
  const MODES = {
    receive: { t: 'تاخو الزيت', s: 'تاخو نصيبك زيت، معبّي في تونس.', i: 'oil' },
    delegate: { t: 'نبيعوهولك', s: 'نبيعو نصيبك ونحوّلولك الفلوس، بالتفاصيل الكل.', i: 'handshake' },
    season: { t: 'تختار كل موسم', s: 'نسألوك قبل كل جني، وتقرّر وقتها.', i: 'calendar' },
  };
  const TERMS = [10, 20];
  const GOVS = ['تونس', 'أريانة', 'بن عروس', 'منوبة', 'نابل', 'زغوان', 'بنزرت', 'باجة', 'جندوبة', 'الكاف', 'سليانة', 'سوسة',
    'المنستير', 'المهدية', 'صفاقس', 'القيروان', 'القصرين', 'سيدي بوزيد', 'قابس', 'مدنين', 'تطاوين', 'قفصة', 'توزر', 'قبلي'];
  const OIL = [.15, .2], PRICE_KG = 1.5, CARE_KG = 4.5, CARE_MIN = 10, PLANT = 2027, MAXQ = 1000, SELF_MAX = 24;

  const oil = k => { const kg = TYPES[k].y * 1000 / TYPES[k].d; return [kg * OIL[0], kg * OIL[1]]; };
  const midOil = k => { const [a, b] = oil(k); return (a + b) / 2; };
  const price = (k, y) => Math.round(midOil(k) * y * PRICE_KG);
  const care = k => Math.max(CARE_MIN, Math.round(midOil(k) * CARE_KG));
  // everything an order costs and gives, for an order {qty, type, term}
  const totals = o => {
    const p = price(o.type, o.term), c = care(o.type), [a, b] = oil(o.type);
    return { p, c, price: p * o.qty, care: c * o.qty, first: (p + c) * o.qty, oil: [a * o.qty, b * o.qty] };
  };

  /* ───────── words and numbers ───────── */
  const num = n => Math.round(n).toLocaleString('en-US');
  const dt = n => `${num(n)} د.ت`;
  const kg = n => n < 10 ? String(+n.toFixed(2)) : n < 100 ? String(+n.toFixed(1)) : num(n);
  const olives = n => n === 1 ? 'زيتونة وحدة' : n === 2 ? 'زوز زيتونات' : n <= 10 ? `${n} زيتونات` : `${num(n)} زيتونة`;
  const years = y => y <= 10 ? `${y} سنين` : `${y} سنة`;
  const pad6 = n => String(n).padStart(6, '0');
  const harvest = k => `${PLANT + TYPES[k].first[0]} – ${PLANT + TYPES[k].first[1]}`;
  const phoneTxt = p => p && p.length === 8 ? `+216 ${p.slice(0, 2)} ${p.slice(2, 5)} ${p.slice(5)}` : (p || '');
  const LOC = 'ar-TN-u-nu-latn';
  const dateTxt = (iso, opt = { day: 'numeric', month: 'long', year: 'numeric' }) => new Date(iso).toLocaleDateString(LOC, opt);
  const timeTxt = iso => new Date(iso).toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit', hour12: false });
  // "how long ago", in plain words
  const rel = iso => {
    const m = Math.round((Date.now() - new Date(iso)) / 60000);
    if (m < 1) return 'توّا';
    if (m < 60) return `قبل ${m} دق`;
    const h = Math.round(m / 60);
    if (h < 24) return `قبل ${h} ${h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : 'سوايع'}`;
    const d = Math.round(h / 24);
    if (d === 1) return 'البارح';
    if (d < 7) return `قبل ${d} ${d === 2 ? 'يومين' : 'أيّام'}`;
    return dateTxt(iso, { day: 'numeric', month: 'short' });
  };

  /* ───────── the plot: 5 rows of 12 trees, some already taken; a tree is named like a seat ───────── */
  const ROWS = 'ABCDE', COLS = 12, FIRST_NO = 401;
  const PLOT = Array.from({ length: ROWS.length * COLS }, (_, i) => ({
    i, row: ROWS[Math.floor(i / COLS)], col: i % COLS + 1, no: pad6(FIRST_NO + i), taken: (i * 37 + 11) % 100 < 27,
  }));
  const treeName = t => `${t.row}${t.col}`;
  // fill a hand-picked list up to q trees with the nearest free ones, or trim it
  // busy: trees held by other requests (store.held), on top of the ones taken from the start
  const fitPicked = (picked, q, busy = new Set()) => {
    const out = picked.filter(i => !busy.has(i)).slice(0, q), free = PLOT.filter(p => !p.taken && !busy.has(p.i) && !out.includes(p.i));
    if (!free.length) return out;
    const anchor = out.length ? out[out.length - 1] : free[0].i;
    free.sort((a, b) => Math.abs(a.i - anchor) - Math.abs(b.i - anchor)).slice(0, q - out.length).forEach(p => out.push(p.i));
    return out;
  };
  /* the trees of a request: [{no, place}]. Chosen by hand, they are its picks on the plot A – E, each with its place.
     Chosen by us, they are given when the request is confirmed and kept on it (rec.trees, see settle): none before that */
  const trees = r => r.order.pick === 'self'
    ? r.order.picked.slice().sort((a, b) => a - b).map(i => ({ no: PLOT[i].no, place: treeName(PLOT[i]) }))
    : (r.trees || []).map(no => ({ no, place: '' }));

  /* ───────── the life of a request ───────── */
  const STATUS = {
    new: { t: 'جديد', s: 'وصل، ومازال ما تحلّش' },
    review: { t: 'في المراجعة', s: 'نتّصلو بالحريف ونضبطو التفاصيل' },
    confirmed: { t: 'مأكّد', s: 'الحريف يحلّ حسابو برقم تليفونو' },
    rejected: { t: 'مرفوض', s: 'الطلب تسكّر' },
  };
  // how each field reads, to say what an edit changed
  const FIELDS = {
    qty: { l: 'الزيتونات', v: o => olives(o.qty) },
    type: { l: 'النوع', v: o => TYPES[o.type].t },
    term: { l: 'المدّة', v: o => `${years(o.term)} إنتاجية` },
    pick: { l: 'الاختيار', v: o => o.pick === 'auto' ? 'نختاروهملو' : 'اختارهم بروحو' },
    picked: { l: 'الزيتونات المختارة', v: o => o.pick === 'self' && o.picked.length ? o.picked.slice().sort((a, b) => a - b).map(i => treeName(PLOT[i])).join(' ') : '—' },
    mode: { l: 'الإنتاج', v: o => MODES[o.mode].t },
    name: { l: 'الاسم', v: c => c.name },
    phone: { l: 'التليفون', v: c => phoneTxt(c.phone) },
    email: { l: 'الإيمايل', v: c => c.email || '—' },
    gov: { l: 'الولاية', v: c => c.gov || '—' },
  };

  /* ───────── the store ───────── */
  const KEY = 'gc-requests-v1';
  const now = () => new Date().toISOString();
  const ago = h => new Date(Date.now() - h * 3600e3).toISOString();
  const read = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return Array.isArray(v) ? v : null; } catch (e) { return null; } };
  /* the trees we choose are given when a request is confirmed, and kept on it (rec.trees): the next numbers after the
     plot A – E, never one twice. So nothing shifts later, two clients never read the same number, and the admin and the
     client read the same ones. A request that leaves the confirmation gives them back. Checked on every write (and on
     reading requests confirmed before this was kept), so no path can forget it. Answers: did anything change */
  const settle = list => {
    let n = list.reduce((m, r) => Math.max(m, ...(r.trees || []).map(Number)), FIRST_NO + PLOT.length - 1), changed = false;
    list.slice().sort((a, b) => new Date(a.created) - new Date(b.created)).forEach(r => {
      const ours = r.status === 'confirmed' && r.order.pick !== 'self';
      if (!ours) { if (r.trees) { delete r.trees; changed = true; } return; }
      if (r.trees && r.trees.length === r.order.qty) return;
      r.trees = Array.from({ length: r.order.qty }, () => pad6(++n));
      changed = true;
    });
    return changed;
  };
  const save = list => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) {} };
  const write = list => {
    settle(list);
    save(list);
    document.dispatchEvent(new CustomEvent('gc:requests'));
  };

  // a few requests to start from, so the admin is never an empty room
  const seed = () => {
    const P = (qty, type, term, mode, pick = 'auto', picked = []) => ({ qty, type, term, pick, picked, mode });
    const C = (name, phone, gov = '', email = '') => ({ name, phone, gov, email });
    const opened = h => ({ h, by: 'admin', kind: 'status', to: 'review', text: 'الطلب تحلّ، وبدات المراجعة' });
    const okd = h => ({ h, by: 'admin', kind: 'status', to: 'confirmed', text: 'الطلب تأكّد بعد ما كلّمنا الحريف' });
    const list = [
      { n: 1031, h: .6, status: 'new', client: C('سلمى بن علي', '98765432', 'صفاقس', 'salma.benali@example.com'), order: P(5, 'int', 20, 'receive') },
      { n: 1030, h: 2.4, status: 'new', client: C('يوسف الطرابلسي', '22418905', 'تونس'), order: P(12, 'super', 20, 'delegate', 'self', fitPicked([14, 15], 12)) },
      { n: 1029, h: 7, status: 'new', client: C('مريم الشابي', '55102733', 'سوسة', 'mariem.c@example.com'), order: P(1, 'int', 10, 'season') },
      { n: 1028, h: 20, status: 'review', client: C('أنيس القروي', '97330418', 'نابل'), order: P(20, 'int', 20, 'receive'),
        log: [opened(19), { h: 18, by: 'admin', kind: 'edit', reason: 'الحريف طلب', note: 'كلّمنا وحب يضاعف العدد.', changes: [{ k: 'qty', from: '10 زيتونات', to: '20 زيتونة' }] }] },
      { n: 1027, h: 30, status: 'review', client: C('هالة بن يوسف', '50677120', 'المنستير', 'hela.by@example.com'), order: P(3, 'super', 10, 'delegate'),
        log: [opened(28), { h: 27, by: 'admin', kind: 'note', text: 'ما جاوبتش في أوّل تليفون. نعاودو غدوة الصباح.' }] },
      { n: 1026, h: 52, status: 'confirmed', client: C('كريم الجلاصي', '23904561', 'أريانة'), order: P(50, 'super', 20, 'delegate'), account: true,
        steps: { contract: ago(26) },
        log: [opened(50), { h: 46, by: 'admin', kind: 'edit', reason: 'الحريف طلب', note: '', changes: [{ k: 'term', from: '10 سنين إنتاجية', to: '20 سنة إنتاجية' }] }, okd(45),
          { h: 40, by: 'admin', kind: 'account', text: 'حلّينا حساب للحريف' }, { h: 26, by: 'admin', kind: 'step', step: 'contract', text: 'العقد حاضر' }] },
      { n: 1025, h: 75, status: 'confirmed', client: C('نور الهدى السعيدي', '29811046', 'القيروان', 'nour.s@example.com'), order: P(10, 'int', 20, 'receive'),
        log: [opened(73), okd(70)] },
      { n: 1024, h: 98, status: 'rejected', client: C('محمد علي الزواري', '54220987', 'قابس'), order: P(100, 'super', 20, 'delegate'),
        log: [opened(96), { h: 90, by: 'admin', kind: 'status', to: 'rejected', reason: 'الحريف حب يبطّل', text: 'الطلب تسكّر', note: 'يحب يبدا بعدد أقل في الموسم الجاي.' }] },
      { n: 1023, h: 140, status: 'confirmed', client: C('إيناس المكني', '92017654', 'المهدية'), order: P(2, 'int', 10, 'receive'),
        log: [opened(139), okd(120)] },
    ];
    return list.map(r => ({
      id: `GC-${String(r.n).padStart(5, '0')}`, created: ago(r.h), status: r.status, seen: r.status !== 'new',
      client: r.client, order: r.order, account: !!r.account, steps: r.steps || {},
      history: [{ at: ago(r.h), by: 'client', kind: 'created', text: 'بعث الطلب من الموقع' }, ...(r.log || []).map(({ h, ...e }) => ({ at: ago(h), ...e }))],
    }));
  };

  const all = () => {
    let list = read();
    if (!list) { list = seed(); write(list); }
    else if (settle(list)) save(list);
    return list.slice().sort((a, b) => new Date(b.created) - new Date(a.created));
  };
  const get = id => all().find(r => r.id === id) || null;
  const nextId = list => `GC-${String(list.reduce((m, r) => Math.max(m, +r.id.slice(3) || 0), 1000) + 1).padStart(5, '0')}`;
  // a new request from the site; sent while signed in, it also belongs to that account (owner), whatever phone it carries
  const create = ({ client, order }) => {
    const list = all(), at = now(), me = session.get();
    const rec = {
      id: nextId(list), created: at, status: 'new', seen: false, client: { ...client }, account: !!accGet(client.phone), owner: me ? me.phone : '', steps: {},
      order: { qty: order.qty, type: order.type, term: order.term, pick: order.pick, picked: order.picked.slice(), mode: order.mode },
      history: [{ at, by: 'client', kind: 'created', text: 'بعث الطلب من الموقع' }],
    };
    list.push(rec);
    write(list);
    return rec;
  };
  // change one request: fn(rec) edits it in place, and may return a history entry to add
  const update = (id, fn) => {
    const list = all(), rec = list.find(r => r.id === id);
    if (!rec) return null;
    const e = fn(rec);
    if (e) rec.history.push({ at: now(), by: 'admin', ...e });
    write(list);
    return rec;
  };
  /* a request is the client's to change until we confirm it: the popup, opened on it, writes into it, and the history
     says what changed. Confirmed once, it is locked for them, for good: from there only we change it, with them on the
     phone (even if it comes back to review). Another request is always a new one, never a change of the first. */
  const isOpen = r => r.status === 'new' || r.status === 'review';
  const canEdit = r => isOpen(r) && !r.history.some(e => e.kind === 'status' && e.to === 'confirmed');
  // whose request: an account's, by the phone on it, or because that account sent it (under any phone)
  const belongs = (r, phone) => !!phone && (r.client.phone === phone || r.owner === phone);
  const ofClient = phone => all().filter(r => belongs(r, phone));
  /* is this request the caller's to open? Signed in: their account's. Or one sent from this browser, while no account
     stands behind it: once its phone has an account (or an account sent it), that account is the key, and signing in the way */
  const theirs = r => { const me = session.get(); return (!!me && belongs(r, me.phone)) || (mine.all().includes(r.id) && !r.owner && !accGet(r.client.phone)); };
  const MAX_OPEN = 3;                                                 // requests one sender can have waiting for us at a time
  const waiting = phone => all().filter(r => isOpen(r) && belongs(r, phone)).length;
  /* has the sender as many waiting as they may? Signed in: the ones their account sent, or that carry its phone and left
     from this browser, so what a stranger types under their number never counts against them. Otherwise: the ones
     under the phone typed */
  const over = (phone = '') => {
    const me = session.get(), own = mine.all();
    return (me ? all().filter(r => isOpen(r) && (r.owner === me.phone || (r.client.phone === me.phone && own.includes(r.id)))).length : waiting(phone)) >= MAX_OPEN;
  };
  // the request a client would change: their newest one that still can be
  const openOf = phone => all().find(r => canEdit(r) && belongs(r, phone)) || null;
  /* a tree chosen by hand in a request that is still alive is held for it: no other request, the same client's or
     anyone else's, can choose it. except: the request being changed, whose own trees stay its own */
  const held = (except = '') => new Set(all().filter(r => r.status !== 'rejected' && r.id !== except && r.order.pick === 'self').flatMap(r => r.order.picked));
  // what changed between two orders or two clients, as it reads: [{k, from, to}]
  const diff = (a, b, keys) => keys.map(k => ({ k, from: FIELDS[k].v(a), to: FIELDS[k].v(b) })).filter(x => x.from !== x.to);
  /* the one door from the site. Whatever is refused writes nothing.
     id: the request the popup was opened on, to change it. It must be the caller's (theirs) and still theirs to change;
         its phone can be corrected too, if it was mistyped.
         denied: it is not theirs, or no longer (signed out meanwhile, an account stands behind it now). No new request
                 is filed in its place: a change never turns into another request.
         closed: we confirmed or closed it meanwhile.
     no id: a new request, always.
         full: the sender already has MAX_OPEN requests waiting (over).
     blocked (with denied): the phone's account is stopped.
     clash: trees chosen by hand that another request took meanwhile (their indexes).
     The server applies the same rules once the store is Supabase. */
  const send = ({ client, order, id }) => {
    const me = session.get(), none = { edited: false, changes: [] };
    const was = id ? get(id) : null;
    if (id && !(was && theirs(was))) return { ...none, rec: null, denied: true };
    if ((accGet(client.phone) || {}).blocked) return { ...none, rec: null, denied: true, blocked: true };
    if (was && !canEdit(was)) return { ...none, rec: was, closed: true };
    const busy = held(was ? was.id : '');
    const clash = order.pick === 'self' ? order.picked.filter(i => busy.has(i) || !PLOT[i] || PLOT[i].taken) : [];
    if (clash.length) return { ...none, rec: null, clash };
    if (!was) return over(client.phone) ? { ...none, rec: null, full: true } : { ...none, rec: create({ client, order }) };
    const o = { qty: order.qty, type: order.type, term: order.term, pick: order.pick, picked: order.picked.slice(), mode: order.mode };
    const c = { ...was.client, name: client.name, phone: client.phone, email: client.email || '', gov: client.gov || '' };
    const changes = [...diff(was.order, o, ['qty', 'type', 'term', 'pick', 'picked', 'mode']), ...diff(was.client, c, ['name', 'phone', 'email', 'gov'])];
    const rec = update(was.id, r => {
      r.order = o; r.client = c; r.account = !!accGet(c.phone);
      if (me && !r.owner) r.owner = me.phone;
      if (!changes.length) return null;                               // the same request, sent twice: nothing to say
      r.clientEdit = now();                                           // the admin's list marks it until it is opened
      return { by: 'client', kind: 'edit', changes };
    });
    return { rec, edited: true, changes };
  };
  /* the admin's moves, and no others: a request that waits for us is opened (review), then confirmed or refused; a
     refused one can come back to review, and so can a confirmed one while none of its steps is marked. Anything else
     (a button drawn before the request changed, a second tab) is refused: null, and nothing is written.
     A request that comes back from a refusal may have lost trees it had chosen to another request meanwhile: they are
     replaced by the nearest free ones, or, with none left, the choice goes back to us. lost: how many were replaced */
  const stepped = r => !!r && Object.values(r.steps || {}).some(Boolean);
  const canMove = (r, to) => !!r && r.status !== to
    && (to === 'review' ? r.status !== 'confirmed' || !stepped(r) : (to === 'confirmed' || to === 'rejected') && isOpen(r));
  const move = (id, to, entry = {}) => {
    const was = get(id);
    if (!canMove(was, to)) return null;
    let lost = 0;
    const rec = update(id, r => {
      if (was.status === 'rejected' && r.order.pick === 'self') {
        const busy = held(id), o = r.order, keep = o.picked.filter(i => !busy.has(i));
        lost = o.picked.length - keep.length;
        if (lost) {
          const fit = fitPicked(keep, o.qty, busy);
          r.order = fit.length === o.qty ? { ...o, picked: fit } : { ...o, pick: 'auto', picked: [] };
          r.history.push({ at: now(), by: 'admin', kind: 'edit', reason: 'توفّر الشجر', note: '', changes: diff(o, r.order, ['pick', 'picked']) });
        }
      }
      r.status = to; r.seen = true; delete r.clientEdit;
      return { kind: 'status', to, ...entry };
    });
    return { rec, lost };
  };
  const reset = () => { const list = seed(); write(list); return list; };
  // another tab (the site, or a second admin) changed the requests
  addEventListener('storage', e => { if (e.key === KEY) document.dispatchEvent(new CustomEvent('gc:requests', { detail: { remote: true } })); });

  // the requests sent from this browser, so the client never loses the way back to theirs
  const MINE = 'gc-mine-v1';
  const mineAll = () => { try { const v = JSON.parse(localStorage.getItem(MINE)); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  const mine = {
    all: mineAll,
    add: id => { try { localStorage.setItem(MINE, JSON.stringify([...mineAll().filter(x => x !== id), id].slice(-20))); } catch (e) {} },
    last: () => mineAll().slice().reverse().find(id => get(id)) || null,
    // signing out of an account takes its requests off this browser's list: whoever comes next is not shown them
    forget: phone => { try { localStorage.setItem(MINE, JSON.stringify(mineAll().filter(id => { const r = get(id); return !!r && !belongs(r, phone); }))); } catch (e) {} },
  };

  /* ───────── after the confirmation: four steps, then the trees grow ─────────
     rec.steps = { contract, signed, paid, planted }: the time each was marked by the admin, or nothing yet */
  const STEPS = [
    { k: 'contract', t: 'العقد', done: 'العقد حاضر', wait: 'نحضّرو في العقد', i: 'contract' },
    { k: 'signed', t: 'الإمضاء', done: 'العقد تمضى', wait: 'يستنّى الإمضاء', i: 'certificate' },
    { k: 'paid', t: 'الخلاص', done: 'الخلاص وصل', wait: 'يستنّى الخلاص', i: 'card' },
    { k: 'planted', t: 'الغراسة', done: 'الشجر تغرس', wait: 'يستنّى الغراسة', i: 'sapling' },
  ];
  // the next step of a confirmed request (null before the confirmation, and once the trees are in the ground)
  const nextStep = r => r.status !== 'confirmed' ? null : STEPS.find(s => !(r.steps || {})[s.k]) || null;
  const PAYS = { bank: 'تحويل بنكي', office: 'كاش في المكتب', cheque: 'شيك' };
  const PLACES = { tn: 'تونس · المقرّ', ss: 'سوسة', sf: 'صفاقس', kr: 'القيروان · الضيعة' };
  const SEASON = `${PLANT}-11-01`;                                    // when the planting season opens

  /* ───────── more stores, the same pattern: accounts, news, the client's messages, and the SMS sent ───────── */
  const KEYS = { accounts: 'gc-accounts-v1', updates: 'gc-updates-v1', asks: 'gc-asks-v1', session: 'gc-session-v1', sms: 'gc-sms-v1' };
  const readL = k => { try { const v = JSON.parse(localStorage.getItem(k)); return Array.isArray(v) ? v : null; } catch (e) { return null; } };
  const saveL = (k, list, quiet) => {
    try { localStorage.setItem(k, JSON.stringify(list)); } catch (e) {}
    if (!quiet) document.dispatchEvent(new CustomEvent('gc:data', { detail: { key: k } }));
  };
  const listOf = (k, seedFn) => () => { let l = readL(k); if (!l) { l = seedFn(); saveL(k, l, true); } return l; };
  /* an id never comes back: a news item or a message removed leaves its number unused. (A number used again would
     look already read to whoever read the first one.) The last number given, per kind, is kept beside the lists */
  const SEQ = 'gc-seq-v1';
  const newId = (list, p) => {
    let seq = {};
    try { seq = JSON.parse(localStorage.getItem(SEQ)) || {}; } catch (e) {}
    const n = Math.max(+seq[p] || 0, list.reduce((m, x) => Math.max(m, +x.id.slice(2) || 0), 0)) + 1;
    try { localStorage.setItem(SEQ, JSON.stringify({ ...seq, [p]: n })); } catch (e) {}
    return `${p}-${String(n).padStart(4, '0')}`;
  };

  /* passwords and SMS codes are kept hashed (PBKDF2), never as typed.
     This is the stand-in for the real sign-in (Supabase), which takes over with the same calls. */
  const enc = new TextEncoder();
  const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  const salt = () => hex(crypto.getRandomValues(new Uint8Array(16)));
  const hash = async (secret, s) => {
    const key = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(s), iterations: 100000, hash: 'SHA-256' }, key, 256));
  };

  // the accounts: one per phone number, opened by the client once a request is confirmed (or by us, for them)
  const seedAccounts = () => [
    { phone: '23904561', name: 'كريم الجلاصي', email: '', gov: 'أريانة', created: ago(40), by: 'admin', salt: '', hash: '',
      mustChange: false, blocked: false, tries: 0, waitUntil: null, seen: '', read: [], names: {},
      log: [{ at: ago(40), by: 'admin', text: 'حلّينالو الحساب، خاطر ما يستعملش برشا الإنترنت، ووصلو SMS' }] },
  ];
  const accAll = listOf(KEYS.accounts, seedAccounts);
  const accGet = phone => accAll().find(a => a.phone === phone) || null;
  const accPut = (phone, fn) => {
    const l = accAll(), a = l.find(x => x.phone === phone);
    if (!a) return null;
    fn(a);
    saveL(KEYS.accounts, l);
    return a;
  };
  const ofPhone = phone => all().filter(r => r.client.phone === phone);
  // the request that says most about a phone: a confirmed one, then one still open, then the last one
  const mainReq = phone => {
    const reqs = ofPhone(phone);
    return reqs.find(r => r.status === 'confirmed') || reqs.find(r => r.status === 'new' || r.status === 'review') || reqs[0] || null;
  };
  // an account opened: every request of that phone now says so
  const linkRequests = (phone, by) => ofPhone(phone).filter(r => !r.account).forEach(r =>
    update(r.id, rec => { rec.account = true; return { kind: 'account', by, text: by === 'admin' ? 'حلّينا حساب للحريف' : 'الحريف حلّ حسابو' }; }));
  const blank = (phone, who, by) => {
    const at = now();
    return { phone, name: who.name, email: who.email || '', gov: who.gov || '', created: at, by, salt: '', hash: '',
      mustChange: false, blocked: false, tries: 0, waitUntil: null, seen: '', read: [], names: {}, log: [] };
  };
  const accounts = {
    all: () => accAll().slice(),
    get: accGet,
    /* what a phone number can do on the sign-in page:
       login (a password is set) · claim (we opened it; the client still has to come in by SMS and choose one)
       signup (no account yet: anyone can open one, with or before a request; req is their main request, or null) · wait · blocked */
    check: phone => {
      const a = accGet(phone);
      if (a) {
        if (a.blocked) return { state: 'blocked', acc: a };
        if (a.waitUntil && new Date(a.waitUntil) > Date.now()) return { state: 'wait', acc: a };
        return { state: a.hash ? 'login' : 'claim', acc: a };
      }
      return { state: 'signup', req: mainReq(phone) };
    },
    /* the client opens their account: their phone is proven by an SMS code (proof, from sms.verifyCode), then the password they chose.
       They tell us their name (who: { name }): a request under their phone may have been typed by anyone, so its name
       is only what we fall back on */
    signup: async (phone, password, proof, who = {}) => {
      const c = accounts.check(phone);
      if (c.state !== 'signup') return { ok: false, state: c.state };
      const name = String(who.name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
      if (!c.req && name.length < 2) return { ok: false, why: 'name', state: c.state };
      if (!(await sms.useProof(phone, proof))) return { ok: false, why: 'proof', state: c.state };
      const a = blank(phone, c.req ? { ...c.req.client, ...(name.length >= 2 ? { name } : {}) } : { name }, 'client'), s = salt();
      a.salt = s; a.hash = await hash(password, s); a.seen = a.created;
      a.log.push({ at: a.created, by: 'client', text: 'حلّ حسابو، ورقمو تثبّت بـ SMS' });
      const l = accAll(); l.push(a); saveL(KEYS.accounts, l);
      linkRequests(phone, 'client');
      return { ok: true, acc: a };
    },
    // we open it for a client who prefers it: an SMS tells them it is ready; they come in by SMS code and choose a password
    // text: the SMS as the admin worded it (the usual one otherwise)
    openFor: async (phone, text) => {
      if (accGet(phone)) return { ok: false, why: 'exists' };
      const r = ofPhone(phone).find(x => x.status === 'confirmed');
      if (!r) return { ok: false, why: 'none' };
      const a = blank(phone, r.client, 'admin');
      a.log.push({ at: a.created, by: 'admin', text: 'حلّينالو الحساب، ووصلو SMS' });
      const l = accAll(); l.push(a); saveL(KEYS.accounts, l, true);
      linkRequests(phone, 'admin');
      await sms.send(phone, 'account', text || sms.text('account', r));
      return { ok: true, acc: a };
    },
    // a forgotten password, or the first one of an account we opened: the SMS code is the proof
    resetPassword: async (phone, password, proof) => {
      const a = accGet(phone);
      if (!a || a.blocked) return { ok: false, why: a ? 'blocked' : 'none' };
      if (!(await sms.useProof(phone, proof))) return { ok: false, why: 'proof' };
      const s = salt(), h = await hash(password, s), first = !a.hash;
      const acc = accPut(phone, x => {
        x.salt = s; x.hash = h; x.mustChange = false; x.tries = 0; x.waitUntil = null; x.seen = now(); delete x.code;
        x.log.push({ at: now(), by: 'client', text: first ? 'دخل أوّل مرّة بكود SMS، واختار كلمة السرّ' : 'بدّل كلمة السرّ بكود SMS' });
      });
      return { ok: true, acc };
    },
    // with the password: five wrong tries stop it for 10 minutes (an SMS code still lets the client choose a new one)
    login: async (phone, password) => {
      const a = accGet(phone);
      if (!a) return { ok: false, why: 'none' };
      if (a.blocked) return { ok: false, why: 'blocked' };
      if (a.waitUntil && new Date(a.waitUntil) > Date.now()) return { ok: false, why: 'wait', until: a.waitUntil };
      if (!(a.hash && await hash(password, a.salt) === a.hash)) {
        const tries = (a.tries || 0) + 1, stop = tries >= 5;
        accPut(phone, x => { x.tries = stop ? 0 : tries; x.waitUntil = stop ? new Date(Date.now() + 10 * 60e3).toISOString() : null; });
        return { ok: false, why: stop ? 'wait' : 'wrong', left: 5 - tries };
      }
      const acc = accPut(phone, x => { x.tries = 0; x.waitUntil = null; x.seen = now(); });
      return { ok: true, acc };
    },
    // from the profile, once signed in and the old password checked (verify)
    setPassword: async (phone, password) => {
      const me = session.get();
      if (!me || me.phone !== phone) return null;
      const s = salt(), h = await hash(password, s);
      return accPut(phone, a => {
        a.log.push({ at: now(), by: 'client', text: a.hash ? 'بدّل كلمة السرّ' : 'اختار كلمة السرّ' });
        a.salt = s; a.hash = h; a.mustChange = false;
      });
    },
    // the old password first, when the client changes it from their profile
    verify: async (phone, password) => { const a = accGet(phone); return !!(a && a.hash && await hash(password, a.salt) === a.hash); },
    update: accPut,
    // stopping an account also signs it out everywhere: opening it again needs a fresh sign-in
    block: (phone, on, why = '') => accPut(phone, a => { a.blocked = on; if (on) a.out = now(); a.log.push({ at: now(), by: 'admin', text: on ? `سكّرنا الحساب${why ? `: ${why}` : ''}` : 'رجّعنا حلّينا الحساب' }); }),
    markRead: (phone, ids) => accPut(phone, a => { a.read = [...new Set([...(a.read || []), ...ids])].slice(-400); }),
  };

  // who is signed in, in this browser: kept for 30 days when "remember me", otherwise until the tab closes
  const session = {
    get: () => {
      let s = null;
      try { s = JSON.parse(sessionStorage.getItem(KEYS.session) || localStorage.getItem(KEYS.session)); } catch (e) {}
      if (!s || !s.phone) return null;
      if (new Date(s.until) < Date.now()) { session.end(); return null; }   // run out: said to the pages, like any way out
      const a = accGet(s.phone);
      if (!a || a.blocked || (a.out && s.at < a.out)) { session.end(); return null; }
      return a;
    },
    start: (phone, remember) => {
      const s = JSON.stringify({ phone, at: now(), until: new Date(Date.now() + (remember ? 30 : 1) * 864e5).toISOString() });
      try { sessionStorage.removeItem(KEYS.session); localStorage.removeItem(KEYS.session); (remember ? localStorage : sessionStorage).setItem(KEYS.session, s); } catch (e) {}
    },
    end: () => {
      try { sessionStorage.removeItem(KEYS.session); localStorage.removeItem(KEYS.session); } catch (e) {}
      document.dispatchEvent(new CustomEvent('gc:data', { detail: { key: KEYS.session } }));
    },
  };

  // news for the clients: to everyone, or to one client; 'step' news are sent by the admin's steps on a request
  const NEWS = {
    news: { t: 'أخبار', i: 'sun' },
    planting: { t: 'الغراسة', i: 'sapling' },
    care: { t: 'العناية', i: 'water' },
    harvest: { t: 'الجني', i: 'oil' },
    report: { t: 'تقرير', i: 'report' },
    step: { t: 'طلبك', i: 'contract' },
  };
  const seedUpdates = () => [
    { id: 'U-0001', at: ago(150), kind: 'news', to: 'all', by: 'admin', title: 'مرحبا بيك في فضاء الحرفاء',
      body: 'هنا تلقى كل جديد على زيتوناتك: الخطوات متاع طلبك، الغراسة، العناية، والجني. وأي سؤال، ابعثلنا من «رسايلي» ونجاوبوك.' },
    { id: 'U-0002', at: ago(74), kind: 'planting', to: 'all', by: 'admin', title: 'بدينا نحضّرو الأرض في القيروان',
      body: 'حرثنا وسوّينا القطعة A – E، وبدينا نركّبو قنوات السقي قطرة قطرة. كل شي يمشي باش نغرسو في موسم 2027.' },
    { id: 'U-0003', at: ago(22), kind: 'care', to: 'all', by: 'admin', title: 'الشتلات في المشتل',
      body: 'الشتلات اللي باش تولّي زيتوناتكم تكبر توّا في المشتل، تحت عين الفلّاح، باش تكون قوية نهار الغراسة.' },
  ];
  const updAll = listOf(KEYS.updates, seedUpdates);
  const updates = {
    all: () => updAll().slice().sort((a, b) => new Date(b.at) - new Date(a.at)),
    forPhone: phone => updates.all().filter(u => u.to === 'all' || u.to === phone),
    // a client's news: for everyone, for them, or about a request that is theirs (sent by their account under another phone)
    forClient: phone => { const ids = new Set(ofClient(phone).map(r => r.id)); return updates.all().filter(u => u.to === 'all' || u.to === phone || (!!u.req && ids.has(u.req))); },
    create: ({ kind, title, body, to = 'all', req = '' }) => {
      const l = updAll(), u = { id: newId(l, 'U'), at: now(), kind, to, req, by: 'admin', title, body };
      l.push(u); saveL(KEYS.updates, l);
      return u;
    },
    remove: id => saveL(KEYS.updates, updAll().filter(u => u.id !== id)),
  };

  // what a client asks us, as a short thread: a question, a visit, a time to sign, "I paid", a change.
  // 'code' is only for old threads, from before the codes came by SMS: nobody asks for one any more.
  const ASKS = {
    question: { t: 'سؤال', i: 'hand' },
    visit: { t: 'زيارة للضيعة', i: 'pin' },
    sign: { t: 'موعد الإمضاء', i: 'contract' },
    paid: { t: 'خلّصت', i: 'card' },
    mode: { t: 'تبديل الإنتاج', i: 'handshake' },
    code: { t: 'كود دخول', i: 'key' },
  };
  const ASK_STATUS = { open: 'مفتوح', done: 'تسكّر', no: 'ما تقبلش' };
  const seedAsks = () => [];
  const askAll = listOf(KEYS.asks, seedAsks);
  // an old "give me a code" still open: closed, with the word that the code now comes by itself
  (() => {
    const l = readL(KEYS.asks);
    if (!l || !l.some(q => q.kind === 'code' && q.status === 'open')) return;
    const at = now();
    l.forEach(q => {
      if (q.kind !== 'code' || q.status !== 'open') return;
      q.status = 'done'; q.closed = at; q.seen = { ...(q.seen || {}), admin: at };
      q.thread.push({ at, by: 'admin', end: 'done', text: 'توّا الكود يوصلك وحدو في SMS: ادخل لـ «فضاءك» برقم تليفونك، ونبعثولك كود.' });
    });
    saveL(KEYS.asks, l, true);
  })();
  const askPut = (id, fn) => {
    const l = askAll(), q = l.find(x => x.id === id);
    if (!q) return null;
    fn(q);
    saveL(KEYS.asks, l);
    return q;
  };
  const lastBy = (q, who) => { const e = q.thread.filter(m => m.by === who).pop(); return e ? e.at : ''; };
  // another open message of the same kind on the same request, for the kinds that go one at a time
  const twin = q => ['sign', 'paid', 'mode'].includes(q.kind) && !!asks.openFor(q.req, q.kind);
  const asks = {
    all: () => askAll().slice().sort((a, b) => new Date(lastAt(b)) - new Date(lastAt(a))),
    get: id => askAll().find(q => q.id === id) || null,
    forPhone: phone => asks.all().filter(q => q.phone === phone),
    // a client's messages: the ones they sent, and the ones about a request that is theirs (whoever sent them)
    forClient: phone => { const ids = new Set(ofClient(phone).map(r => r.id)); return asks.all().filter(q => q.phone === phone || (!!q.req && ids.has(q.req))); },
    // the open one of a kind, so a client never sends the same thing twice
    openOf: (phone, kind, req = '') => askAll().find(q => q.phone === phone && q.kind === kind && q.status === 'open' && (!req || q.req === req)) || null,
    // about a request there is one open message of a kind at most, whoever sent it
    openFor: (req, kind) => (!!req && askAll().find(q => q.req === req && q.kind === kind && q.status === 'open')) || null,
    /* the last one of a kind on a request that we did not refuse, open or closed: the appointment a client chose is
       still theirs once we answered and closed the message */
    lastFor: (req, kind) => (!!req && askAll().filter(q => q.req === req && q.kind === kind && q.status !== 'no').sort((a, b) => new Date(b.at) - new Date(a.at))[0]) || null,
    create: ({ phone, name, kind, req = '', data = {}, text = '' }) => {
      const l = askAll(), at = now();
      const q = { id: newId(l, 'Q'), at, phone, name, kind, req, data, status: 'open', thread: [{ at, by: 'client', text }], seen: { admin: '', client: at } };
      l.push(q); saveL(KEYS.asks, l);
      return q;
    },
    // a closed message takes no more words, and is not closed twice (null: a form or a button drawn before it closed)
    reply: (id, by, text) => (asks.get(id) || {}).status !== 'open' ? null : askPut(id, q => { const at = now(); q.thread.push({ at, by, text }); q.seen[by] = at; }),
    // closing says how it ended: done (handled) or no (refused); the last word goes to the client
    close: (id, status, text = '', by = 'admin') => (asks.get(id) || {}).status !== 'open' ? null : askPut(id, q => {
      const at = now();
      q.status = status; q.closed = at;
      q.thread.push({ at, by, text, end: status });
      q.seen[by] = at;
    }),
    // an appointment, a payment, a change of mode: not while another one is open on the same request (null). One at a time
    reopen: id => { const q = asks.get(id); return !q || q.status === 'open' || twin(q) ? null : askPut(id, x => { x.status = 'open'; x.closed = ''; }); },
    // a closing taken back, because the step that settled the message was undone: open again, without the closing word
    unclose: id => { const q = asks.get(id); return !q || q.status === 'open' || twin(q) ? null : askPut(id, x => { x.status = 'open'; x.closed = ''; if ((x.thread[x.thread.length - 1] || {}).end) x.thread.pop(); }); },
    edit: askPut,
    seen: (id, who) => askPut(id, q => { q.seen[who] = now(); }),
    unread: (q, who) => { const other = who === 'admin' ? 'client' : 'admin', t = lastBy(q, other); return !!t && (!q.seen[who] || new Date(t) > new Date(q.seen[who])); },
  };
  const lastAt = q => q.thread.length ? q.thread[q.thread.length - 1].at : q.at;

  /* ───────── SMS: the sign-in codes, and the alerts the admin sends ─────────
     The pages only ever call sms.send(phone, kind, text) and sms.verifyCode(phone, code), and listen to
     'gc:sms' if they show the phone. Everything behind those calls is the provider's:
       · today, this browser: a code is hashed and kept 10 minutes, and a text is "delivered" by an event
         (in this tab, and over a BroadcastChannel to the others), in memory only, so a code is never stored;
       · later, Supabase: send(phone, 'code') becomes auth.signInWithOtp({ phone }), verifyCode becomes
         auth.verifyOtp({ phone, token, type: 'sms' }) (its session is the proof), and the alerts go through
         WinSMS, called from the server (supabase/functions: the key never comes to the browser). The pages stay as they are.
     The log (gc-sms-v1) keeps what was sent, to whom and when, never a code. */
  /* the gateway is WinSMS, and its sender name shows on the phone: AGRIZED, not ours. So every text starts by
     saying who writes («التاج الأخضر: »). Arabic texts are unicode: 70 characters for one SMS, 67 a part after
     that, and each part is paid; we keep them to two parts. The sign-in code is the same text as the server's hook. */
  const SMS_FROM = 'AGRIZED', SMS_SIGN = 'التاج الأخضر: ', MASK = '••••••';
  const OTP = { ttl: 10 * 60e3, tries: 5, again: 60e3, hour: 5, proof: 15 * 60e3 };
  const OTP_KEY = 'gc-otp-v1';
  const fname = n => String(n || '').trim().split(/\s+/)[0];
  const SMS_KINDS = {
    code: { t: 'كود الدخول', i: 'key' },
    account: { t: 'الحساب حاضر', i: 'user' },
    confirmed: { t: 'الطلب تأكّد', i: 'checklist' },
    contract: { t: 'العقد حاضر', i: 'contract' },
    signed: { t: 'العقد تمضى', i: 'certificate' },
    paid: { t: 'الخلاص وصل', i: 'card' },
    planted: { t: 'الغراسة', i: 'sapling' },
  };
  // what each SMS says: who writes, then short and warm, always pointing to the next step (two parts at most)
  const SMS_TEXT = {
    code: c => `${SMS_SIGN}الكود متاعك ${c}. صالح 10 دقايق، ما تعطيه لحد.`,
    account: r => `${SMS_SIGN}${fname(r.client.name)}، حسابك حاضر. ادخل لـ«فضاءك» برقمك هذا، يوصلك كود وتختار كلمة سرّ.`,
    confirmed: r => `${SMS_SIGN}${fname(r.client.name)}، طلبك ${r.id} تأكّد! ${accGet(r.client.phone) ? 'الخطوة الجاية، العقد، تلقاها في «فضاءك».' : 'حلّ حسابك من «فضاءك» في موقعنا، برقمك هذا.'}`,
    contract: r => `${SMS_SIGN}${fname(r.client.name)}، عقدك حاضر! اختار من «فضاءك» المكتب والنهار باش تمضيه.`,
    signed: r => `${SMS_SIGN}مبروك ${fname(r.client.name)}، العقد تمضى! الخطوة الجاية: خلاص العام الأوّل، ${dt(totals(r.order).first)}.`,
    paid: r => `${SMS_SIGN}خلاصك وصل، يعطيك الصحّة ${fname(r.client.name)}! زيتوناتك محجوزة، وتتغرس في موسم ${PLANT}.`,
    planted: r => `${SMS_SIGN}${fname(r.client.name)}، زيتوناتك تغرسو في القيروان! شوفهم في «فضاءك».`,
  };
  const seedSms = () => {
    const r = { id: 'GC-01026', client: { name: 'كريم الجلاصي', phone: '23904561' } };
    return [
      { id: 'S-0001', at: ago(45), phone: r.client.phone, kind: 'confirmed', by: 'admin', text: `${SMS_SIGN}${fname(r.client.name)}، طلبك ${r.id} تأكّد! حلّ حسابك من «فضاءك» في موقعنا، برقمك هذا.` },
      { id: 'S-0002', at: ago(40), phone: r.client.phone, kind: 'account', by: 'admin', text: SMS_TEXT.account(r) },
      { id: 'S-0003', at: ago(26), phone: r.client.phone, kind: 'contract', by: 'admin', text: SMS_TEXT.contract(r) },
    ];
  };
  const smsAll = listOf(KEYS.sms, seedSms);
  // the codes waiting to be typed, one per phone: only their hash, and when they stop being good
  const otpAll = () => readL(OTP_KEY) || [];
  const otpGet = phone => otpAll().find(o => o.phone === phone) || null;
  const otpPut = (phone, fn) => {
    const l = otpAll();
    let o = l.find(x => x.phone === phone);
    if (!o) { o = { phone, sent: [] }; l.push(o); }
    fn(o);
    saveL(OTP_KEY, l.filter(x => x.hash || (x.proof && new Date(x.proof.until) > Date.now()) || (x.sent || []).some(t => Date.now() - new Date(t) < 3600e3)), true);
    return o;
  };
  const sha = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
  const iso = ms => new Date(ms).toISOString();

  // the phone's side: a text arrives a breath after it is sent, in every open tab of this browser
  const bc = typeof BroadcastChannel === 'function' ? new BroadcastChannel('gc-sms') : null;
  const ring = m => document.dispatchEvent(new CustomEvent('gc:sms', { detail: m }));
  if (bc) bc.onmessage = e => ring(e.data);
  const provider = {
    deliver: m => setTimeout(() => { ring(m); if (bc) bc.postMessage(m); }, 1100 + Math.round(Math.random() * 700)),
  };

  // the letters a plain SMS can carry (GSM 7-bit); the extra ones count double. Anything else (Arabic) makes it unicode
  const GSM7 = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
  const GSM7X = '^{}\\[~]|€';

  const sms = {
    KINDS: SMS_KINDS, FROM: SMS_FROM, SIGN: SMS_SIGN, OTP,
    text: (kind, r) => SMS_TEXT[kind] ? SMS_TEXT[kind](r) : '',
    // a text the admin wrote still says who writes
    sign: t => { const s = String(t || '').trim(); return !s || s.startsWith(SMS_SIGN.trim()) ? s : SMS_SIGN + s; },
    /* what a text costs: unicode (Arabic) is 70 characters for one SMS, 67 a part after that; plain Latin is 160, then 153.
       Answers { chars, parts, max (what the parts can hold), uni } */
    count: t => {
      const s = String(t || ''), cs = [...s], plain = cs.every(c => GSM7.includes(c) || GSM7X.includes(c));
      const chars = plain ? cs.reduce((n, c) => n + (GSM7X.includes(c) ? 2 : 1), 0) : s.length;
      const one = plain ? 160 : 70, per = plain ? 153 : 67, parts = !chars ? 0 : chars <= one ? 1 : Math.ceil(chars / per);
      return { chars, parts, max: parts <= 1 ? one : parts * per, uni: !plain };
    },
    parts: t => sms.count(t).parts,
    /* send an SMS. kind 'code' makes the code itself (text is left out): only for a phone that can sign in or
       open an account, once a minute at most, five an hour. Answers { ok, again } or { ok: false, why, again } */
    send: async (phone, kind, text = '') => {
      if (!/^[2-9]\d{7}$/.test(String(phone))) return { ok: false, why: 'phone' };
      let body = sms.sign(text), code = '', o = null;
      if (kind === 'code') {
        if (!['signup', 'login', 'claim', 'wait'].includes(accounts.check(phone).state)) return { ok: false, why: 'none' };
        o = otpGet(phone);
        const t = Date.now(), hour = ((o && o.sent) || []).filter(x => t - new Date(x) < 3600e3);
        if (o && o.at && t - new Date(o.at) < OTP.again) return { ok: false, why: 'soon', again: iso(new Date(o.at).getTime() + OTP.again) };
        if (hour.length >= OTP.hour) return { ok: false, why: 'many', again: iso(new Date(hour[0]).getTime() + 3600e3) };
        code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e6).padStart(6, '0');
        const s = salt(), h = await hash(code, s), at = now();
        o = otpPut(phone, x => { x.salt = s; x.hash = h; x.at = at; x.until = iso(Date.now() + OTP.ttl); x.tries = 0; x.sent = [...hour, at]; x.proof = null; });
        body = SMS_TEXT.code(code);
      }
      if (!body.trim()) return { ok: false, why: 'empty' };
      const l = smsAll(), m = { id: newId(l, 'S'), at: now(), phone, kind, by: kind === 'code' ? 'client' : 'admin', text: code ? body.split(code).join(MASK) : body };
      l.push(m);
      saveL(KEYS.sms, l.slice(-600));
      provider.deliver({ id: m.id, at: m.at, phone, kind, from: SMS_FROM, text: body, code });
      return { ok: true, id: m.id, ...(o ? { again: iso(new Date(o.at).getTime() + OTP.again), until: o.until } : {}) };
    },
    // the code the client typed: { ok, proof } once, or { ok: false, why: wrong | tries | expired | none, left }
    verifyCode: async (phone, code) => {
      const o = otpGet(phone);
      if (!o || !o.hash) return { ok: false, why: 'none' };
      if (new Date(o.until) < Date.now()) return { ok: false, why: 'expired' };
      const good = /^\d{6}$/.test(String(code)) && await hash(String(code), o.salt) === o.hash;
      if (!good) {
        const tries = (o.tries || 0) + 1, dead = tries >= OTP.tries;
        otpPut(phone, x => { x.tries = tries; if (dead) { x.hash = ''; x.salt = ''; } });
        return { ok: false, why: dead ? 'tries' : 'wrong', left: OTP.tries - tries };
      }
      const proof = hex(crypto.getRandomValues(new Uint8Array(16))), ph = await sha(proof);
      otpPut(phone, x => { x.hash = ''; x.salt = ''; x.tries = 0; x.proof = { hash: ph, until: iso(Date.now() + OTP.proof) }; });
      return { ok: true, proof };
    },
    // the proof of a verified code opens one thing (an account, a new password), once, within 15 minutes
    useProof: async (phone, proof) => {
      const o = otpGet(phone);
      if (!proof || !o || !o.proof || new Date(o.proof.until) < Date.now() || await sha(String(proof)) !== o.proof.hash) return false;
      otpPut(phone, x => { x.proof = null; });
      return true;
    },
    // for the page's countdown: when the last code was sent, when another can go, when it stops being good
    codeInfo: phone => {
      const o = otpGet(phone);
      return o && o.at ? { at: o.at, again: iso(new Date(o.at).getTime() + OTP.again), until: o.until, live: !!o.hash && new Date(o.until) > Date.now() } : null;
    },
    log: phone => smsAll().filter(m => !phone || m.phone === phone).sort((a, b) => new Date(b.at) - new Date(a.at)),
  };

  /* ───────── the admin moves a confirmed request one step: the client is told, and their message on it is answered ───────── */
  const STEP_NEWS = {
    contract: () => ['عقدك حاضر!', 'اختار المكتب والنهار اللي يناسبوك باش تمضيه، من «الرئيسية» في فضاءك.'],
    signed: r => ['العقد تمضى. مبروك!', `الخطوة الجاية: خلاص العام الأوّل (${dt(totals(r.order).first)}). كي تخلّص، علّمنا من فضاءك.`],
    paid: () => ['خلاصك وصل. شكرًا!', `زيتوناتك محجوزة، وتتغرس في موسم ${PLANT}. نعلموك نهار الغراسة.`],
    planted: (r, at) => ['زيتوناتك تغرسو!', `نهار ${dateTxt(at)} دخلو زيتوناتك للأرض في القيروان. أوّل جني متوقّع ${harvest(r.order.type)}.`],
  };
  const stepNews = (r, k, at = now()) => STEP_NEWS[k](r, at);
  const ASK_OF = { signed: 'sign', paid: 'paid' };
  /* only the next step of a confirmed request can be marked: not one already marked (a second tab, a box left open),
     and not one before its turn. null: nothing was marked, and nobody was told.
     sms: true also tells the client by SMS (the admin's «ابعثلو SMS زادة») */
  const markStep = (id, k, { note = '', at = now(), pay = null, sms: bySms = false } = {}) => {
    const r = get(id), nx = r && nextStep(r);
    if (!nx || nx.k !== k) return null;
    const [title, body] = stepNews(r, k, at), q = ASK_OF[k] && asks.openFor(id, ASK_OF[k]);
    const u = updates.create({ kind: k === 'planted' ? 'planting' : 'step', to: r.client.phone, req: id, title, body: note ? `${body}

${note}` : body });
    update(id, rec => {
      rec.steps = { ...(rec.steps || {}), [k]: at };
      if (pay) rec.pay = pay;
      return { kind: 'step', step: k, text: STEPS.find(s => s.k === k).done, note, upd: u.id, ...(q ? { ask: q.id } : {}), ...(bySms ? { sms: true } : {}), ...(pay ? { reason: `${PAYS[pay.method]} · ${dt(pay.amount)}` } : {}) };
    });
    if (q) asks.close(q.id, 'done', title);                           // the client's message about that step is answered by it
    if (bySms) sms.send(r.client.phone, k, typeof bySms === 'string' ? bySms : sms.text(k, get(id)));   // sms: true, or the admin's own words
    return u;
  };
  // a step marked by mistake: undone, its news to the client taken back, and the message it had answered open again
  const unstep = id => {
    const r = get(id), last = r && STEPS.filter(s => (r.steps || {})[s.k]).pop();
    if (!last) return null;
    const e = r.history.filter(x => x.kind === 'step' && x.step === last.k && !x.undo).pop();
    if (e && e.upd) updates.remove(e.upd);
    if (e && e.ask) asks.unclose(e.ask);
    update(id, rec => { delete rec.steps[last.k]; if (last.k === 'paid') delete rec.pay; return { kind: 'step', step: last.k, undo: true, text: `رجّعنا «${last.done}»` }; });
    return last;
  };

  // a client as one thing: their account, their requests, their messages
  const clients = () => {
    const by = new Map(), reqs = all();
    const of = (phone, w) => { if (!by.has(phone)) by.set(phone, { phone, name: w.name, gov: w.gov, email: w.email, reqs: [] }); return by.get(phone); };
    reqs.forEach(r => of(r.client.phone, r.client).reqs.push(r));
    accAll().forEach(a => of(a.phone, a));
    // a request an account sent under another phone is that account's too: it is followed, and written about, from there
    reqs.forEach(r => { if (r.owner && r.owner !== r.client.phone && by.has(r.owner)) by.get(r.owner).reqs.push(r); });
    return [...by.values()].map(c => ({ ...c, reqs: c.reqs.sort((a, b) => new Date(b.created) - new Date(a.created)), acc: accGet(c.phone), asks: asks.forClient(c.phone) }));
  };

  // the admin's "start again": every store back to the examples, and nobody signed in
  const resetAll = () => {
    saveL(KEYS.accounts, seedAccounts(), true);
    saveL(KEYS.updates, seedUpdates(), true);
    saveL(KEYS.asks, seedAsks(), true);
    saveL(KEYS.sms, seedSms(), true);
    try { localStorage.removeItem(OTP_KEY); localStorage.removeItem(SEQ); sessionStorage.removeItem(KEYS.session); localStorage.removeItem(KEYS.session); } catch (e) {}
    const l = reset();
    document.dispatchEvent(new CustomEvent('gc:data', { detail: { key: 'all' } }));
    return l;
  };
  addEventListener('storage', e => { if (Object.values(KEYS).includes(e.key)) document.dispatchEvent(new CustomEvent('gc:data', { detail: { key: e.key, remote: true } })); });

  window.GC = {
    TYPES, MODES, TERMS, GOVS, OIL, PLANT, MAXQ, SELF_MAX, STATUS, FIELDS,
    oil, price, care, totals, num, dt, kg, olives, years, pad6, harvest, phoneTxt, dateTxt, timeTxt, rel,
    ROWS, COLS, FIRST_NO, PLOT, treeName, fitPicked, trees,
    STEPS, nextStep, PAYS, PLACES, SEASON, NEWS, ASKS, ASK_STATUS, KEYS,
    stepNews, store: { all, get, create, update, send, move, canMove, stepped, openOf, ofClient, belongs, theirs, isOpen, canEdit, waiting, over, MAX_OPEN, held, reset: resetAll, ofPhone, step: markStep, unstep }, mine, accounts, session, updates, asks, clients, sms,
  };
})();
