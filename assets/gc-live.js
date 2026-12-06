/* Green Crown · the live layer: the shared core (gc-core.js) on the server's data.
   Loaded right after gc-core.js, on every page. It reads what this visitor may read (a guest: the requests sent from this
   browser; a client: their account, requests, news and messages; staff: everything) into the core's lists, keeps them
   up to date (Realtime), and sends every change to the server, which decides: the pages wait for its answer before
   they say anything is done. The rules live on the server (supabase/migrations); this file only carries them.
   On a developer's machine with localStorage 'gc-backend' = 'local', the core keeps its browser-only stand-in and
   this file does nothing. */
(() => {
  const G = window.GC;
  if (!G || !G.LIVE) return;
  const CFG = window.GC_CONFIG || {}, LIB = window.supabase;
  const { KEYS, put, putRequests } = G._;
  const core = { ...G.store };                                       // the pure rules (canMove, held…) before the writers change
  const fire = (name, detail) => document.dispatchEvent(new CustomEvent(name, { detail }));
  const nowIso = () => new Date().toISOString();
  const iso = ms => new Date(ms).toISOString();
  const clone = v => JSON.parse(JSON.stringify(v));
  const byAt = (a, b) => new Date(a.at) - new Date(b.at);

  // the lists of the old browser-only run are never read here: they go
  try {
    ['gc-requests-v1', 'gc-accounts-v1', 'gc-updates-v1', 'gc-asks-v1', 'gc-sms-v1', 'gc-otp-v1', 'gc-seq-v1', 'gc-session-v1', 'gc-mine-v1']
      .forEach(k => localStorage.removeItem(k));
    sessionStorage.removeItem('gc-session-v1');
  } catch (e) {}

  /* ───────── where the sign-in is kept ─────────
     «تفكّرني»: 30 days in this browser (localStorage); otherwise until the tab closes (sessionStorage, a day at most).
     A sign-in always starts in the tab; session.start moves it where the client chose. */
  const KEEP = 'gc-keep', UNTIL = 'gc-until', PENDING = 'gc-pending', AUTH_KEY = 'gc-auth';
  const able = s => { try { const t = window[s]; t.setItem('gc-t', '1'); t.removeItem('gc-t'); return t; } catch (e) { return null; } };
  const ls = able('localStorage'), ss = able('sessionStorage'), spare = {};
  const keepOn = () => !!ls && ls.getItem(KEEP) === '1';
  const box = {
    getItem: k => (ss && ss.getItem(k)) ?? (ls && ls.getItem(k)) ?? spare[k] ?? null,
    setItem: (k, v) => {
      const to = keepOn() ? ls : ss, off = keepOn() ? ss : ls;
      if (to) to.setItem(k, v); else spare[k] = v;
      if (off) off.removeItem(k);
    },
    removeItem: k => { if (ss) ss.removeItem(k); if (ls) ls.removeItem(k); delete spare[k]; },
  };
  const authKeys = () => [ls, ss].filter(Boolean).flatMap(s => Object.keys(s)).filter(k => k.startsWith(AUTH_KEY));
  // between a good SMS code and the password (a new account, a forgotten password): signed in on the server, not on the page
  const pending = () => !!ss && ss.getItem(PENDING) === '1';
  const setPending = on => { if (ss) { if (on) ss.setItem(PENDING, '1'); else ss.removeItem(PENDING); } };
  const freshStart = () => { setPending(false); try { if (ls) ls.removeItem(KEEP); } catch (e) {} box.removeItem(UNTIL); };

  const sb = CFG.url && CFG.key && LIB && LIB.createClient ? LIB.createClient(CFG.url, CFG.key, {
    auth: { storage: box, storageKey: AUTH_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  }) : null;
  if (!sb) G.down = true;

  /* ───────── what the server answers ───────── */
  const codeOf = e => { const m = /^gc:\s*([a-z_]+)/.exec((e && e.message) || ''); return m ? m[1] : ''; };
  const offline = e => !!e && !codeOf(e) && /fetch|network|load failed|timed? ?out/i.test(`${e.message || ''} ${e.name || ''}`);
  // a failure the page did not ask about (it says what it asked about itself): the admin pages show it
  const EXPECTED = new Set(['stale', 'bad_move', 'bad_status', 'undo_steps_first', 'step_done', 'step_order', 'not_confirmed', 'bad_step',
    'thread_closed', 'already_open', 'no_thread', 'bad_kind', 'mode', 'no_request', 'name_set', 'empty', 'wrong_step']);
  const report = (e, what = '') => { if (e && !EXPECTED.has(codeOf(e))) fire('gc:error', { what, code: codeOf(e) || (offline(e) ? 'offline' : 'error') }); };
  const must = ({ data, error }) => { if (error) throw error; return data; };
  // every page of a list (the API gives 1000 rows at a time)
  const pages = async mk => {
    let out = [];
    for (let from = 0; ; from += 1000) {
      const rows = must(await mk().range(from, from + 999));
      out = out.concat(rows);
      if (rows.length < 1000) return out;
    }
  };
  // an Edge Function, with our own fetch so its answer is read whatever its status
  const callFn = async (name, body, signed = false) => {
    if (!sb) return { status: 0, body: {} };
    let token = CFG.key;
    if (signed) {
      const { data } = await sb.auth.getSession();
      token = data && data.session ? data.session.access_token : '';
      if (!token) return { status: 401, body: { error: 'not_signed_in' } };
    }
    try {
      const r = await fetch(`${CFG.url}/functions/v1/${name}`, {
        method: 'POST', headers: { apikey: CFG.key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      let j = {};
      try { j = await r.json(); } catch (e) {}
      return { status: r.status, body: j || {} };
    } catch (e) { return { status: 0, body: {} }; }
  };

  /* ───────── who is here ───────── */
  let role = 'guest';                                                 // guest · client · staff
  let me = null;                                                      // { uid, phone, admin, profile, staffName }
  let heldSet = new Set();                                            // places held by live requests (gc_plot)
  let smsRows = [];                                                   // staff: what was texted (sms_log)
  const phoneOf = new Map();                                          // staff: profile id → phone (a request's owner)
  const stories = new Map();                                          // client: request id → its story (gc_request_story)
  const localPhone = p => String(p || '').replace(/^\+?216/, '');

  /* ───────── the server's rows, as the pages read them ───────── */
  // a change is kept raw (10, 'int', [3, 4]) and worded when read, so it always reads as the site words it today
  const word = (k, v) => {
    const F = G.FIELDS[k];
    if (!F) return String(v ?? '');
    const raw = k === 'qty' || k === 'term' ? typeof v === 'number' || /^\d+$/.test(String(v))
      : k === 'type' ? !!G.TYPES[v] : k === 'mode' ? !!G.MODES[v] : k === 'pick' ? v === 'auto' || v === 'self'
        : k === 'picked' ? Array.isArray(v) : k === 'phone' ? /^[2-9]\d{7}$/.test(String(v)) : k === 'name' ? false : v === '' || v == null;
    if (!raw) return String(v ?? '');
    try { return F.v(k === 'picked' ? { pick: 'self', picked: v } : { [k]: k === 'qty' || k === 'term' ? +v : v }); } catch (e) { return String(v ?? ''); }
  };
  const worded = ch => (Array.isArray(ch) ? ch : []).filter(c => c && c.k).map(c => ({ k: c.k, from: word(c.k, c.from), to: word(c.k, c.to) }));
  const DONE = k => (G.STEPS.find(s => s.k === k) || {}).done || '';
  const STATUS_TEXT = { review: 'الطلب تحلّ، وبدات المراجعة', confirmed: 'الطلب تأكّد بعد ما كلّمنا الحريف', rejected: 'الطلب تسكّر' };
  // the words of a line the client's story gives without its text (the client never reads staff's own words)
  const textOf = (e, prev) => e.kind === 'created' ? 'بعث الطلب من الموقع'
    : e.kind === 'status' ? (e.to_status === 'review' && prev && prev !== 'new' ? 'رجع للمراجعة' : STATUS_TEXT[e.to_status] || '')
      : e.kind === 'account' ? (e.by_role === 'admin' ? 'حلّينا حساب للحريف' : 'الحريف حلّ حسابو')
        : e.kind === 'step' ? (e.undo ? `رجّعنا «${DONE(e.step)}»` : DONE(e.step)) : '';
  const line = (e, text) => {
    const x = { at: e.at, by: e.by_role, kind: e.kind, text: text ?? e.text ?? '', reason: e.reason || '', note: e.note || '', changes: worded(e.changes) };
    if (e.to_status) x.to = e.to_status;
    if (e.step) x.step = e.step;
    if (e.undo) x.undo = true;
    if (e.news_id) x.upd = e.news_id;
    if (e.id != null) x.n = e.id;
    return x;
  };
  // «وصلو SMS»: a text really sent for that line (the confirmation, a step), before the next line of its kind
  const smsMark = (rec, h) => {
    if (role !== 'staff') return;
    const mine = smsRows.filter(m => m.request_id === rec.id && m.status === 'sent');
    if (!mine.length) return;
    const kindOf = e => e.kind === 'status' && e.to === 'confirmed' ? 'confirmed' : e.kind === 'step' && !e.undo ? e.step : '';
    h.forEach((e, i) => {
      const k = kindOf(e);
      if (!k) return;
      const next = h.slice(i + 1).find(x => kindOf(x) === k), from = new Date(e.at) - 5000, to = next ? new Date(next.at) : Infinity;
      if (mine.some(m => m.kind === k && new Date(m.at) >= from && new Date(m.at) < to)) e.sms = true;
    });
  };
  const created = rec => ({ at: rec.created, by: 'client', kind: 'created', text: 'بعث الطلب من الموقع', reason: '', note: '', changes: [] });
  const histOf = (rec, rows, story, j) => {
    let h;
    if (rows && rows.length) h = rows.map(e => line(e));
    else if (story && story.length) {
      let st = 'new';
      h = story.slice().sort(byAt).map(e => { const x = line(e, textOf(e, st)); if (e.kind === 'status') st = e.to_status; return x; });
    } else {
      // read with this browser's key: only what the request itself says
      h = [];
      const conf = j && (j.first_confirmed_at || j.confirmed_at);
      if (conf) h.push({ at: conf, by: 'admin', kind: 'status', to: 'confirmed', text: STATUS_TEXT.confirmed, reason: '', note: '', changes: [] });
    }
    h.sort((a, b) => byAt(a, b) || (a.n || 0) - (b.n || 0));
    if (!h.some(e => e.kind === 'created')) h.unshift(created(rec));
    smsMark(rec, h);
    return h;
  };
  const treesOf = list => (list || []).map(a => G.pad6(a.tree_no ?? a.no)).sort();
  // a row of the requests table (with its steps, trees, and, for staff, its history)
  const fromRow = row => {
    const steps = {}, st = row.request_steps || [];
    st.forEach(s => { steps[s.step] = s.at; });
    const paid = st.find(s => s.step === 'paid' && s.pay_method);
    const rec = {
      id: row.id, created: row.created_at, status: row.status, seen: !!row.seen,
      client: { name: row.name || '', phone: row.phone || '', email: row.email || '', gov: row.gov || '' },
      order: { qty: row.qty, type: row.type, term: row.term, pick: row.pick, picked: (row.picked || []).slice(), mode: row.mode,
        ...(row.price_tree != null ? { pt: row.price_tree, ct: row.care_tree } : {}) },
      account: !!row.account, steps, v: row.version, locked: !!row.first_confirmed_at, pid: row.profile_id || '',
      owner: role === 'staff' ? phoneOf.get(row.profile_id) || '' : me && row.profile_id && row.profile_id === me.uid ? me.phone : '',
    };
    if (paid) rec.pay = { method: paid.pay_method, amount: +paid.pay_amount };
    if (row.client_edit) rec.clientEdit = row.client_edit;
    if (rec.order.pick !== 'self') { const t = treesOf(row.tree_assignments); if (t.length) rec.trees = t; }
    rec.history = histOf(rec, row.request_history, stories.get(row.id));
    return rec;
  };
  // a request as gc_request_view / gc_send_request give it (request_json)
  const fromJson = (j, guest) => {
    const rec = {
      id: j.id, created: j.created, status: j.status, seen: !!j.seen, client: { ...j.client },
      order: { ...j.order, picked: (j.order.picked || []).slice() }, account: !!j.account, steps: j.steps || {},
      v: j.version, locked: !!j.first_confirmed_at, owner: !guest && me ? me.phone : '',
    };
    if (guest) rec.guest = true;
    if (j.pay) rec.pay = { method: j.pay.method, amount: +j.pay.amount };
    if (j.client_edit) rec.clientEdit = j.client_edit;
    if (rec.order.pick !== 'self') { const t = treesOf(j.trees); if (t.length) rec.trees = t; }
    rec.history = histOf(rec, null, guest ? null : stories.get(j.id), j);
    return rec;
  };
  const namesOf = rows => Object.fromEntries((rows || []).map(t => [G.pad6(t.tree_no), t.name]));
  const accOf = (a, d) => ({
    id: a.id, phone: a.phone, name: a.name || '', email: a.email || '', gov: a.gov || '', created: a.created_at, by: a.created_by,
    hash: a.has_password === false ? '' : '1', blocked: !!a.blocked, seen: a.last_seen_at || a.last_sign_in_at || '',
    read: d ? (d.news_reads || []).map(x => x.news_id) : [], names: namesOf(d && d.tree_names),
    log: d ? (d.account_log || []).map(e => ({ at: e.at, by: e.by_role, text: e.text })).sort(byAt) : [],
  });
  const newsOf = n => ({ id: n.id, at: n.created_at, kind: n.kind, to: n.to_phone || 'all', req: n.request_id || '', by: n.by_role || 'admin', title: n.title, body: n.body });
  const threadOf = t => ({
    id: t.id, at: t.created_at, phone: t.phone, name: t.name || '', kind: t.kind, req: t.request_id || '', data: t.data || {},
    status: t.status, closed: t.closed_at || '',
    thread: (t.messages || []).slice().sort((a, b) => byAt(a, b) || a.id - b.id).map(m => ({ at: m.at, by: m.by_role, text: m.text, ...(m.end_status ? { end: m.end_status } : {}) })),
    seen: { admin: t.admin_seen_at || '', client: t.client_seen_at || '' },
  });

  /* ───────── reading ───────── */
  const REQ_STAFF = '*, request_steps(*), request_history(*), tree_assignments(tree_no, place)';
  const REQ_CLIENT = '*, request_steps(*), tree_assignments(tree_no, place)';
  const replace = (cur, fresh, ids, key = 'id') => {
    const gone = new Set(ids);
    return cur.filter(x => !gone.has(x[key])).concat(fresh);
  };
  const loadPlot = async () => {
    const rows = must(await sb.rpc('gc_plot'));
    const held = new Set();
    rows.forEach(t => { const p = G.PLOT[t.idx]; if (p) p.taken = !!t.taken; if (t.held) held.add(t.idx); });
    heldSet = held;
  };
  const loadStories = async ids => {
    const rows = must(await sb.rpc('gc_request_story', { p_ids: ids || null }));
    if (!ids) stories.clear(); else ids.forEach(id => stories.delete(id));
    rows.forEach(e => { if (!stories.has(e.request_id)) stories.set(e.request_id, []); stories.get(e.request_id).push(e); });
  };
  const loadAccounts = async () => {
    const [accs, det] = await Promise.all([
      sb.rpc('gc_accounts').then(must),
      pages(() => sb.from('profiles').select('id, account_log(at, by_role, text), tree_names(tree_no, name), news_reads(news_id)')),
    ]);
    const d = new Map(det.map(x => [x.id, x]));
    phoneOf.clear();
    accs.forEach(a => phoneOf.set(a.id, a.phone));
    return accs.filter(a => !a.staff).map(a => accOf(a, d.get(a.id)));
  };
  const loadSms = async () => { smsRows = await pages(() => sb.from('sms_log').select('id, at, phone, kind, by_role, request_id, status, body').order('at', { ascending: false })); };
  const loadNews = async () => pages(() => sb.from('news').select('*').order('created_at', { ascending: false })).then(r => r.map(newsOf));
  const loadThreads = async ids => {
    let q = () => sb.from('threads').select('*, messages(*)');
    if (ids) { const base = q; q = () => base().in('id', ids); }
    return (await pages(q)).map(threadOf);
  };
  const loadRequests = async ids => {
    const sel = role === 'staff' ? REQ_STAFF : REQ_CLIENT;
    let q = () => sb.from('requests').select(sel).order('created_at', { ascending: false });
    if (ids) { const base = q; q = () => base().in('id', ids); }
    const [rows] = await Promise.all([pages(q), role === 'client' ? loadStories(ids) : null]);
    return rows.map(fromRow);
  };
  // the client's own account: their profile, their tree names, the news they read
  const loadOwn = async () => {
    const who = must(await sb.rpc('gc_me'));
    if (!who.profile) return null;
    const d = must(await sb.from('profiles').select('id, tree_names(tree_no, name), news_reads(news_id)').eq('id', who.user_id).maybeSingle()) || {};
    return { who, acc: accOf({ ...who.profile, has_password: true }, { ...d, account_log: [] }) };
  };

  /* the requests sent from this browser: their number and the key the server gave with it (never a phone).
     Signed out, they are read with that key, while no account stands behind them */
  const MINE = 'gc-mine-v2';
  const mineRead = () => { try { const v = JSON.parse(localStorage.getItem(MINE)); return Array.isArray(v) ? v.filter(p => p && typeof p.id === 'string' && typeof p.token === 'string') : []; } catch (e) { return []; } };
  const mineWrite = l => { try { localStorage.setItem(MINE, JSON.stringify(l.slice(-20))); } catch (e) {} };
  const loadGuest = async () => {
    const pairs = mineRead(), out = [], drop = new Set();
    await Promise.all(pairs.map(async p => {
      const { data, error } = await sb.rpc('gc_request_view', { p_id: p.id, p_token: p.token });
      if (error) return;
      if (!data) { drop.add(p.id); return; }
      if (!data.sign_in) out.push(fromJson(data, true));
    }));
    if (drop.size) mineWrite(mineRead().filter(p => !drop.has(p.id)));
    return out;
  };

  /* ───────── the prices (admin «الأسوام»): one row on the server, read by every visitor with gc_prices(), set by staff
     with gc_set_prices (supabase/migrations/…150000_gc_prices.sql). The core keeps the last ones read, so a page draws
     with them at once; 'gc:prices' redraws it when they change. Until the server has them, the page keeps its own. ── */
  const pricesOf = d => ({ term: { 10: +d.term['10'], 20: +d.term['20'] }, care: +d.care, at: d.at || '' });
  const loadPrices = async () => {
    if (!sb) return;
    const { data, error } = await sb.rpc('gc_prices');
    if (error || !data || !data.term) return;
    const p = pricesOf(data), cur = G.prices.get();
    if (+cur.term[10] === p.term[10] && +cur.term[20] === p.term[20] && +cur.care === p.care && (cur.at || '') === p.at) return;
    G._.putPrices(p);
  };
  // staff: true once saved; false when the prices are not whole dinars in range; a refusal (offline, not staff) throws
  G.prices.set = async p => {
    if (!sb) throw new Error('gc:offline');
    if (!G.prices.ok(p)) return false;
    const { data, error } = await sb.rpc('gc_set_prices', { p_term10: +p.term[10], p_term20: +p.term[20], p_care: +p.care });
    if (error) { if (codeOf(error) === 'bad_prices') return false; throw error; }
    G._.putPrices(pricesOf(data));
    return true;
  };

  /* ───────── hydrate: everything this visitor may read, at once ───────── */
  const wipe = quiet => {
    put(KEYS.accounts, [], true); put(KEYS.updates, [], true); put(KEYS.asks, [], true); put(KEYS.sms, [], true);
    putRequests([], true);
    smsRows = []; stories.clear(); phoneOf.clear();
    if (!quiet) { fire('gc:requests'); fire('gc:data', { key: 'all' }); }
  };
  const asGuest = async quiet => {
    role = 'guest'; me = null;
    const [reqs] = await Promise.all([loadGuest(), loadPlot()]);
    wipe(true);
    putRequests(reqs, quiet);
  };
  const asStaff = async quiet => {
    const accs = await loadAccounts();                                // first: a request's owner is read from these
    const [reqs, threads, news] = await Promise.all([
      (async () => { await loadSms(); return loadRequests(); })(), loadThreads(), loadNews(), loadPlot(),
    ]);
    put(KEYS.accounts, accs, true); put(KEYS.asks, threads, true); put(KEYS.updates, news, true); put(KEYS.sms, [], true);
    putRequests(reqs, quiet);
    if (!quiet) fire('gc:data', { key: 'all' });
  };
  const asClient = async (acc, quiet) => {
    const [reqs, threads, news] = await Promise.all([loadRequests(), loadThreads(), loadNews(), loadPlot()]);
    put(KEYS.accounts, [acc], true); put(KEYS.asks, threads, true); put(KEYS.updates, news, true); put(KEYS.sms, [], true);
    putRequests(reqs, quiet);
    if (!quiet) fire('gc:data', { key: 'all' });
  };
  // who is signed in, and what they may read. quiet: the pages are not told (they read it when GC.ready resolves)
  const hydrate = async (quiet = true) => {
    if (!sb) { await Promise.resolve(); return; }
    const { data } = await sb.auth.getSession();
    const s = data && data.session;
    const until = box.getItem(UNTIL);
    if (s && until && new Date(until) < Date.now()) { await signOutQuiet(); return asGuest(quiet); }
    if (!s) return asGuest(quiet);
    const who = must(await sb.rpc('gc_me'));
    if ((!who.profile && !who.admin) || (who.profile && who.profile.blocked)) { await signOutQuiet(); return asGuest(quiet); }
    me = { uid: who.user_id, phone: who.profile ? who.profile.phone : localPhone(s.user.phone), admin: !!who.admin, profile: who.profile, staffName: '' };
    if (who.admin) {
      role = 'staff';
      const a = await sb.from('admins').select('name').eq('user_id', who.user_id).maybeSingle();
      me.staffName = (a.data && a.data.name) || (who.profile && who.profile.name) || '';
      await asStaff(quiet);
    } else {
      role = 'client';
      const own = await loadOwn();
      if (!own) { await signOutQuiet(); return asGuest(quiet); }
      me.profile = own.who.profile;
      await asClient(own.acc, quiet);
      seenNow(false);
    }
    listen();
  };
  const signOutQuiet = async () => {
    setPending(false);
    try { if (ls) ls.removeItem(KEEP); } catch (e) {}
    box.removeItem(UNTIL);
    unlisten();
    await sb.auth.signOut({ scope: 'local' }).catch(() => {});
    authKeys().forEach(k => box.removeItem(k));
    me = null; role = 'guest';
  };
  // the client's «آخر دخول», for the admin: when they sign in, and once an hour while they come back
  const seenNow = force => {
    if (role !== 'client' || !me || !me.profile) return;
    const last = me.profile.last_seen_at;
    if (!force && last && Date.now() - new Date(last) < 3600e3) return;
    const at = nowIso();
    me.profile.last_seen_at = at;
    sb.from('profiles').update({ last_seen_at: at }).eq('id', me.uid).then(() => {}, () => {});
  };

  /* ───────── live: the server tells us what changed (signed in), or we ask again (a guest) ───────── */
  let chan = null, joined = false;
  const pend = { reqs: new Set(), threads: new Set(), news: false, accounts: false, plot: false, all: false };
  let flushT = 0;
  const flushSoon = () => { clearTimeout(flushT); flushT = setTimeout(flush, 250); };
  const onChange = p => {
    const n = p.new || {}, o = p.old || {};
    switch (p.table) {
      case 'requests': if (n.id || o.id) pend.reqs.add(n.id || o.id); pend.plot = true; break;
      case 'request_steps': case 'request_history': if (n.request_id || o.request_id) pend.reqs.add(n.request_id || o.request_id); break;
      case 'tree_assignments': if (n.request_id || o.request_id) pend.reqs.add(n.request_id || o.request_id); pend.plot = true; break;
      case 'threads': if (n.id || o.id) pend.threads.add(n.id || o.id); else pend.all = true; break;
      case 'messages': if (n.thread_id || o.thread_id) pend.threads.add(n.thread_id || o.thread_id); else pend.all = true; break;
      case 'news': pend.news = true; break;
      case 'profiles': pend.accounts = true; break;
      case 'prices': loadPrices().catch(() => {}); return;
      default: return;
    }
    flushSoon();
  };
  const flush = async () => {
    if (role === 'guest') return;
    const p = { reqs: [...pend.reqs], threads: [...pend.threads], news: pend.news, accounts: pend.accounts, plot: pend.plot, all: pend.all };
    pend.reqs.clear(); pend.threads.clear(); pend.news = pend.accounts = pend.plot = pend.all = false;
    if (p.all) return refresh();
    try {
      if (p.accounts) await (role === 'staff' ? reAccounts() : reMe());
      if (role === 'guest') return;                                   // the account was stopped meanwhile
      await Promise.all([
        p.reqs.length ? reRequests(p.reqs, true) : null, p.plot ? loadPlot() : null,
        p.threads.length ? reThreads(p.threads, true) : null, p.news ? reNews(true) : null,
      ]);
      if (p.reqs.length || p.plot) fire('gc:requests');
      if (p.threads.length || p.news) fire('gc:data', { key: p.threads.length ? KEYS.asks : KEYS.updates });
    } catch (e) { report(e, 'read'); }
  };
  // the re-readers: one part of the lists, then the pages are told (unless quiet: the caller tells them)
  const reRequests = async (ids, quiet) => {
    ids = [...new Set(ids.filter(Boolean))];
    if (!ids.length) return;
    if (role === 'guest') {
      const sigOf = l => JSON.stringify(l.map(r => [r.id, r.v, r.status, r.seen]).sort());
      const fresh = await loadGuest(), same = sigOf(fresh) === sigOf(G.store.all());
      putRequests(fresh, quiet || same);
      return;
    }
    const fresh = await loadRequests(ids);
    putRequests(replace(G.store.all(), fresh, ids), quiet);
  };
  const reThreads = async (ids, quiet) => { const fresh = await loadThreads(ids); put(KEYS.asks, ids ? replace(G.asks.all(), fresh, ids) : fresh, quiet); };
  const reNews = async quiet => put(KEYS.updates, await loadNews(), quiet);
  const reAccounts = async quiet => {
    const accs = await loadAccounts();
    put(KEYS.accounts, accs, true);
    // a request's owner is read from the accounts: they follow
    putRequests(G.store.all().map(r => (r.pid ? { ...r, owner: phoneOf.get(r.pid) || '' } : r)), true);
    if (!quiet) fire('gc:data', { key: KEYS.accounts });
  };
  const reSms = async () => { await loadSms(); const l = G.store.all(); l.forEach(r => smsMark(r, r.history)); putRequests(l, true); };
  // a client: their own account changed (an e-mail, a stop)
  const reMe = async () => {
    const own = await loadOwn();
    if (!own || own.who.profile.blocked) return gone();
    if (!!own.who.admin !== (role === 'staff')) return refresh();
    me.profile = own.who.profile;
    if (role === 'client') put(KEYS.accounts, [own.acc], false);
  };
  // the account was stopped, or is no longer there: signed out here too, and the page leads back to the door
  const gone = async () => {
    await signOutQuiet();
    await asGuest(true).catch(() => {});
    fire('gc:requests'); fire('gc:data', { key: KEYS.session });
  };
  const refresh = async () => {
    try {
      if (!sb) return;
      if (role === 'guest') { await asGuest(false); return; }
      const who = must(await sb.rpc('gc_me'));
      if ((!who.profile && !who.admin) || (who.profile && who.profile.blocked) || !!who.admin !== (role === 'staff')) {
        if (role === 'staff' && who.profile && !who.admin) { location.reload(); return; }
        return gone();
      }
      if (role === 'staff') await asStaff(false);
      else { const own = await loadOwn(); if (!own) return gone(); me.profile = own.who.profile; await asClient(own.acc, false); }
    } catch (e) { report(e, 'read'); }
  };
  const listen = () => {
    unlisten();
    joined = false;
    chan = sb.channel(`gc-${Math.random().toString(36).slice(2, 10)}`)
      .on('postgres_changes', { event: '*', schema: 'public' }, onChange)
      .subscribe(status => {
        if (status === 'SUBSCRIBED') { if (joined) refresh(); joined = true; }  // back after a cut: read it all again
      });
  };
  const unlisten = () => { if (chan) { sb.removeChannel(chan).catch(() => {}); chan = null; } };
  // a heartbeat: a stopped account, a lost staff role; the texts sent; and a guest's requests
  let hidden = 0;
  setInterval(() => { if (sb && !document.hidden) (role === 'guest' ? reRequests(mineRead().map(p => p.id)).catch(() => {}) : null); }, 60e3);
  setInterval(() => {
    if (!sb || document.hidden || role === 'guest') return;
    sb.rpc('gc_me').then(({ data }) => {
      if (!data || role === 'guest') return;
      if ((!data.profile && !data.admin) || (data.profile && data.profile.blocked) || !!data.admin !== (role === 'staff')) refresh();
    }, () => {});
    if (role === 'staff') reSms().then(() => fire('gc:requests'), () => {});
  }, 5 * 60e3);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hidden = Date.now(); return; }
    if (hidden && Date.now() - hidden > 2 * 60e3) refresh();
    else if (role === 'guest' && sb) reRequests(mineRead().map(p => p.id)).catch(() => {});
    hidden = 0;
  });
  // the order popup opens: the plot as it is now
  document.addEventListener('gc:order', () => { if (sb) loadPlot().then(() => fire('gc:requests'), () => {}); });

  /* ═════════════════ the core's calls, on the server ═════════════════ */
  const S = G.session, A = G.accounts, ST = G.store, Q = G.asks, U = G.updates, M = G.mine, T = G.sms;

  G.staff.is = () => role === 'staff';
  G.staff.name = () => (me && me.staffName) || '';
  G.staff.phone = () => (role === 'staff' && me ? me.phone : '');

  /* ───────── the session ───────── */
  const ownAcc = () => (me && me.phone ? A.get(me.phone) : null);
  S.get = () => {
    if (role !== 'client' && role !== 'staff') return null;
    if (pending() || !me || !me.profile || me.profile.blocked) return null;
    const until = box.getItem(UNTIL);
    if (until && new Date(until) < Date.now()) { S.end(); return null; }
    return ownAcc() || accOf({ ...me.profile, has_password: true }, null);
  };
  S.start = (phone, remember) => {
    setPending(false);
    try {
      const held = authKeys().map(k => [k, box.getItem(k)]);
      if (ls) { if (remember) ls.setItem(KEEP, '1'); else ls.removeItem(KEEP); }
      held.forEach(([k, v]) => { if (v != null) box.setItem(k, v); });
      box.setItem(UNTIL, iso(Date.now() + (remember ? 30 : 1) * 864e5));
    } catch (e) {}
    seenNow(true);
  };
  // signing out: at once on the page; the promise ends once the server and this browser have let the sign-in go
  S.end = () => {
    const was = role;
    const out = sb ? signOutQuiet().then(() => asGuest(true)).then(() => fire('gc:requests'), () => {}) : Promise.resolve();
    role = 'guest'; me = null;
    wipe(true);
    if (was !== 'guest') { fire('gc:requests'); fire('gc:data', { key: KEYS.session }); }
    return out;
  };

  /* ───────── the requests sent from this browser ───────── */
  M.all = () => mineRead().map(p => p.id);
  M.add = x => { if (x && typeof x === 'object' && x.id && x.token) mineWrite([...mineRead().filter(p => p.id !== x.id), { id: x.id, token: x.token }]); };
  M.last = () => mineRead().map(p => p.id).reverse().find(id => ST.get(id)) || null;
  M.forget = phone => mineWrite(mineRead().filter(p => { const r = ST.get(p.id); return !(r && ST.belongs(r, phone)); }));

  /* ───────── the plot: a hand-picked place held by a live request (the server's word, and ours just sent) ───────── */
  ST.held = (except = '') => {
    if (role === 'staff') return core.held(except);
    const out = new Set(heldSet), ex = except ? ST.get(except) : null;
    if (ex && ex.order.pick === 'self') ex.order.picked.forEach(i => out.delete(i));
    ST.all().forEach(r => { if (r.id !== except && r.status !== 'rejected' && r.order.pick === 'self') r.order.picked.forEach(i => out.add(i)); });
    return out;
  };
  ST.create = () => null;                                             // a request is only ever made by the server (send)

  /* ───────── the order popup's one door ───────── */
  ST.send = async ({ client, order, id }) => {
    const none = { edited: false, changes: [] };
    if (!sb) return { ...none, rec: null, error: true };
    const p_client = { name: client.name, phone: client.phone, email: client.email || '', gov: client.gov || '' };
    const p_order = { qty: order.qty, type: order.type, term: order.term, pick: order.pick, picked: order.pick === 'self' ? order.picked.slice() : [], mode: order.mode };
    const { data, error } = await sb.rpc('gc_send_request', { p_client, p_order, p_tokens: mineRead().map(p => p.token), p_id: id || null });
    if (error) {
      const c = codeOf(error), d = String(error.details || '');
      if (c === 'blocked') return { ...none, rec: null, denied: true, blocked: true };
      if (c === 'denied') return { ...none, rec: null, denied: true };
      if (c === 'closed') {
        await reRequests([id], true).catch(() => {});
        const rec = ST.get(id);
        fire('gc:requests');
        return rec ? { ...none, rec, closed: true } : { ...none, rec: null, denied: true };
      }
      if (c === 'tree_taken') {
        await loadPlot().catch(() => {});
        fire('gc:requests');
        return { ...none, rec: null, clash: d.split(',').map(Number).filter(n => Number.isInteger(n) && n >= 0) };
      }
      if (c === 'too_many_open') return { ...none, rec: null, full: true };
      if (c === 'too_many_today') return { ...none, rec: null, later: true };
      if (c === 'busy') return { ...none, rec: null, busy: true };
      return { ...none, rec: null, error: true, why: c || (offline(error) ? 'offline' : 'error') };
    }
    M.add({ id: data.id, token: data.token });
    // the request as the server keeps it, at once; then its full story, in the background
    if (!data.request) { await reRequests([data.id], true).catch(() => {}); fire('gc:requests'); return { rec: ST.get(data.id), edited: !!data.edited, changes: worded(data.changes) }; }
    const rec = fromJson(data.request, role === 'guest');
    if (data.edited && data.changes && data.changes.length && role === 'guest') {
      rec.history.push({ at: nowIso(), by: 'client', kind: 'edit', text: '', reason: '', note: '', changes: worded(data.changes) });
    }
    putRequests(replace(ST.all(), [rec], [rec.id]), true);
    if (role !== 'guest') reRequests([rec.id], true).catch(() => {}).then(() => fire('gc:requests'));
    loadPlot().catch(() => {}).then(() => fire('gc:requests'));
    fire('gc:requests');
    return { rec: ST.get(rec.id) || rec, edited: !!data.edited, changes: worded(data.changes) };
  };

  /* ───────── staff: the moves of a request ───────── */
  const after = async (ids, more = []) => {
    await Promise.all([reRequests(ids, true), ...more]);
    fire('gc:requests');
  };
  const refused = async (e, id) => {
    report(e, 'write');
    if (id) await reRequests([id], true).catch(() => {});
    fire('gc:requests');
    return null;
  };
  ST.move = async (id, to, entry = {}) => {
    const was = ST.get(id);
    if (!sb || !core.canMove(was, to)) return null;
    const before = was.order.pick === 'self' ? was.order.picked.slice() : [];
    const { error } = await sb.rpc('gc_set_status', { p_id: id, p_to: to, p_reason: entry.reason || '', p_note: entry.note || '', p_text: entry.text || null, p_version: was.v });
    if (error) return refused(error, id);
    await after([id], [loadPlot()]);
    const rec = ST.get(id);
    if (!rec) return null;
    const busy = core.held(id), kept = new Set(rec.order.pick === 'self' ? rec.order.picked : []);
    const lost = was.status === 'rejected' ? before.filter(i => !kept.has(i) && (busy.has(i) || (G.PLOT[i] && G.PLOT[i].taken))).length : 0;
    return { rec, lost };
  };
  // we open a request: a new one starts its review; one not seen yet, or changed by its client since, is now seen
  ST.open = async id => {
    const r = ST.get(id);
    if (!r || !sb) return null;
    if (r.status === 'new') { const res = await ST.move(id, 'review', { text: 'الطلب تحلّ، وبدات المراجعة' }); return res ? res.rec : null; }
    if (r.seen && !r.clientEdit) return r;
    const l = ST.all(), x = l.find(q => q.id === id);
    x.seen = true; delete x.clientEdit;
    putRequests(l, true);
    const { error } = await sb.rpc('gc_mark_seen', { p_id: id });
    if (error) return refused(error, id);
    await after([id]);
    return ST.get(id);
  };
  // the raw changes between two versions of a request, as the server keeps them
  const ORDER_K = ['qty', 'type', 'term', 'pick', 'picked', 'mode'], CLIENT_K = ['name', 'phone', 'email', 'gov'];
  const rawDiff = (a, b) => [
    ...ORDER_K.map(k => ({ k, from: a.order[k], to: b.order[k] })),
    ...CLIENT_K.map(k => ({ k, from: a.client[k] ?? '', to: b.client[k] ?? '' })),
  ].filter(c => JSON.stringify(c.from) !== JSON.stringify(c.to) && !(c.k === 'picked' && a.order.pick !== 'self' && b.order.pick !== 'self'));
  // change one request: fn edits a copy and says what to write (an edit, a note); nothing said and «seen»: it is seen
  ST.update = async (id, fn) => {
    const was = ST.get(id);
    if (!was || !sb) return null;
    const copy = clone(was), e = fn(copy) || null;
    let res;
    if (e && e.kind === 'note') res = await sb.rpc('gc_add_note', { p_id: id, p_text: e.text || '' });
    else if (e && e.kind === 'edit') {
      const p_order = {}, p_client = {};
      ORDER_K.forEach(k => { p_order[k] = copy.order[k]; });
      if (p_order.pick !== 'self') p_order.picked = [];
      CLIENT_K.forEach(k => { if ((copy.client[k] ?? '') !== (was.client[k] ?? '')) p_client[k] = copy.client[k] ?? ''; });
      res = await sb.rpc('gc_edit_request', { p_id: id, p_client, p_order, p_reason: e.reason || '', p_note: e.note || '', p_changes: rawDiff(was, copy), p_version: was.v });
    } else if (was.clientEdit && !copy.clientEdit) res = await sb.rpc('gc_mark_seen', { p_id: id });
    else return was;
    if (res.error) return refused(res.error, id);
    await after([id], e && e.kind === 'edit' ? [loadPlot()] : []);
    return ST.get(id);
  };
  // the client is told by SMS, through the server: the text goes to the request's own phone. 'sent' · 'failed' · 'skipped'
  const notify = async (req, kind, text) => {
    const { status, body } = await callFn('notify', { request_id: req, kind, text: T.sign(text) }, true);
    const out = status >= 200 && status < 300 ? body.status || 'failed' : 'failed';
    reSms().then(() => fire('gc:requests'), () => {});
    return out;
  };
  ST.step = async (id, k, { note = '', at, pay = null, sms: bySms = false } = {}) => {
    const r = ST.get(id), nx = r && G.nextStep(r);
    if (!sb || !nx || nx.k !== k) return null;
    const [title, body] = G.stepNews(r, k, at || nowIso());
    const { data, error } = await sb.rpc('gc_mark_step', {
      p_id: id, p_step: k, p_title: title, p_body: body, p_note: note, p_at: at || null,
      p_pay_method: pay ? pay.method : null, p_pay_amount: pay ? pay.amount : null, p_done: nx.done, p_version: r.v,
    });
    if (error) return refused(error, id);
    await Promise.all([reRequests([id], true), reNews(true), reThreads(null, true)]);
    let sms = '';
    if (bySms) sms = await notify(id, k, typeof bySms === 'string' ? bySms : T.text(k, ST.get(id) || r));
    fire('gc:requests'); fire('gc:data', { key: KEYS.updates });
    return { id: data.news_id, at: data.at, sms };
  };
  // a step marked by mistake: undone, its news taken back, the message it answered open again (the server does all three)
  ST.unstep = async id => {
    const r = ST.get(id), last = r && G.STEPS.filter(s => (r.steps || {})[s.k]).pop();
    if (!sb || !last) return null;
    const { data, error } = await sb.rpc('gc_unstep', { p_id: id, p_version: r.v });
    if (error) return refused(error, id);
    await Promise.all([reRequests([id], true), reNews(true), reThreads(null, true)]);
    fire('gc:requests'); fire('gc:data', { key: KEYS.updates });
    return data ? G.STEPS.find(s => s.k === data) || last : null;
  };
  // the client asked to change how their share comes, and we agree: the request changes, the message closes with our word
  ST.approveMode = async (askId, text = '') => {
    const q = Q.get(askId), r = q && q.req ? ST.get(q.req) : null;
    if (!sb || !q || !r) return null;
    const { error } = await sb.rpc('gc_approve_mode', { p_thread: askId, p_text: text, p_version: r.v });
    if (error) return refused(error, r.id);
    await Promise.all([reRequests([r.id], true), reThreads([askId], true)]);
    fire('gc:requests'); fire('gc:data', { key: KEYS.asks });
    return ST.get(r.id);
  };

  /* ───────── messages ───────── */
  const thAfter = async ids => { await reThreads(ids, true); fire('gc:data', { key: KEYS.asks }); };
  Q.create = async ({ kind, req = '', data = {}, text = '' }) => {
    if (!sb) return null;
    const { data: row, error } = await sb.rpc('gc_open_thread', { p_kind: kind, p_text: text, p_request: req || null, p_data: data || {} });
    if (error) { report(error, 'write'); await thAfter(null).catch(() => {}); return null; }
    await thAfter([row.id]);
    return Q.get(row.id);
  };
  Q.reply = async (id, by, text) => {
    const q = Q.get(id);
    if (!sb || !q || q.status !== 'open') return null;
    const { error } = await sb.from('messages').insert({ thread_id: id, by_role: by, text });
    if (error) { report(error, 'write'); await thAfter([id]).catch(() => {}); return null; }
    await thAfter([id]);
    return Q.get(id);
  };
  Q.close = async (id, status, text = '') => {
    const q = Q.get(id);
    if (!sb || !q || q.status !== 'open') return null;
    const { error } = await sb.rpc('gc_close_thread', { p_id: id, p_status: status, p_text: text });
    if (error) { report(error, 'write'); await thAfter([id]).catch(() => {}); return null; }
    await thAfter([id]);
    return Q.get(id);
  };
  Q.reopen = async id => {
    const q = Q.get(id);
    if (!sb || !q || q.status === 'open') return null;
    const { error } = await sb.rpc('gc_reopen_thread', { p_id: id });
    if (error) { report(error, 'write'); await thAfter([id]).catch(() => {}); return null; }
    await thAfter([id]);
    return Q.get(id);
  };
  Q.unclose = () => null;                                             // the server reopens a message when its step is undone
  Q.edit = async (id, fn) => {
    const q = Q.get(id);
    if (!sb || !q) return null;
    const copy = clone(q);
    fn(copy);
    const { error } = await sb.from('threads').update({ data: copy.data || {} }).eq('id', id);
    if (error) { report(error, 'write'); await thAfter([id]).catch(() => {}); return null; }
    await thAfter([id]);
    return Q.get(id);
  };
  // seen: at once on the page, then on the server (nothing else waits on it)
  Q.seen = (id, who) => {
    const l = Q.all(), q = l.find(x => x.id === id);
    if (!sb || !q) return null;
    const at = nowIso();
    q.seen = { ...q.seen, [who]: at };
    put(KEYS.asks, l, true);
    sb.from('threads').update({ [who === 'admin' ? 'admin_seen_at' : 'client_seen_at']: at }).eq('id', id).then(({ error }) => { if (error) report(error, 'write'); }, () => {});
    return q;
  };

  /* ───────── news (staff) ───────── */
  U.create = async ({ kind, title, body, to = 'all', req = '' }) => {
    if (!sb) return null;
    const { data, error } = await sb.from('news').insert({ kind, title, body, to_phone: to === 'all' ? null : to, request_id: req || null }).select().single();
    if (error) { report(error, 'write'); return null; }
    await reNews(true);
    fire('gc:data', { key: KEYS.updates });
    return newsOf(data);
  };
  U.remove = async id => {
    if (!sb) return false;
    const { error } = await sb.from('news').delete().eq('id', id);
    if (error) { report(error, 'write'); return false; }
    await reNews(true);
    fire('gc:data', { key: KEYS.updates });
    return true;
  };

  /* ───────── accounts, and the way in ───────── */
  const doors = new Map();                                           // phone → the server's last word on it (auth-start)
  const DOOR_TTL = 10 * 60e3;
  const guestReqOf = phone => {
    const l = ST.all().filter(r => r.guest && r.client.phone === phone);
    return l.find(r => r.status === 'confirmed') || l.find(r => core.isOpen(r)) || l[0] || null;
  };
  const door = async phone => {
    const { status, body } = await callFn('auth-start', { phone });
    const st = body && body.state;
    let res;
    if (st === 'signup' || st === 'login' || st === 'claim') res = { state: st, req: st === 'signup' ? guestReqOf(phone) : null };
    else if (st === 'blocked') res = { state: 'blocked' };
    else if (st === 'wait' || status === 429) res = { state: 'wait', door: true };
    else res = { state: 'error' };
    if (res.state !== 'error') doors.set(phone, { at: Date.now(), res });
    return res;
  };
  /* what a phone number can do at the door: login · claim (we opened it) · signup · blocked · wait (asked too often)
     · error (no answer). A request sent from this browser under that number, readable with its key, already says
     no account stands behind it */
  A.check = async phone => {
    if (!sb || !/^[2-9]\d{7}$/.test(String(phone))) return { state: 'error' };
    const d = doors.get(phone);
    if (d && Date.now() - d.at < DOOR_TTL && d.res.state !== 'wait') return d.res.state === 'signup' ? { ...d.res, req: guestReqOf(phone) } : d.res;
    const r = guestReqOf(phone);
    if (r) return { state: 'signup', req: r };
    return door(phone);
  };
  // after a sign-in: who it is, what they may read; a stopped account goes straight back out
  const signedIn = async () => {
    const who = must(await sb.rpc('gc_me'));
    if (!who.profile && !who.admin) throw new Error('no profile');
    if (who.profile && who.profile.blocked) { await signOutQuiet(); return { blocked: true }; }
    await hydrate(true);
    return { who };
  };
  const ownNow = () => ownAcc() || (me && me.profile ? accOf({ ...me.profile, has_password: true }, null) : null);
  const authWhy = e => {
    const m = `${(e && e.code) || ''} ${(e && e.message) || ''}`;
    if (e && e.status === 429) return 'many';
    if (/banned/i.test(m)) return 'blocked';
    if (/same_password|different from the old/i.test(m)) return 'same';
    if (/weak|pwned|leaked/i.test(m)) return 'weak';
    if (/invalid.*(credentials|login)|invalid_credentials/i.test(m) || (e && e.status === 400)) return 'wrong';
    return 'error';
  };
  const sessionFor = async phone => {
    const { data } = await sb.auth.getSession();
    const s = data && data.session;
    return s && localPhone(s.user.phone) === phone ? s : null;
  };
  // the client opens their own account: their name (once), then their password; the phone is already proven by the code
  A.signup = async (phone, password, proof, who = {}) => {
    if (!sb) return { ok: false, why: 'error' };
    if (!(await sessionFor(phone))) return { ok: false, why: 'proof' };
    const name = String(who.name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    if (name.length >= 2) {
      const { error } = await sb.rpc('gc_set_my_name', { p_name: name });
      if (error && codeOf(error) !== 'name_set') return { ok: false, why: codeOf(error) === 'name' ? 'name' : 'error' };
    }
    const { error } = await sb.auth.updateUser({ password });
    if (error) return { ok: false, why: authWhy(error) };
    try { const r = await signedIn(); if (r.blocked) return { ok: false, why: 'blocked' }; } catch (e) { return { ok: false, why: 'error' }; }
    return { ok: true, acc: ownNow() };
  };
  // a forgotten password, or the first one of an account we opened: the code proved the phone
  A.resetPassword = async (phone, password) => {
    if (!sb) return { ok: false, why: 'error' };
    if (!(await sessionFor(phone))) return { ok: false, why: 'proof' };
    const { error } = await sb.auth.updateUser({ password });
    if (error) return { ok: false, why: authWhy(error) };
    try { const r = await signedIn(); if (r.blocked) return { ok: false, why: 'blocked' }; } catch (e) { return { ok: false, why: 'error' }; }
    return { ok: true, acc: ownNow() };
  };
  A.login = async (phone, password) => {
    if (!sb) return { ok: false, why: 'error' };
    freshStart();
    const { error } = await sb.auth.signInWithPassword({ phone: `+216${phone}`, password });
    if (error) return { ok: false, why: authWhy(error) };
    try { const r = await signedIn(); if (r.blocked) return { ok: false, why: 'blocked' }; } catch (e) { await signOutQuiet(); return { ok: false, why: 'error' }; }
    return { ok: true, acc: ownNow() };
  };
  // the old password first, when the client changes it from their profile
  A.verify = async (phone, password) => {
    if (!sb) return false;
    const { error } = await sb.auth.signInWithPassword({ phone: `+216${phone}`, password });
    return !error;
  };
  A.setPassword = async (phone, password) => {
    if (!sb || !S.get() || S.get().phone !== phone) return null;
    const { error } = await sb.auth.updateUser({ password });
    if (error) { report(error, 'write'); return null; }
    return S.get();
  };
  // the client's own account: e-mail, governorate, the names of their trees
  A.update = async (phone, fn) => {
    const a = A.get(phone);
    if (!sb || !a || !me || me.phone !== phone) return null;
    const copy = clone(a);
    fn(copy);
    const jobs = [];
    if ((copy.email || '') !== (a.email || '') || (copy.gov || '') !== (a.gov || '')) jobs.push(sb.from('profiles').update({ email: copy.email || '', gov: copy.gov || '' }).eq('id', me.uid));
    const was = a.names || {}, now = copy.names || {};
    Object.keys({ ...was, ...now }).forEach(no => {
      if ((now[no] || '') === (was[no] || '')) return;
      jobs.push(now[no]
        ? sb.from('tree_names').upsert({ profile_id: me.uid, tree_no: +no, name: now[no] }, { onConflict: 'profile_id,tree_no' })
        : sb.from('tree_names').delete().eq('profile_id', me.uid).eq('tree_no', +no));
    });
    const out = await Promise.all(jobs);
    const bad = out.find(r => r.error);
    await reMe().catch(() => {});
    if (bad) { report(bad.error, 'write'); return null; }
    return A.get(phone);
  };
  // the news a client has read: at once on the page, then on the server
  A.markRead = (phone, ids) => {
    const l = A.all(), a = l.find(x => x.phone === phone);
    if (!sb || !a || !me || me.phone !== phone || !ids.length) return a || null;
    a.read = [...new Set([...(a.read || []), ...ids])];
    put(KEYS.accounts, l, true);
    sb.from('news_reads').upsert(ids.map(id => ({ news_id: id, profile_id: me.uid })), { onConflict: 'news_id,profile_id', ignoreDuplicates: true })
      .then(({ error }) => { if (error) report(error, 'write'); }, () => {});
    return a;
  };
  // staff open an account for a client (a confirmed request on that phone): an SMS tells them. sms: sent · failed · skipped
  A.openFor = async (phone, text) => {
    const { status, body } = await callFn('admin-account', { action: 'open', phone, text: text ? T.sign(text) : '', notify: true }, true);
    if (body && body.state === 'opened') {
      await Promise.all([reAccounts(true), reSms()]);
      await reRequests(ST.all().filter(r => r.client.phone === phone).map(r => r.id), true);
      fire('gc:requests'); fire('gc:data', { key: KEYS.accounts });
      return { ok: true, sms: body.sms || '' };
    }
    if (body && body.state === 'exists') { await reAccounts().catch(() => {}); return { ok: false, why: 'exists' }; }
    if (status === 409) return { ok: false, why: 'none' };
    report({ message: body.error || `http ${status}` }, 'write');
    return { ok: false, why: 'error' };
  };
  // staff stop an account (it is signed out everywhere and reads nothing), or open it again
  A.block = async (phone, on, why = '') => {
    const { status, body } = await callFn('admin-account', { action: 'block', phone, on: !!on, reason: why }, true);
    if (status < 200 || status >= 300 || !body.state) { report({ message: body.error || `http ${status}` }, 'write'); return null; }
    await reAccounts();
    return A.get(phone);
  };

  /* ───────── SMS ───────── */
  const codes = new Map();                                           // phone → { at, until } of the last code sent from here
  T.send = async (phone, kind, text = '', req = '') => {
    if (!/^[2-9]\d{7}$/.test(String(phone))) return { ok: false, why: 'phone' };
    if (!sb) return { ok: false, why: 'error' };
    if (kind !== 'code') {
      if (!req) return { ok: false, why: 'error' };
      const status = await notify(req, kind, text || T.text(kind, ST.get(req)));
      return { ok: status === 'sent', status };
    }
    const c = codes.get(phone);
    if (c && Date.now() - new Date(c.at) < T.OTP.again) return { ok: false, why: 'soon', again: iso(+new Date(c.at) + T.OTP.again) };
    let d = doors.get(phone);
    if (!d || Date.now() - d.at > DOOR_TTL || d.res.state === 'wait') { await door(phone); d = doors.get(phone); }
    const st = d ? d.res.state : 'error';
    if (st === 'wait') return { ok: false, why: 'many', again: iso(Date.now() + 15 * 60e3) };
    if (st !== 'signup' && st !== 'login' && st !== 'claim') return { ok: false, why: st === 'blocked' ? 'none' : 'error' };
    freshStart();
    const ph = `+216${phone}`;
    // a new account's code goes with resend (sign-ups are closed to everything but auth-start); the others sign in by code
    const { error } = st === 'signup' ? await sb.auth.resend({ type: 'sms', phone: ph }) : await sb.auth.signInWithOtp({ phone: ph, options: { shouldCreateUser: false } });
    if (error) {
      const m = /after (\d+) seconds?/i.exec(error.message || '');
      if (m) {
        const at = iso(Date.now() - (T.OTP.again - (+m[1]) * 1000));
        codes.set(phone, { at, until: iso(Date.now() + T.OTP.ttl) });
        return { ok: false, why: 'soon', again: iso(Date.now() + (+m[1]) * 1000) };
      }
      if (error.status === 429) return { ok: false, why: 'many', again: iso(Date.now() + 3600e3) };
      return { ok: false, why: 'error' };
    }
    const at = nowIso(), until = iso(Date.now() + T.OTP.ttl);
    codes.set(phone, { at, until });
    return { ok: true, again: iso(Date.now() + T.OTP.again), until };
  };
  T.codeInfo = phone => { const c = codes.get(phone); return c ? { at: c.at, again: iso(+new Date(c.at) + T.OTP.again), until: c.until, live: new Date(c.until) > Date.now() } : null; };
  T.useProof = async () => true;
  /* the code typed: signed in on the server (not yet on the page: the password comes first). Answers { ok, proof, req,
     purpose } (req: the phone's main request, now readable; purpose 'signup': the account has no name yet) or
     { ok: false, why: wrong · expired · many · blocked · error } */
  T.verifyCode = async (phone, code) => {
    if (!sb) return { ok: false, why: 'error' };
    if (!/^\d{6}$/.test(String(code))) return { ok: false, why: 'wrong' };
    const c = codes.get(phone);
    const { data, error } = await sb.auth.verifyOtp({ phone: `+216${phone}`, token: String(code), type: 'sms' });
    if (error || !data || !data.session) {
      if (error && error.status === 429) return { ok: false, why: 'many' };
      if (error && (offline(error) || error.status >= 500)) return { ok: false, why: 'error' };
      return { ok: false, why: c && new Date(c.until) < Date.now() ? 'expired' : 'wrong' };
    }
    setPending(true);
    codes.delete(phone);
    doors.delete(phone);
    try {
      const who = must(await sb.rpc('gc_me'));
      if (!who.profile) throw new Error('no profile');
      if (who.profile.blocked) { await signOutQuiet(); return { ok: false, why: 'blocked' }; }
      me = { uid: who.user_id, phone, admin: !!who.admin, profile: who.profile, staffName: '' };
      role = who.admin ? 'staff' : 'client';
      const reqs = await loadRequests();
      const main = reqs.find(r => r.client.phone === phone && r.status === 'confirmed') || reqs.find(r => r.client.phone === phone && core.isOpen(r)) || reqs.find(r => r.client.phone === phone) || null;
      role = 'guest'; me = null;                                      // the page signs them in once the password is set
      return { ok: true, proof: 'session', req: main, ...(who.profile.name ? {} : { purpose: 'signup' }) };
    } catch (e) {
      role = 'guest'; me = null;
      return { ok: false, why: 'error' };
    }
  };
  // what was texted to a client (staff), only what really went out; a sign-in code is never kept
  T.log = phone => smsRows.filter(m => m.status === 'sent' && (!phone || m.phone === phone))
    .map(m => ({ id: m.id, at: m.at, phone: m.phone, kind: m.kind, by: m.by_role, text: m.kind === 'code' ? T.text('code', '••••••') : m.body || '' }))
    .sort((a, b) => new Date(b.at) - new Date(a.at));

  /* ───────── start: read what this visitor may read; the pages draw once it is there ───────── */
  G.ready = (async () => {
    if (!sb) return;
    if (pending()) await signOutQuiet();                              // a code was typed, then the page left before the password
    try { await hydrate(true); } catch (e) {
      if (offline(e)) { G.down = true; return; }                      // no connection: the sign-in is kept for the next visit
      try { await signOutQuiet(); await asGuest(true); } catch (e2) { G.down = true; }
    }
  })();
  // the day's prices: read beside the rest, and again when the page comes back into view or the order popup opens
  if (sb) {
    loadPrices().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (!document.hidden) loadPrices().catch(() => {}); });
    document.addEventListener('gc:order', e => { if (e.detail) loadPrices().catch(() => {}); });
  }
  // a sign-in or sign-out in another tab of this browser («تفكّرني»): this tab follows
  if (sb) sb.auth.onAuthStateChange((ev, s) => {
    if (ev !== 'SIGNED_IN' && ev !== 'SIGNED_OUT') return;
    setTimeout(async () => {
      const { data } = await sb.auth.getSession();
      const uid = data && data.session ? data.session.user.id : '';
      if (pending() || uid === (me ? me.uid : '')) return;
      if (!uid && role !== 'guest') { await gone(); return; }
      if (uid && role === 'guest' && keepOn()) { try { await hydrate(false); } catch (e) { report(e, 'read'); } }
    }, 0);
  });
})();
