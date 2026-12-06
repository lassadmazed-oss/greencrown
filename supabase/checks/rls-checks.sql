-- Green Crown · rule checks: anon, a client, a blocked client, staff, the service role. Prints ok / FAIL.
-- Run with checks/run.sh (after stub-supabase.sql, the migrations and seed.sql).
\set QUIET on
\pset tuples_only on
\pset format unaligned

create schema t;
grant usage on schema t to anon, authenticated, service_role;
create function t.fails(q text, expect text) returns text language plpgsql as $$
begin
  execute q;
  return 'FAIL (no error) ' || left(q, 90);
exception when others then
  if sqlerrm like '%' || expect || '%' or sqlstate = expect then
    return 'ok   refused: ' || expect || '  [' || left(q, 70) || ']';
  end if;
  return 'FAIL (other error ' || sqlstate || ': ' || sqlerrm || ') ' || left(q, 90);
end $$;
create function t.ok(label text, cond boolean) returns text language sql as $$
  select case when coalesce(cond, false) then 'ok   ' else 'FAIL ' end || label
$$;
create function t.err(q text) returns text language plpgsql as $$
declare d text;
begin
  execute q;
  return 'no error';
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  return sqlerrm || '|' || coalesce(d, '');
end $$;
grant execute on all functions in schema t to anon, authenticated, service_role;

-- a staff user (signs in by e-mail: no profile is made for them)
insert into auth.users (id, aud, role, email, raw_app_meta_data, created_at)
values ('b0000000-0000-4000-8000-0000000000ad', 'authenticated', 'authenticated', 'staff@example.com', '{}', now());
insert into public.admins (user_id, role, name) values ('b0000000-0000-4000-8000-0000000000ad', 'owner', 'staff');
select t.ok('staff user has no profile', not exists (select 1 from profiles where id = 'b0000000-0000-4000-8000-0000000000ad'));

-- four free places on the plot (not reserved, not held), for the hand-picked trees below (fa, fb, fc, fd)
select set_config('t.f', (select string_agg(idx::text, ',' order by idx) from (select p.idx from public.plot_trees p
  where not p.reserved and not exists (select 1 from private.request_picks k where k.place = p.idx) order by p.idx limit 4) s), false);
select set_config('t.fa', split_part(current_setting('t.f'), ',', 1), false), set_config('t.fb', split_part(current_setting('t.f'), ',', 2), false),
       set_config('t.fc', split_part(current_setting('t.f'), ',', 3), false), set_config('t.fd', split_part(current_setting('t.f'), ',', 4), false);
select set_config('t.res', (select string_agg(idx::text, ',' order by idx) from (select idx from public.plot_trees where reserved order by idx limit 2) s), false);

select t.ok('trees we choose never take a plot tree (numbers from 461)', not exists (select 1 from public.tree_assignments where tree_no <= 460)
  and (select min(tree_no) from public.tree_assignments) = 461);

-- ═════════ ANON (the public site) ═════════
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select t.ok('anon is not staff', not private.is_admin());
select t.fails('select * from public.requests', '42501');
select t.fails('select * from public.news', '42501');
select t.fails('insert into public.threads (phone, kind) values (''23904561'', ''question'')', '42501');
select t.fails('select public.gc_set_status(''GC-01031'', ''confirmed'')', '42501');
select t.fails('select public.gc_mark_step(''GC-01026'', ''signed'', ''aaa'', ''bbbbbb'')', '42501');
select t.ok('anon sees the plot (60 places)', (select count(*) from public.gc_plot()) = 60);
select t.ok('plot: GC-01030''s 12 chosen places are held for it', (select count(*) from public.gc_plot() where held and not taken) = 12);
select t.fails($$select public.gc_send_request('{"name":"Ali","phone":"1234"}', '{"qty":1,"type":"int","term":10,"mode":"receive"}')$$, 'gc:phone');
select t.fails($$select public.gc_send_request('{"name":"Ali","phone":"20111222","gov":"Paris"}', '{"qty":1,"type":"int","term":10,"mode":"receive"}')$$, 'gc:gov');
select t.fails($$select public.gc_send_request('{"name":"Ali","phone":"20111222"}', '{"qty":0,"type":"int","term":10,"mode":"receive"}')$$, 'gc:qty');
select t.fails($$select public.gc_send_request('{"name":"Ali","phone":"20111222"}', '{"qty":"x","type":"int","term":10,"mode":"receive"}')$$, 'gc:order');
select t.ok('hand-picked trees that are not free (reserved): refused (clash), with the places', t.err(format($$select public.gc_send_request('{"name":"Ali","phone":"20111222"}',
  '{"qty":2,"type":"int","term":10,"mode":"receive","pick":"self","picked":[%s]}')$$, current_setting('t.res'))) = 'gc:tree_taken|' || current_setting('t.res'));
select t.fails($$select public.gc_send_request('{"name":"Ali","phone":"20111222"}', '{"qty":30,"type":"int","term":10,"mode":"receive","pick":"self","picked":[1]}')$$, 'gc:pick');
select t.fails($$select public.gc_send_request('{"name":"Ali","phone":"20111222"}', '{"qty":2,"type":"int","term":10,"mode":"receive","pick":"self","picked":[7,7]}')$$, 'gc:picked');
select t.ok('an id that does not exist: denied (a change never becomes a new request)', t.err($$select public.gc_send_request('{"name":"Ali","phone":"20111222"}',
  '{"qty":1,"type":"int","term":10,"mode":"receive"}', '{}', 'GC-09999')$$) = 'gc:denied|');

select set_config('t.r1', (public.gc_send_request('{"name":"علي التونسي","phone":"+216 20 111 222","gov":"نابل"}',
  '{"qty":3,"type":"int","term":20,"mode":"receive"}'))::text, false);
