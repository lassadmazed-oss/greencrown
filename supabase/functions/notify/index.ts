// Green Crown · notify: the SMS that tells a client something moved (GC.sms.send for every kind but 'code').
// Three ways in:
//   · staff, about a request: POST { request_id, kind, text } with the staff sign-in. kind is one of
//     confirmed / contract / signed / paid / planted / account; text is what gc-core.js writes (SMS_TEXT).
//     The phone is ALWAYS the request's own: a caller can never text a number of their choosing.
//   · staff, about a news to one client: POST { news_id } (text: the news title + a link to the space).
//   · a Database Webhook on INSERT into public.news (dashboard → Database → Webhooks) with the header
//     x-gc-hook-secret: <NOTIFY_HOOK_SECRET>. Then the page needs no call for news. Choose one way for news.
// News to everyone is never texted (an SMS to every client costs too much). Each news is texted once at most.
import { BRAND, body, db, preflight, reply, siteUrl, type SmsKind, smsAndLog, smsParts, smsText, staff } from '../_shared/gc.ts';

const REQUEST_KINDS = ['confirmed', 'contract', 'signed', 'paid', 'planted', 'account'];

const sameSecret = (a: string, b: string) => {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== 'POST') return reply(req, { error: 'method' }, 405);

  const client = db();
  const hook = sameSecret(req.headers.get('x-gc-hook-secret') ?? '', Deno.env.get('NOTIFY_HOOK_SECRET') ?? '');
  const me = hook ? null : await staff(req, client);
  if (!hook && !me) return reply(req, { error: 'staff_only' }, 403);
  const b = await body(req);

  // ── about a request (staff only) ──
  if (!hook && b.request_id !== undefined) {
    const kind = String(b.kind ?? ''), text = smsText(b.text);
    if (!REQUEST_KINDS.includes(kind)) return reply(req, { error: 'bad_kind' }, 400);
    if (!text) return reply(req, { error: 'bad_text' }, 400);
    const { data: r } = await client.from('requests').select('id, phone, status, confirmed_at').eq('id', String(b.request_id)).maybeSingle();
    if (!r) return reply(req, { error: 'no_request' }, 404);
    const { data: prof } = await client.from('profiles').select('blocked').eq('phone', r.phone).maybeSingle();
    if (prof?.blocked) return reply(req, { status: 'skipped', why: 'blocked' });
    // nothing is texted twice: a step's SMS only while that step is marked, once per marking; the confirmation's only
    // while the request is confirmed, once per confirmation (a second click, a second tab, a retried call)
    if (kind !== 'account') {
      let since: string | null = null;
      if (kind === 'confirmed') {
        if (r.status !== 'confirmed') return reply(req, { status: 'skipped', why: 'not_confirmed' });
        since = r.confirmed_at;
      } else {
        const { data: st } = await client.from('request_steps').select('created_at').eq('request_id', r.id).eq('step', kind).maybeSingle();
        if (!st) return reply(req, { status: 'skipped', why: 'step_not_marked' });
        since = st.created_at;
      }
      const { data: done } = await client.from('sms_log').select('id').eq('request_id', r.id).eq('kind', kind)
        .eq('status', 'sent').gte('at', since ?? '1970-01-01').limit(1);
      if (done?.length) return reply(req, { status: 'skipped', why: 'already_sent' });
    }
    const sent = await smsAndLog(client, { phone: r.phone, kind: kind as SmsKind, request_id: r.id }, text);
    return reply(req, { status: sent.status });
  }

  // ── about a news to one client (staff, or the Database Webhook) ──
  const rec = (b.record ?? null) as { id?: string } | null;      // webhook payload: { type, table, record }
  const id = String(rec?.id ?? b.news_id ?? '');
  if (!/^U-\d{4,}$/.test(id)) return reply(req, { error: 'bad_news_id' }, 400);

  const { data: n } = await client.from('news').select('id, kind, to_phone, request_id, title').eq('id', id).maybeSingle();
  if (!n) return reply(req, { error: 'no_news' }, 404);
  if (!n.to_phone) return reply(req, { status: 'skipped', why: 'to_all' });
  // a step's news (gc_mark_step) has its own SMS, sent with the request's kind and text: never twice
  if (n.request_id && (n.kind === 'step' || n.kind === 'planting')) return reply(req, { status: 'skipped', why: 'step_sms' });
  const { data: prof } = await client.from('profiles').select('blocked').eq('phone', n.to_phone).maybeSingle();
  if (prof?.blocked) return reply(req, { status: 'skipped', why: 'blocked' });
  const { data: done } = await client.from('sms_log').select('id').eq('news_id', n.id).eq('status', 'sent').limit(1);
  if (done?.length) return reply(req, { status: 'skipped', why: 'already_sent' });

  // brand, the title, the link: at most 2 SMS (a long title is shortened)
  const say = (t: string) => `${BRAND}: ${t}\nالتفاصيل في «فضاءك»: ${siteUrl()}/account/`;
  let title = String(n.title).trim();
  while (smsParts(say(title)) > 2 && title.length > 10) title = `${title.slice(0, -2).trimEnd()}…`;
  const sent = await smsAndLog(client, {
    phone: n.to_phone, kind: 'news', by: hook ? 'system' : 'admin', request_id: n.request_id, news_id: n.id,
  }, say(title));
  return reply(req, { status: sent.status });
});
