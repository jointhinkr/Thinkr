-- Arena scores, levels, profiles and avatars (Cami, Dec 24: better than X% of players, high scores, streaks, levels, optional pictures).
-- Everything is worked out from games people really finished. Nothing here can be bought, and nothing earned is ever taken away.
-- A profile shows a username, a picture, level, streaks, badges and best scores. Never a name, school, email or phone. Anyone can hide theirs.

insert into public.thinkr_settings (key, value) values ('arena_pct_min', '20') on conflict (key) do nothing; -- other players needed before a percentage shows

create table if not exists public.thinkr_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade, avatar jsonb not null default '{"kind":"pic","pic":"thinky"}', hidden boolean not null default false, updated_at timestamptz not null default now()
);
alter table public.thinkr_profiles enable row level security;
revoke all on public.thinkr_profiles from anon, authenticated;

-- A dive someone walked away from isn't a real result, so it stays out of percentages.
alter table public.arena_runs add column if not exists left_early boolean not null default false;
create index if not exists arena_runs_user_idx on public.arena_runs (user_id, created_at);
create index if not exists arena_daily_board_idx on public.arena_daily (class_slug, game, day) where done;

create or replace function public.arena_run_start(p_class text, p_mode text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); ids bigint[] := '{}'; r int; qid bigint; run public.arena_runs;
begin
  if uid is null then raise exception 'Log in to play.'; end if;
  if p_mode is null or p_mode not in ('practice', 'ranked') then raise exception 'Pick Practice or Ranked.'; end if;
  if not public.arena_class_ok(p_class) then raise exception 'That class isn''t open yet.'; end if;
  perform public.arena_gate(p_class);
  if p_mode = 'ranked' and (select count(*) from public.arena_runs where user_id = uid and mode = 'ranked'
        and (created_at at time zone 'America/New_York')::date = public.arena_today()) >= 3 then
    raise exception 'You''ve used your 3 Ranked runs for today. Practice is still open, and Ranked resets at midnight.'; end if;
  for r in 1..15 loop
    -- questions this player hasn't seen lately come first
    select q.id into qid from public.arena_questions q where q.class_slug = p_class and q.rung = r and q.status = 'live'
     order by (select max(x.created_at) from public.arena_runs x where x.user_id = uid and x.class_slug = p_class and x.rung >= r and x.qids[r] = q.id) nulls first, random() limit 1;
    if qid is null then raise exception 'This class doesn''t have a full ladder yet.'; end if;
    ids := ids || qid;
  end loop;
  -- leaving a run unfinished counts as a miss
  update public.arena_runs set status = 'lost', points = public.arena_banked(rung), finished_at = now(), left_early = true where user_id = uid and status = 'playing';
  insert into public.arena_runs (user_id, class_slug, mode, qids) values (uid, p_class, p_mode, ids) returning * into run;
  return public.arena_run_view(run);
end $f$;

-- ---------- streaks, points and levels ----------
create or replace function public.arena_depth(r public.arena_runs) returns int language sql immutable set search_path to ''
as $f$ select case when r.status = 'won' then 15 else r.rung - 1 end $f$;

-- Days with at least one finished game, in any class.
create or replace function public.arena_played(p uuid) returns setof date language sql stable security definer set search_path to ''
as $f$
  select a.day from public.arena_daily a where a.user_id = p and a.done
  union select (r.created_at at time zone 'America/New_York')::date from public.arena_runs r where r.user_id = p and r.status <> 'playing' and (not r.left_early or r.rung > 1)
$f$;
-- Streak now (today doesn't break it until it's over) and the best one ever.
create or replace function public.arena_streaks(p uuid) returns jsonb language sql stable security definer set search_path to ''
as $f$
  with d as (select x, x - (row_number() over (order by x))::int g from public.arena_played(p) x), s as (select count(*)::int n, max(x) last from d group by g)
  select jsonb_build_object('now', coalesce((select n from s where last >= public.arena_today() - 1 order by last desc limit 1), 0), 'best', coalesce((select max(n) from s), 0))
$f$;