select t.ok('anon creates a request: GC-01032', current_setting('t.r1')::jsonb ->> 'id' = 'GC-01032');
select t.ok('request page with its key', public.gc_request_view('GC-01032', (current_setting('t.r1')::jsonb ->> 'token')::uuid) ->> 'status' = 'new');
select t.ok('request page with a wrong key: nothing', public.gc_request_view('GC-01032', gen_random_uuid()) is null);
select t.ok('a new request is the client''s to change, at version 0', (current_setting('t.r1')::jsonb #>> '{request,editable}')::boolean
  and current_setting('t.r1')::jsonb #>> '{request,version}' = '0');
-- a place chosen by hand in a live request is held for it: nobody else may choose it
select set_config('t.free', (select string_agg(idx::text, ',' order by idx) from (select idx from public.gc_plot() where held and not taken order by idx limit 2) s), false);
select t.ok('places another request holds: refused (clash), with the places', t.err(format($$select public.gc_send_request('{"name":"Sami","phone":"50111222"}',
  '{"qty":2,"type":"super","term":10,"mode":"season","pick":"self","picked":[%s]}')$$, current_setting('t.free'))) = 'gc:tree_taken|' || current_setting('t.free'));
select set_config('t.r2', (public.gc_send_request('{"name":"Sami","phone":"50111222"}',
  ('{"qty":2,"type":"super","term":10,"mode":"season","pick":"self","picked":[' || current_setting('t.fa') || ',' || current_setting('t.fb') || ']}')::jsonb))::text, false);
select t.ok('hand-picked request on free places: GC-01033', current_setting('t.r2')::jsonb ->> 'id' = 'GC-01033');
select t.ok('its two places are held now', (select count(*) from public.gc_plot() where held and not taken) = 14);
-- no id: always a new request (never a change of the first), up to 3 waiting for a phone
select set_config('t.r6', (public.gc_send_request('{"name":"علي التونسي","phone":"20111222","gov":"نابل"}',
  '{"qty":1,"type":"int","term":20,"mode":"receive"}', array[(current_setting('t.r1')::jsonb ->> 'token')::uuid]))::text, false);
select t.ok('a second send with no id: a new request, not a change', current_setting('t.r6')::jsonb ->> 'id' = 'GC-01034'
  and not (current_setting('t.r6')::jsonb ->> 'edited')::boolean);
select set_config('t.r7', (public.gc_send_request('{"name":"علي التونسي","phone":"20111222","gov":"نابل"}', '{"qty":1,"type":"int","term":20,"mode":"receive"}'))::text, false);
select t.ok('a 4th waiting request for the phone: refused (full)', t.err($$select public.gc_send_request('{"name":"علي التونسي","phone":"20111222"}',
  '{"qty":1,"type":"int","term":10,"mode":"receive"}')$$) = 'gc:too_many_open|');
-- the popup opened on a request (p_id), with this browser's token: that request changes
select set_config('t.m1', (public.gc_send_request('{"name":"علي التونسي","phone":"20111222","gov":"نابل"}',
  '{"qty":5,"type":"int","term":20,"mode":"receive"}', array[gen_random_uuid(), (current_setting('t.r1')::jsonb ->> 'token')::uuid], 'GC-01032'))::text, false);
select t.ok('change by id + token: the same request, edited', current_setting('t.m1')::jsonb ->> 'id' = 'GC-01032' and (current_setting('t.m1')::jsonb ->> 'edited')::boolean);
select t.ok('change: the change list, raw values', current_setting('t.m1')::jsonb -> 'changes' = '[{"k":"qty","from":3,"to":5}]'::jsonb);
select t.ok('change: returns the request, its version moved', current_setting('t.m1')::jsonb #>> '{request,order,qty}' = '5'
  and current_setting('t.m1')::jsonb #>> '{request,client_edit}' is not null and current_setting('t.m1')::jsonb #>> '{request,version}' = '1');
-- someone else naming it: denied, nothing written, no new request in its place
select t.ok('naming it with no token: denied', t.err($$select public.gc_send_request('{"name":"Someone","phone":"20111333"}',
  '{"qty":9,"type":"super","term":10,"mode":"receive"}', '{}', 'GC-01032')$$) = 'gc:denied|');
select t.ok('naming it with a made-up token: denied', t.err($$select public.gc_send_request('{"name":"Someone","phone":"20111333"}',
  '{"qty":9,"type":"super","term":10,"mode":"receive"}', array[gen_random_uuid()], 'GC-01032')$$) = 'gc:denied|');
select t.ok('naming it with the token of another request: denied', t.err(format($$select public.gc_send_request('{"name":"Someone","phone":"20111333"}',
  '{"qty":9,"type":"super","term":10,"mode":"receive"}', array['%s'::uuid], 'GC-01032')$$, current_setting('t.r2')::jsonb ->> 'token')) = 'gc:denied|');
reset role; select set_config('request.jwt.claims', '', false);
select t.ok('the denied sends wrote nothing', not exists (select 1 from public.requests where phone = '20111333')
  and (select count(*) from public.requests where phone = '20111222') = 3
  and (select name = 'علي التونسي' and type = 'int' and qty = 5 from public.requests where id = 'GC-01032'));
select t.ok('client_edit set, and a history line by the client', (select client_edit is not null from public.requests where id = 'GC-01032')
  and exists (select 1 from public.request_history where request_id = 'GC-01032' and by_role = 'client' and kind = 'edit'
                and changes = '[{"k":"qty","from":3,"to":5}]'::jsonb));
-- the same thing sent again: nothing changes and nothing is written
select set_config('t.h', (select count(*) from public.request_history where request_id = 'GC-01032')::text, false);
select set_config('t.u', (select updated_at::text from public.requests where id = 'GC-01032'), false);
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select set_config('t.m2', (public.gc_send_request('{"name":"علي التونسي","phone":"20111222","gov":"نابل"}',
  '{"qty":5,"type":"int","term":20,"mode":"receive"}', array[(current_setting('t.r1')::jsonb ->> 'token')::uuid], 'GC-01032'))::text, false);
select t.ok('sent twice: the same request, no changes', (current_setting('t.m2')::jsonb ->> 'edited')::boolean
  and current_setting('t.m2')::jsonb -> 'changes' = '[]'::jsonb and current_setting('t.m2')::jsonb ->> 'id' = 'GC-01032');
reset role; select set_config('request.jwt.claims', '', false);
select t.ok('sent twice: nothing written (no history line, row untouched)',
  (select count(*) from public.request_history where request_id = 'GC-01032') = current_setting('t.h')::integer
  and (select updated_at::text from public.requests where id = 'GC-01032') = current_setting('t.u'));
-- hand-picked trees in a change: free ones are taken, another request's are refused, its own stay its own
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select set_config('t.m3', (public.gc_send_request('{"name":"علي التونسي","phone":"20111222","gov":"نابل"}',
  format('{"qty":2,"type":"int","term":20,"mode":"receive","pick":"self","picked":[%s,%s]}', current_setting('t.fc'), current_setting('t.fd'))::jsonb,
  array[(current_setting('t.r6')::jsonb ->> 'token')::uuid], 'GC-01034'))::text, false);
select t.ok('change to two free places: qty, pick and picked', (select array_agg(c ->> 'k') from jsonb_array_elements(current_setting('t.m3')::jsonb -> 'changes') c)
  = array['qty', 'pick', 'picked']);
select t.ok('change to a place another request holds: refused (clash)', t.err(format($$select public.gc_send_request('{"name":"علي التونسي","phone":"20111222","gov":"نابل"}',
  '{"qty":2,"type":"int","term":20,"mode":"receive","pick":"self","picked":[%s,%s]}', array['%s'::uuid], 'GC-01034')$$,
  current_setting('t.fc'), current_setting('t.fa'), current_setting('t.r6')::jsonb ->> 'token')) = 'gc:tree_taken|' || current_setting('t.fa'));
select t.ok('its own places do not count against it', (public.gc_send_request('{"name":"علي التونسي","phone":"20111222","gov":"نابل"}',
  format('{"qty":2,"type":"int","term":20,"mode":"delegate","pick":"self","picked":[%s,%s]}', current_setting('t.fc'), current_setting('t.fd'))::jsonb,
  array[(current_setting('t.r6')::jsonb ->> 'token')::uuid], 'GC-01034') -> 'changes') = '[{"k":"mode","from":"receive","to":"delegate"}]'::jsonb);
reset role; select set_config('request.jwt.claims', '', false);
select t.ok('the refused clash wrote nothing', (select count(*) from public.request_history where request_id = 'GC-01034' and kind = 'edit') = 2
  and (select picked from public.requests where id = 'GC-01034') = array[current_setting('t.fc')::integer, current_setting('t.fd')::integer]);

-- ═════════ CLIENT: Karim (23904561) ═════════
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000023904561","phone":"21623904561"}', false);
set role authenticated;
select t.ok('client is not staff', not private.is_admin());
select t.ok('client reads only his request', (select array_agg(id) from public.requests) = array['GC-01026']);
select t.ok('client reads no history (staff only)', (select count(*) from public.request_history) = 0);
select t.ok('client reads his step', (select count(*) from public.request_steps) = 1);
select t.ok('client reads his 50 trees', (select count(*) from public.tree_assignments) = 50);
select t.ok('client reads the 3 news to all', (select count(*) from public.news) = 3);
select t.ok('client reads no SMS log', (select count(*) from public.sms_log) = 0);
select t.ok('client reads no account log', (select count(*) from public.account_log) = 0);
select t.ok('client reads only his profile', (select count(*) from public.profiles) = 1);
select t.ok('client reads no admins', (select count(*) from public.admins) = 0);
update public.requests set status = 'rejected' where id = 'GC-01026';
delete from public.requests where id = 'GC-01026';
select t.ok('client cannot change or delete a request', (select status from public.requests where id = 'GC-01026') = 'confirmed');
select t.fails('update public.profiles set blocked = false, name = ''X'' where id = auth.uid()', '42501');
select t.fails('update public.profiles set phone = ''99999999'' where id = auth.uid()', '42501');
update public.profiles set email = 'karim@example.com', gov = 'تونس', last_seen_at = now() where id = auth.uid();
select t.ok('client changes his e-mail and governorate', (select email from public.profiles) = 'karim@example.com');
select t.fails('insert into public.request_steps (request_id, step) values (''GC-01026'', ''signed'')', '42501');
select t.fails('insert into public.tree_assignments (tree_no, request_id) values (999, ''GC-01026'')', '42501');
select t.fails('insert into public.news (kind, title, body) values (''news'', ''hello'', ''hello world'')', '42501');
select t.fails('select public.gc_mark_step(''GC-01026'', ''signed'', ''aaa'', ''bbbbbb'')', 'gc:staff_only');
select t.fails('select public.gc_unstep(''GC-01026'')', 'gc:staff_only');
select t.fails('select public.gc_set_status(''GC-01026'', ''confirmed'')', 'gc:staff_only');
select t.fails('select public.gc_rate_hit(''x'', 1, ''1 hour'')', '42501');
-- threads
select t.ok('client opens a thread to sign', (public.gc_open_thread('sign', 'نحب نمضي العقد نهار الخميس', 'GC-01026', '{"day":"2026-12-10","place":"tn"}')).id = 'Q-0001');
select t.fails($$select public.gc_open_thread('sign', 'مرة أخرى', 'GC-01026')$$, 'gc:already_open');
select t.ok('"I paid" before its step: refused, told the next step', t.err($$select public.gc_open_thread('paid', 'خلّصت', 'GC-01026')$$) = 'gc:wrong_step|signed');
select t.ok('a change of mode on a confirmed request', (public.gc_open_thread('mode', 'نحب نبدّل', 'GC-01026', '{"from":"delegate","to":"receive"}')).kind = 'mode');
select t.fails($$select public.gc_open_thread('mode', 'مرة أخرى', 'GC-01026', '{"from":"delegate","to":"season"}')$$, 'gc:already_open');
select t.fails($$select public.gc_open_thread('sign', 'موش متاعي', 'GC-01025')$$, 'gc:no_request');
select t.fails($$select public.gc_open_thread('question', 'سؤال', 'GC-01025')$$, 'row-level security');
select t.fails($$select public.gc_open_thread('code', 'كود')$$, 'row-level security');
insert into public.messages (thread_id, by_role, text, end_status) values ('Q-0001', 'admin', 'نكتب كأني الإدارة', 'done');
select t.ok('a client message is always his, never a closing one',
  (select by_role = 'client' and end_status is null from public.messages where thread_id = 'Q-0001' order by id desc limit 1));
select t.fails('insert into public.messages (thread_id, by_role, text) values (''Q-0001'', ''client'', '''')', 'gc:');
select t.fails('update public.threads set status = ''done'' where id = ''Q-0001''', '42501');
update public.threads set data = '{"day":"2026-12-11","place":"ss"}', client_seen_at = now() where id = 'Q-0001';
select t.ok('client changes the date of his sign request', (select data ->> 'day' from public.threads where id = 'Q-0001') = '2026-12-11');
-- tree names and news reads
insert into public.tree_names (profile_id, tree_no, name) values (auth.uid(), (select min(tree_no) from public.tree_assignments), 'زيتونة جدّي');
select t.ok('client names his tree', (select count(*) from public.tree_names) = 1);
select t.fails('insert into public.tree_names (profile_id, tree_no, name) values (auth.uid(), 402, ''موش متاعي'')', 'row-level security');
insert into public.news_reads (news_id, profile_id) values ('U-0001', auth.uid());
select t.ok('client marks a news read', (select count(*) from public.news_reads) = 1);
select t.ok('gc_me: a client, not staff', (public.gc_me() ->> 'admin')::boolean = false and public.gc_me() -> 'profile' ->> 'phone' = '23904561');
reset role; select set_config('request.jwt.claims', '', false);

-- another client cannot see Karim's thread
insert into auth.users (id, aud, role, phone, raw_app_meta_data, created_at)
values ('c0000000-0000-4000-8000-000029811046', 'authenticated', 'authenticated', '21629811046', '{"created_by":"client"}', now());
select t.ok('a phone not yet proven has no profile', not exists (select 1 from profiles where phone = '29811046'));
update auth.users set phone_confirmed_at = now() where id = 'c0000000-0000-4000-8000-000029811046';
select t.ok('once the SMS code proves it: a profile, with no name yet (they type it)', (select name from profiles where phone = '29811046') = '');
select t.ok('with the log line of a client signup', exists (select 1 from account_log where phone = '29811046' and text = 'حلّ حسابو، ورقمو تثبّت بـ SMS'));
update auth.users set phone_confirmed_at = now() where id = 'c0000000-0000-4000-8000-000029811046';
select t.ok('confirming again makes nothing twice', (select count(*) from account_log where phone = '29811046') = 1);
select t.ok('and his confirmed request is linked', (select account from requests where id = 'GC-01025'));
select t.ok('with an account line in the history', exists (select 1 from request_history where request_id = 'GC-01025' and kind = 'account' and text = 'الحريف حلّ حسابو'));
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"c0000000-0000-4000-8000-000029811046"}', false);
set role authenticated;
select t.ok('Nour sees only her request', (select array_agg(id) from public.requests) = array['GC-01025']);
select t.ok('gc_me hints the name on her request, to pre-fill the box', public.gc_me() ->> 'name_hint' = 'نور الهدى السعيدي');
select t.ok('the name is the one she types', (public.gc_set_my_name('نور السعيدي')).name = 'نور السعيدي');
select t.ok('named: no more hint', public.gc_me() -> 'name_hint' = 'null'::jsonb);
select t.ok('Nour sees none of Karim''s threads or messages', (select count(*) from public.threads) = 0 and (select count(*) from public.messages) = 0);
select t.fails('insert into public.messages (thread_id, text) values (''Q-0001'', ''hello'')', 'row-level security');
reset role; select set_config('request.jwt.claims', '', false);

-- a blocked client reads nothing
update public.profiles set blocked = true where phone = '23904561';
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000023904561"}', false);
set role authenticated;
select t.ok('blocked: no requests, news or threads', (select count(*) from public.requests) + (select count(*) from public.news) + (select count(*) from public.threads) = 0);
reset role; select set_config('request.jwt.claims', '', false);
update public.profiles set blocked = false where phone = '23904561';

-- ═════════ STAFF ═════════
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"b0000000-0000-4000-8000-0000000000ad"}', false);
set role authenticated;
select t.ok('staff is staff', private.is_admin());
select t.ok('staff reads every request', (select count(*) from public.requests) = 13);
select t.ok('staff reads the history', (select count(*) from public.request_history) > 20);
-- confirm the self-pick demo request: its 12 places are still free
select public.gc_set_status('GC-01030', 'confirmed');
select t.ok('GC-01030 confirmed with its 12 chosen places', (select count(*) from public.tree_assignments where request_id = 'GC-01030' and place <> '') = 12);
select t.ok('confirmed_at set', (select confirmed_at is not null from public.requests where id = 'GC-01030'));
-- GC-01033 chose its two places by hand: confirming gives it exactly those trees
select public.gc_set_status('GC-01033', 'confirmed');
select t.ok('a hand-picked request confirmed: its own two places', (select count(*) = 2 and bool_and(place <> '') from public.tree_assignments where request_id = 'GC-01033'));
select t.ok('confirmed once: locked for the client', (select first_confirmed_at is not null from public.requests where id = 'GC-01033'));
select public.gc_set_status('GC-01033', 'review');
select t.ok('back to review (no step marked) lets the trees go', (select count(*) from public.tree_assignments where request_id = 'GC-01033') = 0);
select t.ok('with a history line', (select text from public.request_history where request_id = 'GC-01033' order by id desc limit 1) = 'رجع للمراجعة');
reset role;   -- private.* is for the functions only: read it as the owner
select t.ok('back in review it stays locked for the client', (select first_confirmed_at is not null from public.requests where id = 'GC-01033')
  and not (select private.request_json(r) ->> 'editable' from public.requests r where id = 'GC-01033')::boolean);
select t.ok('and keeps its places held', (select count(*) from private.request_picks where request_id = 'GC-01033') = 2);
set role authenticated;
-- auto: after the plot when it is full
select public.gc_set_status('GC-01029', 'confirmed');
select t.ok('GC-01029 gets the next number: auto never takes a held place', (select count(*) = 1 and min(tree_no) > 460 from public.tree_assignments where request_id = 'GC-01029'));
select t.ok('no tree is held twice (primary key)', (select count(*) = count(distinct tree_no) from public.tree_assignments));
select t.fails('insert into public.tree_assignments (tree_no, request_id) values ((select min(tree_no) from public.tree_assignments), ''GC-01023'')', '23505');
-- grow and shrink a confirmed auto request: it keeps its lowest trees
select set_config('t.low', (select min(tree_no)::text from public.tree_assignments where request_id = 'GC-01025'), false);
select public.gc_edit_request('GC-01025', '{}', '{"qty":12}', 'الحريف طلب', '', '[{"k":"qty","from":"10 زيتونات","to":"12 زيتونة"}]');
select t.ok('qty 10 → 12: 12 trees', (select count(*) from public.tree_assignments where request_id = 'GC-01025') = 12);
select public.gc_edit_request('GC-01025', '{}', '{"qty":5}', 'الحريف طلب', '', '[]');
select t.ok('qty 12 → 5: keeps the 5 lowest', (select count(*) = 5 and min(tree_no)::text = current_setting('t.low') from public.tree_assignments where request_id = 'GC-01025'));
select public.gc_edit_request('GC-01025', '{}', '{"mode":"delegate"}', 'الحريف طلب', 'من فضاء الحريف', '[]');
select t.ok('a mode change keeps the trees', (select count(*) from public.tree_assignments where request_id = 'GC-01025') = 5);
-- the steps
select t.fails($$select public.gc_mark_step('GC-01026', 'paid', 'aaa', 'bbbbbb')$$, 'gc:step_order');
select t.fails($$select public.gc_mark_step('GC-01026', 'contract', 'aaa', 'bbbbbb')$$, 'gc:step_done');
select t.fails($$select public.gc_mark_step('GC-01031', 'contract', 'aaa', 'bbbbbb')$$, 'gc:not_confirmed');
select set_config('t.s1', public.gc_mark_step('GC-01026', 'signed', 'العقد تمضى. مبروك!', 'الخطوة الجاية: خلاص العام الأوّل.', 'شكرا')::text, false);
select t.ok('signed: news to Karim', (select to_phone = '23904561' and kind = 'step' and body like '%شكرا' from public.news where id = current_setting('t.s1')::jsonb ->> 'news_id'));
select t.ok('signed: his sign thread answered and closed', (select status = 'done' from public.threads where id = 'Q-0001')
  and (select end_status = 'done' and by_role = 'admin' from public.messages where thread_id = 'Q-0001' order by id desc limit 1));
reset role; select set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000023904561"}', false);
set role authenticated;
select t.ok('"I paid" once the next step is paid', (public.gc_open_thread('paid', 'خلّصت بالتحويل', 'GC-01026', '{"method":"bank"}')).kind = 'paid');
select t.fails($$select public.gc_open_thread('paid', 'مرة أخرى', 'GC-01026', '{"method":"bank"}')$$, 'gc:already_open');
select t.ok('a sign appointment once signed: refused, told the next step', t.err($$select public.gc_open_thread('sign', 'نمضي', 'GC-01026')$$) = 'gc:wrong_step|paid');
reset role; select set_config('request.jwt.claims', '{"role":"authenticated","sub":"b0000000-0000-4000-8000-0000000000ad"}', false);
set role authenticated;
select public.gc_mark_step('GC-01026', 'paid', 'خلاصك وصل. شكرًا!', 'زيتوناتك محجوزة، وتتغرس في موسم 2027.', '', null, 'bank', 4250);
select t.ok('paid: his "I paid" thread answered and closed', (select status = 'done' from public.threads where request_id = 'GC-01026' and kind = 'paid'));
select t.ok('paid: the payment in the history', (select reason from public.request_history where request_id = 'GC-01026' and step = 'paid') = 'تحويل بنكي · 4,250 د.ت');
select t.fails('select public.gc_set_status(''GC-01026'', ''review'')', 'gc:undo_steps_first');
select set_config('t.paidnews', (select news_id from public.request_steps where request_id = 'GC-01026' and step = 'paid'), false);
select t.ok('unstep undoes paid', public.gc_unstep('GC-01026') = 'paid');
select t.ok('and takes its news back', not exists (select 1 from public.news where id = current_setting('t.paidnews')));
select set_config('t.pq', (select id from public.threads where request_id = 'GC-01026' and kind = 'paid'), false);
select t.ok('and opens again the "I paid" message it had answered, without that answer', (select status = 'open' and closed_at is null
  from public.threads where id = current_setting('t.pq'))
  and not exists (select 1 from public.messages where thread_id = current_setting('t.pq') and end_status is not null));
select t.ok('steps now: contract, signed', (select array_agg(step order by at) from public.request_steps where request_id = 'GC-01026') = array['contract', 'signed']);
select t.fails('select public.gc_set_status(''GC-01026'', ''review'')', 'gc:undo_steps_first');
-- back to review only while no step is marked: GC-01023 with its contract, then without
select set_config('t.v23', (select version::text from public.requests where id = 'GC-01023'), false);
select t.ok('a step with an old version: refused (stale)', t.err(format($$select public.gc_mark_step('GC-01023', 'contract', 'عقدك حاضر', 'اختار المكتب والنهار باش تمضيه.',
  '', null, null, null, null, %s)$$, current_setting('t.v23')::integer - 1)) = 'gc:stale|' || current_setting('t.v23'));
select public.gc_mark_step('GC-01023', 'contract', 'عقدك حاضر', 'اختار المكتب والنهار باش تمضيه.', '', null, null, null, null, current_setting('t.v23')::integer);
select t.ok('a step marked moves the version', (select version from public.requests where id = 'GC-01023') = current_setting('t.v23')::integer + 1);
select t.fails($$select public.gc_mark_step('GC-01023', 'contract', 'عقدك حاضر', 'اختار المكتب والنهار باش تمضيه.')$$, 'gc:step_done');
insert into public.threads (phone, kind, request_id, data) values ('92017654', 'mode', 'GC-01023', '{"from":"receive","to":"delegate"}');
select set_config('t.mq2', (select id from public.threads where request_id = 'GC-01023' and kind = 'mode'), false);
select t.fails('select public.gc_set_status(''GC-01023'', ''review'')', 'gc:undo_steps_first');
select public.gc_unstep('GC-01023');
select public.gc_set_status('GC-01023', 'review');
select t.ok('a change of mode approved once the request left the confirmation: refused', t.err(format($$select public.gc_approve_mode('%s')$$,
  current_setting('t.mq2'))) = 'gc:not_confirmed|review');
select t.ok('no step left: back to review, still locked for the client', (select status = 'review' and first_confirmed_at is not null from public.requests where id = 'GC-01023'));
select public.gc_set_status('GC-01023', 'confirmed');
-- threads and accounts
select public.gc_reopen_thread('Q-0001');
select t.ok('staff reopens a thread', (select status from public.threads where id = 'Q-0001') = 'open');
select public.gc_close_thread('Q-0001', 'no', 'ما نجموش نهار الخميس');
select t.ok('staff closes it with a no', (select status from public.threads where id = 'Q-0001') = 'no');
select t.ok('a closed message takes no more words, staff''s neither', t.err($$insert into public.messages (thread_id, by_role, text) values ('Q-0001', 'admin', 'نهار الجمعة يناسبك؟')$$)
  = 'gc:thread_closed|');
select t.ok('and is not closed twice', t.err($$select public.gc_close_thread('Q-0001', 'done', 'تمّ')$$) = 'gc:thread_closed|no');
select t.ok('reopening an open message: refused, with its own id', t.err(format($$select public.gc_reopen_thread('%s')$$, current_setting('t.pq')))
  = 'gc:already_open|' || current_setting('t.pq'));
insert into public.threads (phone, kind, request_id) values ('23904561', 'sign', 'GC-01026');
select set_config('t.tw', (select id from public.threads where request_id = 'GC-01026' and kind = 'sign' and status = 'open'), false);
select t.ok('reopening while another of its kind is open on the request: refused, with that one''s id', t.err($$select public.gc_reopen_thread('Q-0001')$$)
  = 'gc:already_open|' || current_setting('t.tw'));
select public.gc_close_thread(current_setting('t.tw'), 'no', '');
update public.threads set admin_seen_at = null where id = current_setting('t.pq');
insert into public.messages (thread_id, by_role, text) values (current_setting('t.pq'), 'admin', 'وصلنا التحويل، نثبّتو ونرجعولك');
select t.ok('a staff reply marks the thread seen by staff', (select admin_seen_at is not null from public.threads where id = current_setting('t.pq')));
-- the client's change of mode, approved: only an open one, on a request still confirmed
select set_config('t.mq', (select id from public.threads where request_id = 'GC-01026' and kind = 'mode' and status = 'open'), false);
select t.ok('approving a change of mode: the request changes', (public.gc_approve_mode(current_setting('t.mq'), 'بدّلناها')).mode = 'receive');
select t.ok('with a history line, and the message closed', exists (select 1 from public.request_history where request_id = 'GC-01026' and kind = 'edit'
  and changes = '[{"k":"mode","from":"delegate","to":"receive"}]'::jsonb) and (select status from public.threads where id = current_setting('t.mq')) = 'done');
select t.ok('approving it twice: refused', t.err(format($$select public.gc_approve_mode('%s')$$, current_setting('t.mq'))) = 'gc:thread_closed|done');
-- the admin's moves, and no others
select t.ok('confirmed → rejected directly: refused (bad_move)', t.err($$select public.gc_set_status('GC-01025', 'rejected')$$) = 'gc:bad_move|confirmed');
select t.ok('rejected → confirmed directly: refused', t.err($$select public.gc_set_status('GC-01024', 'confirmed')$$) = 'gc:bad_move|rejected');
select t.ok('the same status again: refused', t.err($$select public.gc_set_status('GC-01027', 'review')$$) = 'gc:bad_move|review');
select t.ok('back to new: never', t.err($$select public.gc_set_status('GC-01027', 'new')$$) = 'gc:bad_status|');
-- an action lands on the request as the admin saw it (version)
select set_config('t.v', (select version::text from public.requests where id = 'GC-01027'), false);
select public.gc_mark_seen('GC-01027');
select t.ok('opening a request does not move its version', (select version::text from public.requests where id = 'GC-01027') = current_setting('t.v'));
select public.gc_edit_request('GC-01027', '{}', '{"qty":4}', 'الحريف طلب', '', '[]', current_setting('t.v')::integer);
select t.ok('an edit with the version seen: done, version + 1', (select qty = 4 and version = current_setting('t.v')::integer + 1 from public.requests where id = 'GC-01027'));
select t.ok('confirming with the old version: refused (stale), with the version now', t.err(format($$select public.gc_set_status('GC-01027', 'confirmed', '', '', null, %s)$$,
  current_setting('t.v'))) = 'gc:stale|' || (current_setting('t.v')::integer + 1));
select t.ok('and nothing changed', (select status from public.requests where id = 'GC-01027') = 'review');
select public.gc_block_account('23904561', true, 'طلب الحريف');
select t.ok('staff blocks an account, with a log line', (select blocked from public.profiles where phone = '23904561')
  and exists (select 1 from public.account_log where phone = '23904561' and text = 'سكّرنا الحساب: طلب الحريف'));
select public.gc_block_account('23904561', false);
insert into public.news (kind, to_phone, title, body) values ('news', '23904561', 'خبر ليك', 'خبر لكريم وحدو');
select t.ok('staff writes news (id from the counter)', (select id ~ '^U-[0-9]{4}$' from public.news where title = 'خبر ليك'));
select t.ok('gc_me: staff', (public.gc_me() ->> 'admin')::boolean);
reset role; select set_config('request.jwt.claims', '', false);

-- ═════════ SERVICE ROLE (the Edge Functions) ═════════
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
set role service_role;
select t.ok('service role counts as staff in the functions', private.is_admin());
select t.ok('auth state: Karim was opened by us and has no password (claim)',
  (select (s ->> 'confirmed')::boolean and not (s ->> 'password')::boolean and (s ->> 'profile')::boolean
     from public.gc_auth_state('23904561') s));
select t.ok('auth state says nothing else: no name, no request', (select array_agg(k order by k) from jsonb_object_keys(public.gc_auth_state('23904561')) k)
  = array['blocked', 'confirmed', 'password', 'profile', 'user_id']);
select t.ok('auth state: unknown phone', (select s ->> 'user_id' is null and not (s ->> 'profile')::boolean
     from public.gc_auth_state('20999999') s));
select t.ok('rate limit: 2 hits allowed', public.gc_rate_hit('k', 2, '1 hour') and public.gc_rate_hit('k', 2, '1 hour'));
select t.ok('rate limit: the 3rd is refused', not public.gc_rate_hit('k', 2, '1 hour'));
insert into public.sms_log (phone, kind, news_id, provider, status) values ('23904561', 'contract', 'U-0001', 'winsms', 'sent');
select t.fails('insert into public.sms_log (phone, kind, news_id, provider, status) values (''23904561'', ''contract'', ''U-0001'', ''winsms'', ''sent'')', '23505');
reset role; select set_config('request.jwt.claims', '', false);

-- ═════════ the API can never pass for direct SQL ═════════
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000023904561"}', false);
select t.ok('as postgres but with API claims: not staff', not private.is_admin());
select set_config('request.jwt.claims', '', false);
select t.ok('as postgres with no claims (migrations, seed): staff', private.is_admin());

-- ═════════ passwords and a signup with no request ═════════
update auth.users set encrypted_password = 'x' where id = 'a0000000-0000-4000-8000-000023904561';
select t.ok('first password: logged as chosen after an SMS code', exists (select 1 from account_log where phone = '23904561' and text = 'دخل أوّل مرّة بكود SMS، واختار كلمة السرّ'));
update auth.users set encrypted_password = 'y' where id = 'a0000000-0000-4000-8000-000023904561';
select t.ok('a new password: logged as changed', exists (select 1 from account_log where phone = '23904561' and text = 'بدّل كلمة السرّ بكود SMS'));
select t.ok('auth state: now login', (public.gc_auth_state('23904561') ->> 'password')::boolean);
-- Supabase Auth gives every user it creates a random password hash of its own: not a password the client chose
insert into auth.users (id, aud, role, phone, phone_confirmed_at, encrypted_password, raw_app_meta_data, created_at)
values ('c1000000-0000-4000-8000-000020333666', 'authenticated', 'authenticated', '21620333666', now(),
        '$2a$10$' || repeat('r', 53), '{}', now());
select t.ok('an account made with Auth''s own random hash: no password yet (claim; and none in the staff list)',
  (select (s ->> 'profile')::boolean and not (s ->> 'password')::boolean from public.gc_auth_state('20333666') s)
  and not (select has_password from public.gc_accounts('20333666')));
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"c1000000-0000-4000-8000-000020333666"}', false);
set role authenticated;
select t.fails($$update public.profiles set has_password = true where id = 'c1000000-0000-4000-8000-000020333666'$$, '42501');
reset role; select set_config('request.jwt.claims', '', false);
update auth.users set encrypted_password = '$2a$10$' || repeat('c', 53) where id = 'c1000000-0000-4000-8000-000020333666';
select t.ok('the password it then chose: logged as its first one, and now login (and in the staff list)',
  (select array_agg(text) from account_log where phone = '20333666' and text like '%كلمة السرّ%') = array['دخل أوّل مرّة بكود SMS، واختار كلمة السرّ']
  and (public.gc_auth_state('20333666') ->> 'password')::boolean
  and (select has_password from public.gc_accounts('20333666')));
