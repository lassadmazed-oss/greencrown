-- Green Crown · 2/4 · who may do what
-- Helpers, guard triggers, the auth-user → profile link, Row Level Security on every table, and grants.
-- The rules in one breath (details in supabase/README.md):
--   · anon (the public site) reads and writes no table; it only calls the few public functions of file 3.
--   · a client reads only the rows of their own phone or of a request that is theirs (its phone, or its owner:
--     the account that sent it), and writes only messages, tree names, read marks, their e-mail / governorate,
--     and new threads. Never a status, a step, a payment, or a tree.
--   · staff (public.admins) read and write everything.

-- ───────── helpers (security definer, so policies do not recurse into RLS) ─────────

-- staff: a row in public.admins; also the service role (Edge Functions) and direct SQL by the database owner
-- (migrations, seed, SQL editor, the CLI's login role). Direct SQL is recognised by a login that is a member
-- of postgres AND no API claims at all: the API (PostgREST, Realtime) always sets request.jwt.claims and logs
-- in as roles that are not members of postgres, so it can never pass for it.
create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins a where a.user_id = auth.uid())
      or coalesce(auth.jwt() ->> 'role', '') = 'service_role'
      or (nullif(current_setting('request.jwt.claims', true), '') is null
          and pg_has_role(session_user, 'postgres', 'member'));
$$;

-- the phone of the signed-in client, or null (not signed in, no profile, or blocked)
create function private.my_phone() returns text
language sql stable security definer set search_path = '' as $$
  select p.phone from public.profiles p where p.id = auth.uid() and not p.blocked;
$$;

-- the signed-in client's own id, or null (not signed in, no profile, or blocked)
create function private.my_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.profiles p where p.id = auth.uid() and not p.blocked;
$$;

-- a request is a client's when it is on their phone, or their account is its owner (sent it, under any phone)
create function private.owns_request(p_request text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.requests r
                  where r.id = p_request and (r.phone = private.my_phone() or r.profile_id = private.my_id()));
$$;

-- a thread is a client's when they opened it, or it is about a request of theirs (asks.forClient)
create function private.owns_thread(p_thread text, p_open_only boolean default false) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.threads t
                  where t.id = p_thread and (not p_open_only or t.status = 'open')
                    and (t.phone = private.my_phone() or (t.request_id is not null and private.owns_request(t.request_id))));
$$;

-- a thread still takes words (asks.reply / close: only an open one)
create function private.thread_open(p_thread text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.threads t where t.id = p_thread and t.status = 'open');
$$;

create function private.owns_tree(p_tree integer) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tree_assignments a
                  where a.tree_no = p_tree and private.owns_request(a.request_id));
$$;

create function private.can_read_news(p_news text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.news n
                  where n.id = p_news and private.my_phone() is not null
                    and (n.to_phone is null or n.to_phone = private.my_phone()
                         or (n.request_id is not null and private.owns_request(n.request_id))));
$$;

-- ───────── guards: RLS chooses rows, these choose columns ─────────

-- a client writing straight through the API may change only the columns named in the trigger's arguments.
-- Staff, our own nested triggers (depth > 1) and our own security-definer functions (they run as the owner,
-- not as anon / authenticated, and check their caller themselves) may change anything.
create function private.guard_client_columns() returns trigger
language plpgsql set search_path = '' as $$
declare
  free text[] := tg_argv || array['updated_at'];
begin
  if private.is_admin() or pg_trigger_depth() > 1 or current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if (to_jsonb(new) - free) is distinct from (to_jsonb(old) - free) then
    raise exception 'gc: only staff can change these fields' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger a_guard before update on public.profiles
  for each row execute function private.guard_client_columns('email', 'gov', 'last_seen_at');
create trigger a_guard before update on public.threads
  for each row execute function private.guard_client_columns('data', 'client_seen_at');

-- the next step of a request: contract → signed → paid → planted; null before the confirmation and once planted
create function private.next_step(p_request text) returns text
language sql stable security definer set search_path = '' as $$
  select s.step
    from (values (1, 'contract'), (2, 'signed'), (3, 'paid'), (4, 'planted')) as s(n, step)
   where exists (select 1 from public.requests r where r.id = p_request and r.status = 'confirmed')
     and not exists (select 1 from public.request_steps x where x.request_id = p_request and x.step = s.step)
   order by s.n
   limit 1;
$$;

