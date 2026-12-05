// Green Crown · auth-start: the first step of the sign-in page (GC.accounts.check), before any SMS.
// POST { phone, captcha? } → { state }, the states of gc-core.js, and nothing else: no name, no request, nothing
// about the account, since nobody has proven the phone yet.
//   login   → an account with a password: supabase.auth.signInWithPassword({ phone: '+216…', password })
//             (forgotten → the SMS code below, then auth.updateUser({ password }))
//   claim   → an account we opened, no password yet: SMS code, then auth.updateUser({ password })
//   signup  → no account yet (anyone may open one, with or before a request): SMS code, then
//             updateUser({ password }). Once signed in, rpc('gc_me'): a profile with no name (no request on
//             that phone) asks for it, then rpc('gc_set_my_name').
//   blocked → the account is stopped        wait → too many tries; later
// The SMS code, by state:
//   signup        → supabase.auth.resend({ type: 'sms', phone: '+216…' })   (the user made here is unconfirmed;
//                   with sign-ups off, Auth's signInWithOtp refuses an unconfirmed user: "Signups not allowed")
//   login / claim → supabase.auth.signInWithOtp({ phone: '+216…', options: { shouldCreateUser: false } })
// then, both: auth.verifyOtp({ phone, token, type: 'sms' }).
// Supabase Auth sign-ups stay OFF: for 'signup' this function makes the (unconfirmed) user, so codes only go
// to Tunisian mobiles that came through here: rate-limited, and behind Turnstile if TURNSTILE_SECRET_KEY is set.
// The profile appears only once the code proves the phone (database trigger).
import { allow, body, db, e164, humanOk, ip, local8, preflight, reply } from '../_shared/gc.ts';

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return reply(req, { error: 'method' }, 405);

  const b = await body(req);
  const phone = local8(b.phone);
  if (!phone) return reply(req, { state: 'bad_phone' }, 400);

  const client = db();
  if (!(await allow(client, `auth-start:phone:${phone}`, 6, '15 minutes')) ||
      !(await allow(client, `auth-start:ip:${ip(req)}`, 30, '1 hour'))) {
    return reply(req, { state: 'wait' }, 429);
  }
  if (!(await humanOk(req, b.captcha))) return reply(req, { state: 'captcha' }, 403);

  const { data: s, error } = await client.rpc('gc_auth_state', { p_phone: phone });
  if (error || !s) {
    console.error('auth-start state', error?.message);
    return reply(req, { state: 'error' }, 500);
  }

  if (s.profile) {
    if (s.blocked) return reply(req, { state: 'blocked' });
    return reply(req, { state: s.password ? 'login' : 'claim' });
  }

  // no account yet: make sure an auth user exists, so the SMS code can be sent (sign-ups are off)
  if (!s.user_id) {
    const made = await client.auth.admin.createUser({ phone: e164(phone), phone_confirm: false, app_metadata: { created_by: 'client' } });
    if (made.error && !/already|exists|registered/i.test(made.error.message)) {
      console.error('auth-start createUser', made.error.message);
      return reply(req, { state: 'error' }, 500);
    }
  }
  return reply(req, { state: 'signup' });
});
