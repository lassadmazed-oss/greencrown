// Green Crown · what the Edge Functions share: CORS, JSON replies, the server-side client, the staff check,
// phone numbers, and sending + logging an SMS.
// The secret key lives only here, on Supabase's servers (never in a page, never in the repo).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

const env = (k: string) => Deno.env.get(k) ?? '';

// ───────── HTTP ─────────
const origins = () =>
  (env('ALLOWED_ORIGINS') || env('SITE_URL'))
    .split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean)
    .concat(['http://localhost:3450', 'http://127.0.0.1:3450']);

export const cors = (req: Request): Record<string, string> => {
  const o = req.headers.get('origin') ?? '', list = origins();
  return {
    'Access-Control-Allow-Origin': list.includes(o) ? o : list[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
};

export const reply = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });

// answers the browser's preflight; null for a real request
export const preflight = (req: Request) =>
  req.method === 'OPTIONS' ? new Response('ok', { headers: cors(req) }) : null;

export const body = async (req: Request): Promise<Record<string, unknown>> => {
  try { const v = await req.json(); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
};

// ───────── the server-side client (bypasses RLS: use only after checking who asks) ─────────
// Supabase gives every function SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY. If the project's legacy keys are
// turned off, set the sb_secret_… key as the function secret GC_SECRET_KEY (names starting SUPABASE_ are reserved).
export const db = (): SupabaseClient => {
  const key = env('GC_SECRET_KEY') || env('SUPABASE_SERVICE_ROLE_KEY');
  if (!env('SUPABASE_URL') || !key) throw new Error('server key missing: set GC_SECRET_KEY');
  return createClient(env('SUPABASE_URL'), key, { auth: { persistSession: false, autoRefreshToken: false } });
};

// the staff member calling, from their sign-in token; null if not staff
export const staff = async (req: Request, client = db()): Promise<{ id: string } | null> => {
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!jwt || !jwt.includes('.')) return null;                  // a publishable key is not a sign-in
  const { data, error } = await client.auth.getUser(jwt);
  if (error || !data.user) return null;
  const { data: row } = await client.from('admins').select('user_id').eq('user_id', data.user.id).maybeSingle();
  return row ? { id: data.user.id } : null;
};

// ───────── phones: the site's 8 digits; Auth wants +216 ─────────
export const local8 = (v: unknown): string | null => {
  let d = String(v ?? '').replace(/\D/g, '');
  if (/^00216\d{8}$/.test(d)) d = d.slice(5);
  else if (/^216\d{8}$/.test(d)) d = d.slice(3);
  return /^[2-9]\d{7}$/.test(d) ? d : null;
};
export const e164 = (p8: string) => `+216${p8}`;

const sha = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
    .map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);

// at most `max` calls per key in the window; the key is hashed (no phone or IP kept in clear)
export const allow = async (client: SupabaseClient, key: string, max: number, window: string) => {
  const { data, error } = await client.rpc('gc_rate_hit', { p_key: await sha(key), p_max: max, p_window: window });
  return !error && data === true;
};

// the visitor's address, read like the database's private.client_ip(): Cloudflare's header first (a client cannot
// set it), then x-real-ip, then the first x-forwarded-for entry (a client can forge that one: README §1)
export const ip = (req: Request) =>
  (req.headers.get('cf-connecting-ip') ?? req.headers.get('x-real-ip') ??
   (req.headers.get('x-forwarded-for') ?? '').split(',')[0]).trim() || 'unknown';