-- XP: 10 for finishing a Daily Spark game plus a tenth of its score, 10 for every right answer in a dive, 100 more for reaching a Thinkrillion. At most 500 a day, so a level is about coming back.
create or replace function public.arena_xp(p uuid, p_from date default null) returns int language sql stable security definer set search_path to ''
as $f$
  select coalesce(sum(least(500, t.x)), 0)::int from (select g.day, sum(g.x) x from (
    select a.day, 10 + a.score / 10 x from public.arena_daily a where a.user_id = p and a.done
    union all select (r.created_at at time zone 'America/New_York')::date, 10 * public.arena_depth(r) + case when r.status = 'won' then 100 else 0 end from public.arena_runs r where r.user_id = p and r.status <> 'playing') g
    where p_from is null or g.day >= p_from group by g.day) t
$f$;
-- XP needed for each of the 10 levels.
create or replace function public.arena_levels() returns int[] language sql immutable set search_path to ''
as $f$ select array[0, 150, 500, 1200, 2500, 5000, 9000, 15000, 25000, 40000] $f$;
create or replace function public.arena_level(p_xp int) returns int language sql immutable set search_path to ''
as $f$ select count(*)::int from unnest(public.arena_levels()) x where x <= p_xp $f$;

create or replace function public.arena_badges(p uuid) returns text[] language sql stable security definer set search_path to ''
as $f$
  with s as (select (public.arena_streaks(p)->>'best')::int best),
  c as (select class_slug from public.arena_daily where user_id = p and done union select class_slug from public.arena_runs where user_id = p and status <> 'playing' and rung > 1)
  select array_remove(array[
    case when exists (select 1 from public.arena_played(p)) then 'liftoff' end,
    case when s.best >= 3 then 'orbit3' end, case when s.best >= 7 then 'week' end, case when s.best >= 30 then 'moon' end,
    case when exists (select 1 from public.arena_daily where user_id = p and game = 'terminal' and done and (state->>'win')::boolean and jsonb_array_length(state->'guesses') <= 2) then 'quick' end,
    case when exists (select 1 from public.arena_daily where user_id = p and game = 'links' and done and (state->>'mistakes')::int = 0) then 'clean' end,
    case when exists (select 1 from public.arena_runs r where r.user_id = p and r.status <> 'playing' and public.arena_depth(r) >= 10) then 'deep' end,
    case when exists (select 1 from public.arena_runs r where r.user_id = p and r.status = 'won') then 'thinkrillion' end,
    case when (select count(*) from public.arena_mistakes m where m.user_id = p and m.cleared_at is not null) >= 10 then 'second' end,
    case when (select count(*) from c) >= 3 then 'explorer' end], null) from s
$f$;

-- ---------- pictures ----------
-- Every piece there is, and what it takes: a number is a level, a word is a badge.
create or replace function public.thinkr_avatar_parts() returns jsonb language sql immutable set search_path to ''
as $f$ select '{
  "pic": {"thinky":1,"cheer":1,"think":1,"shy":1,"cool":1,"moon":1,"ember":1,"rings":1,"ocean":1,"bands":1,"dipper":1,"kite":1,"comet":3,"astro":4,"twins":5,"lyre":6,"nebula":7,"nova":8,"eclipse":9,"galaxy":10,"goldrings":"week","crown":"thinkrillion"},
  "skin": {"0":1,"1":1,"2":1,"3":1,"4":1,"5":1,"6":1,"7":1,"8":1,"9":1},
  "face": {"round":1,"oval":1,"square":1,"heart":1},
  "hair": {"none":1,"buzz":1,"short":1,"side":1,"curls":1,"afro":1,"locs":1,"braids":1,"bun":1,"bob":1,"long":1,"wavy":1,"pony":1,"puffs":1,"hijab":1},
  "hairc": {"0":1,"1":1,"2":1,"3":1,"4":1,"5":1,"6":1,"7":2,"8":2,"9":2},
  "eyes": {"open":1,"smile":1,"calm":1,"wide":1,"wink":1},
  "mouth": {"smile":1,"grin":1,"small":1,"smirk":1,"oh":1},
  "glass": {"none":1,"round":1,"square":1,"star":3,"visor":5},
  "extra": {"none":1,"freckles":1,"studs":1,"aid":1,"flower":1,"phones":2,"helmet":4,"halo":6,"stars":8},
  "top": {"tee":1,"hoodie":1,"collar":1,"sweater":1,"overalls":1,"suit":4,"cape":7},
  "topc": {"0":1,"1":1,"2":1,"3":1,"4":1,"5":1,"6":1,"7":1},
  "bg": {"night":1,"indigo":1,"gold":1,"teal":1,"coral":1,"lilac":1,"stars":2,"dusk":5,"aurora":6,"spiral":9}
}'::jsonb $f$;

