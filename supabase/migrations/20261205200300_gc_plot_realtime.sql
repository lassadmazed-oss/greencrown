-- Green Crown · 4/4 · the plot and live updates

-- the plot as the order form draws it today (GC.PLOT): 5 rows of 12, numbers 000401–000460, the same
-- trees already taken. This is real configuration, not demo data: replace it when the plot is surveyed
-- (keep idx = the place the drawing uses, 0..59).
insert into public.plot_trees (no, idx, row_label, col, reserved)
select 401 + i, i, substr('ABCDE', i / 12 + 1, 1), i % 12 + 1, (i * 37 + 11) % 100 < 27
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
