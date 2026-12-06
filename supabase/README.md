# Green Crown · Supabase backend

The database, rules and server functions that replace the `localStorage` stores in `assets/gc-core.js`.
Live since 6 December 2026 on the project «green crown»: every page runs on it through `assets/gc-live.js` (the plan in section 6, done). `localStorage` is left only as a dev mode on localhost (`localStorage['gc-backend'] = 'local'`, sample data from `dev/gc-samples.js`).

```
supabase/
  migrations/        6 SQL files, applied in name order
    …200000_gc_tables.sql          tables, keys, indexes, updated_at triggers
    …200100_gc_security.sql        helpers, column guards, auth user → profile, RLS on every table, grants
    …200200_gc_functions.sql       the actions (supabase.rpc): order popup (send), request view, plot, trees, steps, threads
    …200300_gc_plot_realtime.sql   the 60-place plot (all free: staff mark the trees really taken) + Realtime publication
    …20261206141000_gc_password_flag.sql  profiles.has_password: a password the client chose (Auth's own random hash is none)
    …20261206150000_gc_prices.sql  the prices staff set (admin «الأسوام»: one row) and the prices each request keeps
  functions/         Edge Functions (Deno): only what needs the secret key or an SMS
    auth-start/  admin-account/  notify/  sms-hook/  sms-balance/  _shared/gc.ts
  seed.sql           the site's demo data (9 requests, Karim's account to claim, 3 news, 3 SMS), LOCAL or staging only
  checks/            314 rule checks (278 SQL + 32 on the prices + 4 with two connections at once) on a plain local Postgres (no Docker): bash supabase/checks/run.sh
  config.toml        CLI settings for the functions (verify_jwt off: each checks its caller itself)
```

## 1. How `window.GC` maps onto the tables