create or replace function public.thinkr_profile_save(p_avatar jsonb, p_hidden boolean) returns jsonb language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); parts jsonb := public.thinkr_avatar_parts(); a jsonb := '{}'; k text; need jsonb; lvl int; got text[];
begin
  if uid is null then raise exception 'Log in first.'; end if;
  if p_avatar is not null then
    lvl := public.arena_level(public.arena_xp(uid)); got := public.arena_badges(uid);
    if p_avatar->>'kind' = 'pic' then a := jsonb_build_object('kind', 'pic', 'pic', p_avatar->>'pic');
    elsif p_avatar->>'kind' = 'me' then
      foreach k in array array['skin','face','hair','hairc','eyes','mouth','glass','extra','top','topc','bg'] loop a := a || jsonb_build_object(k, p_avatar->>k); end loop;
      a := a || '{"kind":"me"}';
    else raise exception 'Pick a picture.'; end if;
    for k in select jsonb_object_keys(a) loop
      continue when k = 'kind';
      need := parts->k->(a->>k);
      if need is null then raise exception 'That piece isn''t in the avatar maker.'; end if;
      if (jsonb_typeof(need) = 'number' and need::text::int > lvl) or (jsonb_typeof(need) = 'string' and not (need #>> '{}') = any (got)) then raise exception 'You haven''t unlocked that piece yet.'; end if;
    end loop;
  end if;
  insert into public.thinkr_profiles (user_id, avatar, hidden) values (uid, case when p_avatar is null then '{"kind":"pic","pic":"thinky"}' else a end, coalesce(p_hidden, false))
    on conflict (user_id) do update set avatar = case when p_avatar is null then public.thinkr_profiles.avatar else excluded.avatar end, hidden = coalesce(p_hidden, public.thinkr_profiles.hidden), updated_at = now();
  return (select jsonb_build_object('avatar', avatar, 'hidden', hidden) from public.thinkr_profiles where user_id = uid);
end $f$;

-- What other players see next to a username. A hidden profile gives nothing.
create or replace function public.arena_card(p uuid) returns jsonb language sql stable security definer set search_path to ''
as $f$
  select case when coalesce((select hidden from public.thinkr_profiles where user_id = p), false) and p is distinct from auth.uid() then '{"open":false}'::jsonb
    else jsonb_build_object('open', true, 'level', public.arena_level(public.arena_xp(p)), 'streak', public.arena_streaks(p)->'now',
      'avatar', coalesce((select avatar from public.thinkr_profiles where user_id = p), '{"kind":"pic","pic":"thinky"}'::jsonb)) end
$f$;

-- Best scores in each class: the best Ranked dive and the best day of Daily Spark.
create or replace function public.arena_bests(p uuid) returns jsonb language sql stable security definer set search_path to ''
as $f$
  select coalesce(jsonb_agg(jsonb_build_object('class', c.name, 'slug', c.slug, 'dive', x.dive, 'daily', x.daily) order by c.sort, c.name), '[]'::jsonb)
  from public.arena_classes c, lateral (select
      (select max(r.points) from public.arena_runs r where r.user_id = p and r.class_slug = c.slug and r.mode = 'ranked' and r.status <> 'playing') dive,
      (select max(d.s) from (select sum(a.score)::int s from public.arena_daily a where a.user_id = p and a.class_slug = c.slug and a.done group by a.day) d) daily) x
  where c.live and (coalesce(x.dive, 0) > 0 or coalesce(x.daily, 0) > 0)
$f$;

create or replace function public.thinkr_profile(p_username text) returns jsonb language plpgsql stable security definer set search_path to ''
as $f$
declare who public.thinkr_usernames; mine boolean; hid boolean; x int; lv int;
begin
  if auth.uid() is null then raise exception 'Log in to see profiles.'; end if;
  select * into who from public.thinkr_usernames where lower(username) = lower(regexp_replace(trim(coalesce(p_username, '')), '^@', ''));
  if not found then return null; end if;
  mine := who.user_id = auth.uid(); hid := coalesce((select hidden from public.thinkr_profiles where user_id = who.user_id), false);
  if hid and not mine then return jsonb_build_object('username', who.username, 'hidden', true, 'me', false); end if;
  x := public.arena_xp(who.user_id); lv := public.arena_level(x);
  return jsonb_build_object('username', who.username, 'me', mine, 'hidden', hid, 'xp', x, 'level', lv, 'at', (public.arena_levels())[lv], 'next', (public.arena_levels())[lv + 1],
    'streak', public.arena_streaks(who.user_id)->'now', 'best_streak', public.arena_streaks(who.user_id)->'best', 'badges', to_jsonb(public.arena_badges(who.user_id)), 'bests', public.arena_bests(who.user_id),
    'avatar', public.arena_card(who.user_id)->'avatar') || case when mine then jsonb_build_object('parts', public.thinkr_avatar_parts()) else '{}'::jsonb end;
end $f$;

-- ---------- my numbers in a class ----------
create or replace function public.arena_me(p_class text) returns jsonb language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); dy date := public.arena_today(); x int; lv int;
begin
  if uid is null then return null; end if;
  if not public.arena_class_ok(p_class) then raise exception 'That class isn''t open yet.'; end if;
  x := public.arena_xp(uid); lv := public.arena_level(x);
  return jsonb_build_object('xp', x, 'level', lv, 'at', (public.arena_levels())[lv], 'next', (public.arena_levels())[lv + 1], 'today_xp', public.arena_xp(uid, dy), 'day_max', 500,
    'streak', public.arena_streaks(uid)->'now', 'best_streak', public.arena_streaks(uid)->'best', 'badges', to_jsonb(public.arena_badges(uid)), 'card', public.arena_card(uid),
    'hidden', coalesce((select hidden from public.thinkr_profiles where user_id = uid), false),
    'scores', (select jsonb_object_agg(g.k, jsonb_build_object('today', g.today, 'best', g.best)) from (
      select a.game k, max(a.score) filter (where a.day = dy) today, max(a.score) best from public.arena_daily a where a.user_id = uid and a.class_slug = p_class and a.done group by a.game
      union all select r.mode, max(r.points) filter (where (r.created_at at time zone 'America/New_York')::date = dy), max(r.points) from public.arena_runs r where r.user_id = uid and r.class_slug = p_class and r.status <> 'playing' group by r.mode) g));
end $f$;

-- ---------- after a game: how it compares ----------
-- Compared with every other player's latest result in the same class and game: today's if enough people have played today, otherwise the last 90 days.
-- No percentage until enough people have played, and a low one is never sent. The player gets their own progress instead.
create or replace function public.arena_result(p_class text, p_game text) returns jsonb language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); dy date := public.arena_today(); need int := coalesce((select (value #>> '{}')::int from public.thinkr_settings where key = 'arena_pct_min'), 20);
        dive boolean := p_game in ('practice', 'ranked'); mine int; shown int; rid uuid; at_ timestamptz; n int; below int; scope text := 'today'; best int; avg_ numeric; plays int; from_ date;
begin
  if uid is null then return null; end if;
  if not public.arena_class_ok(p_class) then raise exception 'That class isn''t open yet.'; end if;
  if dive then
    select r.id, public.arena_depth(r), r.points, r.created_at into rid, mine, shown, at_ from public.arena_runs r where r.user_id = uid and r.class_slug = p_class and r.mode = p_game and r.status <> 'playing' and not r.left_early order by r.finished_at desc limit 1;
  elsif p_game in ('terminal', 'links') then
    select a.score, a.score into mine, shown from public.arena_daily a where a.user_id = uid and a.class_slug = p_class and a.game = p_game and a.day = dy and a.done;
  else raise exception 'Unknown game.'; end if;
  if mine is null then return null; end if;
  foreach from_ in array array[dy, dy - 90] loop
    if dive then
      select count(*), count(*) filter (where o.v < mine) into n, below from (select distinct on (r.user_id) public.arena_depth(r) v from public.arena_runs r
        where r.class_slug = p_class and r.mode = p_game and r.user_id <> uid and r.status <> 'playing' and not r.left_early and (r.created_at at time zone 'America/New_York')::date >= from_ order by r.user_id, r.finished_at desc) o;
    else
      select count(*), count(*) filter (where o.v < mine) into n, below from (select distinct on (a.user_id) a.score v from public.arena_daily a
        where a.class_slug = p_class and a.game = p_game and a.user_id <> uid and a.done and a.day >= from_ order by a.user_id, a.day desc) o;
    end if;
    exit when n >= need; scope := 'recent';
  end loop;
  if dive then
    select max(public.arena_depth(r)), avg(public.arena_depth(r)), count(*) into best, avg_, plays from public.arena_runs r where r.user_id = uid and r.class_slug = p_class and r.mode = p_game and r.status <> 'playing' and not r.left_early and r.id <> rid and r.created_at < at_;
  else
    select max(a.score), avg(a.score), count(*) into best, avg_, plays from public.arena_daily a where a.user_id = uid and a.class_slug = p_class and a.game = p_game and a.done and a.day < dy;
  end if;
  return jsonb_build_object('game', p_game, 'score', shown, 'value', mine, 'pct', case when n >= need and below * 2 >= n then below * 100 / n end, 'scope', scope, 'enough', n >= need, 'plays', plays, 'best', best, 'avg', round(avg_, 1));
end $f$;

-- ---------- leaderboards: today, this week (from Monday) and all time ----------
create or replace function public.arena_board(p_class text, p_board text, p_range text) returns jsonb language plpgsql stable security definer set search_path to ''
as $f$
declare dy date := public.arena_today(); from_ date; rows_ jsonb; me jsonb;
begin
  if auth.uid() is null or not public.arena_class_ok(p_class) then return '{}'::jsonb; end if;
  from_ := case p_range when 'today' then dy when 'week' then date_trunc('week', dy)::date else date '2026-01-01' end;
  with s as (
    select a.user_id, sum(a.score)::int score from public.arena_daily a where p_board = 'daily' and a.class_slug = p_class and a.day >= from_ and a.done group by a.user_id
    union all select r.user_id, max(r.points)::int from public.arena_runs r where p_board = 'thinkrillion' and r.class_slug = p_class and r.mode = 'ranked' and r.status <> 'playing'
      and (r.created_at at time zone 'America/New_York')::date >= from_ group by r.user_id
  ), k as (select s.user_id, u.username, s.score, rank() over (order by s.score desc) rk from s join public.thinkr_usernames u on u.user_id = s.user_id where s.score > 0)
  select coalesce((select jsonb_agg(jsonb_build_object('rank', t.rk, 'username', t.username, 'score', t.score, 'me', t.user_id = auth.uid()) || public.arena_card(t.user_id) order by t.rk, t.username) from (select * from k order by rk, username limit 10) t), '[]'::jsonb),
         (select jsonb_build_object('rank', m.rk, 'score', m.score, 'username', m.username, 'ahead', (select min(k2.score) from k k2 where k2.score > m.score)) || public.arena_card(m.user_id) from k m where m.user_id = auth.uid())
    into rows_, me;
  return jsonb_build_object('rows', rows_, 'me', me);
end $f$;

-- One streak rule everywhere, plus the picture and level for the top of the Arena.
create or replace function public.arena_my_stats() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); dy date := public.arena_today(); plus boolean;
begin
  if uid is null then return null; end if;
  plus := public.thinkr_has_plus();
  return jsonb_build_object('streak', (public.arena_streaks(uid)->>'now')::int, 'today_done', exists (select 1 from public.arena_played(uid) d where d = dy),
    'plus', plus, 'free_left', case when plus then null else public.arena_free_left() end,
    'packs', (select coalesce(jsonb_agg(c.slug), '[]'::jsonb) from public.arena_classes c where c.folder_id = any (public.thinkr_my_packs())),
    'ranked_left', greatest(0, 3 - (select count(*) from public.arena_runs where user_id = uid and mode = 'ranked' and (created_at at time zone 'America/New_York')::date = dy)),
    'mistakes', (select count(*) from public.arena_mistakes where user_id = uid and cleared_at is null),
    'username', (select username from public.thinkr_usernames where user_id = uid));
end $f$;

do $g$ declare f text; begin
  foreach f in array array['arena_run_start(text, text)', 'arena_my_stats()', 'arena_me(text)', 'arena_result(text, text)', 'arena_board(text, text, text)', 'thinkr_profile(text)', 'thinkr_profile_save(jsonb, boolean)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated'; end loop;
  foreach f in array array['arena_depth(public.arena_runs)', 'arena_played(uuid)', 'arena_streaks(uuid)', 'arena_xp(uuid, date)', 'arena_levels()', 'arena_level(int)', 'arena_badges(uuid)', 'arena_card(uuid)', 'arena_bests(uuid)', 'thinkr_avatar_parts()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; end loop;
end $g$;