delete from auth.users where id = 'c1000000-0000-4000-8000-000020333666';
insert into auth.users (id, aud, role, phone, phone_confirmed_at, raw_app_meta_data, created_at)
values ('d0000000-0000-4000-8000-000020555666', 'authenticated', 'authenticated', '21620555666', now(), '{}', now());
select t.ok('a signup with no request: profile with no name yet', (select name from profiles where phone = '20555666') = '');
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"d0000000-0000-4000-8000-000020555666"}', false);
set role authenticated;
select t.ok('the client gives their name once', (public.gc_set_my_name('  Leila   Ben Salah ')).name = 'Leila Ben Salah');
select t.fails($$select public.gc_set_my_name('Someone Else')$$, 'gc:name_set');
select t.fails('update public.profiles set name = ''X'' where id = auth.uid()', '42501');
reset role; select set_config('request.jwt.claims', '', false);
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select set_config('t.r3', (public.gc_send_request('{"name":"Leila Ben Salah","phone":"20555666"}', '{"qty":1,"type":"int","term":10,"mode":"receive"}'))::text, false);
reset role; select set_config('request.jwt.claims', '', false);
select t.ok('a request from a phone with an account is linked at once', (select account from public.requests where id = current_setting('t.r3')::jsonb ->> 'id'));

