// Green Crown · admin-account: what staff do to a client's account that needs the secret key.
// Called from the admin pages with the staff member's sign-in (supabase.functions.invoke sends it).
// POST { action: 'open', phone, text? }     accounts.openFor: makes the account of a phone with a confirmed
//                                           request (no password yet: the client 'claim's it with an SMS
//                                           code) and texts them that it is ready: `text` is gc-core.js's
//                                           SMS_TEXT.account; send notify: false to skip the SMS.
// POST { action: 'block', phone, on, reason? }  accounts.block: stops (or restores) the account, and bans
//                                           (or unbans) its sign-in. Data access stops at once (RLS reads
//                                           profiles.blocked); the ban stops new sign-ins and token refresh.
import { BRAND, body, db, e164, local8, preflight, reply, siteUrl, smsAndLog, smsText, staff } from '../_shared/gc.ts';

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return reply(req, { error: 'method' }, 405);

  const client = db();
  const me = await staff(req, client);
  if (!me) return reply(req, { error: 'staff_only' }, 403);

  const b = await body(req);
  const phone = local8(b.phone);
  if (!phone) return reply(req, { error: 'bad_phone' }, 400);

  if (b.action === 'open') {
    const { data: prof } = await client.from('profiles').select('id').eq('phone', phone).maybeSingle();
    if (prof) return reply(req, { state: 'exists' });
    const { data: ok } = await client.from('requests').select('id').eq('phone', phone).eq('status', 'confirmed').limit(1);
    if (!ok?.length) return reply(req, { error: 'no_confirmed' }, 409);

    const meta = { created_by: 'admin', opened_by: me.id };
    const made = await client.auth.admin.createUser({ phone: e164(phone), phone_confirm: true, app_metadata: meta });
    if (made.error) {
      // the client began opening their own account on the site and stopped before the SMS code: auth-start left
      // an unconfirmed user on that phone. Take it over: mark it ours first, then confirm the phone, so the
      // profile trigger (on phone_confirmed_at) sees created_by = admin and names the profile from the request.
      const { data: s } = await client.rpc('gc_auth_state', { p_phone: phone });
      const id = s?.user_id && !s.confirmed && !s.profile ? String(s.user_id) : '';
      const step1 = id ? await client.auth.admin.updateUserById(id, { app_metadata: meta }) : null;
      const step2 = step1 && !step1.error ? await client.auth.admin.updateUserById(id, { phone_confirm: true }) : null;
      if (!step2 || step2.error) {
        console.error('admin-account createUser', made.error.message, step1?.error?.message ?? '', step2?.error?.message ?? '');
        return reply(req, { error: 'create_failed' }, 500);
      }
    }
    let sms = null;
    if (b.notify !== false) {
      const text = smsText(b.text) ??
        `${BRAND}: حسابك حاضر. ادخل لـ«فضاءك» برقمك هذا، يوصلك كود وتختار كلمة سرّ. ${siteUrl()}/account/`;
      sms = (await smsAndLog(client, { phone, kind: 'account', request_id: ok[0].id }, text)).status;
    }
    return reply(req, { state: 'opened', sms });
  }

  if (b.action === 'block') {
    const on = b.on === true;
    const { data: prof, error } = await client.rpc('gc_block_account', {
      p_phone: phone, p_on: on, p_reason: typeof b.reason === 'string' ? b.reason.slice(0, 200) : '',
    });
    if (error || !prof) return reply(req, { error: error?.message ?? 'no_account' }, 404);
    const ban = await client.auth.admin.updateUserById((prof as { id: string }).id, { ban_duration: on ? '876000h' : 'none' });
    if (ban.error) console.error('admin-account ban', ban.error.message);
    return reply(req, { state: on ? 'blocked' : 'open', banned: !ban.error && on });
  }

  return reply(req, { error: 'bad_action' }, 400);
});
