// Green Crown · sms-hook: Supabase Auth's "Send SMS" hook, so the sign-in code goes out through WinSMS
// (a Tunisian sender Supabase does not have built in). Only needed if you choose WinSMS; with a built-in
// provider (Twilio, Vonage, MessageBird, Textlocal) set in the dashboard, do not deploy or enable this.
// Dashboard → Authentication → Hooks → Send SMS → HTTPS → this function's URL; copy the secret it shows
// (v1,whsec_…) into the function secret SEND_SMS_HOOK_SECRET. Auth signs every call; anything unsigned is refused.
// The code is never written anywhere: sms_log keeps only that a code was sent, and whether it went out.
import { Webhook } from 'npm:standardwebhooks@1.0.0';
import { allow, BRAND, db, local8, smsAndLog } from '../_shared/gc.ts';

const fail = (code: number, message: string) =>
  new Response(JSON.stringify({ error: { http_code: code, message } }), { status: code, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return fail(405, 'method');
  const secret = (Deno.env.get('SEND_SMS_HOOK_SECRET') ?? '').replace('v1,whsec_', '');
  if (!secret) return fail(500, 'hook secret not set');

  const payload = await req.text();
  let data: { user?: { phone?: string }; sms?: { otp?: string } };
  try {
    data = new Webhook(secret).verify(payload, Object.fromEntries(req.headers)) as typeof data;
  } catch {
    return fail(401, 'bad signature');
  }

  const phone = local8(data.user?.phone), otp = String(data.sms?.otp ?? '');
  if (!phone || !/^\d{4,10}$/.test(otp)) return fail(400, 'bad payload');

  const client = db();
  // on top of Auth's own limits (dashboard → Auth → Rate Limits): at most 5 codes per phone per hour (GC.OTP.hour)
  if (!(await allow(client, `otp:${phone}`, 5, '1 hour'))) return fail(429, 'too many codes for this phone');

  // the words of gc-core.js (SMS_TEXT.code): brand first (the phone shows the sender name, AGRIZED), and one
  // unicode SMS (≤ 70 characters: 62 with a 6-digit code, so one credit). Valid 10 minutes, as set in the dashboard.
  const r = await smsAndLog(client, { phone, kind: 'code', by: 'system' },
    `${BRAND}: الكود متاعك ${otp}. صالح 10 دقايق، ما تعطيه لحد.`);
  if (r.status !== 'sent') return fail(503, r.status === 'skipped' ? 'SMS is off (SMS_ENABLED)' : 'SMS not sent');
  return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
});