// ───────── SMS (WinSMS Pro, API manual V4.0) ─────────
// SMS_ENABLED=true sends for real (every SMS is paid); anything else only logs 'skipped'.
// SMS_ONLY_TO (optional): comma list of 8-digit numbers. While the site is still being tried, real SMS go only to
// these; any other number is logged 'skipped', as with SMS off. Empty = every number: clear it to go live.
// SMS_PROVIDER=winsms. WINSMS_API_URL is the send URL with {key} {from} {to} {text} where the values go:
//   https://www.winsmspro.com/sms/sms/api?action=send-sms&api_key={key}&to={to}&from={from}&sms={text}&response=json
// ({to} = 216XXXXXXXX, no + or 00; {to8} = the 8 digits). WINSMS_SENDER = one of the account's unlocked sender
// names (letters and digits only). The SMS reaches the phone from that name, so every text opens with BRAND.
// WinSMS answers HTTP 200 whether it sent or not: only {"code":"ok"} means sent. Its reply also carries the
// account holder's name and the balance, so it is never stored: only `reference`, or `code: message` on failure.
export const BRAND = 'التاج الأخضر';
export type Sent = {
  status: 'sent' | 'failed' | 'skipped'; provider: string; ref: string; error: string;
  balance?: number | null; licence?: string;                  // from a 'sent' reply, kept apart from the log
};

const winsms = () => {
  const tpl = env('WINSMS_API_URL'), key = env('WINSMS_API_KEY');
  return { tpl, key, base: tpl.split('?')[0], scrub: (s: string) => (key ? s.replaceAll(key, '***') : s) };
};

// WinSMS's JSON, or null (an HTML error page, a proxy…: never kept)
const winsmsJson = async (res: Response): Promise<Record<string, unknown> | null> => {
  try { const j = JSON.parse(await res.text()); return j && typeof j === 'object' ? j : null; } catch { return null; }
};
// '1234', '1 234', '1,234' (thousands) or '12,5' (decimal comma) → a number; anything else → null
const num = (v: unknown) => {
  let s = String(v ?? '').replace(/\s/g, '');
  s = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replaceAll(',', '') : s.replace(',', '.');
  const n = Number(s);
  return s !== '' && Number.isFinite(n) ? n : null;
};
// WinSMS's failure codes (manual V4.0), for the log
const WINSMS_CODES: Record<string, string> = {
  '102': 'authentication failed (API key)', '105': 'invalid phone number', '106': 'balance or coverage',
  '108': 'invalid sender', '429': 'rate limit', '555': 'licence ended',
};
const winsmsError = (j: Record<string, unknown> | null, scrub: (s: string) => string, http: number) => {
  if (!j) return `HTTP ${http}: no JSON reply`;
  const code = String(j.code ?? '?'), msg = String(j.message ?? '') || WINSMS_CODES[code] || '';
  return scrub(`${code}: ${msg}`).slice(0, 200);
};

export const sendSms = async (p8: string, text: string): Promise<Sent> => {
  const provider = env('SMS_PROVIDER') || 'winsms';
  if (env('SMS_ENABLED') !== 'true') return { status: 'skipped', provider, ref: '', error: 'SMS_ENABLED is not true' };
  const only = env('SMS_ONLY_TO').split(',').map((s) => local8(s)).filter(Boolean);
  if (only.length && !only.includes(p8)) return { status: 'skipped', provider, ref: '', error: 'not in SMS_ONLY_TO' };
  if (provider !== 'winsms') return { status: 'failed', provider, ref: '', error: `unknown SMS_PROVIDER ${provider}` };
  const { tpl, key, scrub } = winsms(), from = env('WINSMS_SENDER');
  if (!tpl || !key || !from) return { status: 'failed', provider, ref: '', error: 'WINSMS_API_URL, WINSMS_API_KEY or WINSMS_SENDER not set' };
  const url = tpl
    .replaceAll('{key}', encodeURIComponent(key)).replaceAll('{from}', encodeURIComponent(from))
    .replaceAll('{to}', `216${p8}`).replaceAll('{to8}', p8).replaceAll('{text}', encodeURIComponent(text));
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    const j = await winsmsJson(res);
    if (res.ok && j && String(j.code) === 'ok') {
      return {
        status: 'sent', provider, ref: scrub(String(j.reference ?? '')).slice(0, 120), error: '',
        balance: num(j.balance), licence: String(j.licence ?? '').slice(0, 40),
      };
    }
    return { status: 'failed', provider, ref: '', error: winsmsError(j, scrub, res.status) };
  } catch (e) {
    return { status: 'failed', provider, ref: '', error: scrub(String(e)).slice(0, 200) };
  }
};

