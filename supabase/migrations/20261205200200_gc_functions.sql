-- Green Crown · 3/4 · the actions
-- Everything that must happen in one go (a step = step + news + history + the client's thread answered)
-- or that the public may call (the order form, the request page, the plot) is a function here.
-- Called from the browser with supabase.rpc('gc_…', {...}). Errors come back as 'gc:<code>' in the message.

-- ───────── words and lists the database needs (the rest stays in gc-core.js) ─────────
create function private.govs() returns text[]
language sql immutable set search_path = '' as $$
  select array['تونس', 'أريانة', 'بن عروس', 'منوبة', 'نابل', 'زغوان', 'بنزرت', 'باجة', 'جندوبة', 'الكاف', 'سليانة', 'سوسة',
               'المنستير', 'المهدية', 'صفاقس', 'القيروان', 'القصرين', 'سيدي بوزيد', 'قابس', 'مدنين', 'تطاوين', 'قفصة', 'توزر', 'قبلي',
               'برّا تونس'];                                  -- GC.GOVS + the forms' «برّا تونس» (a client abroad)
$$;

-- the client's details as the forms check them: the order popup (store.send) and staff correcting a request.
-- Null = not given: not checked. gc:name / gc:phone / gc:email / gc:gov.
create function private.check_client(p_name text, p_phone text, p_email text, p_gov text) returns void
language plpgsql set search_path = '' as $$
begin
  if p_name is not null and (char_length(p_name) < 2 or char_length(p_name) > 60) then perform private.fail('name'); end if;
  if p_phone is not null and p_phone !~ '^[2-9][0-9]{7}$' then perform private.fail('phone'); end if;
  if p_email is not null and p_email <> ''
     and (char_length(p_email) > 80 or p_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$') then
    perform private.fail('email');
  end if;
  if p_gov is not null and p_gov <> '' and not (p_gov = any (private.govs())) then perform private.fail('gov'); end if;
end $$;

create function private.step_list() returns text[]
language sql immutable set search_path = '' as $$
  select array['contract', 'signed', 'paid', 'planted'];
$$;

create function private.step_done(p_step text) returns text
language sql immutable set search_path = '' as $$
  select case p_step when 'contract' then 'العقد حاضر' when 'signed' then 'العقد تمضى'
                     when 'paid' then 'الخلاص وصل' when 'planted' then 'الشجر تغرس' end;
$$;

create function private.pay_text(p_method text, p_amount integer) returns text
language sql immutable set search_path = '' as $$
  select case when p_method is null then ''
              else (case p_method when 'bank' then 'تحويل بنكي' when 'office' then 'كاش في المكتب' when 'cheque' then 'شيك' end)
                   || coalesce(' · ' || to_char(p_amount, 'FM999,999,999,990') || ' د.ت', '') end;
$$;

create function private.require_admin() returns void
language plpgsql stable set search_path = '' as $$
begin
  if not private.is_admin() then
    raise exception 'gc:staff_only' using errcode = '42501';
  end if;
end $$;

create function private.fail(p_code text, p_detail text default null) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception '%', 'gc:' || p_code using errcode = 'P0001', detail = coalesce(p_detail, '');
end $$;

-- a place on the plot is free: on the plot, not reserved, not held by another request
create function private.place_free(p_idx integer, p_except text default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.plot_trees p
     where p.idx = p_idx and not p.reserved
       and not exists (select 1 from public.tree_assignments a
                        where a.tree_no = p.no and a.request_id is distinct from p_except));
$$;

-- the shape of a request as GC.store gives it (for the request page; staff read the tables)
create function private.request_json(r public.requests) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'created', r.created_at, 'status', r.status, 'seen', r.seen, 'account', r.account,
    'confirmed_at', r.confirmed_at, 'client_edit', r.client_edit, 'first_confirmed_at', r.first_confirmed_at,
    'editable', r.status in ('new', 'review') and r.first_confirmed_at is null,   -- store.canEdit
    'version', r.version,
    'client', jsonb_build_object('name', r.name, 'phone', r.phone, 'email', r.email, 'gov', r.gov),
    'order', jsonb_build_object('qty', r.qty, 'type', r.type, 'term', r.term, 'pick', r.pick,
                                'picked', to_jsonb(r.picked), 'mode', r.mode),
    'steps', coalesce((select jsonb_object_agg(s.step, s.at) from public.request_steps s where s.request_id = r.id), '{}'),
    'pay', (select jsonb_build_object('method', s.pay_method, 'amount', s.pay_amount)
              from public.request_steps s where s.request_id = r.id and s.step = 'paid' and s.pay_method is not null),
    'trees', coalesce((select jsonb_agg(jsonb_build_object('no', lpad(a.tree_no::text, 6, '0'), 'place', a.place) order by a.tree_no)
                         from public.tree_assignments a where a.request_id = r.id), '[]')
  );
$$;

-- ───────── the trees: assigned in one transaction, never twice ─────────
-- A confirmed request holds exactly its trees: the places the client chose on the plot A – E (each must still
-- be free), or, chosen by us, numbers after the plot (000461 on): it keeps the ones it holds (the lowest, up to
-- qty) and takes the next ones. The plot is only for hand-picked trees. Any other status holds none.
-- An advisory lock lets one allocation run at a time; the primary key on tree_no is the last word.
create function private.assign_trees(p_request text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r       public.requests;
  busy    integer[];
  need    integer;
  got     integer;
  last_no integer;
begin
  perform pg_advisory_xact_lock(hashtext('gc:trees'));
  select * into r from public.requests q where q.id = p_request for update;
  if not found then
    perform private.fail('no_request', p_request);
  end if;

  if r.status <> 'confirmed' then
    delete from public.tree_assignments a where a.request_id = r.id;
    return 0;
  end if;

  if r.pick = 'self' then
    -- let go of what is no longer chosen
    delete from public.tree_assignments a
     where a.request_id = r.id
       and not exists (select 1 from public.plot_trees p where p.no = a.tree_no and p.idx = any (r.picked));
    select array_agg(i order by i) into busy
      from (select distinct unnest(r.picked) as i) s
     where not private.place_free(s.i, r.id);
    if busy is not null then
      perform private.fail('tree_taken', array_to_string(busy, ','));
    end if;
    insert into public.tree_assignments (tree_no, request_id, place)
    select p.no, r.id, p.row_label || p.col
      from public.plot_trees p
     where p.idx = any (r.picked)
       and not exists (select 1 from public.tree_assignments a where a.tree_no = p.no);
  else
    -- keep the numbers it already holds (the lowest, up to qty; never a plot tree), then take the next ones
    delete from public.tree_assignments a
     where a.request_id = r.id
       and (exists (select 1 from public.plot_trees p where p.no = a.tree_no)
            or a.tree_no in (select b.tree_no from public.tree_assignments b
                              where b.request_id = r.id
                                and not exists (select 1 from public.plot_trees p where p.no = b.tree_no)
                              order by b.tree_no offset r.qty));
    select r.qty - count(*) into need from public.tree_assignments a where a.request_id = r.id;
    if need > 0 then
      select greatest(400,
                      coalesce((select max(p.no) from public.plot_trees p), 0),
                      coalesce((select max(a.tree_no) from public.tree_assignments a), 0))
        into last_no;
      insert into public.tree_assignments (tree_no, request_id)
      select last_no + g, r.id from generate_series(1, need) as g;
    end if;
  end if;

  select count(*) into got from public.tree_assignments a where a.request_id = r.id;
  return got;
end $$;

-- staff: assign (or check) the trees of a request now
create function public.gc_assign_trees(p_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  perform private.assign_trees(p_id);
  return (select private.request_json(r) -> 'trees' from public.requests r where r.id = p_id);
end $$;

-- ───────── public: the plot, the order form, the request page ─────────

-- the plot for the order form: which places are taken (reserved, or a tree assigned) or held (chosen by hand in a
-- live request: nobody else may choose it; the popup changing that request treats its own places as free)
create function public.gc_plot()
returns table (idx integer, no integer, row_label text, col integer, taken boolean, held boolean)
language sql stable security definer set search_path = '' as $$
  select p.idx, p.no, p.row_label, p.col,
         p.reserved or exists (select 1 from public.tree_assignments a where a.tree_no = p.no),
         exists (select 1 from private.request_picks k where k.place = p.idx)
    from public.plot_trees p
   where p.idx is not null
   order by p.idx;
$$;

-- a guest's way in to a request: only while no account stands behind it (no owner, no account on its phone).
-- Once one does, that account is the key: the guest signs in (rule of store.theirs).
create function private.guest_may(r public.requests) returns boolean
language sql stable security definer set search_path = '' as $$
  select r.profile_id is null and not exists (select 1 from public.profiles x where x.phone = r.phone);
$$;

-- a request is the caller's (store.theirs): signed in, their account's (its phone, or its owner); or sent from this
-- browser (its view token is among p_tokens, the browser's gc-mine) while no account stands behind it.
-- Null-safe: unknown means no.
create function private.is_callers(r public.requests, p_tokens uuid[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.my_id() is not null
                  and (r.profile_id = private.my_id() or r.phone = private.my_phone()), false)
      or coalesce(r.token = any (coalesce(p_tokens, '{}')) and private.guest_may(r), false);
$$;

-- the caller's IP, for the guests' limit. The API gateway's header (check on the live project which one carries the
-- visitor's address: README §1). Null outside the API (direct SQL, the checks), and then no IP limit applies.
create function private.client_ip() returns text
language sql stable set search_path = '' as $$
  select nullif(btrim(coalesce(h ->> 'cf-connecting-ip', h ->> 'x-real-ip',
                               split_part(coalesce(h ->> 'x-forwarded-for', ''), ',', 1))), '')
    from (select nullif(current_setting('request.headers', true), '')::jsonb as h) x;
$$;

-- the order popup's one door (store.send). Whatever it refuses writes nothing. In this order, as the site:
--   blocked  the account signed in is stopped (a stopped account sends nothing)       → gc:blocked
--   denied   p_id given, but no such request or not the caller's (private.is_callers) → gc:denied. A change never
--            turns into a new request.
--   blocked  the account of the contact phone typed is stopped                          → gc:blocked
--   closed   p_id is the caller's but no longer editable: confirmed once (first_confirmed_at, even back in
--            review) or rejected                                                         → gc:closed, detail = status
--   clash    a hand-picked place is reserved, a tree already given, or held by another live request (the same
--            client's or anyone's; a request being changed keeps its own)               → gc:tree_taken, detail '7,9'
--   full     a new request, and the sender already has 3 waiting (new / review): signed in, the ones their account
--            owns, or that carry its phone and were sent from this browser (p_tokens); a guest, the ones of the
--            phone typed (its own, or owned by its account)                             → gc:too_many_open
-- plus too_many_today (5 new a day per phone or account, 20 changes a day per request) and busy (detail 'ip': a
-- guest's IP sent 10 in an hour or 30 in a day; detail '': 100 site-wide in 10 minutes).
-- No p_id: always a NEW request, owned by the account signed in (or nobody). p_id the caller's and editable: THAT
-- request changes, its phone too (a mistyped one); a signed-in caller becomes its owner if it had none. A change
-- writes client_edit = now and one history line by the client with the changes [{k, from, to}] in raw values;
-- the same thing sent twice writes nothing (edited true, changes []).
-- Returns {id, token, created, edited, changes, request}: edited = the request named by p_id was the one sent to.
create function public.gc_send_request(p_client jsonb, p_order jsonb, p_tokens uuid[] default '{}', p_id text default null)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_name    text := btrim(coalesce(p_client ->> 'name', ''));
  v_phone   text := regexp_replace(coalesce(p_client ->> 'phone', ''), '\D', '', 'g');
  v_email   text := lower(btrim(coalesce(p_client ->> 'email', '')));
  v_gov     text := btrim(coalesce(p_client ->> 'gov', ''));
  v_type    text := coalesce(p_order ->> 'type', '');
  v_mode    text := coalesce(p_order ->> 'mode', '');
  v_pick    text := coalesce(p_order ->> 'pick', 'auto');
  v_qty     integer;
  v_term    integer;
  v_picked  integer[] := '{}';
  v_me      uuid := private.my_id();                        -- the account signed in, if any (not blocked)
  v_myphone text := private.my_phone();
  v_acct    uuid;
  v_clash   integer[];
  v_changes jsonb;
  v_lock    text;
  v_ip      text := private.client_ip();
  v_ipkey   text;
  o         public.requests;                                -- the request being changed (the caller's), if any
  r         public.requests;
begin
  if jsonb_typeof(p_client) is distinct from 'object' or jsonb_typeof(p_order) is distinct from 'object' then
    perform private.fail('bad_input');
  end if;
  if v_phone ~ '^216[0-9]{8}$' then
    v_phone := right(v_phone, 8);
  end if;

  -- the client: what the form asks
  perform private.check_client(v_name, v_phone, v_email, v_gov);

  -- the order
  begin
    v_qty  := (p_order ->> 'qty')::integer;
    v_term := (p_order ->> 'term')::integer;
    if v_pick = 'self' then
      select coalesce(array_agg(distinct x::integer order by x::integer), '{}') into v_picked
        from jsonb_array_elements_text(coalesce(p_order -> 'picked', '[]')) as x;
    end if;
  exception when others then
    perform private.fail('order');
  end;
  if v_qty is null or v_qty < 1 or v_qty > 1000 then perform private.fail('qty'); end if;
  if v_type not in ('int', 'super') then perform private.fail('type'); end if;
  if v_term is null or v_term not in (10, 20) then perform private.fail('term'); end if;
  if v_mode not in ('receive', 'delegate', 'season') then perform private.fail('mode'); end if;
  if v_pick not in ('auto', 'self') then perform private.fail('pick'); end if;
  if v_pick = 'self' then
    if v_qty > 24 then perform private.fail('pick'); end if;                      -- GC.SELF_MAX
    if cardinality(v_picked) <> v_qty then perform private.fail('picked'); end if;
  end if;

  -- a stopped account sends nothing, signed in or not (its session may outlive the stop by a few minutes)
  if exists (select 1 from public.profiles x where x.id = auth.uid() and x.blocked) then
    perform private.fail('blocked');
  end if;

  -- one send at a time per phone involved (the one typed, and the signed-in one), always in the same order
  for v_lock in select distinct x from unnest(array[v_phone, v_myphone]) as x where x is not null order by x loop
    perform pg_advisory_xact_lock(hashtext('gc:send:' || v_lock));
  end loop;

  -- the request the popup was opened on: it must exist and be the caller's (nothing said about whose it is)
  if nullif(btrim(coalesce(p_id, '')), '') is not null then
    select * into o from public.requests q where q.id = btrim(p_id) for update;
    if o.id is null or not private.is_callers(o, p_tokens) then
      perform private.fail('denied');
    end if;
  end if;

  -- the account of the phone typed is stopped
  if exists (select 1 from public.profiles x where x.phone = v_phone and x.blocked) then
    perform private.fail('blocked');
  end if;

  -- locked for the client: confirmed once (even back in review), or closed
  if o.id is not null and (o.status not in ('new', 'review') or o.first_confirmed_at is not null) then
    perform private.fail('closed', o.status);
  end if;

  -- hand-picked trees: each place must be on the plot, not reserved, not a tree already given, and not held by
  -- another live request (a request being changed keeps its own)
  if v_pick = 'self' then
    select array_agg(i order by i) into v_clash
      from unnest(v_picked) as i
     where not private.place_free(i, o.id)
        or exists (select 1 from private.request_picks k where k.place = i and k.request_id is distinct from o.id);
    if v_clash is not null then
      perform private.fail('tree_taken', array_to_string(v_clash, ','));
    end if;
  end if;

  if o.id is not null then
    -- ───── the caller's request, still theirs to change ─────
    select coalesce(jsonb_agg(jsonb_build_object('k', c.k, 'from', c.f, 'to', c.t) order by c.ord), '[]') into v_changes
      from (values (1,  'qty',    to_jsonb(o.qty),    to_jsonb(v_qty)),
                   (2,  'type',   to_jsonb(o.type),   to_jsonb(v_type)),
                   (3,  'term',   to_jsonb(o.term),   to_jsonb(v_term)),
                   (4,  'pick',   to_jsonb(o.pick),   to_jsonb(v_pick)),
                   (5,  'picked', to_jsonb(o.picked), to_jsonb(v_picked)),
                   (6,  'mode',   to_jsonb(o.mode),   to_jsonb(v_mode)),
                   (7,  'name',   to_jsonb(o.name),   to_jsonb(v_name)),
                   (8,  'phone',  to_jsonb(o.phone),  to_jsonb(v_phone)),
                   (9,  'email',  to_jsonb(o.email),  to_jsonb(v_email)),
                   (10, 'gov',    to_jsonb(o.gov),    to_jsonb(v_gov))) as c(ord, k, f, t)
     where c.f is distinct from c.t;

    if jsonb_array_length(v_changes) = 0 then                -- the same request, sent twice: nothing to write
      return jsonb_build_object('id', o.id, 'token', o.token, 'created', o.created_at, 'edited', true,
                                'changes', '[]'::jsonb, 'request', private.request_json(o));
    end if;
    if (select count(*) from public.request_history x
         where x.request_id = o.id and x.by_role = 'client' and x.kind = 'edit' and x.at > now() - interval '1 day') >= 20 then
      perform private.fail('too_many_today');
    end if;

    update public.requests q
       set name = v_name, phone = v_phone, email = v_email, gov = v_gov,
           qty = v_qty, type = v_type, term = v_term, pick = v_pick, picked = v_picked, mode = v_mode,
           client_edit = now(),                               -- the admin's list marks it until staff open it
           profile_id  = coalesce(q.profile_id, v_me),        -- signed in, the caller takes a request that had no owner
           account     = exists (select 1 from public.profiles x where x.phone = v_phone)
     where q.id = o.id
    returning * into r;
    insert into public.request_history (request_id, by_role, kind, changes) values (r.id, 'client', 'edit', v_changes);
    return jsonb_build_object('id', r.id, 'token', r.token, 'created', r.created_at, 'edited', true,
                              'changes', v_changes, 'request', private.request_json(r));
  end if;

  -- ───── a new request ─────
  v_acct := (select x.id from public.profiles x where x.phone = v_phone);
  if (case when v_me is not null
           then (select count(*) from public.requests q
                  where q.status in ('new', 'review')
                    and (q.profile_id = v_me or (q.phone = v_myphone and q.token = any (coalesce(p_tokens, '{}')))))
           else (select count(*) from public.requests q
                  where q.status in ('new', 'review') and (q.phone = v_phone or q.profile_id = v_acct)) end) >= 3 then
    perform private.fail('too_many_open');
  end if;
  -- at most 5 a day per phone (or account)
  if (select count(*) from public.requests q
       where (q.phone = v_phone or q.profile_id = v_me) and q.created_at > now() - interval '1 day') >= 5 then
    perform private.fail('too_many_today');
  end if;
  -- a guest: at most 10 an hour and 30 a day from one IP (kept as a hash, for a day)
  if v_me is null and v_ip is not null then
    v_ipkey := 'send-ip:' || md5(v_ip);
    delete from private.rate_hits h where h.key = v_ipkey and h.at < now() - interval '1 day';
    if (select count(*) from private.rate_hits h where h.key = v_ipkey and h.at > now() - interval '1 hour') >= 10
       or (select count(*) from private.rate_hits h where h.key = v_ipkey) >= 30 then
      perform private.fail('busy', 'ip');
    end if;
  end if;
  -- and the site takes 100 per 10 minutes
  if (select count(*) from public.requests q where q.created_at > now() - interval '10 minutes') >= 100 then
    perform private.fail('busy');
  end if;

  -- its owner: the account signed in when it was sent (or nobody). It belongs to the account of its phone too.
  insert into public.requests (name, phone, email, gov, qty, type, term, pick, picked, mode, account, profile_id)
  values (v_name, v_phone, v_email, v_gov, v_qty, v_type, v_term, v_pick, v_picked, v_mode, v_acct is not null, v_me)
  returning * into r;
  if v_ipkey is not null then
    insert into private.rate_hits (key) values (v_ipkey);
  end if;

  insert into public.request_history (request_id, at, by_role, kind, text)
  values (r.id, r.created_at, 'client', 'created',
          case when v_me is not null then 'بعث الطلب من الموقع، من حسابو' else 'بعث الطلب من الموقع' end);

  return jsonb_build_object('id', r.id, 'token', r.token, 'created', r.created_at, 'edited', false,
                            'changes', '[]'::jsonb, 'request', private.request_json(r));
end $$;

-- the request in the space for a client not signed in: the id and its key (gc-mine). While no account stands behind
-- it, the request; once one does, only {id, sign_in: true}: that account is the way in now.
create function public.gc_request_view(p_id text, p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when private.guest_may(r) then private.request_json(r)
              else jsonb_build_object('id', r.id, 'sign_in', true) end
    from public.requests r where r.id = p_id and r.token = p_token;
$$;

-- ───────── a signed-in client ─────────

-- who am I: staff, a client (and blocked or not), or nobody yet. name_hint: while the profile has no name (a client
-- who just opened their account), the name on the main request of their phone, to pre-fill the box: they type it.
create function public.gc_me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id', auth.uid(),
    'admin', exists (select 1 from public.admins a where a.user_id = auth.uid()),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = auth.uid()),
    'name_hint', (select q.name from public.profiles p join public.requests q on q.phone = p.phone
                   where p.id = auth.uid() and p.name = ''
                   order by (q.status = 'confirmed') desc, (q.status in ('new', 'review')) desc, q.created_at desc
                   limit 1)
  );
$$;

-- a client gives their name once, right after opening their account (accounts.signup's who.name); after that,
-- the name is staff's to change (it goes on the contract)
create function public.gc_set_my_name(p_name text) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  v text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  p public.profiles;
begin
  if private.my_phone() is null then perform private.fail('not_signed_in'); end if;
  if char_length(v) < 2 or char_length(v) > 60 then perform private.fail('name'); end if;
  update public.profiles x set name = v where x.id = auth.uid() and x.name = '' returning * into p;
  if not found then perform private.fail('name_set'); end if;
  return p;
end $$;

-- a new thread and its first message, in one go (asks.create). Runs with the caller's rights: RLS decides.
create function public.gc_open_thread(p_kind text, p_text text, p_request text default null, p_data jsonb default '{}')
returns public.threads
language plpgsql security invoker set search_path = '' as $$
declare
  t public.threads;
begin
  if private.my_phone() is null then
    perform private.fail('not_signed_in');
  end if;
  begin
    insert into public.threads (phone, kind, request_id, data)
    values (private.my_phone(), p_kind, nullif(p_request, ''), coalesce(p_data, '{}'))
    returning * into t;
  exception when unique_violation then
    perform private.fail('already_open');
  end;
  insert into public.messages (thread_id, by_role, text) values (t.id, 'client', coalesce(p_text, ''));
  select * into t from public.threads q where q.id = t.id;
  return t;
end $$;

-- the story of the caller's requests, for their space (account.js story / journey / waitFor). request_history
-- itself is staff only (it holds internal notes), so this gives the client their requests' lines as said to them:
-- no staff note (kind 'note'; the note on a status or an edit line), no internal words (text), no actor, no news id.
-- reason: on a step, its payment words; on a status or an edit, only one of the fixed reasons the space says to the
-- client (account.js WHY), else ''. note: only on a step (the word the admin wrote for the client).
-- Only the requests that belong to the caller (their phone, or owned by their account; none if blocked); staff get
-- nothing more here (they read the table). p_ids null = all of them. Ordered by request, time, line.
create function public.gc_request_story(p_ids text[] default null)
returns table (request_id text, at timestamptz, by_role text, kind text, to_status text, reason text, note text,
               changes jsonb, step text, undo boolean)
language sql stable security definer set search_path = '' as $$
  select h.request_id, h.at, h.by_role, h.kind, h.to_status,
         case when h.kind = 'step'
                or h.reason = any (array['الحريف طلب', 'تصحيح منّا', 'توفّر الشجر', 'الحريف حب يبطّل',
                                         'ما نجمناش نتّصلو بيه', 'الشجر ما يكفيش', 'معلومات غالطة'])
              then h.reason else '' end,
         case when h.kind = 'step' then h.note else '' end,
         h.changes, h.step, h.undo
    from public.requests r
    join public.request_history h on h.request_id = r.id
   where (r.phone = private.my_phone() or r.profile_id = private.my_id())
     and (p_ids is null or r.id = any (p_ids))
     and h.kind <> 'note'
   order by h.request_id, h.at, h.id;
$$;

-- ───────── staff: the life of a request ─────────

-- staff act on the request as they saw it: p_version is requests.version as the page read it (status, order, client
-- and steps move it). A different one → gc:stale, detail = the version now; nothing written. Null skips the check
-- (direct SQL); the admin pages always pass it.
create function private.check_version(r public.requests, p_version integer) returns void
language plpgsql set search_path = '' as $$
begin
  if p_version is not null and p_version is distinct from r.version then
    perform private.fail('stale', r.version::text);
  end if;
end $$;

-- the admin's moves (store.move), and no others → gc:bad_move, detail = the status now:
--   to review     from new or rejected, or from confirmed while no step is marked (else gc:undo_steps_first:
--                 take the steps back first, one by one, with gc_unstep)
--   to confirmed  from new or review
--   to rejected   from new or review
-- Confirming gives the trees; leaving 'confirmed' gives them back. Confirmed once, the request stays locked for the
-- client (first_confirmed_at). A rejected request that comes back may have lost hand-picked places to another
-- request meanwhile: they are replaced by the nearest free ones, or, with too few left, the choice goes back to us
-- (pick 'auto'); one history line says so (reason «توفّر الشجر», changes in raw values).
create function public.gc_set_status(p_id text, p_to text, p_reason text default '', p_note text default '',
                                     p_text text default null, p_version integer default null)
returns public.requests
language plpgsql security definer set search_path = '' as $$
declare
  r        public.requests;
  v_from   text;
  v_keep   integer[];
  v_fit    integer[];
  v_anchor integer;
  v_pick   text;
  v_picked integer[];
begin
  perform private.require_admin();
  if p_to not in ('review', 'confirmed', 'rejected') then perform private.fail('bad_status'); end if;
  select * into r from public.requests q where q.id = p_id for update;
  if not found then perform private.fail('no_request', p_id); end if;
  perform private.check_version(r, p_version);
  v_from := r.status;
  if v_from = p_to
     or (p_to in ('confirmed', 'rejected') and v_from not in ('new', 'review')) then
    perform private.fail('bad_move', v_from);
  end if;
  if v_from = 'confirmed' and exists (select 1 from public.request_steps s where s.request_id = r.id) then
    perform private.fail('undo_steps_first');
  end if;

  -- back from a refusal: hand-picked places someone took meanwhile are replaced (store.move, fitPicked)
  if v_from = 'rejected' and r.pick = 'self' then
    select coalesce(array_agg(u.i order by u.n), '{}') into v_keep
      from unnest(r.picked) with ordinality as u(i, n)
     where private.place_free(u.i, r.id)
       and not exists (select 1 from private.request_picks k where k.place = u.i and k.request_id <> r.id);
    if cardinality(v_keep) < cardinality(r.picked) then
      v_anchor := coalesce(v_keep[cardinality(v_keep)],
                           (select min(p.idx) from public.plot_trees p
                             where p.idx is not null and private.place_free(p.idx, r.id)
                               and not exists (select 1 from private.request_picks k where k.place = p.idx)));
      select v_keep || coalesce(array_agg(f.idx order by abs(f.idx - v_anchor), f.idx), '{}') into v_fit
        from (select p.idx from public.plot_trees p
               where p.idx is not null and not (p.idx = any (v_keep))
                 and private.place_free(p.idx, r.id)
                 and not exists (select 1 from private.request_picks k where k.place = p.idx)
               order by abs(p.idx - v_anchor), p.idx
               limit r.qty - cardinality(v_keep)) f;
      if cardinality(v_fit) = r.qty then
        v_pick := 'self';
        select array_agg(x order by x) into v_picked from unnest(v_fit) as x;
      else
        v_pick := 'auto';
        v_picked := '{}';
      end if;
      update public.requests q set pick = v_pick, picked = v_picked where q.id = r.id;
      insert into public.request_history (request_id, by_role, kind, reason, changes)
      values (r.id, 'admin', 'edit', 'توفّر الشجر',
              (select coalesce(jsonb_agg(jsonb_build_object('k', c.k, 'from', c.f, 'to', c.t) order by c.ord), '[]')
                 from (values (1, 'pick', to_jsonb(r.pick), to_jsonb(v_pick)),
                              (2, 'picked', to_jsonb(r.picked), to_jsonb(v_picked))) as c(ord, k, f, t)
                where c.f is distinct from c.t));
    end if;
  end if;

  update public.requests q
     set status       = p_to,
         seen         = true,
         client_edit  = null,                               -- staff have seen the client's change
         confirmed_at = case when p_to = 'confirmed' then now() end,
         account      = exists (select 1 from public.profiles p where p.phone = q.phone)
   where q.id = r.id
  returning * into r;

  insert into public.request_history (request_id, by_role, kind, to_status, text, reason, note)
  values (r.id, 'admin', 'status', p_to,
          coalesce(nullif(p_text, ''), case p_to
            when 'review'    then case when v_from = 'new' then 'الطلب تحلّ، وبدات المراجعة' else 'رجع للمراجعة' end
            when 'confirmed' then 'الطلب تأكّد بعد ما كلّمنا الحريف'
            when 'rejected'  then 'الطلب تسكّر'
            else '' end),
          coalesce(p_reason, ''), coalesce(p_note, ''));

  perform private.assign_trees(r.id);
  return r;
end $$;

-- the admin corrects a request (store.update with kind 'edit'). Only the keys sent change.
create function public.gc_edit_request(p_id text, p_client jsonb default '{}', p_order jsonb default '{}',
                                       p_reason text default '', p_note text default '', p_changes jsonb default '[]',
                                       p_version integer default null)
returns public.requests
language plpgsql security definer set search_path = '' as $$
declare
  r      public.requests;
  before public.requests;
  v_pick   text;
  v_qty    integer;
  v_picked integer[];
  v_name   text;
  v_phone  text;
  v_email  text;
  v_gov    text;
begin
  perform private.require_admin();
  select * into before from public.requests q where q.id = p_id for update;
  if not found then perform private.fail('no_request', p_id); end if;
  perform private.check_version(before, p_version);
  p_client := coalesce(p_client, '{}');
  p_order  := coalesce(p_order, '{}');

  -- the client's details sent are checked as the order form checks them (the keys not sent stay as they are)
  v_name  := btrim(p_client ->> 'name');
  v_phone := regexp_replace(p_client ->> 'phone', '\D', '', 'g');
  if v_phone ~ '^216[0-9]{8}$' then v_phone := right(v_phone, 8); end if;
  v_email := lower(btrim(p_client ->> 'email'));
  v_gov   := btrim(p_client ->> 'gov');
  perform private.check_client(v_name, v_phone, v_email, v_gov);

  v_qty  := coalesce((p_order ->> 'qty')::integer, before.qty);
  v_pick := coalesce(p_order ->> 'pick', before.pick);
  v_picked := case
    when v_pick = 'auto' then '{}'
    when p_order ? 'picked' then (select coalesce(array_agg(distinct x::integer order by x::integer), '{}')
                                    from jsonb_array_elements_text(p_order -> 'picked') as x)
    else before.picked end;
  if v_pick = 'self' and exists (select 1 from unnest(v_picked) as i
                                  where not exists (select 1 from public.plot_trees p where p.idx = i)) then
    perform private.fail('picked');
  end if;

  update public.requests q
     set name   = coalesce(v_name, q.name),
         phone  = coalesce(v_phone, q.phone),
         email  = coalesce(v_email, q.email),
         gov    = coalesce(v_gov, q.gov),
         qty    = v_qty,
         type   = coalesce(p_order ->> 'type', q.type),
         term   = coalesce((p_order ->> 'term')::integer, q.term),
         mode   = coalesce(p_order ->> 'mode', q.mode),
         pick   = v_pick,
         picked = v_picked
   where q.id = before.id
  returning * into r;

  -- a corrected phone: the request now belongs to that phone's account (if any) by its phone; its owner (the
  -- account that sent it) stays. Staff can still set requests.profile_id by hand.
  if r.phone is distinct from before.phone then
    update public.requests q set account = exists (select 1 from public.profiles x where x.phone = q.phone)
     where q.id = r.id
    returning q.* into r;
  end if;

  insert into public.request_history (request_id, by_role, kind, reason, note, changes)
  values (r.id, 'admin', 'edit', coalesce(p_reason, ''), coalesce(p_note, ''),
          case when jsonb_typeof(p_changes) = 'array' then p_changes else '[]' end);

  if r.status = 'confirmed' and (r.qty, r.pick, r.picked) is distinct from (before.qty, before.pick, before.picked) then
    perform private.assign_trees(r.id);
  end if;
  return r;
end $$;

-- a note in the request's history (store.update with kind 'note')
create function public.gc_add_note(p_id text, p_text text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  if char_length(btrim(coalesce(p_text, ''))) < 1 then perform private.fail('empty'); end if;
  insert into public.request_history (request_id, by_role, kind, text)
  select q.id, 'admin', 'note', btrim(p_text) from public.requests q where q.id = p_id;
  if not found then perform private.fail('no_request', p_id); end if;
end $$;

-- staff open a request: it is seen, and the client's change since (client_edit) with it (admin.js select)
create function public.gc_mark_seen(p_id text) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare
  r public.requests;
begin
  perform private.require_admin();
  update public.requests q set seen = true, client_edit = null
   where q.id = p_id and (not q.seen or q.client_edit is not null)
  returning * into r;
  if not found then
    select * into r from public.requests q where q.id = p_id;
    if not found then perform private.fail('no_request', p_id); end if;
  end if;
  return r;
end $$;

-- close a thread with a last word to the client (asks.close): the word first, while the thread still takes words
create function private.close_thread(p_id text, p_status text, p_text text, p_by text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.messages (thread_id, by_role, text, end_status) values (p_id, p_by, coalesce(p_text, ''), p_status);
  update public.threads t set status = p_status, closed_at = now() where t.id = p_id;
end $$;

-- one step after the confirmation (store.step): the step, the news to the client, the history,
-- and the client's open message about it answered (whoever opened it). Only the next step, once: a second
-- marking is refused (gc:step_done / gc:step_order) and tells nobody anything. The words come from gc-core.js.
create function public.gc_mark_step(p_id text, p_step text, p_title text, p_body text, p_note text default '',
                                    p_at timestamptz default null, p_pay_method text default null,
                                    p_pay_amount integer default null, p_done text default null,
                                    p_version integer default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r        public.requests;
  v_at     timestamptz := coalesce(p_at, now());
  v_pos    integer := array_position(private.step_list(), p_step);
  v_news   text;
  v_thread text;
begin
  perform private.require_admin();
  if v_pos is null then perform private.fail('bad_step'); end if;
  select * into r from public.requests q where q.id = p_id for update;
  if not found then perform private.fail('no_request', p_id); end if;
  perform private.check_version(r, p_version);
  if r.status <> 'confirmed' then perform private.fail('not_confirmed'); end if;
  if exists (select 1 from public.request_steps s where s.request_id = r.id and s.step = p_step) then
    perform private.fail('step_done');
  end if;
  if (select count(*) from public.request_steps s
       where s.request_id = r.id and array_position(private.step_list(), s.step) < v_pos) < v_pos - 1 then
    perform private.fail('step_order');
  end if;

  insert into public.news (kind, to_phone, request_id, title, body)
  values (case when p_step = 'planted' then 'planting' else 'step' end, r.phone, r.id, p_title,
          case when coalesce(btrim(p_note), '') <> '' then p_body || E'\n\n' || btrim(p_note) else p_body end)
  returning id into v_news;

  if p_step in ('signed', 'paid') then
    select t.id into v_thread from public.threads t
     where t.request_id = r.id and t.status = 'open'
       and t.kind = case p_step when 'signed' then 'sign' else 'paid' end
     limit 1;
  end if;

  insert into public.request_steps (request_id, step, at, note, pay_method, pay_amount, news_id, thread_id)
  values (r.id, p_step, v_at, coalesce(btrim(p_note), ''),
          case when p_step = 'paid' then p_pay_method end, case when p_step = 'paid' then p_pay_amount end, v_news, v_thread);

  insert into public.request_history (request_id, by_role, kind, step, text, note, news_id, reason)
  values (r.id, 'admin', 'step', p_step, coalesce(nullif(p_done, ''), private.step_done(p_step)), coalesce(btrim(p_note), ''),
          v_news, case when p_step = 'paid' then private.pay_text(p_pay_method, p_pay_amount) else '' end);

  if v_thread is not null then
    perform private.close_thread(v_thread, 'done', p_title, 'admin');
  end if;

  return jsonb_build_object('news_id', v_news, 'thread_id', v_thread, 'at', v_at);
end $$;

-- a step marked by mistake (store.unstep): the last one undone, its news taken back, and the client's message it had
-- answered open again, without that answer (unless another one of that kind is open on the request meanwhile)
create function public.gc_unstep(p_id text, p_version integer default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  r public.requests;
  s public.request_steps;
  t public.threads;
begin
  perform private.require_admin();
  select * into r from public.requests q where q.id = p_id for update;
  if not found then perform private.fail('no_request', p_id); end if;
  perform private.check_version(r, p_version);
  select * into s from public.request_steps x
   where x.request_id = p_id order by array_position(private.step_list(), x.step) desc limit 1;
  if not found then
    return null;
  end if;
  delete from public.request_steps x where x.request_id = p_id and x.step = s.step;
  if s.news_id is not null then
    delete from public.news n where n.id = s.news_id;
  end if;
  insert into public.request_history (request_id, by_role, kind, step, undo, text)
  values (p_id, 'admin', 'step', s.step, true, 'رجّعنا «' || private.step_done(s.step) || '»');

  select * into t from public.threads x where x.id = s.thread_id for update;
  if t.id is not null and t.status <> 'open'
     and not exists (select 1 from public.threads y where y.request_id = t.request_id and y.kind = t.kind and y.status = 'open') then
    delete from public.messages m
     where m.id = (select max(z.id) from public.messages z where z.thread_id = t.id) and m.end_status is not null;
    update public.threads x set status = 'open', closed_at = null where x.id = t.id;
  end if;
  return s.step;
end $$;

-- ───────── staff: threads ─────────
-- closing says how it ended (done / no); only an open thread (gc:thread_closed: a button drawn before it closed)
create function public.gc_close_thread(p_id text, p_status text default 'done', p_text text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.threads;
begin
  perform private.require_admin();
  if p_status not in ('done', 'no') then perform private.fail('bad_status'); end if;
  select * into t from public.threads x where x.id = p_id for update;
  if not found then perform private.fail('no_thread', p_id); end if;
  if t.status <> 'open' then perform private.fail('thread_closed', t.status); end if;
  perform private.close_thread(p_id, p_status, p_text, 'admin');
end $$;

-- open a closed thread again (asks.reopen). An appointment, a payment, a change of mode: not while another of that
-- kind is open on the same request → gc:already_open, detail = that thread's id (its own id: it is open already)
create function public.gc_reopen_thread(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t    public.threads;
  twin text;
begin
  perform private.require_admin();
  select * into t from public.threads x where x.id = p_id for update;
  if not found then perform private.fail('no_thread', p_id); end if;
  if t.status = 'open' then perform private.fail('already_open', t.id); end if;
  if t.kind in ('sign', 'paid', 'mode') and t.request_id is not null then
    select y.id into twin from public.threads y
     where y.request_id = t.request_id and y.kind = t.kind and y.status = 'open' limit 1;
    if twin is not null then perform private.fail('already_open', twin); end if;
  end if;
  begin
    update public.threads x set status = 'open', closed_at = null where x.id = p_id;
  exception when unique_violation then
    perform private.fail('already_open');
  end;
end $$;

-- the client asked to change how their share comes (a 'mode' thread): staff approve it. Only an open one, on a
-- request still confirmed, for a mode it does not have yet; the request changes, the history says so (p_changes:
-- the page's worded change, else raw values), and the thread closes with p_text. Otherwise nothing is written:
-- gc:thread_closed, gc:not_confirmed (detail = status), gc:mode (detail = the mode asked).
create function public.gc_approve_mode(p_thread text, p_text text default '', p_changes jsonb default null,
                                       p_version integer default null)
returns public.requests
language plpgsql security definer set search_path = '' as $$
declare
  t    public.threads;
  r    public.requests;
  v_to text;
begin
  perform private.require_admin();
  select * into t from public.threads x where x.id = p_thread for update;
  if not found then perform private.fail('no_thread', p_thread); end if;
  if t.kind <> 'mode' then perform private.fail('bad_kind', t.kind); end if;
  if t.status <> 'open' then perform private.fail('thread_closed', t.status); end if;
  select * into r from public.requests q where q.id = t.request_id for update;
  if not found then perform private.fail('no_request', coalesce(t.request_id, '')); end if;
  perform private.check_version(r, p_version);
  if r.status <> 'confirmed' then perform private.fail('not_confirmed', r.status); end if;
  v_to := coalesce(t.data ->> 'to', '');
  if v_to not in ('receive', 'delegate', 'season') or v_to = r.mode then perform private.fail('mode', v_to); end if;

  insert into public.request_history (request_id, by_role, kind, reason, note, changes)
  values (r.id, 'admin', 'edit', 'الحريف طلب', 'من فضاء الحريف',
          case when jsonb_typeof(p_changes) = 'array' then p_changes
               else jsonb_build_array(jsonb_build_object('k', 'mode', 'from', r.mode, 'to', v_to)) end);
  update public.requests q set mode = v_to where q.id = r.id returning * into r;
  perform private.close_thread(t.id, 'done', p_text, 'admin');
  return r;
end $$;

-- ───────── staff: stop an account (the Edge Function admin-account also bans the sign-in) ─────────
create function public.gc_block_account(p_phone text, p_on boolean, p_reason text default '') returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  p public.profiles;
begin
  perform private.require_admin();
  -- staff sign in by phone like clients, so they have a profile too: never stop a staff account from here
  -- (it would ban their sign-in); take them out of public.admins first
  if p_on and exists (select 1 from public.profiles x join public.admins a on a.user_id = x.id where x.phone = p_phone) then
    perform private.fail('staff_account', p_phone);
  end if;
  update public.profiles x
     set blocked = p_on, blocked_at = case when p_on then now() end,
         blocked_reason = case when p_on then coalesce(p_reason, '') else '' end
   where x.phone = p_phone
  returning * into p;
  if not found then perform private.fail('no_account', p_phone); end if;
  insert into public.account_log (phone, profile_id, by_role, text)
  values (p.phone, p.id, 'admin',
          case when p_on then 'سكّرنا الحساب' || coalesce(nullif(': ' || btrim(p_reason), ': '), '') else 'رجّعنا حلّينا الحساب' end);
  return p;
end $$;

-- ───────── staff: every account, also the ones with no request yet (the clients list) ─────────
-- One row per profile, with what Auth knows (a password chosen? last sign-in) and its requests counted:
-- the requests of its phone or sent from it. requests = 0 means an account that has not ordered yet. staff = a staff
-- member's own account (they sign in by phone too): the clients list leaves those out.
-- Needs auth.users, which no client may read: so a function, and staff only.
create function public.gc_accounts(p_phone text default null)
returns table (id uuid, phone text, name text, email text, gov text, created_by text,
               blocked boolean, blocked_at timestamptz, blocked_reason text, created_at timestamptz,
               last_seen_at timestamptz, last_sign_in_at timestamptz, has_password boolean,
               requests integer, open_requests integer, confirmed_requests integer, last_request_at timestamptz,
               staff boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform private.require_admin();
  return query
  select p.id, p.phone, p.name, p.email, p.gov, p.created_by,
         p.blocked, p.blocked_at, p.blocked_reason, p.created_at,
         p.last_seen_at, u.last_sign_in_at, coalesce(u.encrypted_password, '') <> '',
         coalesce(q.n, 0), coalesce(q.n_open, 0), coalesce(q.n_conf, 0), q.last_at,
         exists (select 1 from public.admins a where a.user_id = p.id)
    from public.profiles p
    left join auth.users u on u.id = p.id
    left join lateral (
      select count(*)::integer as n,
             (count(*) filter (where r.status in ('new', 'review')))::integer as n_open,
             (count(*) filter (where r.status = 'confirmed'))::integer as n_conf,
             max(r.created_at) as last_at
        from public.requests r
       where r.profile_id = p.id or r.phone = p.phone
    ) q on true
   where p_phone is null or p.phone = p_phone
   order by p.created_at desc;
end $$;

-- ───────── for the Edge Functions only ─────────

-- what a phone can do on the sign-in page (accounts.check), for auth-start: the auth user, its password, the
-- profile. Only what picks the state: no name, no request. Reads auth.users, so: service role only.
create function public.gc_auth_state(p_phone text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id',   u.id,
    'confirmed', u.phone_confirmed_at is not null,
    'password',  coalesce(u.encrypted_password, '') <> '',
    'profile',   p.id is not null,
    'blocked',   coalesce(p.blocked, false))
    from (select 1) as one
    left join auth.users u on u.phone = '216' || p_phone
    left join public.profiles p on p.phone = p_phone;
$$;

-- the SMS balance staff see (Edge Function sms-balance; every sent SMS's reply updates it too).
-- WinSMS allows one balance check per 30 s: claim says whether this caller may check now, and marks the try,
-- so a second admin tab, or a reload, reads the last known balance instead of calling WinSMS again.
create function public.gc_sms_balance_claim(p_every interval default '30 seconds') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_due boolean;
  b     private.sms_balance;
begin
  update private.sms_balance s set tried_at = now()
   where s.id and (s.tried_at is null or s.tried_at < now() - p_every);
  v_due := found;
  select * into b from private.sms_balance s where s.id;
  return jsonb_build_object('due', v_due, 'balance', b.balance, 'licence', b.licence,
                            'checked_at', b.checked_at, 'error', b.error);
end $$;

-- a balance read (or a failed check: p_balance null, p_error 'code: message')
create function public.gc_sms_balance_save(p_balance numeric, p_licence text default '', p_error text default '')
returns void
language sql security definer set search_path = '' as $$
  update private.sms_balance s
     set balance    = coalesce(p_balance, s.balance),
         licence    = case when p_balance is not null and coalesce(p_licence, '') <> '' then left(p_licence, 40) else s.licence end,
         checked_at = case when p_balance is not null then now() else s.checked_at end,
         error      = case when p_balance is not null then '' else left(coalesce(p_error, ''), 200) end
   where s.id;
$$;

-- a simple counter limit
create function public.gc_rate_hit(p_key text, p_max integer, p_window interval) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.rate_hits h where h.at < now() - interval '1 day';
  if (select count(*) from private.rate_hits h where h.key = p_key and h.at > now() - p_window) >= p_max then
    return false;
  end if;
  insert into private.rate_hits (key) values (p_key);
  return true;
end $$;

-- ───────── who may call what ─────────
revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;

grant execute on function public.gc_plot(), public.gc_send_request(jsonb, jsonb, uuid[], text), public.gc_request_view(text, uuid)
  to anon, authenticated;
grant execute on function public.gc_me(), public.gc_set_my_name(text), public.gc_open_thread(text, text, text, jsonb),
                          public.gc_request_story(text[]),
                          public.gc_assign_trees(text), public.gc_set_status(text, text, text, text, text, integer),
                          public.gc_edit_request(text, jsonb, jsonb, text, text, jsonb, integer), public.gc_add_note(text, text),
                          public.gc_mark_seen(text),
                          public.gc_mark_step(text, text, text, text, text, timestamptz, text, integer, text, integer),
                          public.gc_unstep(text, integer), public.gc_close_thread(text, text, text), public.gc_reopen_thread(text),
                          public.gc_approve_mode(text, text, jsonb, integer),
                          public.gc_block_account(text, boolean, text), public.gc_accounts(text)
  to authenticated;
grant execute on all functions in schema public to service_role;

-- the helpers the policies and the functions above call with the caller's rights
grant execute on function private.is_admin(), private.my_phone(), private.my_id(), private.owns_request(text),
                          private.owns_thread(text, boolean), private.thread_open(text), private.owns_tree(integer),
                          private.can_read_news(text), private.fail(text, text), private.require_admin()
  to anon, authenticated, service_role;