-- ═════════ an account before any request (sign up first, order later) ═════════
-- Mona signs up with no request: she reads her own (empty) space, her profile and the news to everyone
insert into auth.users (id, aud, role, phone, phone_confirmed_at, raw_app_meta_data, created_at)
values ('e0000000-0000-4000-8000-000020777888', 'authenticated', 'authenticated', '21620777888', now(), '{}', now());
select set_config('t.allnews', (select count(*) from public.news where to_phone is null)::text, false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"e0000000-0000-4000-8000-000020777888"}', false);
set role authenticated;
select t.ok('no request yet: reads her own profile', (select count(*) from public.profiles) = 1 and (public.gc_me() -> 'profile' ->> 'phone') = '20777888');
select t.ok('no request yet: no requests, steps or trees', (select count(*) from public.requests) = 0
  and (select count(*) from public.request_steps) = 0 and (select count(*) from public.tree_assignments) = 0);
select t.ok('no request yet: reads the news to everyone', (select count(*) from public.news) = current_setting('t.allnews')::integer);
select t.ok('no request yet: no threads', (select count(*) from public.threads) = 0);
-- signed in, she orders for her father on his phone: the request is hers (her account), whatever the phone
select set_config('t.r4', (public.gc_send_request('{"name":"Mona Trabelsi","phone":"20777000"}', '{"qty":4,"type":"int","term":20,"mode":"delegate"}'))::text, false);
select t.ok('a request sent signed in: she reads it at once', (select array_agg(id) from public.requests) = array[current_setting('t.r4')::jsonb ->> 'id']);
update public.requests set qty = 9;
select t.ok('she cannot change it (no update rule: nothing changes)', (select qty from public.requests where id = current_setting('t.r4')::jsonb ->> 'id') = 4);
reset role; select set_config('request.jwt.claims', '', false);
select t.ok('a request sent signed in: she owns it (its phone has no account)', (select profile_id = 'e0000000-0000-4000-8000-000020777888' and not account
  from public.requests where id = current_setting('t.r4')::jsonb ->> 'id'));
