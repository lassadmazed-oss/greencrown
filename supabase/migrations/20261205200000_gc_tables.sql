-- Green Crown · 1/4 · the tables
-- What window.GC keeps in localStorage today, as tables. Phones are the 8 Tunisian digits, like the site
-- (the +216 is added only where Supabase Auth needs it). Ids keep the site's shape: GC-01031, U-0001, Q-0001.
-- Security (helpers, guards, RLS, grants) is in the next file; nothing here is reachable before it runs.

create schema if not exists private;   -- helpers and internal tables, never exposed through the API

-- ───────── who runs the place ─────────
create table public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  role       text not null default 'staff' check (role in ('owner', 'staff')),
  name       text not null default '',
  created_at timestamptz not null default now()
);
comment on table public.admins is 'Staff who see and change everything. Added by SQL only (see supabase/README.md).';

-- ───────── the clients: one profile per signed-in phone (GC.accounts) ─────────
create table public.profiles (
  id             uuid primary key references auth.users (id) on delete cascade,
  phone          text not null unique check (phone ~ '^[0-9]{8}$'),
  name           text not null default '' check (char_length(name) <= 80),
  email          text not null default '' check (char_length(email) <= 120),
  gov            text not null default '' check (char_length(gov) <= 40),
  created_by     text not null default 'client' check (created_by in ('client', 'admin')),
  blocked        boolean not null default false,
  blocked_at     timestamptz,
  blocked_reason text not null default '',
  last_seen_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
comment on table public.profiles is 'GC.accounts. Created by a trigger when Supabase Auth creates a phone user.';

-- the account's own log (a.log): opened, blocked, …
create table public.account_log (
  id         bigint generated always as identity primary key,
  phone      text not null check (phone ~ '^[0-9]{8}$'),
  profile_id uuid references public.profiles (id) on delete set null,
  at         timestamptz not null default now(),
  by_role    text not null check (by_role in ('client', 'admin', 'system')),
  text       text not null
);
create index account_log_phone_at on public.account_log (phone, at desc);

-- ───────── the requests (GC.store) ─────────
create sequence public.request_no_seq start 1001;

create table public.requests (
  id           text primary key default ('GC-' || lpad(nextval('public.request_no_seq')::text, 5, '0'))
                 check (id ~ '^GC-[0-9]{5,}$'),
  token        uuid not null default gen_random_uuid(),   -- the key of the request page link, for a client not signed in
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  status       text not null default 'new' check (status in ('new', 'review', 'confirmed', 'rejected')),
  seen         boolean not null default false,             -- the admin opened it
  client_edit  timestamptz,                                -- the client changed it since staff last looked (clientEdit)
  confirmed_at timestamptz,                                -- what the client's space shows, so clients never read the history
  first_confirmed_at timestamptz,                          -- set at the first confirmation, never cleared: from then on the
                                                           -- request is locked for the client, even back in review
  account      boolean not null default false,             -- an account was opened on this request's phone
  profile_id   uuid references public.profiles (id) on delete set null,
                                                           -- its owner (rec.owner): the account signed in when it was sent
                                                           -- (or that changed it while it had none); null for a guest.
                                                           -- A request belongs to an account by its phone OR its owner.
  version      integer not null default 0,                 -- +1 whenever status, order, client or steps change: staff
                                                           -- actions pass the version they saw (gc:stale otherwise)
  -- the client, as they sent it (the admin may correct it)
  name         text not null check (char_length(btrim(name)) between 2 and 80),
  phone        text not null check (phone ~ '^[0-9]{8}$'),
  email        text not null default '' check (char_length(email) <= 120),
  gov          text not null default '' check (char_length(gov) <= 40),
  -- the order
  qty          integer not null check (qty between 1 and 1000),
  type         text not null check (type in ('int', 'super')),
  term         integer not null check (term in (10, 20)),
  pick         text not null default 'auto' check (pick in ('auto', 'self')),
  picked       integer[] not null default '{}',             -- plot places (0..59) when the client chose the trees
  mode         text not null check (mode in ('receive', 'delegate', 'season')),
  constraint requests_pick_ok check (
    (pick = 'auto' and cardinality(picked) = 0) or (pick = 'self' and cardinality(picked) = qty)
  )
);
create index requests_phone on public.requests (phone);
create index requests_profile on public.requests (profile_id);
create index requests_status_created on public.requests (status, created_at desc);
create index requests_created on public.requests (created_at desc);

-- the four steps after the confirmation (rec.steps + rec.pay); unmarking a step deletes its row
create table public.request_steps (
  request_id text not null references public.requests (id) on delete cascade,
  step       text not null check (step in ('contract', 'signed', 'paid', 'planted')),
  at         timestamptz not null default now(),
  note       text not null default '',
  pay_method text check (pay_method in ('bank', 'office', 'cheque')),
  pay_amount integer check (pay_amount >= 0),
  news_id    text,                                         -- the news it sent the client
  thread_id  text,                                         -- the client's message it answered and closed (undo reopens it)
  actor_id   uuid default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (request_id, step),
  constraint request_steps_pay_only_paid check (step = 'paid' or (pay_method is null and pay_amount is null))
);

-- everything that happened to a request (rec.history). Admin only: it holds internal notes.
create table public.request_history (
  id         bigint generated always as identity primary key,
  request_id text not null references public.requests (id) on delete cascade,
  at         timestamptz not null default now(),
  by_role    text not null check (by_role in ('client', 'admin', 'system')),
  actor_id   uuid default auth.uid(),
  kind       text not null check (kind in ('created', 'status', 'edit', 'note', 'account', 'step')),
  text       text not null default '',
  to_status  text check (to_status in ('new', 'review', 'confirmed', 'rejected')),
  reason     text not null default '',
  note       text not null default '',
  changes    jsonb not null default '[]' check (jsonb_typeof(changes) = 'array'),
  step       text check (step in ('contract', 'signed', 'paid', 'planted')),
  undo       boolean not null default false,
  news_id    text                                          -- 'upd' in GC; no foreign key, the news may be taken back
);
create index request_history_request_at on public.request_history (request_id, at);

-- ───────── the trees ─────────
-- the plot the order form draws (GC.PLOT): place 0..59, rows A–E, 12 a row. 'reserved' = taken outside this site.
create table public.plot_trees (
  no        integer primary key check (no between 1 and 99999999),
  idx       integer unique check (idx >= 0),
  row_label text not null check (row_label ~ '^[A-Z]$'),
  col       integer not null check (col >= 1),
  reserved  boolean not null default false
);

-- a place chosen by hand in a live request (any status but rejected) is held for it: the primary key makes two
-- requests holding the same place impossible, the same client's or anyone's. Kept by a trigger on requests.
create table private.request_picks (
  place      integer primary key check (place >= 0),
  request_id text not null references public.requests (id) on delete cascade
);
create index request_picks_request on private.request_picks (request_id);

-- which request holds which tree: the primary key makes two clients holding the same tree impossible
create table public.tree_assignments (
  tree_no     integer primary key check (tree_no between 1 and 99999999),
  request_id  text not null references public.requests (id) on delete cascade,
  place       text not null default '',                    -- 'B3' when the client chose it on the plot
  assigned_at timestamptz not null default now(),
  actor_id    uuid default auth.uid()
);
create index tree_assignments_request on public.tree_assignments (request_id);

-- the names clients give their trees (a.names)
create table public.tree_names (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  tree_no    integer not null,
  name       text not null check (char_length(btrim(name)) between 1 and 40),
  updated_at timestamptz not null default now(),
  primary key (profile_id, tree_no)
);

-- ───────── news to the clients (GC.updates) ─────────
create sequence public.news_no_seq;

create table public.news (
  id         text primary key default ('U-' || lpad(nextval('public.news_no_seq')::text, 4, '0'))
               check (id ~ '^U-[0-9]{4,}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  kind       text not null check (kind in ('news', 'planting', 'care', 'harvest', 'report', 'step')),
  to_phone   text check (to_phone ~ '^[0-9]{8}$'),         -- null = every client ('all' in GC)
  request_id text references public.requests (id) on delete set null,
  by_role    text not null default 'admin' check (by_role in ('admin', 'system')),
  actor_id   uuid default auth.uid(),
  title      text not null check (char_length(btrim(title)) between 3 and 160),
  body       text not null check (char_length(btrim(body)) between 6 and 4000)
);
create index news_to_created on public.news (to_phone, created_at desc);
create index news_created on public.news (created_at desc);
create index news_request on public.news (request_id);

-- which news a client has read (a.read)
create table public.news_reads (
  news_id    text not null references public.news (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  read_at    timestamptz not null default now(),
  primary key (profile_id, news_id)
);
create index news_reads_news on public.news_reads (news_id);

-- ───────── what clients ask us, as short threads (GC.asks) ─────────
create sequence public.thread_no_seq;

create table public.threads (
  id             text primary key default ('Q-' || lpad(nextval('public.thread_no_seq')::text, 4, '0'))
                   check (id ~ '^Q-[0-9]{4,}$'),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  phone          text not null check (phone ~ '^[0-9]{8}$'),
  name           text not null default '',
  kind           text not null check (kind in ('question', 'visit', 'sign', 'paid', 'mode')),
  request_id     text references public.requests (id) on delete set null,
  data           jsonb not null default '{}' check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 2000),
  status         text not null default 'open' check (status in ('open', 'done', 'no')),
  closed_at      timestamptz,
  last_at        timestamptz not null default now(),       -- the last message, for sorting
  admin_seen_at  timestamptz,
  client_seen_at timestamptz
);
-- a request never has two open threads of the kinds that go one at a time, whoever opened them (asks.openFor)
create unique index threads_one_open on public.threads (request_id, kind)
  where status = 'open' and kind in ('sign', 'paid', 'mode') and request_id is not null;
create index threads_phone_last on public.threads (phone, last_at desc);
create index threads_status_last on public.threads (status, last_at desc);
create index threads_request on public.threads (request_id);

create table public.messages (
  id         bigint generated always as identity primary key,
  thread_id  text not null references public.threads (id) on delete cascade,
  at         timestamptz not null default now(),
  by_role    text not null check (by_role in ('client', 'admin')),
  actor_id   uuid default auth.uid(),
  text       text not null default '' check (char_length(text) <= 4000),
  end_status text check (end_status in ('done', 'no'))   -- the message that closed the thread
);
create index messages_thread_at on public.messages (thread_id, at);

-- ───────── every SMS we send (GC.sms log; never the sign-in code itself) ─────────
create table public.sms_log (
  id           bigint generated always as identity primary key,
  at           timestamptz not null default now(),
  phone        text not null,
  kind         text not null check (kind in ('code', 'account', 'confirmed', 'contract', 'signed', 'paid', 'planted', 'news', 'other')),
  by_role      text not null default 'admin' check (by_role in ('admin', 'system')),
  request_id   text,
  news_id      text,
  provider     text not null default '',
  status       text not null check (status in ('sent', 'failed', 'skipped')),
  provider_ref text not null default '',
  error        text not null default '',
  body         text not null default ''
);
create index sms_log_at on public.sms_log (at desc);
create index sms_log_phone_at on public.sms_log (phone, at desc);
create unique index sms_log_news_once on public.sms_log (news_id) where status = 'sent' and news_id is not null;

-- ───────── internal: request counters for the public endpoints (sign-in check) ─────────
create table private.rate_hits (
  key text not null,
  at  timestamptz not null default now()
);
create index rate_hits_key_at on private.rate_hits (key, at);

-- ───────── internal: the SMS account's last known balance (WinSMS allows one balance check per 30 s) ─────────
create table private.sms_balance (
  id         boolean primary key default true check (id),     -- one row
  balance    numeric,
  licence    text not null default '',
  checked_at timestamptz,                                      -- when the balance was last known (a check, or a sent SMS)
  tried_at   timestamptz,                                      -- the last balance call to WinSMS, to space them out
  error      text not null default ''                          -- the last check's failure, 'code: message'
);
insert into private.sms_balance default values;

-- ───────── updated_at ─────────
create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger z_touch before update on public.profiles   for each row execute function private.touch_updated_at();
create trigger z_touch before update on public.requests   for each row execute function private.touch_updated_at();
create trigger z_touch before update on public.news       for each row execute function private.touch_updated_at();
create trigger z_touch before update on public.threads    for each row execute function private.touch_updated_at();
create trigger z_touch before update on public.tree_names for each row execute function private.touch_updated_at();

-- confirmed once, locked for the client for good
create function private.mark_first_confirmed() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'confirmed' and new.first_confirmed_at is null then
    new.first_confirmed_at := coalesce(new.confirmed_at, now());
  end if;
  return new;
end $$;
create trigger b_first_confirmed before insert or update of status on public.requests
  for each row execute function private.mark_first_confirmed();

-- the version staff compare (rule: an action lands on the request as the admin saw it): status, order, client
-- and steps move it; being opened (seen, client_edit) or touched otherwise does not
create function private.bump_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.status, new.qty, new.type, new.term, new.pick, new.picked, new.mode, new.name, new.phone, new.email, new.gov)
     is distinct from
     (old.status, old.qty, old.type, old.term, old.pick, old.picked, old.mode, old.name, old.phone, old.email, old.gov) then
    new.version := old.version + 1;
  end if;
  return new;
end $$;
create trigger b_version before update on public.requests
  for each row execute function private.bump_version();

create function private.bump_version_step() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.requests r set version = r.version + 1 where r.id = coalesce(new.request_id, old.request_id);
  return null;
end $$;
create trigger z_version after insert or delete on public.request_steps
  for each row execute function private.bump_version_step();

-- the places a live self-pick request holds (private.request_picks), refreshed whenever its pick, places or status
-- change. A place another request holds: gc:tree_taken, detail = the clashing places ('7,9'), and nothing is written.
create function private.sync_picks() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  live   boolean := new.status <> 'rejected' and new.pick = 'self';
  clash  integer[];
begin
  delete from private.request_picks k
   where k.request_id = new.id and (not live or not (k.place = any (new.picked)));
  if live then
    select array_agg(distinct i order by i) into clash
      from unnest(new.picked) as i
     where exists (select 1 from private.request_picks k where k.place = i and k.request_id <> new.id);
    if clash is null then
      begin
        insert into private.request_picks (place, request_id)
        select distinct i, new.id from unnest(new.picked) as i
         where not exists (select 1 from private.request_picks k where k.place = i);
      exception when unique_violation then                    -- another request took one meanwhile
        select array_agg(distinct i order by i) into clash
          from unnest(new.picked) as i
         where exists (select 1 from private.request_picks k where k.place = i and k.request_id <> new.id);
        clash := coalesce(clash, new.picked);
      end;
    end if;
    if clash is not null then
      raise exception 'gc:tree_taken' using errcode = 'P0001', detail = array_to_string(clash, ',');
    end if;
  end if;
  return null;
end $$;
create trigger z_picks after insert or update of pick, picked, status on public.requests
  for each row execute function private.sync_picks();