| GC store (localStorage key) | Tables | Notes |
|---|---|---|
| `store` (`gc-requests-v1`) | `requests`, `request_history`, `request_steps`, `tree_assignments` | `rec.client.*` and `rec.order.*` are columns of `requests`. `rec.steps.{k}` = one `request_steps` row per step; `rec.pay` = `pay_method`/`pay_amount` on the `paid` row. `rec.history[]` = `request_history` (`by`→`by_role`, `to`→`to_status`, `upd`→`news_id`). `rec.clientEdit` → `client_edit`. New: `confirmed_at`, `token`. |
| `mine` (`gc-mine-v1`) | stays in localStorage | Keeps `{id, token}` pairs. The token is this browser's proof: signed out, the space reads its requests with `gc_request_view(id, token)`, and `gc_send_request` may change one of them while it is editable. |
| `accounts` (`gc-accounts-v1`) | `auth.users` (phone + password) + `profiles`, `account_log`, `tree_names`, `news_reads` | `a.log`→`account_log` (password chosen/changed is logged by a trigger on `auth.users`), `a.names`→`tree_names`, `a.read`→`news_reads`, `a.seen`→`last_seen_at`, `a.blocked`→`blocked`. `a.hash` set or not = `login` / `claim` (Auth's own password). Gone: `salt`, `hash`, `tries`, `waitUntil`, `mustChange`, `out`. A profile exists only once the phone is proven by an SMS code. |
| `sms` log (`gc-sms-v1`), `otp` (`gc-otp-v1`) | `sms_log`; codes are Supabase Auth's | Kinds as `SMS_KINDS`: `code`, `account`, `confirmed`, `contract`, `signed`, `paid`, `planted` (+ `news`). A `code` line never holds the text. Staff read it; only the functions write it. |
| `session` (`gc-session-v1`) | Supabase Auth session | supabase-js keeps it; `gc_me()` says staff or client. |
| `updates` (`gc-updates-v1`) | `news` | `to: 'all'` → `to_phone` null. `at` → `created_at`. |
| `asks` (`gc-asks-v1`) | `threads` + `messages` | `thread[]` → `messages` (`end` → `end_status`); `seen.admin/client` → `admin_seen_at`/`client_seen_at`. No kind `code` (codes come by SMS). |
| `PLOT`, `autoNumbers` | `plot_trees`, `gc_plot()`, `tree_assignments` | Tree numbers are now real and held by one request only. |

Ids keep the site's shape: `GC-01031`, `U-0001`, `Q-0001`. Phones are the 8 local digits everywhere; Auth stores `216XXXXXXXX`.

**Trees.** A request holds trees only while `confirmed`. Confirming runs `private.assign_trees` in the same transaction: a self-pick gets exactly its chosen places on the plot A – E (each must be on the plot, not reserved, not a tree already given, not held by another request, else `gc:tree_taken` and nothing changes); trees **we** choose get numbers **after the plot only** (000461 on, sequential: the plot is for hand-picked trees), stored in `tree_assignments`. Before the confirmation such a request has no numbers; leaving `confirmed` gives them back. Growing or shrinking a confirmed request keeps its lowest numbers (the browser model hands out fresh ones; the result, no number held twice, is the same). An advisory lock runs one allocation at a time, and `tree_assignments.tree_no` is the primary key, so two requests can never hold the same tree.

**Hand-picked places are held from the first send.** A place chosen in a live request (any status but `rejected`, `pick = 'self'`) is held for it in `private.request_picks` (place = primary key), kept by a trigger on `requests`, so it holds for every write path, staff and direct SQL too. Another request naming that place is refused with `gc:tree_taken`, detail = the clashing places (`'7,9'`, place indexes only, never whose). A request's own places never count against it. Rejecting a request lets its places go. `gc_plot()` shows these places as `held` (the form should not offer them).

**Whose request** (`store.belongs` / `theirs`). A request belongs to an account when its contact phone is the account's phone, **or** its owner is that account. The owner is `requests.profile_id` (`rec.owner`): the account signed in when it was sent, or the signed-in account that changed it while it had none; a guest's request has none. Opening an account never changes owners: the requests of that phone are its by their phone (`account = true`, one history line each). Staff correcting a phone keeps the owner. A **guest** (not signed in) may open or change a request only while **no account stands behind it** (no owner, no account on its contact phone) and they sent it: the server's proof is the request's `token`, handed out at creation and kept in `gc-mine`. Once an account stands behind it, `gc_request_view` answers only `{id, sign_in: true}` and a change is `gc:denied`: that account is the way in.

**Several requests per client, each the client's to change until we confirm it.** The popup's one door is `gc_send_request(p_client, p_order, p_tokens, p_id)` (`store.send`). Whatever it refuses writes nothing. In this order, as `store.send`:
1. **blocked** (`gc:blocked`): the account signed in is stopped (it sends nothing, whatever phone it types).
2. **denied** (`gc:denied`): `p_id` given, but no such request or not the caller's. A change **never** turns into a new request.
3. **blocked** (`gc:blocked`): the account of the contact phone typed is stopped (the site shows denied + blocked).
4. **closed** (`gc:closed`, detail = its status): `p_id` is the caller's but not editable. **Editable** = status `new` or `review` **and never confirmed**: `requests.first_confirmed_at` is stamped the first time it is confirmed and never cleared, so a request confirmed once stays locked for the client for good, even back in `review`. `request_json` returns `editable`.
5. **clash** (`gc:tree_taken`, detail `'7,9'`): a hand-picked place is reserved, a tree already given, or held by another live request.
6. **full** (`gc:too_many_open`), for a new request only: the sender already has **3 waiting** (`new` / `review`). Signed in: the requests their account owns, or that carry its phone and were sent from this browser (their token is in `p_tokens`); what strangers type under their number never counts against them. A guest: the requests of the phone typed (on it, or owned by its account).
7. Also: `too_many_today` (5 new a day per phone or account; 20 changes a day per request) and `busy` (detail `ip`: a guest's IP sent 10 in an hour or 30 in a day, kept for a day as a hash; detail empty: 100 site-wide in 10 minutes).

Otherwise: **no `p_id`** → always a **new** request (owner = the account signed in, or none). **`p_id` the caller's and editable** → that request changes, whatever phone is typed (a mistyped phone can be corrected: `changes` then holds `k: 'phone'`); signed in, the caller becomes its owner if it had none. A change writes the request, `client_edit` = now, and one history line `{by_role: 'client', kind: 'edit', changes: [{k, from, to}]}` with raw values (`GC.FIELDS[k].v` formats them). The same thing sent twice writes nothing (`edited: true`, `changes: []`). Two sends at once: a lock per phone (sorted) keeps the 3-waiting count exact; two requests choosing the same place at once → the place's primary key makes the second wait, then `gc:tree_taken` (both checked with two connections in `run.sh`).

**The guests' IP.** `private.client_ip()` reads the API's `request.headers`: `cf-connecting-ip`, else `x-real-ip`, else the first `x-forwarded-for` entry. Supabase's own guide uses the first `x-forwarded-for` entry, which a client can forge by sending its own header. Checked on the live project (6 December 2026, a throwaway function returning `current_setting('request.headers', true)`, then dropped): Cloudflare sets `cf-connecting-ip` (a request that sends its own gets refused, «error code: 1000»), `x-real-ip` is absent, and the first `x-forwarded-for` entry is whatever the client sent. `private.client_ip()` and `ip()` in `_shared/gc.ts` read `cf-connecting-ip` first, so the IP limit holds. A per-device limit cannot be enforced by the server: a browser can always drop its storage. The real guard for guests would be Turnstile on the send, which needs the send to go through an Edge Function (not done).

**The admin's moves** (`store.move` → `gc_set_status`), and no others (`gc:bad_move`, detail = the status now): to `review` from `new` or `rejected`, or from `confirmed` only while **no step** is marked (else `gc:undo_steps_first`: take the steps back one by one with `gc_unstep`); to `confirmed` or `rejected` only from `new` or `review`. Never back to `new` (`gc:bad_status`). A rejected request that comes back may have lost hand-picked places to another request meanwhile: they are replaced by the nearest free ones, or, with too few left, the choice goes back to us (`pick = 'auto'`), with one history line (reason «توفّر الشجر», raw changes). Opening a request clears `client_edit` (`gc_mark_seen`, or any status change). No SMS goes out for a client's change.

**Staff act on the request as they saw it.** `requests.version` goes up whenever its status, order, client or steps change (not when it is opened). `gc_set_status`, `gc_edit_request`, `gc_mark_step`, `gc_unstep` and `gc_approve_mode` take `p_version` = the version the page read; a different one → `gc:stale` (detail = the version now), nothing written. Null skips the check (direct SQL); the admin pages always pass it.

**Steps** (`contract → signed → paid → planted`): only the next one, once (`gc:step_order`, `gc:step_done`; a refused marking tells nobody anything). Marking `signed` / `paid` answers and closes the open `sign` / `paid` message of that request, whoever opened it, and remembers it (`request_steps.thread_id`); `gc_unstep` takes back the last step, its news, and opens that message again without its answer (unless another of its kind is open on the request). `notify` texts a step only while it is marked and once per marking, the confirmation only while confirmed and once per confirmation.

**Messages** (`threads`): `sign` only when the next step is `signed`, `paid` only when it is `paid`, `mode` only on a `confirmed` request (`gc:wrong_step` with the next step in the detail, `gc:not_confirmed`); only on the client's own request (`gc:no_request`); **one open `sign` / `paid` / `mode` per request, whoever opens it** (`gc:already_open`, also a unique index). Words and closing only on an open message, staff's too (`gc:thread_closed`). Reopening: refused while it is open, or while another of its kind is open on that request (`gc:already_open`, detail = the open one's id). A change of mode is approved with `gc_approve_mode(p_thread, p_text, p_changes)`: only an open `mode` message, on a request still `confirmed`, for a mode it does not have (`gc:mode`); the request changes, the history says so, the message closes. The appointment that stands is the newest `sign` message not refused (`status <> 'no'`), open or closed: the page computes it from the threads.

**A client sees** the requests that belong to their account (rule above), and the news and messages about each of them, also one sent under another contact phone: `news` by `to_phone` or `request_id`, `threads` by `phone` or `request_id`.

- Old data: several waiting requests on one phone are fine. Before importing old requests, set `first_confirmed_at` on any that were ever confirmed, set `profile_id` only to the account that sent each one (not the account of its phone), and check no two live self-picks share a place (the import fails on `request_picks` otherwise): `select p, array_agg(id) from public.requests, unnest(picked) p where pick = 'self' and status <> 'rejected' group by p having count(*) > 1;`

**Accounts first.** Anyone can open an account up front, with no request: sign-up = phone + SMS code + password, login = phone + password (`auth-start` → `signup` / `login`). The profile is made once the code proves the phone. **Its name is the one the person types**: a profile the client opens starts with no name, `gc_me()` returns `name_hint` (the name on the main request of that phone) only after the phone is proven, to pre-fill the box, and `gc_set_my_name` saves what they typed. A profile staff open takes the request's name. A stopped account can neither sign in (`admin-account` bans it in Auth) nor send (`gc:blocked`), and RLS reads nothing for it from the moment it is stopped.

A signed-in client with no request reads their profile, the news to everyone and an empty list of requests, steps and trees. Staff list every account, the ones with no request too, with `rpc('gc_accounts')`: one row per profile with `requests`, `open_requests`, `confirmed_requests` (on its phone or owned by it), `last_request_at`, `has_password` (`a.hash`), `last_sign_in_at` (filter `requests = 0` for "signed up, not ordered yet"; `p_phone` for one).

## 2. Who may do what (RLS)

Every table has Row Level Security on. Staff = a row in `public.admins`.

| | anon (public site) | client (signed in by phone) | staff |
|---|---|---|---|
| requests | nothing directly; `gc_send_request` (new, or change one with its token while editable and no account stands behind it), `gc_request_view(id, token)`, `gc_plot()` | **read** the rows of own phone or owned by own account (`profile_id`); `gc_send_request` (a new one is owned by the account; changes own editable request with no token) | all; `gc_accounts()` lists every account |
| request_steps, tree_assignments | — | **read** own | all |
| request_history | — | — (holds internal notes: the table reads empty); the story of own requests through `gc_request_story(p_ids)`, without staff notes or internal words | all |
| profiles | — | read own; update **only** `email`, `gov`, `last_seen_at`; `name` once, while empty (`gc_set_my_name`) | all |
| news | — | read news to all, to own phone, or about an own request | all |
| news_reads, tree_names | — | own rows (a tree name only for an own tree) | all |
| threads | — | read own, and the ones about an own request; open one (`gc_open_thread`, always `open`); change only `data`, `client_seen_at` | all (words and closing only while open) |
| messages | — | read those threads; write in them while **open**, always as `client`, never a closing message | all, only in open threads |
| account_log, plot_trees, admins | — | — (own `admins` row only) | all (`admins`: read; add staff by SQL) |
| sms_log | — | — | read (functions write it) |
| prices (one row) | `gc_prices()` | read; `gc_prices()` | read; change **only** through `gc_set_prices(term10, term20, care)` (whole dinars; the two terms 1–100 000, the care 0–100 000, else `gc:bad_prices`) |

How it holds:
- **Rows**: policies compare `requests.phone` / `threads.phone` with `private.my_phone()` = the phone of `auth.uid()`'s profile, and `requests.profile_id` with `private.my_id()` = that profile's id; both are null when the profile is blocked, so blocking cuts every read at once. A client with no request yet simply matches no request row.
- **Columns**: RLS can't restrict columns, so the `a_guard` triggers refuse any client change outside the listed columns. Clients have no write path to `requests`, steps, trees, news or history at all. Status, steps, payment and trees change only through staff functions (`gc_set_status`, `gc_mark_step`, …), which start with `require_admin()`.
- **Inserts**: a client's new thread or message gets its id, phone, time, author and state from triggers, whatever was sent.
- **Public**: anon has no table grants. Its three functions validate like the form does (name, phone `^[2-9]\d{7}$`, e-mail, governorate = one of `GC.GOVS` or «برّا تونس», qty 1–1000, self-pick ≤ 24 free places). They also cap use: 3 waiting requests per sender (section 1), a guest's IP 10 an hour and 30 a day, 5 new requests a day per phone (or per account, when signed in), 20 client changes a day per request, 100 new requests site-wide per 10 minutes.
- `private.is_admin()` is also true for the service role (Edge Functions) and for direct SQL: a login that is a member of `postgres` with no API claims (migrations, seed, SQL editor, the CLI). The API always sets claims and logs in as `authenticator`, so it can never pass for that.
- Realtime uses the same policies. Known leaks, all small: `auth-start` tells whether a phone has an account and in which state (login / claim / signup / blocked), nothing more; it is rate-limited and can require Turnstile. `gc_send_request`'s `gc:too_many_open` tells that a phone (or its account) has 3 requests waiting, `gc:blocked` that a phone's account is stopped, and `gc:tree_taken` which places are held (never by whom); the popup needs them. `gc:denied` says nothing about whether the request exists. `gc_plot()` shows which places are held, with no names. Realtime DELETE events carry only primary keys.

## 3. Calls that move to supabase-js

| GC call | becomes |
|---|---|
| `store.send({client, order, id})` | `rpc('gc_send_request', {p_client, p_order, p_tokens, p_id: id})` → `{id, token, created, edited, changes, request}` (`edited` = the request named by `id` was changed; `changes` = what changed, `[]` when sent twice). `p_tokens` = every token in `gc-mine` (signed in, none are needed for one's own; they also count toward the 3). Then `mine.add({id, token})` for a new one. Errors map onto the result: `gc:denied` → `{denied: true, rec: null}`; `gc:blocked` → `{denied: true, blocked: true, rec: null}`; `gc:closed` (detail = status) → `{closed: true, rec}`, then reload that request; `gc:tree_taken` (detail `'7,9'`) → `{clash: [7, 9], rec: null}`, then reload `gc_plot`; `gc:too_many_open` → `{full: true, rec: null}`; `gc:busy` / `gc:too_many_today` → try later. Same call signed in or out |
| `store.canEdit(r)` | `request.editable` from `gc_send_request` / `gc_request_view`, or computed from the row: `status` in (`new`, `review`) and `first_confirmed_at` is null |
| `store.isOpen(r)` / `waiting(phone)` / `over(phone)` / `MAX_OPEN` | from the cache: `status` `new` or `review`; `belongs` = its `phone`, or its owner (`profile_id` = the account's id). RLS returns both to the signed-in client. `MAX_OPEN` = 3 is the server's limit too, counted as `over`. Signed out, the cache holds only the `gc-mine` requests read with `gc_request_view` |
| `store.openOf(phone)` | from the cache, as today (the newest editable request of that phone or account) |
| `store.held(except)` | `rpc('gc_plot')` → `held` (another live request chose it); a request's own places come back `held` too, so the popup subtracts the request's own `picked` when changing it |
| `store.create` | gone from the pages: `store.send` with no `id` files a new request |
| `store.all()` / `get` / `ofPhone` | `from('requests').select('*, request_steps(*), request_history(*), tree_assignments(tree_no, place)')` (RLS trims for clients: their `request_history` comes back `[]`), then the cache. Each embed follows the child's one foreign key to `requests` |
| `rec.history` in the client's space (`story`, `journey`, `waitFor`, `orderBox`) | `rpc('gc_request_story', {p_ids})` (null = all their requests) → rows `{request_id, at, by_role, kind, to_status, reason, note, changes, step, undo}` ordered by request and time. No `note` lines; `note` only on a step (the word for the client); `reason` = a step's payment words, or on a status / edit only one of the reasons the space says (`account.js` `WHY`), else `''`; no `text`. Signed-in clients only; staff read the table. Call it again when a request row changes (Realtime: `version` moves with status, order, client and steps) |
| a request in the space, signed out (`request/?id=` now redirects to `account/#home/GC-…`) | `rpc('gc_request_view', {p_id, p_token})` with the token from `gc-mine`: the request while no account stands behind it (`store.theirs`), else `{id, sign_in: true}` (send them to sign in) |
| admin opens a request (`select`: clears `clientEdit`) | new → `rpc('gc_set_status', {p_id, p_to: 'review'})`; otherwise, if `seen` is false or `client_edit` is set, `rpc('gc_mark_seen', {p_id})` |
| `store.move(id, to, entry)` / `canMove` | `rpc('gc_set_status', {p_id, p_to, p_reason, p_note, p_text, p_version})` → the request row (`p_text` = the history line's words, else the default ones). `canMove` as today from the cache (the server refuses the same: `gc:bad_move`, `gc:undo_steps_first`, `gc:bad_status` for `new`); `lost` = the history line with reason «توفّر الشجر» it may add (read it in `request_history`) |
| `store.update(id, fn)` | by the history entry's `kind`: `edit` → `gc_edit_request(p_id, p_client, p_order, p_reason, p_note, p_changes, p_version)`; `note` → `gc_add_note`. `p_version` = `version` of the row the admin saw (`gc:stale` → reload, say it changed). The client keys sent are checked as the order form checks them (`gc:name`, `gc:phone`, `gc:email`, `gc:gov`; `+216` and spaces cleaned); the keys not sent stay |
| `store.step(id, k, {note, at, pay, sms})` | `rpc('gc_mark_step', {p_id, p_step, p_title, p_body, p_note, p_at, p_pay_method, p_pay_amount, p_done, p_version})` → `{news_id, thread_id, at}` (`thread_id` = the client's message it answered and closed, or null). Words from `GC.stepNews`; `p_done` = the history line (else the default «…»). With `sms`, then `notify` `{request_id, kind: k, text: SMS_TEXT[k](r)}` |
| `store.unstep(id)` | `rpc('gc_unstep', {p_id, p_version})` → the step taken back, or null if none; it reopens the message the step had answered |
| the trees of a request | `tree_assignments(tree_no, place)` in the request select (a request holds numbers only while `confirmed`); staff can redo them with `rpc('gc_assign_trees', {p_id})` → the request's `trees` |
| `store.reset()` | not ported (local: `supabase db reset`) |
| `accounts.check(phone)` | `functions.invoke('auth-start', {body: {phone, captcha?}})` → `{state}` only: `login` / `claim` / `signup` / `blocked` / `wait` (/ `captcha` when Turnstile is on and the token is missing or bad). No name, no request, nothing about the account before the phone is proven, so the page cannot greet by name at this step |
| `sms.send(phone, 'code')` | after `auth-start`, by its state. `signup`: `auth.resend({type: 'sms', phone: '+216…'})` (the user `auth-start` made is unconfirmed, and with sign-ups off Auth's `/otp` refuses an unconfirmed user: "Signups not allowed for this instance"; `/resend` does not). `login` / `claim` / forgotten password: `auth.signInWithOtp({phone: '+216…', options: {shouldCreateUser: false}})`. `resend` answers 200 and sends nothing for a phone already confirmed, so never use it for those |
| `sms.verifyCode(phone, code)` → `proof` | `auth.verifyOtp({phone: '+216…', token: code, type: 'sms'})`: the session it returns is the proof |
| `accounts.login(phone, pw)` | `auth.signInWithPassword({phone: '+216…', password})` |
| `accounts.signup(phone, pw, proof, {name})` | in the verifyOtp session: `auth.updateUser({password})`, then `rpc('gc_me')`: `profile.name` is empty, so ask the name, the box pre-filled with `name_hint` (the request's name, only now that the phone is proven), and `rpc('gc_set_my_name', {p_name})` with what they typed |
| `accounts.resetPassword(phone, pw, proof)` (forgotten, or `claim`) | in the verifyOtp session: `auth.updateUser({password})` |
| `accounts.openFor(phone)` | `functions.invoke('admin-account', {body: {action: 'open', phone, text: SMS_TEXT.account(r)}})` → `{state: 'opened', sms: 'sent' \| 'skipped' \| 'failed'}`, `{state: 'exists'}`, or the error `no_confirmed` (409). It also takes over a phone that began opening its own account on the site and stopped before the code. What changes, to re-read: the new profile (`gc_accounts`), its `account_log` line, every request of that phone (`account = true`, not `version`) with one `request_history` line `kind: 'account'` each, and one `sms_log` row |
| `accounts.block(phone, on, why)` | `functions.invoke('admin-account', {body: {action: 'block', phone, on, reason}})` |
| `sms.send(phone, kind, text)` for a request (`confirmed`, `contract`…`planted`) | `functions.invoke('notify', {body: {request_id, kind, text}})`: the phone is always the request's own |
| `sms` log | `from('sms_log').select()` (staff). `provider_ref` = WinSMS's `reference`; `error` = `code: message` |
| «رصيد SMS» on the admin pages (new) | `functions.invoke('sms-balance')` → `{balance, licence, checked_at, low, error}`; warn when `low` (under `SMS_LOW_BALANCE`, default 500) |
| `accounts.update` (e-mail, gov / tree names) | `from('profiles').update({email, gov})` / `from('tree_names').upsert(…)` or `.delete()` |
| `accounts.markRead(phone, ids)` | `from('news_reads').upsert(rows, {ignoreDuplicates: true})` |
| `accounts.all` / `get` | staff list: `rpc('gc_accounts')` (every account, with request counts and `has_password`; `requests = 0` = signed up, not ordered yet; `staff` = a staff member's own account, left out of the clients list). Details: `from('profiles').select('*, account_log(*), tree_names(*), news_reads(news_id), requests(id, status)')` |
| `session.get` / `start` / `end` | `auth.getSession()` + `rpc('gc_me')` / `verifyOtp` / `auth.signOut()` |
| `updates.all` / `forPhone` / `create` / `remove` | `from('news').select()` / `.insert({kind, title, body, to_phone})` / `.delete().eq('id', id)` |
| `asks.create` | `rpc('gc_open_thread', {p_kind, p_text, p_request, p_data})` (`gc:already_open` = `openOf` found one; `sign` / `paid` / `mode` follow the request's step: `gc:wrong_step` with the next step in the detail, `gc:not_confirmed`, `gc:no_request`) |
| `asks.reply(id, by, text)` | `from('messages').insert({thread_id: id, by_role: by, text})` (`gc:thread_closed` on a closed one) |
| `asks.close` / `reopen` | `rpc('gc_close_thread', {p_id, p_status, p_text})` / `rpc('gc_reopen_thread', {p_id})` (`gc:thread_closed`; `gc:already_open` with the open one's id) |
| the admin's «بدّل» on a mode message (admin-hub `d.mode`) | `rpc('gc_approve_mode', {p_thread, p_text, p_changes, p_version})`: changes the request and closes the message in one go (`gc:thread_closed`, `gc:not_confirmed`, `gc:mode` = the page's LATE) |
| `asks.edit` / `seen` | `from('threads').update({data})` / `.update({client_seen_at \| admin_seen_at: now})` |
| `asks.all` / `get` / `forPhone` / `forClient` / `openOf` / `openFor` / `lastFor` / `unread`, `updates.forClient`, `clients()` | `from('threads').select('*, messages(*)')` / `from('news')` (RLS gives a client the ones about their requests too), then computed from the cache as today |
| `PLOT[i].taken` | `rpc('gc_plot')` at load (`taken` = reserved or a tree given; `held` = chosen by hand in a live request: neither may be chosen) |
| events `gc:requests`, `gc:data` | `supabase.channel('gc').on('postgres_changes', {schema: 'public', …})`, then reload and fire the same events |

Errors come back as `gc:<code>` in `error.message` (some with a detail in `error.details`): `phone`, `name`, `name_set`, `email`, `gov`, `qty`, `pick`, `picked`, `order`, `type`, `term`, `mode`, `bad_input`; `denied`, `blocked`, `closed` (status), `tree_taken` (places), `too_many_open`, `too_many_today`, `busy` (`ip` or empty); `bad_status`, `bad_move` (status now), `undo_steps_first`, `stale` (version now), `step_order`, `step_done`, `not_confirmed`, `bad_step`; `already_open` (thread id, from reopen), `wrong_step` (next step), `thread_closed`, `no_thread`, `bad_kind`, `no_request`; `staff_only`, `not_signed_in`, `no_account`, `staff_account` (stopping a staff member's account), `empty` (a note with no words).

Only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` ever go in browser code. The secret key, DB password, DB URL and access token stay in `.env`, used by the CLI and the functions only.

## 4. Order to apply (each step that touches the live project needs the owner's go-ahead)

1. **Check locally** (no Docker needed): `bash supabase/checks/run.sh` against any local Postgres. With Docker: `supabase start` then `supabase db reset` (migrations + seed). (Importing old requests later? First the old-data note in section 1.)
2. `supabase link --project-ref <SUPABASE_PROJECT_REF>` (asks for the DB password from `.env`).
3. `supabase db push`: the 4 migrations. **No `--include-seed`** on the live project: the seed makes a demo account.
   - Postgres 17 (the live project): the checks run on a local 18, and a scan of the SQL finds none of the features added in 15–18 (`merge`, `nulls not distinct`, `any_value`, `json_table`, `uuidv7`, virtual columns…). No extension to enable (`gen_random_uuid`, `md5` are built in; Database Webhooks turn on `pg_net` themselves).
   - Migration 4 adds the 8 live tables to the `supabase_realtime` publication itself. Realtime filters inserts and updates by RLS; a delete reaches every subscriber of that table with only its key (a news id, a message id), never its content.
   - Migration 5 (`…141000_gc_password_flag.sql`, applied 6 December): Supabase Auth gives every user it creates a random password hash, so «`encrypted_password` is set» was true of every account (every one looked like `login`). `profiles.has_password` is set by the password trigger (`auth.updateUser` after an SMS code; the first one is logged as the first) and read by `gc_auth_state` and `gc_accounts`.
   - Migration 6 (`…150000_gc_prices.sql`) came after the first five were applied: on the live project `db push` applies only it. It starts at 50 · 100 · 15 د.ت (one tree for 10 years, for 20 years, its care a year), gives the requests already there those prices (their `updated_at` and `version` stay), and adds `prices` to the publication. A request keeps the prices of the day it was sent (`price_tree`, `care_tree`, in its order as `pt`, `ct`): a change of qty, type or term before the first confirmation takes the day's; confirmed once, they stay, except that another term takes that term's price of the day (trigger `b_prices`, the same rule as `GC.store.priced`).
   - The plot starts with every place free. Trees really taken already: `update public.plot_trees set reserved = true where no in (…);` in the SQL editor.
4. Function secrets: write them in `supabase/functions/.env` (git-ignored), then `supabase secrets set --env-file supabase/functions/.env`:
   `SITE_URL`, `ALLOWED_ORIGINS` (optional, comma list), `SMS_ENABLED` (`false` until ready, every SMS is paid), `SMS_ONLY_TO` (optional: a comma list of 8-digit numbers; while the site is still being tried, real SMS go only to these and the others are logged `skipped`; clear it to go live), `SMS_PROVIDER=winsms`, `WINSMS_API_URL`, `WINSMS_API_KEY`, `WINSMS_SENDER`, `SMS_LOW_BALANCE` (optional, default 500), `SEND_SMS_HOOK_SECRET` (step 6), `NOTIFY_HOOK_SECRET` (any long random string), `TURNSTILE_SECRET_KEY` (optional: `auth-start` then requires the widget's token as `captcha`), and `GC_SECRET_KEY` = the `sb_secret_…` key **only if** the project's legacy keys are off (Supabase reserves names starting `SUPABASE_`).
   Use that small file, **not** the root `.env`: `secrets set --env-file .env` would also upload the DB password, DB URL, access token and SMTP/payment keys as function secrets (names starting `SUPABASE_` are skipped, the others are not). Copy only the names above.
5. `supabase functions deploy auth-start admin-account notify sms-hook sms-balance` (skip `sms-hook` with a built-in SMS provider).
6. Dashboard settings (next section).
7. Staff sign in like clients, phone + password, so each has a profile too (`gc_accounts` marks it `staff`; `gc_block_account` refuses to stop it: `gc:staff_account`, take them out of `admins` first). Each opens their account on the site (code, then password; a test phone number while SMS is off), then in the SQL editor:
   `insert into public.admins (user_id, role, name) select id, 'owner', 'Green Crown' from public.profiles where phone = '<8 digits>';`
   (Or make the auth user directly with the Auth admin API and the secret key: `{phone: '216…', password, phone_confirm: true}`; the profile follows.) A signed-in staff member who sends a request from the public order popup becomes its owner like anyone: enter clients' orders signed out.
8. Switch `gc-core.js` (section 6).

## 5. What to set in the dashboard

- **Authentication → Sign In / Providers → Phone: on.** SMS provider, one of:
  - a built-in one (Twilio, Twilio Verify, MessageBird, Vonage, Textlocal): its credentials there, and the message `التاج الأخضر: الكود متاعك {{ .Code }}. صالح 10 دقايق، ما تعطيه لحد.` (`SMS_TEXT.code`). Built-in providers only send codes: the other SMS (`notify`, `admin-account`) still go through `WINSMS_*`.
  - **WinSMS** (not built in): **Authentication → Hooks → Send SMS → HTTPS**, URL `https://<project-ref>.supabase.co/functions/v1/sms-hook`; copy the generated secret into `SEND_SMS_HOOK_SECRET`.

**WinSMS Pro** (API manual V4.0), as `_shared/gc.ts` uses it:
- Send: `GET` `WINSMS_API_URL` = `https://www.winsmspro.com/sms/sms/api?action=send-sms&api_key={key}&to={to}&from={from}&sms={text}&response=json`; `{to}` = `216XXXXXXXX` (no `+`, no `00`).
- `WINSMS_SENDER` = one of the account's unlocked sender names, letters and digits only. The phone shows that name, not ours, so **every SMS opens with «التاج الأخضر:»** (`branded()` adds it if a text lacks it).
- Length: Arabic is unicode, so 70 characters fit one SMS and 67 per part after that; GSM text gets 160, then 153. The sign-in code is one part (62 characters, one credit). Staff texts are capped at 3 parts once branded, and news SMS at 2 (a long title is shortened).
- The reply is HTTP 200 either way. Only `{"code":"ok", …, "reference"}` counts as sent, and only `reference` is kept. A failure is `{"code":"<n>", "message"}`, logged as `code: message`: 102 wrong API key, 105 bad number, 106 balance or coverage, 108 bad sender, 429 rate limit, 555 licence ended. The raw reply is never stored: it holds the account holder's name and the balance.
- Balance: `…/sms/sms/api?action=check-balance&api_key=…&response=json`, at most once per 30 s. `sms-balance` (staff only) asks the database for the one try per 30 s, so other calls get the last known balance. Each sent SMS's reply also updates the balance at no extra call.
- Delivery status (`…/api/verifSms?api_key=…&ref=<reference>`, also once per 30 s) is not used yet. `provider_ref` keeps the reference it needs.
- **Allow new users to sign up: OFF.** Anyone may still open an account: `auth-start` makes the (unconfirmed) auth user, and `admin-account` makes the ones staff open. Its code then goes with `auth.resend({type: 'sms'})`, not `signInWithOtp` (section 3): with sign-ups off, `/otp` treats an unconfirmed phone as a new sign-up and refuses it, while `/resend` and `/verify` have no sign-up check. So a code only ever goes to a Tunisian mobile (`[2-9]` + 7 digits) that came through `auth-start`, which is rate-limited and can sit behind Turnstile. That blocks paid-SMS abuse. Unproven users never get a profile; to tidy them, run now and then: `delete from auth.users where phone_confirmed_at is null and created_at < now() - interval '1 day';`
- **Phone:** OTP length 6, **expiry 600 s** (the SMS says «صالح 10 دقايق»). **Test phone numbers** (fixed code, no SMS sent) for testing while `SMS_ENABLED=false`: `21620111222=123456`, comma-separated, Tunisian mobiles (`216` + `[2-9]` + 7 digits, or `auth-start` refuses them), with an end date. Auth sends nothing to them, neither through the hook nor a provider, and skips its SMS rate limit; but the phone provider still needs a sender set up (the Send SMS hook to `sms-hook` is enough, deployed with `SMS_ENABLED=false`: it then refuses every other number with 503, so a real phone gets an error, not a silent nothing).
- **Passwords:** minimum length 8 (as the page). Keep "Secure password change" at its default: `updateUser({password})` right after the code is a fresh sign-in.
- **Email provider: off.** Staff sign in by phone + password like clients; nothing signs in by e-mail.
- **Authentication → URL Configuration:** Site URL = `SITE_URL` (e.g. `https://greencrown.tn`). Redirect URLs: `SITE_URL/**` and `http://localhost:3450/**`.
- **Authentication → Rate Limits:** SMS per hour to match your budget. `sms-hook` also caps 5 codes per phone per hour (`GC.OTP.hour`); Auth itself waits 60 s between two codes to one phone. Auth has no "5 wrong passwords → wait 10 min" per account (the site's `wait`); its sign-in endpoint is rate-limited per IP instead.
- **Database → Webhooks** (optional, for news written to one client): on INSERT into `public.news`, POST to `…/functions/v1/notify` with the header `x-gc-hook-secret: <NOTIFY_HOOK_SECRET>`. Step news are skipped there (their SMS goes with the step), and each news is texted once at most.
- **API → Data API:** exposed schemas stay `public` (+ `graphql_public`). Never expose `private`.
- **Sessions expire:** Authentication → Sessions: access token (JWT) expiry 3600 s; refresh token rotation on with reuse detection. The site's «remember me» (30 days, else until the tab closes) is supabase-js `persistSession` with `localStorage` or `sessionStorage`. A hard cap (time-boxed sessions, inactivity timeout) is a paid-plan setting: set it to 30 days if available. A stopped account is banned in Auth by `admin-account` (no sign-in, no refresh) and reads nothing at once (RLS).
- **The guests' IP limit:** see section 1: check which header carries the visitor's address before relying on it.
- Never run `supabase config push`: `config.toml` holds only the function settings and would reset Auth to its defaults.

**The same Auth settings through the Management API** (`PATCH https://api.supabase.com/v1/projects/<ref>/config/auth`, token with `auth:write`). `GET` it first and send only what changes; read it back after.

| setting | field (type) | value |
|---|---|---|
| phone provider | `external_phone_enabled` (bool) | `true` |
| sign-ups | `disable_signup` (bool) | `true` |
| e-mail sign-in | `external_email_enabled` (bool) | `false` (staff use phone + password) |
| phone auto-confirm | `sms_autoconfirm` (bool) | `false` |
| code | `sms_otp_length` / `sms_otp_exp` (int, seconds) | `6` / `600` |
| between two codes | `sms_max_frequency` (int, seconds) | `60` |
| test phones | `sms_test_otp` (string) / `sms_test_otp_valid_until` (string, a date-time) | `21620111222=123456` / a date a few weeks ahead; clear both before going live |
| Send SMS hook | `hook_send_sms_enabled` (bool), `hook_send_sms_uri`, `hook_send_sms_secrets` (string) | `true`, `https://<ref>.supabase.co/functions/v1/sms-hook`, `v1,whsec_<base64 of 32 random bytes>` (the same value in the function secret `SEND_SMS_HOOK_SECRET`) |
| passwords | `password_min_length` (int) / `security_update_password_require_reauthentication` (bool) | `8` / leave as it is |
| URLs | `site_url` / `uri_allow_list` (string, comma list) | `SITE_URL` / `SITE_URL/**,http://localhost:3450/**` |
| sessions | `jwt_exp` (int, seconds) / `refresh_token_rotation_enabled` (bool) / `security_refresh_token_reuse_interval` (int, seconds) | `3600` / `true` / `10` |
| session cap (paid plans) | `sessions_timebox` / `sessions_inactivity_timeout` (number) | 30 days, if the plan allows (the unit is not documented: set it once in the dashboard, then `GET` to see how it is stored) |
| rate limits | `rate_limit_sms_sent`, `rate_limit_otp`, `rate_limit_verify`, `rate_limit_token_refresh` (int) | to the SMS budget; the others as they are |
| Auth's own captcha | `security_captcha_enabled` (bool) | `false`: Turnstile is checked by `auth-start`, not by Auth (Auth's would ask a token on every sign-in call) |

Only in the dashboard (or SQL): **Database → Webhooks** (the `news` → `notify` hook), and creating the staff users (Authentication → Users, or the Auth admin API with the secret key). The Data API's exposed schemas are already right (`public`, `graphql_public`).

## 6. Migration plan for `gc-core.js` (same `GC` API, the pages barely change)

1. **Split** `gc-core.js` into the pure part (prices, words, plot drawing, `STEPS`, `stepNews`…, unchanged) and a storage backend chosen at load: today's `localStorage` code, or a Supabase backend when `assets/gc-config.js` sets `SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY` (both public by design). Load supabase-js from a pinned CDN URL.
2. **Cache + `GC.ready`.** The Supabase backend loads what the visitor may read: staff everything, a client their rows, anon only `gc_plot()`. The getters (`store.all`, `asks.forPhone`, `clients()`…) stay synchronous and read that cache. Each page wraps its first render in `GC.ready.then(…)`: one line per page.
3. **Writes** keep their names. Each one updates the cache, fires `gc:requests` / `gc:data` as today, and calls the RPC or table from section 3. On an error it reloads and fires `gc:error` with the `gc:` code. `store.update(id, fn)` runs `fn` on a copy and sends by the returned entry's `kind`, so `admin.js` and `admin-hub.js` keep their calls. Only `store.send` must become async (the popup awaits `{id, token, edited, changes}`, then `mine.add({id, token})`; `gc:denied` → `denied`, `gc:blocked` → `denied` + `blocked`, `gc:closed` → `closed` (reload that request), `gc:tree_taken` → `clash` with the detail's places (reload the plot), `gc:too_many_open` → `full`). Staff writes pass `p_version`; on `gc:stale` the page reloads and says the request changed meanwhile.
4. **Live:** one Realtime channel; any change reloads the affected store and fires the same events. A second admin tab or the client's space updates as it does today through `storage` events.
5. **Sign-in:** the `GC.sms` layer maps one to one: `send(phone, 'code')` → `resend({type: 'sms'})` when `auth-start` said `signup`, else `signInWithOtp`; `verifyCode` → `verifyOtp` (the session is the `proof`), other kinds → `notify` / `admin-account`. `accounts.signup` / `resetPassword` → `updateUser({password})` in that session, and `login` → `signInWithPassword`. `GC.session` reads the Supabase session plus `gc_me()`, and "remember me" picks localStorage or sessionStorage for supabase-js. The admin pages get a staff sign-in (phone + password, the same calls) and show nothing unless `gc_me().admin`.
6. **Switch page by page** against a local or staging database with `seed.sql`, then point `gc-config.js` at the live project.

Changing the SQL later: add a new migration file (`supabase migration new <name>`) rather than editing these once they are applied, then run `bash supabase/checks/run.sh` again.
