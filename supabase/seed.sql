-- Green Crown · demo data: the same the site seeds today in gc-core.js (seed, seedAccounts, seedUpdates, seedAsks).
-- For a local or staging database ONLY, never the live project: it makes a sign-in-able demo account.
-- `supabase db reset` runs it after the migrations. It runs as the database owner, so the staff rules let it in.
-- Times are relative to now, like the site's seed. As on the site: Karim's account was opened by us and has
-- no password yet ('claim'), there are no messages, and the SMS log holds the three he was sent.

-- refuse to run on a database that already holds real requests
do $$
begin
  if exists (select 1 from public.requests r where r.id not between 'GC-01023' and 'GC-01031') then
    raise exception 'seed.sql: this database already has real requests. The demo data is for a local or staging database only.';
  end if;
end $$;

-- ───────── 0. the demo plot's taken trees (the site's GC.PLOT pattern; the live plot starts all free) ─────────
update public.plot_trees set reserved = true where idx is not null and (idx * 37 + 11) % 100 < 27;

-- ───────── 1. Karim's account, opened by us 40 hours ago ─────────
-- Made before his requests exist, so the account trigger writes nothing into their history (the history
-- below says it, at the right time). The token columns must be '' (not null) for Supabase Auth.
insert into auth.users (instance_id, id, aud, role, phone, phone_confirmed_at, encrypted_password, raw_app_meta_data,
                        raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token,
                        email_change_token_new, email_change, phone_change, phone_change_token, email_change_token_current,
                        reauthentication_token)
values ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-000023904561', 'authenticated', 'authenticated',
        '21623904561', now() - interval '40 hours', '',
        '{"provider": "phone", "providers": ["phone"], "created_by": "admin"}', '{}',
        now() - interval '40 hours', now() - interval '40 hours', '', '', '', '', '', '', '', '')
on conflict (id) do nothing;

insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
values ('a0000000-0000-4000-8000-000023904561', 'a0000000-0000-4000-8000-000023904561',
        '{"sub": "a0000000-0000-4000-8000-000023904561", "phone": "21623904561"}', 'phone',
        now() - interval '40 hours', now() - interval '40 hours')
on conflict do nothing;

update public.profiles
   set name = 'كريم الجلاصي', gov = 'أريانة', created_by = 'admin', created_at = now() - interval '40 hours'
 where phone = '23904561';
update public.account_log
   set at = now() - interval '40 hours', text = 'حلّينالو الحساب، خاطر ما يستعملش برشا الإنترنت، ووصلو SMS'
 where phone = '23904561';

-- ───────── 2. nine requests ─────────
insert into public.requests (id, created_at, status, seen, confirmed_at, account, name, phone, email, gov,
                             qty, type, term, pick, picked, mode)
values
  ('GC-01031', now() - interval '0.6 hours', 'new',       false, null, false, 'سلمى بن علي',      '98765432', 'salma.benali@example.com', 'صفاقس',    5,   'int',   20, 'auto', '{}', 'receive'),
  ('GC-01030', now() - interval '2.4 hours', 'new',       false, null, false, 'يوسف الطرابلسي',   '22418905', '',                         'تونس',     12,  'super', 20, 'self', '{7,9,10,12,13,14,15,17,18,20,21,23}', 'delegate'),
  ('GC-01029', now() - interval '7 hours',   'new',       false, null, false, 'مريم الشابي',      '55102733', 'mariem.c@example.com',     'سوسة',     1,   'int',   10, 'auto', '{}', 'season'),
  ('GC-01028', now() - interval '20 hours',  'review',    true,  null, false, 'أنيس القروي',      '97330418', '',                         'نابل',     20,  'int',   20, 'auto', '{}', 'receive'),
  ('GC-01027', now() - interval '30 hours',  'review',    true,  null, false, 'هالة بن يوسف',     '50677120', 'hela.by@example.com',      'المنستير', 3,   'super', 10, 'auto', '{}', 'delegate'),
  ('GC-01026', now() - interval '52 hours',  'confirmed', true,  now() - interval '45 hours',  true,  'كريم الجلاصي',     '23904561', '',                         'أريانة',   50,  'super', 20, 'auto', '{}', 'delegate'),
  ('GC-01025', now() - interval '75 hours',  'confirmed', true,  now() - interval '70 hours',  false, 'نور الهدى السعيدي', '29811046', 'nour.s@example.com',       'القيروان', 10,  'int',   20, 'auto', '{}', 'receive'),
  ('GC-01024', now() - interval '98 hours',  'rejected',  true,  null, false, 'محمد علي الزواري', '54220987', '',                         'قابس',     100, 'super', 20, 'auto', '{}', 'delegate'),
  ('GC-01023', now() - interval '140 hours', 'confirmed', true,  now() - interval '120 hours', false, 'إيناس المكني',     '92017654', '',                         'المهدية',  2,   'int',   10, 'auto', '{}', 'receive')
on conflict (id) do nothing;

-- Karim's request is his account's by its phone; it has no owner (profile_id): it was sent before his account
-- existed, signed out (gc_send_request sets the owner only for a request sent signed in)

select setval('public.request_no_seq', 1031);

-- ───────── 3. their history ─────────
insert into public.request_history (request_id, at, by_role, kind, text)
select r.id, r.created_at, 'client', 'created', 'بعث الطلب من الموقع'
  from public.requests r where r.id between 'GC-01023' and 'GC-01031';