-- a thread a client opens: we fill in who, when and the state; the id is always the one the counter
-- just gave (a client may not pick an id, which would collide with the counter later).
-- The threads tied to a request's step, checked here too (the space only offers them when they fit):
--   sign  (an appointment to sign)  only when the next step is 'signed'
--   paid  ("I paid")                only when the next step is 'paid'
--   mode  (change of the mode)      only on a confirmed request
-- and never while one of the same kind is open for that request (gc:already_open).
create function private.thread_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me  public.profiles;
  cur bigint;
begin
  if private.is_admin() then
    return new;
  end if;
  begin
    cur := currval('public.thread_no_seq');
  exception when object_not_in_prerequisite_state then
    cur := null;
  end;
  if cur is null or new.id is distinct from 'Q-' || lpad(cur::text, 4, '0') then
    new.id := 'Q-' || lpad(nextval('public.thread_no_seq')::text, 4, '0');
  end if;
  select * into me from public.profiles p where p.id = auth.uid();
  new.phone          := coalesce(me.phone, new.phone);    -- RLS then checks it is theirs
  new.name           := coalesce(me.name, '');
  new.created_at     := now();
  new.updated_at     := now();
  new.last_at        := now();
  new.status         := 'open';
  new.closed_at      := null;
  new.admin_seen_at  := null;
  new.client_seen_at := now();

  if new.kind in ('sign', 'paid', 'mode') then
    if new.request_id is null or not private.owns_request(new.request_id) then
      raise exception 'gc:no_request' using errcode = 'P0001';
    end if;
    if new.kind = 'sign' and private.next_step(new.request_id) is distinct from 'signed'
       or new.kind = 'paid' and private.next_step(new.request_id) is distinct from 'paid' then
      raise exception 'gc:wrong_step' using errcode = 'P0001', detail = coalesce(private.next_step(new.request_id), '');
    end if;
    if new.kind = 'mode' and not exists (select 1 from public.requests r where r.id = new.request_id and r.status = 'confirmed') then
      raise exception 'gc:not_confirmed' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.threads t where t.request_id = new.request_id and t.kind = new.kind and t.status = 'open') then
      raise exception 'gc:already_open' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

create trigger a_defaults before insert on public.threads
  for each row execute function private.thread_defaults();

-- a message goes only into an open thread, staff's too (a closed message takes no more words; closing writes its
-- last word before the thread closes). A client's: always theirs, always now, never a closing one.
create function private.message_defaults() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not private.thread_open(new.thread_id) then
    raise exception 'gc:thread_closed' using errcode = 'P0001';
  end if;
  if not private.is_admin() then
    new.at         := now();
    new.actor_id   := auth.uid();
    new.by_role    := 'client';
    new.end_status := null;
    if char_length(btrim(new.text)) < 1 or char_length(new.text) > 1000 then
      raise exception 'gc: a message is 1 to 1000 characters' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;

create trigger a_defaults before insert on public.messages
  for each row execute function private.message_defaults();

-- every message moves its thread: last activity, and the writer has seen it (asks.reply)
create function private.message_after() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.threads t
     set last_at        = greatest(t.last_at, new.at),
         admin_seen_at  = case when new.by_role = 'admin'  then new.at else t.admin_seen_at  end,
         client_seen_at = case when new.by_role = 'client' then new.at else t.client_seen_at end
   where t.id = new.thread_id;
  return null;
end $$;

create trigger z_after after insert on public.messages
  for each row execute function private.message_after();

-- ───────── a verified Tunisian phone gets a profile (accounts.signup / openFor) ─────────
-- The profile is made when the phone is confirmed: at once for an account staff open (admin-account makes
-- the user with phone_confirm), after the SMS code for a client who opens their own (auth-start makes an
-- unconfirmed user, verifyOtp confirms it). A phone nobody proved never becomes an account.

