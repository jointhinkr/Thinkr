-- Thinkr Arena extras: personal bests, one daily challenge per class, and the last 7 days on a row of stars.
-- The challenge gives no points and never changes the leaderboard. It's the same for everyone in a class each day.
create or replace function public.arena_extras(p_class text) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); dy date := public.arena_today(); kinds text[] := '{}'; k text; got int := 0; goal int := 1; ok boolean := false;
        d public.arena_daily; days date[]; best_right int;
begin
  if uid is null then return null; end if;
  if not public.arena_class_ok(p_class) then raise exception 'That class isn''t open yet.'; end if;
  if exists (select 1 from public.arena_words w where w.class_slug = p_class and w.status = 'live') then kinds := kinds || 'terminal4'::text; end if;
  if exists (select 1 from public.arena_links l where l.class_slug = p_class and l.status = 'live') then kinds := kinds || 'links1'::text; end if;
  if (select count(distinct rung) = 15 from public.arena_questions q where q.class_slug = p_class and q.status = 'live') then kinds := kinds || array['dive5', 'dive8']; end if;
  if array_length(kinds, 1) > 0 then
    k := kinds[1 + ((dy - date '2026-12-30') + (hashtext(p_class) & 1023)) % array_length(kinds, 1)];
    if k is null then k := kinds[1]; end if;
    if k = 'terminal4' then
      select * into d from public.arena_daily where user_id = uid and class_slug = p_class and game = 'terminal' and day = dy;
      ok := coalesce(d.done and (d.state->>'win')::boolean and jsonb_array_length(d.state->'guesses') <= 4, false); got := ok::int;
    elsif k = 'links1' then
      select * into d from public.arena_daily where user_id = uid and class_slug = p_class and game = 'links' and day = dy;
      ok := coalesce(d.done and (d.state->>'mistakes')::int <= 1, false); got := ok::int;
    else
      goal := case k when 'dive5' then 5 else 8 end;
      select max(case when r.status = 'won' then 15 else r.rung - 1 end) into best_right from public.arena_runs r
       where r.user_id = uid and r.class_slug = p_class and (r.created_at at time zone 'America/New_York')::date = dy;
      got := least(goal, coalesce(best_right, 0)); ok := got >= goal;
    end if;
  end if;
  select coalesce(array_agg(distinct x.day), '{}') into days from (
    select a.day from public.arena_daily a where a.user_id = uid and a.done and a.day > dy - 7
    union select (r.created_at at time zone 'America/New_York')::date from public.arena_runs r
      where r.user_id = uid and r.status <> 'playing' and r.created_at > now() - interval '9 days') x;
  return jsonb_build_object(
    'challenge', case when k is not null then jsonb_build_object('kind', k, 'got', got, 'goal', goal, 'done', ok) end,
    'best', jsonb_build_object(
      'practice', (select coalesce(max(points), 0) from public.arena_runs where user_id = uid and class_slug = p_class and mode = 'practice' and status <> 'playing'),
      'ranked', (select coalesce(max(points), 0) from public.arena_runs where user_id = uid and class_slug = p_class and mode = 'ranked' and status <> 'playing')),
    'week', (select jsonb_agg((dy - 6 + g) = any (days) order by g) from generate_series(0, 6) g));
end $f$;
revoke all on function public.arena_extras(text) from public, anon;
grant execute on function public.arena_extras(text) to authenticated, service_role;