// the SMS account's balance (WinSMS: one check per 30 s at most; the caller spaces them, see sms-balance)
export const smsBalance = async (): Promise<{ balance: number | null; licence: string; error: string }> => {
  const { base, key, scrub } = winsms();
  if (!base || !key) return { balance: null, licence: '', error: 'WINSMS_API_URL or WINSMS_API_KEY not set' };
  try {
    const res = await fetch(`${base}?action=check-balance&api_key=${encodeURIComponent(key)}&response=json`,
      { signal: AbortSignal.timeout(10_000) });
    const j = await winsmsJson(res);
    const balance = j ? num(j.balance) : null;
    return balance === null
      ? { balance: null, licence: '', error: winsmsError(j, scrub, res.status) }
      : { balance, licence: String(j?.licence ?? '').slice(0, 40), error: '' };
  } catch (e) {
    return { balance: null, licence: '', error: scrub(String(e)).slice(0, 200) };
  }
};

// ───────── SMS length: what the operator bills ─────────
// GSM-7 text: 160 characters in one SMS, 153 a part after that. Anything else (Arabic) is unicode: 70, then 67.
const GSM = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXT = '^{}\\[~]|€';
export const smsParts = (text: string) => {
  let gsm = 0;
  for (const ch of text) {
    if (GSM.includes(ch)) gsm += 1;
    else if (GSM_EXT.includes(ch)) gsm += 2;
    else { const n = text.length; return n <= 70 ? 1 : Math.ceil(n / 67); }   // UCS-2 counts UTF-16 units
  }
  return gsm <= 160 ? 1 : Math.ceil(gsm / 153);
};

// every SMS opens with the brand: the phone shows the sender name, not «التاج الأخضر»
export const branded = (text: string) => (text.startsWith(BRAND) ? text : `${BRAND}: ${text}`);

// the kinds of GC.sms (SMS_KINDS in gc-core.js), plus news
export const SMS_KINDS = ['code', 'account', 'confirmed', 'contract', 'signed', 'paid', 'planted', 'news', 'other'] as const;
export type SmsKind = typeof SMS_KINDS[number];
type LogRow = { phone: string; kind: SmsKind; by?: 'admin' | 'system'; request_id?: string | null; news_id?: string | null };

// sends (brand first) and writes the line in sms_log; a sign-in code's text is never written (its line says only
// that one went out). A 'sent' reply's balance updates the balance staff see, at no extra call to WinSMS.
export const smsAndLog = async (client: SupabaseClient, row: LogRow, text: string): Promise<Sent> => {
  const body = branded(text);
  const r = await sendSms(row.phone, body);
  await client.from('sms_log').insert({
    phone: row.phone, kind: row.kind, by_role: row.by ?? 'admin', request_id: row.request_id ?? null, news_id: row.news_id ?? null,
    provider: r.provider, status: r.status, provider_ref: r.ref, error: r.error, body: row.kind === 'code' ? '' : body,
  });
  if (r.status === 'sent' && r.balance != null) {
    await client.rpc('gc_sms_balance_save', { p_balance: r.balance, p_licence: r.licence ?? '', p_error: '' });
  }
  return r;
};

// a short text from a staff page: one line or a few, never empty, at most 3 SMS long once branded
// (3 parts = 201 Arabic characters; gc-core.js's SMS_TEXT keeps to 2)
export const smsText = (v: unknown) => {
  const t = String(v ?? '').replace(/\r/g, '').trim();
  return t.length >= 3 && smsParts(branded(t)) <= 3 ? t : null;
};

// Cloudflare Turnstile, when TURNSTILE_SECRET_KEY is set: the page sends the widget's token as `captcha`
export const humanOk = async (req: Request, token: unknown) => {
  const secret = env('TURNSTILE_SECRET_KEY');
  if (!secret) return true;
  if (typeof token !== 'string' || !token) return false;
  const form = new URLSearchParams({ secret, response: token, remoteip: ip(req) });
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form, signal: AbortSignal.timeout(8_000) });
    return (await res.json()).success === true;
  } catch {
    return false;
  }
};

export const siteUrl = () => (env('SITE_URL') || 'http://localhost:3450').replace(/\/$/, '');