-- every request of a phone says "an account was opened here" (linkRequests). They belong to it by their phone;
-- their owner (profile_id, the account that sent them) does not change.
create function private.link_requests(p_phone text, p_by text, p_profile uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  with linked as (
    update public.requests r set account = true
     where r.phone = p_phone and not r.account
    returning r.id
  )
  insert into public.request_history (request_id, by_role, kind, text)
  select l.id, p_by, 'account', case when p_by = 'admin' then 'حلّينا حساب للحريف' else 'الحريف حلّ حسابو' end
    from linked l;
end $$;

create function private.on_auth_user_created() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  ph  text;
  by_ text;
  r   public.requests;
  pid uuid;
begin
  -- staff who sign in by e-mail have no phone: no profile for them; and none before the phone is proven
  if new.phone is null or new.phone !~ '^216[0-9]{8}$' or new.phone_confirmed_at is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.phone_confirmed_at is not null then
    return new;
  end if;
  ph  := right(new.phone, 8);
  by_ := case when new.raw_app_meta_data ->> 'created_by' = 'admin' then 'admin' else 'client' end;
  -- the request that says most about the phone (mainReq): a confirmed one, then one still open, then the last
  select * into r from public.requests q
   where q.phone = ph
   order by (q.status = 'confirmed') desc, (q.status in ('new', 'review')) desc, q.created_at desc
   limit 1;

  -- the name: one the client opens gets none yet: they type it (gc_set_my_name; gc_me hints the request's name,
  -- which anyone may have typed). One staff open takes the request's name, as the contract will.
  insert into public.profiles (id, phone, name, email, gov, created_by, created_at)
  values (new.id, ph, case when by_ = 'admin' then coalesce(r.name, '') else '' end, coalesce(r.email, ''), coalesce(r.gov, ''), by_, now())
  on conflict do nothing
  returning id into pid;
  if pid is null then
    return new;
  end if;

  insert into public.account_log (phone, profile_id, by_role, text)
  values (ph, pid, by_, case when by_ = 'admin' then 'حلّينالو الحساب، ووصلو SMS' else 'حلّ حسابو، ورقمو تثبّت بـ SMS' end);
  perform private.link_requests(ph, by_, pid);
  return new;
end $$;

-- a password chosen or changed in Supabase Auth (after an SMS code) goes in the account's log
create function private.on_auth_password() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.encrypted_password is distinct from old.encrypted_password and coalesce(new.encrypted_password, '') <> '' then
    insert into public.account_log (phone, profile_id, by_role, text)
    select p.phone, p.id, 'client',
           case when coalesce(old.encrypted_password, '') = '' then 'دخل أوّل مرّة بكود SMS، واختار كلمة السرّ'
                else 'بدّل كلمة السرّ بكود SMS' end
      from public.profiles p where p.id = new.id;
  end if;
  return new;
end $$;

create trigger gc_on_auth_password after update of encrypted_password on auth.users
  for each row execute function private.on_auth_password();

create trigger gc_on_auth_user_created after insert or update of phone_confirmed_at on auth.users
  for each row execute function private.on_auth_user_created();

-- ───────── Row Level Security ─────────
alter table public.admins           enable row level security;
alter table public.profiles         enable row level security;
alter table public.account_log      enable row level security;
alter table public.requests         enable row level security;
alter table public.request_steps    enable row level security;
alter table public.request_history  enable row level security;
alter table public.plot_trees       enable row level security;
alter table public.tree_assignments enable row level security;
alter table public.tree_names       enable row level security;
alter table public.news             enable row level security;
alter table public.news_reads       enable row level security;
alter table public.threads          enable row level security;
alter table public.messages         enable row level security;
alter table public.sms_log          enable row level security;
alter table private.rate_hits       enable row level security;   -- no policy: service role only
alter table private.request_picks   enable row level security;   -- no policy: kept by a trigger, read through gc_plot()
alter table private.sms_balance     enable row level security;   -- no policy: only gc_sms_balance_* (service role)

-- staff: everything, on every table (sms_log: read only; the Edge Functions write it with the service role)
create policy admin_all on public.admins           for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.profiles         for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.account_log      for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.requests         for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.request_steps    for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.request_history  for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.plot_trees       for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.tree_assignments for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.tree_names       for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.news             for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.news_reads       for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.threads          for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_all on public.messages         for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_read on public.sms_log         for select to authenticated using ((select private.is_admin()));

-- staff can see that they are staff (the admin pages ask this first)
create policy own_read on public.admins for select to authenticated
  using (user_id = (select auth.uid()));

-- a client: their profile (and only e-mail, governorate, last seen are theirs to change: guard trigger)
create policy own_read on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy own_update on public.profiles for update to authenticated
  using (id = (select auth.uid()) and not blocked)
  with check (id = (select auth.uid()));

-- a client: the requests of their phone or sent from their account, their steps, their trees. Read only.
-- (History is staff only: it holds internal notes. The client's space reads its story with gc_request_story.)
-- A client with no request yet simply reads nothing here; their profile and the news still work.
create policy own_read on public.requests for select to authenticated
  using (phone = (select private.my_phone()) or profile_id = (select private.my_id()));
create policy own_read on public.request_steps for select to authenticated
  using (private.owns_request(request_id));
create policy own_read on public.tree_assignments for select to authenticated
  using (private.owns_request(request_id));

-- a client: names for their own trees
create policy own_all on public.tree_names for all to authenticated
  using (profile_id = (select auth.uid()) and (select private.my_phone()) is not null)
  with check (profile_id = (select auth.uid()) and private.owns_tree(tree_no));

-- a client: news to everyone, to their phone, or about a request of theirs (updates.forClient); their read marks
create policy own_read on public.news for select to authenticated
  using ((select private.my_phone()) is not null
         and (to_phone is null or to_phone = (select private.my_phone())
              or (request_id is not null and private.owns_request(request_id))));
create policy own_read on public.news_reads for select to authenticated
  using (profile_id = (select auth.uid()));
create policy own_insert on public.news_reads for insert to authenticated
  with check (profile_id = (select auth.uid()) and private.can_read_news(news_id));

-- a client: their threads, and the ones about a request of theirs (asks.forClient). They open one (always
-- 'open', filled in by a_defaults), mark it seen, change its data (a new date to sign); closing and reopening
-- are staff only (guard trigger).
create policy own_read on public.threads for select to authenticated
  using (phone = (select private.my_phone()) or (request_id is not null and private.owns_request(request_id)));
create policy own_insert on public.threads for insert to authenticated
  with check (
    phone = (select private.my_phone())
    and status = 'open'
    and kind in ('question', 'visit', 'sign', 'paid', 'mode')
    and (request_id is null or private.owns_request(request_id))
  );
create policy own_update on public.threads for update to authenticated
  using (phone = (select private.my_phone()) or (request_id is not null and private.owns_request(request_id)))
  with check (phone = (select private.my_phone()) or (request_id is not null and private.owns_request(request_id)));

-- a client: the messages of their threads; they write only in their own open threads, as themselves
create policy own_read on public.messages for select to authenticated
  using (private.owns_thread(thread_id));
create policy own_insert on public.messages for insert to authenticated
  with check (by_role = 'client' and end_status is null and private.owns_thread(thread_id, true));

-- ───────── grants: RLS above is the gate; these say which verbs exist at all ─────────
revoke all on public.admins, public.profiles, public.account_log, public.requests, public.request_steps,
              public.request_history, public.plot_trees, public.tree_assignments, public.tree_names, public.news,
              public.news_reads, public.threads, public.messages, public.sms_log
  from anon, authenticated;

grant select                         on public.admins           to authenticated;
grant select, update, delete         on public.profiles         to authenticated;
grant select, insert, update, delete on public.account_log      to authenticated;
grant select, insert, update, delete on public.requests         to authenticated;
grant select, insert, update, delete on public.request_steps    to authenticated;
grant select, insert, update, delete on public.request_history  to authenticated;
grant select, insert, update, delete on public.plot_trees       to authenticated;
grant select, insert, update, delete on public.tree_assignments to authenticated;
grant select, insert, update, delete on public.tree_names       to authenticated;
grant select, insert, update, delete on public.news             to authenticated;
grant select, insert, update, delete on public.news_reads       to authenticated;
grant select, insert, update, delete on public.threads          to authenticated;
grant select, insert, update, delete on public.messages         to authenticated;
grant select                         on public.sms_log          to authenticated;

revoke all on sequence public.request_no_seq, public.news_no_seq, public.thread_no_seq from anon;
grant usage, select on sequence public.request_no_seq, public.news_no_seq, public.thread_no_seq to authenticated;

grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- the private schema: usable (so policies can call the helpers), never exposed through the API
revoke all on schema private from public;
grant usage on schema private to anon, authenticated, service_role;
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_admin(), private.my_phone(), private.my_id(), private.owns_request(text),
                          private.owns_thread(text, boolean), private.thread_open(text), private.owns_tree(integer),
                          private.can_read_news(text)
  to anon, authenticated, service_role;

-- Supabase Auth inserts into auth.users as supabase_auth_admin: let it reach the profile trigger's function
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    grant usage on schema private to supabase_auth_admin;
    grant execute on function private.on_auth_user_created(), private.on_auth_password() to supabase_auth_admin;
  end if;
end $$;
