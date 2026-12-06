-- Green Crown · the password a client chose, kept on their account (profiles.has_password).
-- Supabase Auth gives every user it creates a random password hash of its own, one nobody knows. So «the user has
-- a password hash» says nothing: every account looked like one with a chosen password (sign-in state 'login', and
-- «has a password» in the staff list), and an account we opened, or one whose owner stopped before choosing a
-- password, never got the way in by SMS code ('claim'). A password is chosen only by an update of auth.users
-- (auth.updateUser, after an SMS code): from now on that update marks the account.

-- 1. the mark. Staff and the server set it; a client cannot (the guard trigger keeps every other column from them).
alter table public.profiles add column has_password boolean not null default false;
comment on column public.profiles.has_password is
  'A password the client chose after an SMS code (set by gc_on_auth_password). The random hash Supabase Auth gives every new user does not count.';

-- 2. the accounts that chose one already: their log says so
update public.profiles p
   set has_password = true
 where exists (select 1 from public.account_log l
                where l.profile_id = p.id
                  and l.text in ('دخل أوّل مرّة بكود SMS، واختار كلمة السرّ', 'بدّل كلمة السرّ بكود SMS'));

-- 3. a password chosen or changed: in the account's log (the first one said as the first), and the account marked
create or replace function private.on_auth_password() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  p public.profiles;
begin
  if new.encrypted_password is distinct from old.encrypted_password and coalesce(new.encrypted_password, '') <> '' then
    select * into p from public.profiles q where q.id = new.id;
    if found then
      insert into public.account_log (phone, profile_id, by_role, text)
      values (p.phone, p.id, 'client',
              case when p.has_password then 'بدّل كلمة السرّ بكود SMS'
                   else 'دخل أوّل مرّة بكود SMS، واختار كلمة السرّ' end);
      if not p.has_password then
        update public.profiles q set has_password = true where q.id = p.id;
      end if;
    end if;
  end if;
  return new;
end $$;

-- 4. what a phone can do on the sign-in page (auth-start): 'login' only with a password the client chose
create or replace function public.gc_auth_state(p_phone text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_id',   u.id,
    'confirmed', u.phone_confirmed_at is not null,
    'password',  coalesce(p.has_password, false) and coalesce(u.encrypted_password, '') <> '',
    'profile',   p.id is not null,
    'blocked',   coalesce(p.blocked, false))
    from (select 1) as one
    left join auth.users u on u.phone = '216' || p_phone
    left join public.profiles p on p.phone = p_phone;
$$;

-- 5. the staff list of accounts: «has a password» the same way
create or replace function public.gc_accounts(p_phone text default null)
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
         p.last_seen_at, u.last_sign_in_at, p.has_password and coalesce(u.encrypted_password, '') <> '',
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
