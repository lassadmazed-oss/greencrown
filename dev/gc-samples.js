/* Green Crown · sample data for the browser-only run of the pages (a developer's machine: localhost, with
   localStorage 'gc-backend' set to 'local'). No page loads this file, and it does nothing on the live site:
   there, the data is the server's. The pages' rule checks load it, then call GC.dev.reset() to start from it:
   nine requests in every state, one account we opened (Karim), three news, three SMS. */
(() => {
  const G = window.GC;
  if (!G || !G.dev) return;                                           // the data is the server's: nothing to do here
  // the plot as the samples tell it: some places already taken (on the server, they all start free)
  G.PLOT.forEach(t => { t.taken = (t.i * 37 + 11) % 100 < 27; });
  const { fitPicked } = G, SMS_SIGN = G.sms.SIGN;
  const ago = h => new Date(Date.now() - h * 3600e3).toISOString();
  const fname = n => String(n || '').trim().split(/\s+/)[0];
  const SMS_TEXT = { account: r => G.sms.text('account', r), contract: r => G.sms.text('contract', r) };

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


  const seedAccounts = () => [
    { phone: '23904561', name: 'كريم الجلاصي', email: '', gov: 'أريانة', created: ago(40), by: 'admin', salt: '', hash: '',
      mustChange: false, blocked: false, tries: 0, waitUntil: null, seen: '', read: [], names: {},
      log: [{ at: ago(40), by: 'admin', text: 'حلّينالو الحساب، خاطر ما يستعملش برشا الإنترنت، ووصلو SMS' }] },
  ];

  const seedUpdates = () => [
    { id: 'U-0001', at: ago(150), kind: 'news', to: 'all', by: 'admin', title: 'مرحبا بيك في فضاء الحرفاء',
      body: 'هنا تلقى كل جديد على زيتوناتك: الخطوات متاع طلبك، الغراسة، العناية، والجني. وأي سؤال، ابعثلنا من «رسايلي» ونجاوبوك.' },
    { id: 'U-0002', at: ago(74), kind: 'planting', to: 'all', by: 'admin', title: 'بدينا نحضّرو الأرض في القيروان',
      body: 'حرثنا وسوّينا القطعة A – E، وبدينا نركّبو قنوات السقي قطرة قطرة. كل شي يمشي باش نغرسو في موسم 2027.' },
    { id: 'U-0003', at: ago(22), kind: 'care', to: 'all', by: 'admin', title: 'الشتلات في المشتل',
      body: 'الشتلات اللي باش تولّي زيتوناتكم تكبر توّا في المشتل، تحت عين الفلّاح، باش تكون قوية نهار الغراسة.' },
  ];

  const seedSms = () => {
    const r = { id: 'GC-01026', client: { name: 'كريم الجلاصي', phone: '23904561' } };
    return [
      { id: 'S-0001', at: ago(45), phone: r.client.phone, kind: 'confirmed', by: 'admin', text: `${SMS_SIGN}${fname(r.client.name)}، طلبك ${r.id} تأكّد! حلّ حسابك من «فضاءك» في موقعنا، برقمك هذا.` },
      { id: 'S-0002', at: ago(40), phone: r.client.phone, kind: 'account', by: 'admin', text: SMS_TEXT.account(r) },
      { id: 'S-0003', at: ago(26), phone: r.client.phone, kind: 'contract', by: 'admin', text: SMS_TEXT.contract(r) },
    ];
  };

  // every list back to the samples, and nobody signed in
  G.dev.reset = () => G.dev.load({ requests: seed(), accounts: seedAccounts(), updates: seedUpdates(), asks: [], sms: seedSms() });
  G.store.reset = G.dev.reset;
  if (localStorage.getItem('gc-requests-v1') === null) G.dev.reset(); // a first run starts from the samples
})();
