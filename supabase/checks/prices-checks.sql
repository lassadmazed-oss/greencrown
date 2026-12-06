-- Green Crown · checks of the prices (migration …150000_gc_prices.sql): who reads and sets them, and the prices a
-- request keeps. Prints ok / FAIL. Run by checks/run.sh after rls-checks.sql; also works alone after the migrations
-- and seed.sql. Leaves the prices as it found them.
\set QUIET on
\pset tuples_only on
\pset format unaligned

create schema if not exists t;
grant usage on schema t to anon, authenticated, service_role;
create or replace function t.ok(label text, cond boolean) returns text language sql as $$
  select case when coalesce(cond, false) then 'ok   ' else 'FAIL ' end || label
$$;
create or replace function t.err(q text) returns text language plpgsql as $$
declare d text;
begin
  execute q;
  return 'no error';
exception when others then
  get stacked diagnostics d = pg_exception_detail;
  return sqlerrm || '|' || coalesce(d, '');
end $$;
grant execute on all functions in schema t to anon, authenticated, service_role;

-- staff (as in rls-checks.sql), and the prices as found, to put back at the end
insert into auth.users (id, aud, role, email, raw_app_meta_data, created_at)
values ('b0000000-0000-4000-8000-0000000000ad', 'authenticated', 'authenticated', 'staff@example.com', '{}', now())
on conflict (id) do nothing;
insert into public.admins (user_id, role, name) values ('b0000000-0000-4000-8000-0000000000ad', 'owner', 'staff')
on conflict (user_id) do nothing;
create temp table was_prices as select * from public.prices;
grant select on was_prices to anon, authenticated;
update public.prices set term10 = 50, term20 = 100, care = 15;

select t.ok('prices: one row, and gc_prices() gives it as GC.prices keeps it',
  (select count(*) from public.prices) = 1
  and public.gc_prices() - 'at' = '{"term": {"10": 50, "20": 100}, "care": 15}'::jsonb);
select t.ok('prices: every request keeps a price for its term and a care price',
  not exists (select 1 from public.requests where price_tree is null or care_tree is null));
select t.ok('prices: in the publication, so the admin and the space hear a change',
  exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'prices'));

-- two requests sent at today's prices (50 · 100 · 15), whatever they say of their own: A open, B confirmed once
insert into public.requests (id, name, phone, qty, type, term, mode, price_tree, care_tree)
values ('GC-09901', 'Prix Ouvert', '20999001', 5, 'int', 20, 'receive', 1, 1),
       ('GC-09902', 'Prix Confirme', '20999002', 5, 'int', 20, 'receive', 1, 1);
select t.ok('a new request takes the day''s prices, not the ones written in it',
  (select bool_and(price_tree = 100 and care_tree = 15) from public.requests where id in ('GC-09901', 'GC-09902')));
update public.requests set status = 'confirmed' where id = 'GC-09902';

-- ═════════ ANON ═════════
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select t.ok('anon reads the prices through gc_prices()', (public.gc_prices() -> 'term' ->> '20')::int = 100);
select t.ok('anon reads no prices table', t.err('select * from public.prices') like 'permission denied%');
select t.ok('anon sets no prices', t.err('select public.gc_set_prices(1, 2, 3)') like 'permission denied%');
select t.ok('anon calls no price helper', t.err('select private.day_prices()') like 'permission denied%');
reset role; select set_config('request.jwt.claims', '', false);

-- ═════════ A CLIENT (signed in, not staff) ═════════
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"c0000000-0000-4000-8000-0000000c11e0"}', false);
set role authenticated;
select t.ok('a client reads the prices (and hears them change)', (select care from public.prices) = 15);
select t.ok('a client sets no prices', t.err('select public.gc_set_prices(70, 140, 20)') like 'gc:staff_only%');
select t.ok('a client writes no prices row', t.err('update public.prices set care = 1') like 'permission denied%');
reset role; select set_config('request.jwt.claims', '', false);

-- ═════════ STAFF ═════════
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"b0000000-0000-4000-8000-0000000000ad"}', false);
set role authenticated;
select t.ok('staff: 0 for a term is refused', t.err('select public.gc_set_prices(0, 140, 20)') = 'gc:bad_prices|');
select t.ok('staff: a care below 0 is refused', t.err('select public.gc_set_prices(70, 140, -1)') = 'gc:bad_prices|');
select t.ok('staff: more than 100 000 is refused', t.err('select public.gc_set_prices(70, 100001, 20)') = 'gc:bad_prices|');
select t.ok('staff: a missing price is refused', t.err('select public.gc_set_prices(70, null, 20)') = 'gc:bad_prices|');
select t.ok('staff: a refused change writes nothing', public.gc_prices() - 'at' = '{"term": {"10": 50, "20": 100}, "care": 15}'::jsonb);
select t.ok('staff write the row only through gc_set_prices', t.err('update public.prices set care = 1') like 'permission denied%');
select t.ok('staff set 70 · 140 · 20: gc_set_prices gives them back, with the time',
  (select p - 'at' = '{"term": {"10": 70, "20": 140}, "care": 20}'::jsonb and p ->> 'at' is not null
     from public.gc_set_prices(70, 140, 20) p));