select t.ok('its history says it came from her account', exists (select 1 from public.request_history
  where request_id = current_setting('t.r4')::jsonb ->> 'id' and kind = 'created' and text = 'بعث الطلب من الموقع، من حسابو'));
-- Karim does not see it
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000023904561"}', false);
set role authenticated;
select t.ok('another client does not read her request', not exists (select 1 from public.requests where id = current_setting('t.r4')::jsonb ->> 'id'));
reset role; select set_config('request.jwt.claims', '', false);
-- she changes it while signed in (her account sent it, on another phone): no token needed
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"e0000000-0000-4000-8000-000020777888"}', false);
set role authenticated;
select t.ok('changed by its owner (same account, other phone, no token)', (public.gc_send_request('{"name":"Mona Trabelsi","phone":"20777000"}',
  '{"qty":6,"type":"int","term":20,"mode":"delegate"}', '{}', current_setting('t.r4')::jsonb ->> 'id') -> 'changes') = '[{"k":"qty","from":4,"to":6}]'::jsonb);
select public.gc_send_request('{"name":"Mona Trabelsi","phone":"20777001"}', '{"qty":1,"type":"int","term":10,"mode":"receive"}');
select public.gc_send_request('{"name":"Mona Trabelsi","phone":"20777002"}', '{"qty":1,"type":"int","term":10,"mode":"receive"}');
select t.ok('a 4th waiting request from her account, on yet another phone: refused (full)', t.err($$select public.gc_send_request('{"name":"Mona Trabelsi","phone":"20777003"}',
  '{"qty":1,"type":"int","term":10,"mode":"receive"}')$$) = 'gc:too_many_open|');
select t.fails('select * from public.gc_accounts()', 'gc:staff_only');
reset role; select set_config('request.jwt.claims', '', false);

-- a request sent signed out from a phone with no account waits, and joins the account when that phone signs up
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select set_config('t.r5', (public.gc_send_request('{"name":"Hedi Ayari","phone":"20888999"}', '{"qty":2,"type":"super","term":10,"mode":"receive"}'))::text, false);
select t.ok('signed out, for a phone whose account has 3 waiting: full', t.err($$select public.gc_send_request('{"name":"Mona Trabelsi","phone":"20777888"}',
  '{"qty":1,"type":"int","term":10,"mode":"receive"}')$$) = 'gc:too_many_open|');
select t.fails('select * from public.gc_accounts()', '42501');
reset role; select set_config('request.jwt.claims', '', false);
select t.ok('sent signed out, no account yet: belongs to nobody', (select profile_id is null and not account
  from public.requests where id = current_setting('t.r5')::jsonb ->> 'id'));
insert into auth.users (id, aud, role, phone, phone_confirmed_at, raw_app_meta_data, created_at)
values ('f0000000-0000-4000-8000-000020888999', 'authenticated', 'authenticated', '21620888999', now(), '{}', now());
select t.ok('the phone signs up: the request is the account''s by its phone (no owner)', (select profile_id is null and account
  from public.requests where id = current_setting('t.r5')::jsonb ->> 'id'));
select t.ok('with a line in its history', exists (select 1 from public.request_history
  where request_id = current_setting('t.r5')::jsonb ->> 'id' and kind = 'account' and text = 'الحريف حلّ حسابو'));
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"f0000000-0000-4000-8000-000020888999"}', false);
set role authenticated;
select t.ok('and he reads it', (select array_agg(id) from public.requests) = array[current_setting('t.r5')::jsonb ->> 'id']);
reset role; select set_config('request.jwt.claims', '', false);

-- an unconfirmed phone (auth-start made the user, the SMS code never came back) is not an account
insert into auth.users (id, aud, role, phone, raw_app_meta_data, created_at)
values ('c0000000-0000-4000-8000-000020999000', 'authenticated', 'authenticated', '21620999000', '{}', now());
select t.ok('an unproven phone gets no profile', not exists (select 1 from public.profiles where phone = '20999000'));

-- staff: every account, the ones with no request too (Sonia signed up and has not ordered)
insert into auth.users (id, aud, role, phone, phone_confirmed_at, raw_app_meta_data, created_at)
values ('a1000000-0000-4000-8000-000020444555', 'authenticated', 'authenticated', '21620444555', now(), '{}', now());
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"b0000000-0000-4000-8000-0000000000ad"}', false);
set role authenticated;
select t.ok('staff lists every account (staff themselves are not one)', (select count(*) from public.gc_accounts()) = (select count(*) from public.profiles));
select t.ok('an account with no request shows 0', (select requests = 0 and open_requests = 0 and last_request_at is null
  from public.gc_accounts('20444555')));
select t.ok('filter: accounts with no request', (select array_agg(phone) from public.gc_accounts() where requests = 0) = array['20444555']);
select t.ok('Karim: 1 request, confirmed, a password', (select requests = 1 and confirmed_requests = 1 and has_password
  from public.gc_accounts('23904561')));
select t.ok('Mona: 3 waiting, one per phone, sent from her account', (select requests = 3 and open_requests = 3 and not has_password
  from public.gc_accounts('20777888')));
-- staff corrects the phone of Mona's first request to her own: it stays hers; to an unknown phone: it belongs to nobody
select public.gc_edit_request(current_setting('t.r4')::jsonb ->> 'id', '{"phone":"20777888"}');
select t.ok('a phone corrected to an account''s phone: that account', (select profile_id = 'e0000000-0000-4000-8000-000020777888' and account
  from public.requests where id = current_setting('t.r4')::jsonb ->> 'id'));
