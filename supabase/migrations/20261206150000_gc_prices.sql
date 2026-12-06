-- Green Crown · 5 · the prices (admin «الأسوام»: admin/clients.html#prices)
-- One row says what one olive tree costs, whatever its type: the participation for 10 or for 20 productive years,
-- paid once, and its care, each year (whole dinars). The site (explainer, films, order popup), the client's space and
-- the admin show them (GC.prices in assets/gc-core.js, read here with gc_prices()). Only staff change them, with
-- gc_set_prices().
-- A request keeps the prices of the day it was sent: requests.price_tree (one tree, for its term) and care_tree (the
-- care of one tree, a year). What is paid for (qty, type or term) changes before the first confirmation: it takes the
-- prices of that day. Confirmed once, they stay, except that another term takes that term's price of the day. Any
-- other change (the client, the mode, the trees picked, the status) keeps them. The same rule as GC.store.priced.

-- ───────── the day's prices ─────────
create table public.prices (
  id         boolean primary key default true check (id),           -- one row, always
  term10     integer not null check (term10 between 1 and 100000),  -- one tree for 10 years, paid once (د.ت)
  term20     integer not null check (term20 between 1 and 100000),  -- one tree for 20 years, paid once
  care       integer not null check (care between 0 and 100000),    -- the care of one tree, each year
  updated_at timestamptz,                                           -- the last change; null: the prices we started with
  updated_by uuid                                                   -- who made it (auth.uid()); null from SQL
);
insert into public.prices (term10, term20, care) values (50, 100, 15) on conflict (id) do nothing;

-- the row (never deleted: no one but the owner can; were it gone, the prices we started with)
create function private.day_prices() returns public.prices
language plpgsql stable security definer set search_path = '' as $$
declare
  d public.prices;
begin
  select * into d from public.prices p where p.id;
  if not found then
    d.id := true; d.term10 := 50; d.term20 := 100; d.care := 15;
  end if;
  return d;
end $$;

-- the day's prices for every page, the public site too (anon reads no table): {term: {10, 20}, care, at}
create function public.gc_prices() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('term', jsonb_build_object('10', d.term10, '20', d.term20), 'care', d.care, 'at', d.updated_at)
    from private.day_prices() d;
$$;

-- staff set them (admin «الأسوام»): whole dinars, the two terms from 1, the care from 0, all up to 100 000. Anything
-- else → gc:bad_prices, nothing written. Gives the prices as gc_prices() does. The requests already sent keep theirs.
create function public.gc_set_prices(p_term10 integer, p_term20 integer, p_care integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  if p_term10 is null or p_term20 is null or p_care is null
     or p_term10 not between 1 and 100000 or p_term20 not between 1 and 100000 or p_care not between 0 and 100000 then
    perform private.fail('bad_prices');
  end if;
  insert into public.prices (id, term10, term20, care, updated_at, updated_by)
  values (true, p_term10, p_term20, p_care, now(), auth.uid())
  on conflict (id) do update
    set term10 = excluded.term10, term20 = excluded.term20, care = excluded.care,
        updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  return public.gc_prices();
end $$;

-- ───────── the prices a request keeps ─────────
alter table public.requests
  add column price_tree integer check (price_tree between 0 and 100000),  -- one tree for its term, paid once (د.ت)
  add column care_tree  integer check (care_tree between 0 and 100000);   -- the care of one tree, a year

-- the requests already sent take the day's prices (the ones we start with); their updated_at and version stay
alter table public.requests disable trigger z_touch;
update public.requests r
   set price_tree = case r.term when 10 then d.term10 else d.term20 end, care_tree = d.care
  from private.day_prices() d;
alter table public.requests enable trigger z_touch;
alter table public.requests alter column price_tree set not null, alter column care_tree set not null;

-- every write of a request: these two columns follow the rule at the top, whatever was written in them
create function private.request_prices() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  d      public.prices := private.day_prices();
  day_pt integer := case new.term when 10 then d.term10 else d.term20 end;
  same   boolean;
  conf   boolean;
begin
  if tg_op = 'INSERT' then
    new.price_tree := day_pt;
    new.care_tree := d.care;
    return new;
  end if;
  same := (new.qty, new.type, new.term) is not distinct from (old.qty, old.type, old.term);
  conf := old.first_confirmed_at is not null;
  new.price_tree := case when same or (conf and new.term = old.term) then old.price_tree else day_pt end;
  new.care_tree  := case when same or conf then old.care_tree else d.care end;
  return new;
end $$;
create trigger b_prices before insert or update on public.requests
  for each row execute function private.request_prices();

-- the request as the pages read it (private.request_json, file 3: the order popup's answer, the request page, the
-- space) carries its prices in its order, as GC keeps them: pt (one tree, its term) and ct (care, one tree, a year).
-- Wrapped, so file 3 stays the one place that says what else it holds.
alter function private.request_json(public.requests) rename to request_json_base;
create function private.request_json(r public.requests) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_set(j, '{order}', (j -> 'order') || jsonb_build_object('pt', r.price_tree, 'ct', r.care_tree))
    from private.request_json_base(r) j;
$$;

-- ───────── who may do what ─────────
-- the table: signed-in pages read it (and hear its changes through Realtime); nobody writes it but gc_set_prices
alter table public.prices enable row level security;
create policy read_all on public.prices for select to authenticated using (true);
revoke all on public.prices from anon, authenticated;
grant select on public.prices to authenticated;
grant all on public.prices to service_role;

revoke execute on function public.gc_prices(), public.gc_set_prices(integer, integer, integer) from public, anon, authenticated;
grant execute on function public.gc_prices() to anon, authenticated;
grant execute on function public.gc_set_prices(integer, integer, integer) to authenticated;
grant execute on function public.gc_prices(), public.gc_set_prices(integer, integer, integer) to service_role;
revoke execute on function private.day_prices(), private.request_prices(), private.request_json(public.requests)
  from public, anon, authenticated;

-- live updates: the admin and the client's space redraw the prices when staff change them
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.prices;
  end if;
end $$;