insert into public.request_history (request_id, at, by_role, kind, to_status, step, text, reason, note, changes)
select v.id, now() - make_interval(hours => v.h), 'admin', v.kind, v.to_status, v.step, v.text, v.reason, v.note, v.changes::jsonb
  from (values
    ('GC-01028', 19, 'status',  'review',    null,       'الطلب تحلّ، وبدات المراجعة',       '',                '',                                          '[]'),
    ('GC-01028', 18, 'edit',    null,        null,       '',                                 'الحريف طلب',      'كلّمنا وحب يضاعف العدد.',                   '[{"k": "qty", "from": "10 زيتونات", "to": "20 زيتونة"}]'),
    ('GC-01027', 28, 'status',  'review',    null,       'الطلب تحلّ، وبدات المراجعة',       '',                '',                                          '[]'),
    ('GC-01027', 27, 'note',    null,        null,       'ما جاوبتش في أوّل تليفون. نعاودو غدوة الصباح.', '',  '',                                          '[]'),
    ('GC-01026', 50, 'status',  'review',    null,       'الطلب تحلّ، وبدات المراجعة',       '',                '',                                          '[]'),
    ('GC-01026', 46, 'edit',    null,        null,       '',                                 'الحريف طلب',      '',                                          '[{"k": "term", "from": "10 سنين إنتاجية", "to": "20 سنة إنتاجية"}]'),
    ('GC-01026', 45, 'status',  'confirmed', null,       'الطلب تأكّد بعد ما كلّمنا الحريف',  '',                '',                                          '[]'),
    ('GC-01026', 40, 'account', null,        null,       'حلّينا حساب للحريف',               '',                '',                                          '[]'),
    ('GC-01026', 26, 'step',    null,        'contract', 'العقد حاضر',                       '',                '',                                          '[]'),
    ('GC-01025', 73, 'status',  'review',    null,       'الطلب تحلّ، وبدات المراجعة',       '',                '',                                          '[]'),
    ('GC-01025', 70, 'status',  'confirmed', null,       'الطلب تأكّد بعد ما كلّمنا الحريف',  '',                '',                                          '[]'),
    ('GC-01024', 96, 'status',  'review',    null,       'الطلب تحلّ، وبدات المراجعة',       '',                '',                                          '[]'),
    ('GC-01024', 90, 'status',  'rejected',  null,       'الطلب تسكّر',                      'الحريف حب يبطّل', 'يحب يبدا بعدد أقل في الموسم الجاي.',       '[]'),
    ('GC-01023', 139, 'status', 'review',    null,       'الطلب تحلّ، وبدات المراجعة',       '',                '',                                          '[]'),
    ('GC-01023', 120, 'status', 'confirmed', null,       'الطلب تأكّد بعد ما كلّمنا الحريف',  '',                '',                                          '[]')
  ) as v (id, h, kind, to_status, step, text, reason, note, changes);

-- the one step marked so far: Karim's contract is ready
insert into public.request_steps (request_id, step, at)
values ('GC-01026', 'contract', now() - interval '26 hours')
on conflict do nothing;

-- ───────── 4. the trees of the confirmed requests, oldest first ─────────
select private.assign_trees('GC-01023');
select private.assign_trees('GC-01025');
select private.assign_trees('GC-01026');
update public.tree_assignments a set assigned_at = r.confirmed_at
  from public.requests r where r.id = a.request_id and r.confirmed_at is not null;

-- ───────── 5. news to every client ─────────
insert into public.news (id, created_at, kind, to_phone, by_role, title, body)
values
  ('U-0001', now() - interval '150 hours', 'news', null, 'admin', 'مرحبا بيك في فضاء الحرفاء',
   'هنا تلقى كل جديد على زيتوناتك: الخطوات متاع طلبك، الغراسة، العناية، والجني. وأي سؤال، ابعثلنا من «رسايلي» ونجاوبوك.'),
  ('U-0002', now() - interval '74 hours', 'planting', null, 'admin', 'بدينا نحضّرو الأرض في القيروان',
   'حرثنا وسوّينا القطعة A – E، وبدينا نركّبو قنوات السقي قطرة قطرة. كل شي يمشي باش نغرسو في موسم 2027.'),
  ('U-0003', now() - interval '22 hours', 'care', null, 'admin', 'الشتلات في المشتل',
   'الشتلات اللي باش تولّي زيتوناتكم تكبر توّا في المشتل، تحت عين الفلّاح، باش تكون قوية نهار الغراسة.')
on conflict (id) do nothing;

select setval('public.news_no_seq', 3);

-- ───────── 6. the SMS Karim was sent (GC.sms log, S-0001…S-0003) ─────────
insert into public.sms_log (at, phone, kind, by_role, request_id, provider, status, body)
values
  (now() - interval '45 hours', '23904561', 'confirmed', 'admin', 'GC-01026', 'demo', 'sent',
   'كريم، طلبك GC-01026 تأكّد! حلّ حسابك من «فضاءك» في موقعنا، برقم تليفونك هذا.'),
  (now() - interval '40 hours', '23904561', 'account', 'admin', 'GC-01026', 'demo', 'sent',
   'كريم، حسابك في التاج الأخضر حاضر. ادخل لـ «فضاءك» من موقعنا برقم تليفونك هذا: يوصلك كود، وتختار كلمة سرّ.'),
  (now() - interval '26 hours', '23904561', 'contract', 'admin', 'GC-01026', 'demo', 'sent',
   'كريم، عقدك حاضر! اختار المكتب والنهار اللي يناسبوك باش تمضيه، من «فضاءك».');