select public.gc_edit_request(current_setting('t.r4')::jsonb ->> 'id', '{"phone":"20111999"}');
select t.ok('a phone corrected to a phone with no account: still its owner''s', (select profile_id = 'e0000000-0000-4000-8000-000020777888' and not account
  from public.requests where id = current_setting('t.r4')::jsonb ->> 'id'));
reset role; select set_config('request.jwt.claims', '', false);

-- ═════════ the SMS balance (sms-balance): service role only, one WinSMS check per 30 s ═════════
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"b0000000-0000-4000-8000-0000000000ad"}', false);
set role authenticated;
select t.fails($$select public.gc_sms_balance_claim()$$, '42501');
select t.fails($$select public.gc_sms_balance_save(10)$$, '42501');
select t.fails('select * from private.sms_balance', '42501');
reset role; select set_config('request.jwt.claims', '', false);
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select t.fails($$select public.gc_sms_balance_claim()$$, '42501');
reset role; select set_config('request.jwt.claims', '', false);
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
set role service_role;
select t.ok('balance: the first claim may check WinSMS', (public.gc_sms_balance_claim() ->> 'due')::boolean);
select t.ok('balance: a second claim within 30 s may not', not (public.gc_sms_balance_claim() ->> 'due')::boolean);
select public.gc_sms_balance_save(null, '', '102: Authentication failed');
select t.ok('balance: a failed check keeps its error, no balance yet', (select b ->> 'balance' is null and b ->> 'error' = '102: Authentication failed'
  from public.gc_sms_balance_claim() b));
select public.gc_sms_balance_save(1234, '2027-12-31', '');
select t.ok('balance: a read clears the error and stamps the time', (select (b ->> 'balance')::numeric = 1234 and b ->> 'error' = ''
  and b ->> 'licence' = '2027-12-31' and b ->> 'checked_at' is not null from public.gc_sms_balance_claim() b));
select public.gc_sms_balance_save(null, '', '429: rate limit');
select t.ok('balance: a later failure keeps the last known balance', (select (b ->> 'balance')::numeric = 1234 and b ->> 'error' = '429: rate limit'
  from public.gc_sms_balance_claim() b));
reset role; select set_config('request.jwt.claims', '', false);

-- ═════════ owners and strangers (p_id), staff ═════════
-- a signed-in stranger naming Ali's request: denied; Ali's is untouched and no request is filed
select set_config('t.n', (select count(*) from public.requests)::text, false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000023904561"}', false);
set role authenticated;
select t.ok('signed-in stranger naming a request: denied', t.err($$select public.gc_send_request('{"name":"Karim","phone":"23904561"}',
  '{"qty":1,"type":"int","term":10,"mode":"receive"}', '{}', 'GC-01032')$$) = 'gc:denied|');
reset role; select set_config('request.jwt.claims', '', false);
select t.ok('the named request is untouched, nothing filed', (select qty = 5 and phone = '20111222' from public.requests where id = 'GC-01032')
  and (select count(*) from public.requests) = current_setting('t.n')::integer);
-- the owner of the phone: Hedi, signed in, changes his request by its id, no token
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"f0000000-0000-4000-8000-000020888999"}', false);
set role authenticated;
select t.ok('changed by the signed-in owner of its phone', (public.gc_send_request('{"name":"Hedi Ayari","phone":"20888999","gov":"سوسة"}',
  '{"qty":2,"type":"super","term":20,"mode":"receive"}', '{}', current_setting('t.r5')::jsonb ->> 'id') -> 'changes')
  = '[{"k":"term","from":10,"to":20},{"k":"gov","from":"","to":"سوسة"}]'::jsonb);
select t.ok('signed in and changing a request with no owner: it becomes his', (select profile_id = 'f0000000-0000-4000-8000-000020888999'
  from public.requests where id = current_setting('t.r5')::jsonb ->> 'id'));
select t.ok('a change of mode before the confirmation: refused', t.err(format($$select public.gc_open_thread('mode', 'نبدّل', '%s')$$,
  current_setting('t.r5')::jsonb ->> 'id')) = 'gc:not_confirmed|');
reset role; select set_config('request.jwt.claims', '', false);
-- the owner by phone: Mona sent 20777001's request from her account; once that phone signs up, it may change it too
insert into auth.users (id, aud, role, phone, phone_confirmed_at, raw_app_meta_data, created_at)
values ('e1000000-0000-4000-8000-000020777001', 'authenticated', 'authenticated', '21620777001', now(), '{}', now());
select set_config('t.o1', (select id from public.requests where phone = '20777001'), false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"e1000000-0000-4000-8000-000020777001"}', false);
set role authenticated;
select t.ok('changed by the account of its phone (another account owns it)', (public.gc_send_request('{"name":"Mona Trabelsi","phone":"20777001"}',
  '{"qty":2,"type":"int","term":10,"mode":"receive"}', '{}', current_setting('t.o1')) ->> 'edited')::boolean);
reset role; select set_config('request.jwt.claims', '', false);
select t.ok('its owner stays Mona', (select profile_id = 'e0000000-0000-4000-8000-000020777888' from public.requests where id = current_setting('t.o1')));

-- a request that belongs to an account under another phone: its news and its messages reach that account too
select public.gc_set_status(current_setting('t.o1'), 'confirmed');
select public.gc_mark_step(current_setting('t.o1'), 'contract', 'عقدك حاضر', 'اختار المكتب والنهار باش تمضيه.');
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"e1000000-0000-4000-8000-000020777001"}', false);
set role authenticated;
select t.ok('the account of its phone reads the step''s news', exists (select 1 from public.news where request_id = current_setting('t.o1')));
select set_config('t.sq', (public.gc_open_thread('sign', 'نمضي نهار الاثنين', current_setting('t.o1'), '{"day":"2026-12-14","place":"tn"}')).id, false);
reset role; select set_config('request.jwt.claims', '', false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"e0000000-0000-4000-8000-000020777888"}', false);
set role authenticated;
select t.ok('its owner, under another phone, reads the news', exists (select 1 from public.news where request_id = current_setting('t.o1')));
select t.ok('and the message the other phone opened about it, with its words', exists (select 1 from public.threads where id = current_setting('t.sq'))
  and (select count(*) from public.messages where thread_id = current_setting('t.sq')) = 1);
select t.ok('one open appointment per request, whoever opens it: refused', t.err(format($$select public.gc_open_thread('sign', 'أنا زادة', '%s')$$,
  current_setting('t.o1'))) = 'gc:already_open|');
insert into public.messages (thread_id, text) values (current_setting('t.sq'), 'نجي معاه');
select t.ok('and may write in it', (select count(*) from public.messages where thread_id = current_setting('t.sq')) = 2);
reset role; select set_config('request.jwt.claims', '', false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000023904561"}', false);
set role authenticated;
select t.ok('another account reads none of it', not exists (select 1 from public.news where request_id = current_setting('t.o1'))
  and not exists (select 1 from public.threads where id = current_setting('t.sq')));
reset role; select set_config('request.jwt.claims', '', false);

-- a confirmed request is never touched: a send from its phone with no id is a new request
select set_config('t.c0', (select to_jsonb(r)::text from public.requests r where id = 'GC-01025'), false);
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select set_config('t.c1', (public.gc_send_request('{"name":"نور الهدى السعيدي","phone":"29811046"}', '{"qty":4,"type":"int","term":10,"mode":"season"}'))::text, false);
reset role; select set_config('request.jwt.claims', '', false);
select t.ok('after a confirmed request: a new one', current_setting('t.c1')::jsonb ->> 'id' <> 'GC-01025' and not (current_setting('t.c1')::jsonb ->> 'edited')::boolean);
select t.ok('the confirmed request is untouched', (select to_jsonb(r)::text = current_setting('t.c0') and r.status = 'confirmed' from public.requests r where id = 'GC-01025')
  and not exists (select 1 from public.request_history where request_id = 'GC-01025' and by_role = 'client' and kind = 'edit'));
-- that phone has an account: the guest who sent it cannot open or change it; the account can
select t.ok('the guest''s key now says: sign in', public.gc_request_view(current_setting('t.c1')::jsonb ->> 'id', (current_setting('t.c1')::jsonb ->> 'token')::uuid)
  = jsonb_build_object('id', current_setting('t.c1')::jsonb ->> 'id', 'sign_in', true));
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select t.ok('a guest change once an account stands behind its phone: denied', t.err(format($$select public.gc_send_request('{"name":"نور الهدى السعيدي","phone":"29811046"}',
  '{"qty":5,"type":"int","term":10,"mode":"season"}', array['%s'::uuid], '%s')$$, current_setting('t.c1')::jsonb ->> 'token', current_setting('t.c1')::jsonb ->> 'id'))
  = 'gc:denied|');
reset role; select set_config('request.jwt.claims', '', false);

-- staff: opening a changed request clears its mark
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"b0000000-0000-4000-8000-0000000000ad"}', false);
set role authenticated;
select t.ok('several waiting requests on one phone are fine', (select count(*) from public.requests where phone = '20111222' and status in ('new', 'review')) = 3);
select t.ok('the admin list sees the client''s change', (select client_edit is not null from public.requests where id = 'GC-01032'));
select public.gc_mark_seen('GC-01032');
select t.ok('opening it (gc_mark_seen) clears the mark, keeps the history', (select client_edit is null and seen from public.requests where id = 'GC-01032')
  and exists (select 1 from public.request_history where request_id = 'GC-01032' and by_role = 'client' and kind = 'edit'));
