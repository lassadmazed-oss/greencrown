// Green Crown · sms-balance: the SMS account's balance for the admin pages («رصيد SMS»), staff only.
// POST {} with the staff sign-in → { balance, licence, checked_at, low, error }
//   balance     the last known number of SMS credits (null until a first check or a sent SMS)
//   low         balance under SMS_LOW_BALANCE (default 500): the page warns
//   error       the last check's failure, 'code: message' (e.g. '102: …' = wrong API key)
// WinSMS allows one balance check per 30 s, so the database hands out one try per 30 s for everybody; other
// calls get the last known balance. Every sent SMS's reply also carries the balance, which updates it for free.
// The reply from WinSMS is never passed on as is: it holds the account holder's name.
import { body, db, preflight, reply, smsBalance, staff } from '../_shared/gc.ts';

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return reply(req, { error: 'method' }, 405);
  await body(req);

  const client = db();
  if (!(await staff(req, client))) return reply(req, { error: 'staff_only' }, 403);

  const { data: c, error } = await client.rpc('gc_sms_balance_claim', { p_every: '30 seconds' });
  if (error || !c) {
    console.error('sms-balance claim', error?.message);
    return reply(req, { error: 'error' }, 500);
  }
  let { balance, licence, checked_at, error: last } = c as {
    balance: number | null; licence: string; checked_at: string | null; error: string; due: boolean;
  };
  if ((c as { due: boolean }).due) {
    const b = await smsBalance();
    await client.rpc('gc_sms_balance_save', { p_balance: b.balance, p_licence: b.licence, p_error: b.error });
    if (b.balance !== null) {
      balance = b.balance; licence = b.licence || licence; checked_at = new Date().toISOString(); last = '';
    } else {
      last = b.error;
    }
  }

  const floor = Number(Deno.env.get('SMS_LOW_BALANCE') ?? '') || 500;
  return reply(req, {
    balance: balance ?? null, licence: licence ?? '', checked_at: checked_at ?? null,
    low: balance != null && Number(balance) < floor, error: last ?? '',
  });
});
