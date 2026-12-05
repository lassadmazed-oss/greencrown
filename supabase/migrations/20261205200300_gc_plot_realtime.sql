-- Green Crown · 4/4 · the plot and live updates

-- the plot as the order form draws it (GC.PLOT): 5 rows of 12, numbers 000401–000460, keep idx = the place the
-- drawing uses (0..59). Every place starts free: the site's "already taken" trees are demo data (seed.sql marks
-- them on a local database). Staff mark the trees really taken, once known:
--   update public.plot_trees set reserved = true where no in (401, 402);
insert into public.plot_trees (no, idx, row_label, col, reserved)
select 401 + i, i, substr('ABCDE', i / 12 + 1, 1), i % 12 + 1, false
  from generate_series(0, 59) as i
on conflict (no) do nothing;

-- live updates: the pages redraw when these change (GC's gc:requests / gc:data events).
-- Realtime applies the same RLS, so a client hears only about their own rows.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.requests, public.request_steps, public.request_history, public.tree_assignments,
      public.news, public.threads, public.messages, public.profiles;
  end if;
end $$;