select public.gc_set_status(current_setting('t.r5')::jsonb ->> 'id', 'review');
select t.ok('a status change clears it too', (select client_edit is null from public.requests where id = current_setting('t.r5')::jsonb ->> 'id'));
select t.fails($$select public.gc_mark_seen('GC-09999')$$, 'gc:no_request');
reset role; select set_config('request.jwt.claims', '', false);
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select t.fails($$select public.gc_mark_seen('GC-01032')$$, '42501');
reset role; select set_config('request.jwt.claims', '', false);
-- the held places are the database's own rule: even direct SQL cannot give one place to two live requests
select t.ok('direct SQL, a place another live request holds: refused', t.err(format($$insert into public.requests (name, phone, qty, type, term, mode, pick, picked)
  values ('Twice', '20111999', 1, 'int', 10, 'receive', 'self', '{%s}')$$, current_setting('t.fa'))) = 'gc:tree_taken|' || current_setting('t.fa'));

-- ═════════ change mode: the request the popup was opened on (p_id) ═════════
-- the caller's request changes whatever phone is typed: a mistyped phone is corrected
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select set_config('t.p1', (public.gc_send_request('{"name":"علي التونسي","phone":"20111223","gov":"نابل"}',
  '{"qty":5,"type":"int","term":20,"mode":"receive"}', array[(current_setting('t.r1')::jsonb ->> 'token')::uuid], 'GC-01032'))::text, false);
select t.ok('id + token: that request, its phone corrected', current_setting('t.p1')::jsonb ->> 'id' = 'GC-01032'
  and current_setting('t.p1')::jsonb -> 'changes' = '[{"k":"phone","from":"20111222","to":"20111223"}]'::jsonb);
select set_config('t.p2', (public.gc_send_request('{"name":"Sonia","phone":"20333444"}', '{"qty":1,"type":"int","term":10,"mode":"receive"}'))::text, false);
-- confirmed once, locked for good: back in review it is closed to the client
select t.ok('confirmed once, back in review: closed, with its status', t.err(format($$select public.gc_send_request('{"name":"Sami","phone":"50111222"}',
  '{"qty":3,"type":"super","term":10,"mode":"season"}', array['%s'::uuid], 'GC-01033')$$, current_setting('t.r2')::jsonb ->> 'token')) = 'gc:closed|review');
reset role; select set_config('request.jwt.claims', '', false);
select t.ok('closed: nothing written, no new request for that phone', (select count(*) from public.requests where phone = '50111222') = 1
  and (select qty = 2 from public.requests where id = 'GC-01033'));

-- settled while the popup was open: gc:closed with its status, nothing written, no new request
select public.gc_set_status(current_setting('t.c1')::jsonb ->> 'id', 'confirmed');
select set_config('t.n0', (select count(*) from public.requests where phone = '29811046')::text, false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"c0000000-0000-4000-8000-000029811046"}', false);
set role authenticated;
select t.ok('signed in, by id, confirmed meanwhile: closed, with its status', t.err(format($$select public.gc_send_request('{"name":"نور الهدى السعيدي","phone":"29811046"}',
  '{"qty":6,"type":"int","term":10,"mode":"season"}', '{}', '%s')$$, current_setting('t.c1')::jsonb ->> 'id')) = 'gc:closed|confirmed');
reset role; select set_config('request.jwt.claims', '', false);
select t.ok('closed: no new request, the settled one unchanged', (select count(*) from public.requests where phone = '29811046') = current_setting('t.n0')::integer
  and (select qty = 4 from public.requests where id = current_setting('t.c1')::jsonb ->> 'id'));

-- rejected: closed to the client, and its places let go; coming back, the ones taken meanwhile are replaced
select public.gc_set_status('GC-01034', 'rejected');
select t.ok('rejected: its places are no longer held', not exists (select 1 from private.request_picks where request_id = 'GC-01034'));
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select t.ok('id + token, rejected: closed', t.err(format($$select public.gc_send_request('{"name":"علي التونسي","phone":"20111222"}',
  '{"qty":2,"type":"int","term":20,"mode":"receive"}', array['%s'::uuid], 'GC-01034')$$, current_setting('t.r6')::jsonb ->> 'token')) = 'gc:closed|rejected');
select public.gc_send_request('{"name":"Sonia","phone":"20333444"}', format('{"qty":1,"type":"int","term":10,"mode":"receive","pick":"self","picked":[%s]}', current_setting('t.fc'))::jsonb,
  array[(current_setting('t.p2')::jsonb ->> 'token')::uuid], current_setting('t.p2')::jsonb ->> 'id');
reset role; select set_config('request.jwt.claims', '', false);
select t.ok('someone else takes a place it let go', exists (select 1 from private.request_picks where place = current_setting('t.fc')::integer
  and request_id = current_setting('t.p2')::jsonb ->> 'id'));
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"b0000000-0000-4000-8000-0000000000ad"}', false);
set role authenticated;
select public.gc_set_status('GC-01034', 'review');
select t.ok('back to review: the taken place replaced by the nearest free one', (select status = 'review' and pick = 'self' and cardinality(picked) = 2
  and current_setting('t.fd')::integer = any (picked) and not (current_setting('t.fc')::integer = any (picked)) from public.requests where id = 'GC-01034'));
select t.ok('with a history line «توفّر الشجر»', (select reason = 'توفّر الشجر' and changes -> 0 ->> 'k' = 'picked'
  from public.request_history where request_id = 'GC-01034' and kind = 'edit' order by id desc limit 1));
select public.gc_set_status('GC-01034', 'rejected');
reset role; select set_config('request.jwt.claims', '', false);
-- with no free place left, the choice goes back to us
select set_config('t.freeall', (select string_agg(idx::text, ',') from public.plot_trees p where not p.reserved
  and not exists (select 1 from private.request_picks k where k.place = p.idx)), false);
update public.plot_trees set reserved = true where idx = any (string_to_array(current_setting('t.freeall'), ',')::integer[]);
select public.gc_set_status('GC-01034', 'review');
select t.ok('no free place left: back as «we choose»', (select pick = 'auto' and picked = '{}' and status = 'review' from public.requests where id = 'GC-01034'));
update public.plot_trees set reserved = false where idx = any (string_to_array(current_setting('t.freeall'), ',')::integer[]);

-- whose it is: sent by a guest to a phone that is Karim's account, it is Karim's (by its phone), not the guest's
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select set_config('t.s1', (public.gc_send_request('{"name":"Sara","phone":"23904561"}', '{"qty":1,"type":"int","term":10,"mode":"receive"}'))::text, false);
select t.ok('the guest may not change it: denied', t.err(format($$select public.gc_send_request('{"name":"Sara","phone":"20666777"}',
  '{"qty":1,"type":"int","term":10,"mode":"receive"}', array['%s'::uuid], '%s')$$, current_setting('t.s1')::jsonb ->> 'token', current_setting('t.s1')::jsonb ->> 'id')) = 'gc:denied|');
select set_config('t.s2', (public.gc_send_request('{"name":"Sara","phone":"23904561"}', '{"qty":2,"type":"int","term":10,"mode":"receive"}'))::text, false);
select set_config('t.s3', (public.gc_send_request('{"name":"Sara","phone":"23904561"}', '{"qty":3,"type":"int","term":10,"mode":"receive"}'))::text, false);
select t.ok('a guest, 3 waiting under that phone: full', t.err($$select public.gc_send_request('{"name":"Sara","phone":"23904561"}',
  '{"qty":4,"type":"int","term":10,"mode":"receive"}')$$) = 'gc:too_many_open|');
reset role; select set_config('request.jwt.claims', '', false);
select t.ok('it has no owner, and Karim''s account stands behind it', (select profile_id is null and account from public.requests where id = current_setting('t.s1')::jsonb ->> 'id'));
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000023904561"}', false);
set role authenticated;
select t.ok('Karim reads it', exists (select 1 from public.requests where id = current_setting('t.s1')::jsonb ->> 'id'));
-- what strangers type under his number never counts against him: signed in, he may still send
select set_config('t.k2', (public.gc_send_request('{"name":"كريم الجلاصي","phone":"23904561"}', '{"qty":1,"type":"int","term":10,"mode":"receive"}'))::text, false);
select t.ok('signed in, strangers'' requests under his phone do not fill his 3', not (current_setting('t.k2')::jsonb ->> 'edited')::boolean
  and (select profile_id = 'a0000000-0000-4000-8000-000023904561' from public.requests where id = current_setting('t.k2')::jsonb ->> 'id'));
select t.ok('the ones under his phone sent from this browser do count', t.err(format($$select public.gc_send_request('{"name":"كريم الجلاصي","phone":"23904561"}',
  '{"qty":1,"type":"int","term":10,"mode":"receive"}', array['%s'::uuid, '%s'::uuid])$$, current_setting('t.s1')::jsonb ->> 'token', current_setting('t.s2')::jsonb ->> 'token'))
  = 'gc:too_many_open|');
-- he corrects its phone: it leaves his phone, and he becomes its owner (signed in, it had none), so he keeps it
select public.gc_send_request('{"name":"Sara","phone":"20666777"}', '{"qty":1,"type":"int","term":10,"mode":"receive"}', '{}', current_setting('t.s1')::jsonb ->> 'id');
select t.ok('corrected by the account: its owner now, still reads it', (select phone = '20666777' and profile_id = 'a0000000-0000-4000-8000-000023904561' and not account
  from public.requests where id = current_setting('t.s1')::jsonb ->> 'id'));
reset role; select set_config('request.jwt.claims', '', false);
-- an account that sent for someone else's phone keeps it when it corrects that phone
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"e0000000-0000-4000-8000-000020777888"}', false);
set role authenticated;
select set_config('t.o2', (select id from public.requests where phone = '20777002'), false);
select t.ok('signed in, by id, phone corrected', (public.gc_send_request('{"name":"Mona Trabelsi","phone":"20777005"}',
  '{"qty":1,"type":"int","term":10,"mode":"receive"}', '{}', current_setting('t.o2')) -> 'changes') = '[{"k":"phone","from":"20777002","to":"20777005"}]'::jsonb);
