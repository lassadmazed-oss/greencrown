#!/usr/bin/env bash
# Green Crown · checks the migrations, the seed and every rule on a plain local Postgres (no Docker, no Supabase).
# Needs psql and a running local server (PGHOST, PGPORT, PGUSER; default localhost:5432 as postgres, superuser).
# It creates the roles anon / authenticated / service_role / authenticator if missing, and uses (drops and
# re-creates) one database only: gc_check. It never touches a Supabase project.
set -u
cd "$(dirname "$0")/.."
export PGCLIENTENCODING=UTF8
P="psql -X -v ON_ERROR_STOP=1 -q -h ${PGHOST:-localhost} -p ${PGPORT:-5432} -U ${PGUSER:-postgres}"
$P -d postgres -c "drop database if exists gc_check" -c "create database gc_check" 2>&1 | grep -v NOTICE
$P -d gc_check -f checks/stub-supabase.sql 2>&1 | grep -iv "wal_level\|HINT"
for f in migrations/*.sql; do $P -d gc_check -f "$f" || { echo "MIGRATION FAILED: $f"; exit 1; }; done
$P -d gc_check -f seed.sql > /dev/null || { echo "SEED FAILED"; exit 1; }
out=$($P -d gc_check -f checks/rls-checks.sql 2>&1)
# the prices (migration 5): who reads and sets them, and the prices a request keeps
out="$out"$'
'"$($P -d gc_check -f checks/prices-checks.sql 2>&1)"
# the API's login (authenticator) with no claims must never count as staff (skipped if it cannot log in here)
a=$(psql -X -Atq -h "${PGHOST:-localhost}" -p "${PGPORT:-5432}" -U authenticator -d gc_check \
      -c "set role authenticated" -c "select private.is_admin()" 2>/dev/null | tail -1)
case "$a" in
  f) out="$out"$'\n'"ok   the API login with no claims is not staff" ;;
  t) out="$out"$'\n'"FAIL the API login with no claims counts as staff" ;;
  *) echo "(skipped the authenticator check: it cannot log in on this server)" ;;
esac
# ── two hand-picks of one tree at once, on two connections: one place, one live request ──
# race A B: A starts and keeps its transaction open 3 s; B starts 1 s later; prints B's output
race() {
  printf '%s\n' "$1" | $P -d gc_check -f - > /dev/null 2>&1 &
  sleep 1
  printf '%s\n' "$2" | $P -d gc_check -f - 2>&1
  wait
}
check() { if [ "$2" = yes ]; then out="$out"$'\n'"ok   $1"; else out="$out"$'\n'"FAIL $1"; fi; }
q() { $P -d gc_check -Atc "$1"; }
# two places the plot keeps reserved are freed for these races
x=$(q "select min(idx) from public.plot_trees where reserved")
y=$(q "select min(idx) from public.plot_trees where reserved and idx > $x")
q "update public.plot_trees set reserved = false where idx in ($x, $y)" > /dev/null
# 1. through gc_send_request, two phones choose the same free place: the second waits for the first, then is refused
read -r -d '' A <<SQL
begin;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select public.gc_send_request('{"name":"Race One","phone":"20444999"}', '{"qty":1,"type":"int","term":10,"mode":"receive","pick":"self","picked":[$x]}');
select pg_sleep(3);
commit;
SQL
read -r -d '' B <<SQL
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
select public.gc_send_request('{"name":"Race Two","phone":"20444888"}', '{"qty":1,"type":"int","term":10,"mode":"receive","pick":"self","picked":[$x]}');
SQL
b=$(race "$A" "$B")
check "two sends at once for one tree: the second is refused with tree_taken (clash)" "$(echo "$b" | grep -q 'gc:tree_taken' && echo yes)"
check "two sends at once for one tree: it is held for the first only" "$([ "$(q "select count(*) || ' ' || min(r.name) from private.request_picks k join public.requests r on r.id = k.request_id where k.place = $x")" = '1 Race One' ] \
  && [ "$(q "select count(*) from public.requests where phone = '20444888'")" = 0 ] && echo yes)"
# 2. the database alone, with no function in front of it: two inserts choosing one place at once
read -r -d '' A <<SQL
begin;
insert into public.requests (name, phone, qty, type, term, mode, pick, picked) values ('Index One', '20444777', 1, 'int', 10, 'receive', 'self', '{$y}');
select pg_sleep(3);
commit;
SQL
read -r -d '' B <<SQL
insert into public.requests (name, phone, qty, type, term, mode, pick, picked) values ('Index Two', '20444666', 1, 'int', 10, 'receive', 'self', '{$y}');
SQL
b=$(race "$A" "$B")
check "two inserts at once for one tree: the second is refused" "$(echo "$b" | grep -q 'gc:tree_taken' && echo yes)"
check "two inserts at once for one tree: one live request holds it" "$([ "$(q "select count(*) from public.requests where pick = 'self' and $y = any (picked) and status <> 'rejected'")" = 1 ] && echo yes)"

echo "$out" | grep -E "^(ok|FAIL)" | grep -v "^ok" || true
echo "$out" | grep -E "ERROR" || true
echo "passed: $(echo "$out" | grep -c '^ok')   failed: $(echo "$out" | grep -c '^FAIL')"
echo "$out" | grep -q -E "^FAIL|ERROR" && exit 1 || exit 0