select t.ok('…and says who made the change', (select updated_by from public.prices) = 'b0000000-0000-4000-8000-0000000000ad');
select t.ok('a care of 0 is a price', (public.gc_set_prices(70, 140, 0) ->> 'care')::int = 0);
select t.ok('…and back to 70 · 140 · 20', (public.gc_set_prices(70, 140, 20) ->> 'care')::int = 20);
reset role; select set_config('request.jwt.claims', '', false);

-- ═════════ the prices a request keeps (GC.store.priced) ═════════
select t.ok('the requests already sent keep their prices', (select bool_and(price_tree = 100 and care_tree = 15) from public.requests where id in ('GC-09901', 'GC-09902')));
update public.requests set mode = 'delegate', name = 'Prix Ouvert Deux' where id = 'GC-09901';
select t.ok('open: a change of the mode or the name keeps them', (select price_tree = 100 and care_tree = 15 from public.requests where id = 'GC-09901'));
update public.requests set price_tree = 1, care_tree = 1 where id = 'GC-09901';
select t.ok('nobody writes them by hand, staff neither', (select price_tree = 100 and care_tree = 15 from public.requests where id = 'GC-09901'));
update public.requests set qty = 6 where id = 'GC-09901';
select t.ok('open: another number of trees takes the day''s prices', (select price_tree = 140 and care_tree = 20 from public.requests where id = 'GC-09901'));
update public.requests set term = 10 where id = 'GC-09901';
select t.ok('open: another term takes that term''s price of the day', (select price_tree = 70 and care_tree = 20 from public.requests where id = 'GC-09901'));
update public.requests set qty = 4, type = 'super' where id = 'GC-09902';
select t.ok('confirmed: another number or type of trees keeps them', (select price_tree = 100 and care_tree = 15 from public.requests where id = 'GC-09902'));
update public.requests set status = 'review', qty = 3 where id = 'GC-09902';
select t.ok('confirmed once, back in review: still kept', (select price_tree = 100 and care_tree = 15 from public.requests where id = 'GC-09902'));
update public.requests set term = 10 where id = 'GC-09902';
select t.ok('confirmed: another term takes that term''s price of the day, the care stays', (select price_tree = 70 and care_tree = 15 from public.requests where id = 'GC-09902'));

-- the request as the pages read it carries them in its order, and keeps all the rest
select t.ok('request_json: the order says pt and ct, and still all it said',
  (select (j -> 'order' ->> 'pt')::int = 70 and (j -> 'order' ->> 'ct')::int = 15
          and j -> 'order' ?& array['qty', 'type', 'term', 'pick', 'picked', 'mode']
          and j ?& array['id', 'status', 'client', 'steps', 'trees', 'version', 'editable']
     from (select private.request_json(r) j from public.requests r where r.id = 'GC-09902') x));

-- through the order popup, as anon: the answer and the request page give the day's prices
select set_config('request.headers', '', false);
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select set_config('t.pr', public.gc_send_request('{"name":"Prix Popup","phone":"20999003"}',
  '{"qty":2,"type":"super","term":20,"mode":"receive","pt":1,"ct":1}')::text, false);
select t.ok('the popup''s request takes the day''s prices, whatever it sent', (select (j -> 'request' -> 'order' ->> 'pt')::int = 140
  and (j -> 'request' -> 'order' ->> 'ct')::int = 20 from (select current_setting('t.pr')::jsonb j) x));
select t.ok('the request page gives them too', (select (public.gc_request_view(j ->> 'id', (j ->> 'token')::uuid) -> 'order' ->> 'pt')::int = 140
  from (select current_setting('t.pr')::jsonb j) x));
reset role; select set_config('request.jwt.claims', '', false);

-- clean up: the three requests, and the prices as found
delete from public.requests where id in ('GC-09901', 'GC-09902', (select current_setting('t.pr')::jsonb ->> 'id'));
update public.prices p set term10 = w.term10, term20 = w.term20, care = w.care, updated_at = w.updated_at, updated_by = w.updated_by
  from was_prices w;