select t.ok('still hers, and she still reads it', (select profile_id = 'e0000000-0000-4000-8000-000020777888' and phone = '20777005'
  from public.requests where id = current_setting('t.o2')));
reset role; select set_config('request.jwt.claims', '', false);

-- ═════════ a stopped account sends nothing ═════════
select public.gc_block_account('20555666', true, 'تجربة');
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select t.ok('a guest typing the phone of a stopped account: blocked', t.err($$select public.gc_send_request('{"name":"Leila Ben Salah","phone":"20555666"}',
  '{"qty":1,"type":"int","term":10,"mode":"receive"}')$$) = 'gc:blocked|');
reset role; select set_config('request.jwt.claims', '', false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"d0000000-0000-4000-8000-000020555666"}', false);
set role authenticated;
select t.ok('the stopped account itself, whatever phone it types: blocked', t.err($$select public.gc_send_request('{"name":"Leila Ben Salah","phone":"20555777"}',
  '{"qty":1,"type":"int","term":10,"mode":"receive"}')$$) = 'gc:blocked|');
reset role; select set_config('request.jwt.claims', '', false);
select public.gc_block_account('20555666', false);

-- ═════════ a guest's IP: 10 new requests an hour ═════════
select set_config('request.headers', '{"x-forwarded-for":"203.0.113.7, 10.0.0.1"}', false);
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select count(public.gc_send_request(format('{"name":"Guest %s","phone":"2101000%s"}', g, g)::jsonb, '{"qty":1,"type":"int","term":10,"mode":"receive"}'))
  from generate_series(0, 9) as g;
select t.ok('the 11th from one IP in an hour: busy (ip)', t.err($$select public.gc_send_request('{"name":"Guest","phone":"21010010"}',
  '{"qty":1,"type":"int","term":10,"mode":"receive"}')$$) = 'gc:busy|ip');
select set_config('request.headers', '{"x-forwarded-for":"198.51.100.4"}', false);
select t.ok('another IP still may', (public.gc_send_request('{"name":"Guest","phone":"21010010"}', '{"qty":1,"type":"int","term":10,"mode":"receive"}') ->> 'id') is not null);
reset role; select set_config('request.jwt.claims', '', false);
select set_config('request.headers', '', false);
select t.ok('the IP is kept as a hash only', not exists (select 1 from private.rate_hits where key like '%203.0.113.7%')
  and exists (select 1 from private.rate_hits where key = 'send-ip:' || md5('203.0.113.7')));

-- ═════════ the story of a request in the client's space (gc_request_story) ═════════
update public.profiles set blocked = false where phone = '23904561';
insert into public.request_history (request_id, at, by_role, kind, text, note) values
  ('GC-01026', now() + interval '1 hour', 'admin', 'note', 'سرّ بيناتنا', 'داخلي');
insert into public.request_history (request_id, at, by_role, kind, to_status, text, reason, note) values
  ('GC-01026', now() + interval '2 hours', 'admin', 'status', 'review', 'رجع للمراجعة', 'سبب آخر', 'داخلي');
insert into public.request_history (request_id, at, by_role, kind, reason, note, changes) values
  ('GC-01026', now() + interval '3 hours', 'admin', 'edit', 'تصحيح منّا', 'داخلي', '[{"k":"qty","from":1,"to":2}]');
insert into public.request_history (request_id, at, by_role, kind, step, text, reason, note) values
  ('GC-01026', now() + interval '4 hours', 'admin', 'step', 'planted', 'تغرسو', 'بالتحويل', 'كلمة للحريف');
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000023904561"}', false);
set role authenticated;
select t.ok('story: a client reads the history table as empty, not an error (an embedded request_history comes back [])',
  (select count(*) from public.request_history) = 0);
select t.ok('story: the lines of his requests, and only his', (select count(*) from public.gc_request_story()) > 0
  and not exists (select 1 from public.gc_request_story() s where s.request_id not in (select id from public.requests)));
select t.ok('story: never a staff note', not exists (select 1 from public.gc_request_story(array['GC-01026']) where kind = 'note'));
select t.ok('story: a status line keeps no note, nor a reason that is not one said to the client', exists (select 1
  from public.gc_request_story(array['GC-01026']) where kind = 'status' and to_status = 'review' and reason = '' and note = ''
   and at > now() + interval '90 minutes'));
select t.ok('story: an edit line keeps its fixed reason and its changes, not its note', exists (select 1
  from public.gc_request_story(array['GC-01026']) where kind = 'edit' and reason = 'تصحيح منّا' and note = ''
   and changes = '[{"k":"qty","from":1,"to":2}]'::jsonb));
select t.ok('story: a step keeps the word for the client and the payment words', exists (select 1
  from public.gc_request_story(array['GC-01026']) where kind = 'step' and step = 'planted' and reason = 'بالتحويل' and note = 'كلمة للحريف'));
select t.ok('story: ordered by request, then time', (select bool_and(ok) from (
  select coalesce(request_id > lag(request_id) over w or (request_id = lag(request_id) over w and at >= lag(at) over w), true) as ok
    from public.gc_request_story() with ordinality as s(request_id, at, by_role, kind, to_status, reason, note, changes, step, undo, n)
  window w as (order by n)) x));
select t.ok('story: another client''s request gives nothing', not exists (select 1 from public.gc_request_story(array['GC-01023'])));
reset role; select set_config('request.jwt.claims', '', false);
update public.profiles set blocked = true where phone = '23904561';
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"a0000000-0000-4000-8000-000023904561"}', false);
set role authenticated;
select t.ok('story: a stopped account reads none', not exists (select 1 from public.gc_request_story()));
reset role; select set_config('request.jwt.claims', '', false);
update public.profiles set blocked = false where phone = '23904561';
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"b0000000-0000-4000-8000-0000000000ad"}', false);
set role authenticated;
select t.ok('story: staff get nothing more here (they read the table)', not exists (select 1 from public.gc_request_story()));
reset role; select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select t.fails($$select * from public.gc_request_story()$$, '42501');
reset role; select set_config('request.jwt.claims', '', false);

-- ═════════ staff who sign in by phone (so they have a profile) ═════════
insert into auth.users (instance_id, id, aud, role, phone, phone_confirmed_at, encrypted_password, raw_app_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', 'e1000000-0000-4000-8000-000025123123', 'authenticated', 'authenticated',
        '21625123123', now(), 'x', '{}', now(), now());
insert into public.admins (user_id, role, name) values ('e1000000-0000-4000-8000-000025123123', 'staff', 'Salma');
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"b0000000-0000-4000-8000-0000000000ad"}', false);
set role authenticated;
select t.ok('a staff member signing in by phone has a profile, marked staff in gc_accounts (the clients list leaves it out)',
  (select staff from public.gc_accounts('25123123')) and not (select staff from public.gc_accounts('23904561')));
select t.ok('stopping a staff account: refused', t.err($$select public.gc_block_account('25123123', true, '')$$) = 'gc:staff_account|25123123');
select t.ok('and it stays open', not (select blocked from public.profiles where phone = '25123123'));
reset role; select set_config('request.jwt.claims', '', false);
select set_config('t.nreq', (select count(*)::text from public.requests), false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"e1000000-0000-4000-8000-000025123123"}', false);
set role authenticated;
select t.ok('signed in by phone, staff are staff (gc_me says so, and they read every request)', (public.gc_me() ->> 'admin')::boolean
  and (select count(*) from public.requests) = current_setting('t.nreq')::bigint);
reset role; select set_config('request.jwt.claims', '', false);

-- ═════════ a client abroad, and staff corrections checked as the form checks them ═════════
select set_config('request.headers', '', false);
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select t.ok('«برّا تونس», offered by the forms: the request is filed', (public.gc_send_request('{"name":"Amel","phone":"22333444","gov":"برّا تونس"}',
  '{"qty":1,"type":"int","term":10,"mode":"receive"}') -> 'request' -> 'client' ->> 'gov') = 'برّا تونس');
select t.ok('a governorate no form offers: refused', t.err($$select public.gc_send_request('{"name":"Amel","phone":"22333555","gov":"Paris"}',
  '{"qty":1,"type":"int","term":10,"mode":"receive"}')$$) = 'gc:gov|');
reset role; select set_config('request.jwt.claims', '{"role":"authenticated","sub":"b0000000-0000-4000-8000-0000000000ad"}', false);
set role authenticated;
select t.ok('staff correcting a request: a phone that is not a Tunisian mobile is refused',
  t.err($$select public.gc_edit_request('GC-01027', '{"phone":"12345"}')$$) = 'gc:phone|');
select t.ok('a governorate no form offers: refused', t.err($$select public.gc_edit_request('GC-01027', '{"gov":"Paris"}')$$) = 'gc:gov|');
select t.ok('a malformed e-mail: refused', t.err($$select public.gc_edit_request('GC-01027', '{"email":"x@y"}')$$) = 'gc:email|');
select t.ok('a one-letter name: refused', t.err($$select public.gc_edit_request('GC-01027', '{"name":" a "}')$$) = 'gc:name|');
select t.ok('+216 and spaces are cleaned, «برّا تونس» taken, the keys not sent stay',
  (select phone = '29111222' and gov = 'برّا تونس' and name = (select name from public.requests where id = 'GC-01027')
     from public.gc_edit_request('GC-01027', '{"phone":"+216 29 111 222","gov":"برّا تونس"}')));
reset role; select set_config('request.jwt.claims', '', false);
