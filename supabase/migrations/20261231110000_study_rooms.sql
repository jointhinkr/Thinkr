-- Study rooms by class, solo sessions, weekly hours, and friends (Dec 25, 2026). Needs arena_players and study_hall.
-- Students are never on camera in a room. What someone is doing is picked from a list, and friends can only send a kudos or a nudge, so nobody can write to anybody here.
-- Rooms: 'focus' (any class), 'class:<folder id>', 'solo', or a livestream's id.

alter table public.hall_presence add column if not exists doing text;

create table if not exists public.thinkr_friends (
  lo uuid not null references auth.users(id) on delete cascade, hi uuid not null references auth.users(id) on delete cascade,
  by_ uuid not null, status text not null check (status in ('asked', 'friends', 'declined', 'blocked')), at timestamptz not null default now(),
  primary key (lo, hi), check (lo < hi)
);
create index if not exists thinkr_friends_hi on public.thinkr_friends (hi);
create table if not exists public.hall_cheers (
  id bigserial primary key, from_id uuid not null references auth.users(id) on delete cascade, to_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('kudos', 'nudge')), day date not null, seen_at timestamptz, created_at timestamptz not null default now(), unique (from_id, to_id, kind, day)
);
create index if not exists hall_cheers_to on public.hall_cheers (to_id) where seen_at is null;
do $g$ declare t text; begin foreach t in array array['thinkr_friends', 'hall_cheers'] loop
  execute 'alter table public.' || t || ' enable row level security'; execute 'revoke all on public.' || t || ' from anon, authenticated'; end loop; end $g$;

create or replace function public.hall_doings() returns text[] language sql immutable set search_path to ''
as $f$ select array['Homework', 'Problem set', 'Test prep', 'Reading', 'Essay', 'Project', 'Flashcards'] $f$;

-- 'focus' counts everyone studying: the open room, class rooms and solo sessions. Anything else counts that one room.
create or replace function public.hall_viewers(p_room text) returns int language sql stable security definer set search_path to ''
as $f$ select count(*)::int from public.hall_presence where last_at > now() - interval '75 seconds'
  and case when p_room = 'focus' then room = 'focus' or room = 'solo' or room like 'class:%' else room = p_room end $f$;

-- Adds the time since the last beat. Only livestream time counts toward the video service's month.
create or replace function public.hall_add_time(was public.hall_presence) returns void language plpgsql security definer set search_path to ''
as $f$
declare s int;
begin
  if was.user_id is null or was.last_at <= now() - interval '75 seconds' then return; end if;
  s := ceil(extract(epoch from now() - was.last_at)); if s <= 0 then return; end if;
  insert into public.hall_usage (user_id, day, seconds) values (was.user_id, public.arena_today(), s) on conflict (user_id, day) do update set seconds = hall_usage.seconds + excluded.seconds;
  if was.room ~ '^[0-9a-f-]{36}$' then
    insert into public.hall_months (month, seconds) values (date_trunc('month', public.arena_today())::date, s) on conflict (month) do update set seconds = hall_months.seconds + excluded.seconds; end if;
end $f$;

create or replace function public.hall_beat(p_room text, p_class text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); was public.hall_presence; cls text; live_ boolean := false; s public.hall_streams; left_ int; host_ boolean := false; here int;
begin
  if uid is null then return jsonb_build_object('ok', false, 'why', 'login'); end if;
  if not public.hall_can_open() then return jsonb_build_object('ok', false, 'why', 'closed'); end if;
  if not exists (select 1 from public.thinkr_usernames where user_id = uid) then return jsonb_build_object('ok', false, 'why', 'username'); end if;
  cls := (select name from public.study_folders where name = p_class limit 1);
  if p_room like 'class:%' then
    cls := (select name from public.study_folders where 'class:' || id::text = p_room);
    if cls is null then return jsonb_build_object('ok', false, 'why', 'noroom'); end if;
  elsif p_room is null or p_room not in ('focus', 'solo') then
    if p_room is null or p_room !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('ok', false, 'why', 'ended'); end if;
    select * into s from public.hall_streams where id = p_room::uuid;
    host_ := s.host = uid;
    if s.id is null or s.status not in ('live', 'scheduled') or (s.status = 'scheduled' and not host_) then return jsonb_build_object('ok', false, 'why', 'ended'); end if;
    if exists (select 1 from public.hall_muted where stream_id = s.id and user_id = uid and removed) then return jsonb_build_object('ok', false, 'why', 'removed'); end if;
    live_ := true;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hall:' || uid::text, 0));
  select * into was from public.hall_presence where user_id = uid;
  -- time since the last beat, unless they left and came back. A second tab doesn't count twice.
  left_ := public.hall_left();
  if left_ is not null and left_ <= 0 and not host_ then delete from public.hall_presence where user_id = uid; return jsonb_build_object('ok', false, 'why', 'free'); end if;
  if live_ and not host_ and public.hall_capped() then delete from public.hall_presence where user_id = uid; return jsonb_build_object('ok', false, 'why', 'resting'); end if;
  insert into public.hall_presence (user_id, room, class_name, plus) values (uid, p_room, cls, left_ is null)
    on conflict (user_id) do update set room = excluded.room, class_name = excluded.class_name, plus = excluded.plus, last_at = now(),
      since = case when hall_presence.room = excluded.room and hall_presence.last_at > now() - interval '75 seconds' then hall_presence.since else now() end;
  perform public.hall_add_time(was);
  here := case when p_room = 'focus' then (select count(*)::int from public.hall_presence where room = 'focus' and last_at > now() - interval '75 seconds') else public.hall_viewers(p_room) end;
  return jsonb_build_object('ok', true, 'now', now(), 'left', public.hall_left(), 'count', here, 'status', s.status,
    'people', case when not live_ and p_room <> 'solo' then (select coalesce(jsonb_agg(jsonb_build_object('name', u.username, 'class', x.class_name, 'doing', x.doing, 'me', x.user_id = uid,
        'since', x.since, 'avatar', case when coalesce(pr.hidden, false) and x.user_id <> uid then null else coalesce(pr.avatar, '{"kind":"pic","pic":"thinky"}'::jsonb) end) order by x.user_id = uid desc, x.since), '[]'::jsonb)
      from (select * from public.hall_presence where room = p_room and last_at > now() - interval '75 seconds' order by user_id = uid desc, since limit 40) x
      join public.thinkr_usernames u on u.user_id = x.user_id left join public.thinkr_profiles pr on pr.user_id = x.user_id) end);
end $f$;

create or replace function public.hall_leave() returns void language plpgsql security definer set search_path to ''
as $f$
declare was public.hall_presence;
begin
  if auth.uid() is null then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('hall:' || auth.uid()::text, 0));
  delete from public.hall_presence where user_id = auth.uid() returning * into was;
  perform public.hall_add_time(was);
end $f$;

create or replace function public.hall_set_doing(p text) returns void language plpgsql security definer set search_path to ''
as $f$
begin
  if p is not null and not p = any (public.hall_doings()) then raise exception 'Pick one from the list.'; end if;
  update public.hall_presence set doing = p where user_id = auth.uid();
end $f$;

create or replace function public.hall_me() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid();
begin
  if not public.hall_can_open() then return jsonb_build_object('open', false, 'user', uid is not null); end if;
  return jsonb_build_object('open', true, 'user', uid is not null, 'live', public.hall_live_ok(), 'now', now(),
    'username', (select username from public.thinkr_usernames where user_id = uid), 'plus', public.thinkr_has_plus(),
    'left', case when uid is null then null else public.hall_left() end, 'free_minutes', coalesce(public.hall_setting('hall_free_seconds')::int, 300) / 60,
    'studying', public.hall_viewers('focus'), 'doings', to_jsonb(public.hall_doings()),
    'classes', (select coalesce(jsonb_agg(f.name order by f.sort, f.name), '[]'::jsonb) from public.study_folders f),
    'rooms', (select coalesce(jsonb_agg(jsonb_build_object('id', 'class:' || f.id, 'name', f.name, 'n', coalesce(c.n, 0)) order by f.sort, f.name), '[]'::jsonb) from public.study_folders f
      left join (select room, count(*)::int n from public.hall_presence where last_at > now() - interval '75 seconds' group by room) c on c.room = 'class:' || f.id::text),
    'open_n', (select count(*)::int from public.hall_presence where room = 'focus' and last_at > now() - interval '75 seconds'),
    'streams', case when public.hall_live_ok() then (select coalesce(jsonb_agg(public.hall_stream_json(s) order by (s.status = 'live') desc, s.starts_at), '[]'::jsonb) from public.hall_streams s
      where s.status = 'live' or (s.status = 'scheduled' and s.starts_at + make_interval(mins => s.minutes) > now() and s.starts_at < now() + interval '21 days')) else '[]'::jsonb end,
    'videos', (select coalesce(jsonb_agg(jsonb_build_object('title', v.title, 'class', v.class_name, 'yt', v.youtube) order by v.sort, v.id desc), '[]'::jsonb) from public.hall_videos v where v.active));
end $f$;

-- ---------- one streak for playing and studying ----------
-- A day counts once you finish a game or study for 5 minutes (a few seconds of slack, since time is counted in beats).
create or replace function public.arena_played(p uuid) returns setof date language sql stable security definer set search_path to ''
as $f$
  select a.day from public.arena_daily a where a.user_id = p and a.done
  union select (r.created_at at time zone 'America/New_York')::date from public.arena_runs r where r.user_id = p and r.status <> 'playing' and (not r.left_early or r.rung > 1)
  union select h.day from public.hall_usage h where h.user_id = p and h.seconds >= 285
$f$;

-- The first badge is still for finishing a game. Streak badges count study days too.
create or replace function public.arena_badges(p uuid) returns text[] language sql stable security definer set search_path to ''
as $f$
  with s as (select (public.arena_streaks(p)->>'best')::int best),
  c as (select class_slug from public.arena_daily where user_id = p and done union select class_slug from public.arena_runs where user_id = p and status <> 'playing' and rung > 1)
  select array_remove(array[
    case when exists (select 1 from c) or exists (select 1 from public.arena_runs r where r.user_id = p and r.status <> 'playing' and not r.left_early) then 'liftoff' end,
    case when s.best >= 3 then 'orbit3' end, case when s.best >= 7 then 'week' end, case when s.best >= 30 then 'moon' end,
    case when exists (select 1 from public.arena_daily where user_id = p and game = 'terminal' and done and (state->>'win')::boolean and jsonb_array_length(state->'guesses') <= 2) then 'quick' end,
    case when exists (select 1 from public.arena_daily where user_id = p and game = 'links' and done and (state->>'mistakes')::int = 0) then 'clean' end,
    case when exists (select 1 from public.arena_runs r where r.user_id = p and r.status <> 'playing' and public.arena_depth(r) >= 10) then 'deep' end,
    case when exists (select 1 from public.arena_runs r where r.user_id = p and r.status = 'won') then 'thinkrillion' end,
    case when (select count(*) from public.arena_mistakes m where m.user_id = p and m.cleared_at is not null) >= 10 then 'second' end,
    case when (select count(*) from c) >= 3 then 'explorer' end], null) from s
$f$;

create or replace function public.hall_week(p uuid) returns int language sql stable security definer set search_path to ''
as $f$ select coalesce(sum(seconds), 0)::int from public.hall_usage where user_id = p and day >= date_trunc('week', public.arena_today()::timestamp)::date $f$;

-- ---------- friends ----------
-- Friends open with Study Hall. Friend games in the Arena can open them too.
create or replace function public.thinkr_friends_on() returns boolean language sql stable security definer set search_path to ''
as $f$ select public.hall_can_open() $f$;

create or replace function public.thinkr_friend_state(p uuid) returns text language sql stable security definer set search_path to ''
as $f$
  select case when f.status = 'friends' then 'friends' when f.status = 'asked' then case when f.by_ = auth.uid() then 'sent' else 'asked' end when f.status = 'blocked' and f.by_ = auth.uid() then 'blocked' end
  from public.thinkr_friends f where f.lo = least(p, auth.uid()) and f.hi = greatest(p, auth.uid())
$f$;

-- p_do: add (or say yes to a request), remove (unfriend, take back or turn down a request), block, unblock
create or replace function public.thinkr_friend(p_username text, p_do text) returns text
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); him uuid; l uuid; h uuid; f public.thinkr_friends;
begin
  if uid is null then raise exception 'Log in first.'; end if;
  if not public.thinkr_friends_on() then raise exception 'Friends aren''t open yet.'; end if;
  if not exists (select 1 from public.thinkr_usernames where user_id = uid) then raise exception 'Pick a username first.'; end if;
  select user_id into him from public.thinkr_usernames where lower(username) = lower(regexp_replace(trim(coalesce(p_username, '')), '^@', ''));
  if him is null then raise exception 'We couldn''t find that username.'; end if;
  if him = uid then raise exception 'That''s you!'; end if;
  l := least(uid, him); h := greatest(uid, him);
  perform pg_advisory_xact_lock(hashtextextended('friend:' || l::text || h::text, 0));
  select * into f from public.thinkr_friends where lo = l and hi = h;
  if p_do = 'add' then
    if f.status = 'friends' then return 'friends'; end if;
    if f.status = 'asked' and f.by_ = him then update public.thinkr_friends set status = 'friends', at = now() where lo = l and hi = h; return 'friends'; end if;
    if f.status = 'asked' then return 'sent'; end if;
    if f.status = 'blocked' and f.by_ = uid then raise exception 'You blocked this player. Unblock them first.'; end if;
    if f.status = 'blocked' or (f.status = 'declined' and f.by_ = uid and f.at > now() - interval '30 days') or coalesce((select hidden from public.thinkr_profiles where user_id = him), false) then
      raise exception 'This player isn''t taking friend requests.'; end if;
    if (select count(*) from public.thinkr_friends where by_ = uid and status = 'asked') >= 30 then raise exception 'You have 30 requests waiting. Give those a little time first.'; end if;
    if (select count(*) from public.thinkr_friends where by_ = uid and status in ('asked', 'declined') and at > now() - interval '1 day') >= 20 then raise exception 'That''s 20 requests today. Try again tomorrow.'; end if;
    insert into public.thinkr_friends (lo, hi, by_, status) values (l, h, uid, 'asked') on conflict (lo, hi) do update set by_ = uid, status = 'asked', at = now();
    return 'sent';
  elsif p_do = 'remove' then
    if f.status = 'asked' and f.by_ = him then update public.thinkr_friends set status = 'declined', at = now() where lo = l and hi = h;
    elsif f.status in ('asked', 'friends') then delete from public.thinkr_friends where lo = l and hi = h; end if;
    return null;
  elsif p_do = 'block' then
    if f.status = 'blocked' and f.by_ <> uid then return 'blocked'; end if;
    insert into public.thinkr_friends (lo, hi, by_, status) values (l, h, uid, 'blocked') on conflict (lo, hi) do update set by_ = uid, status = 'blocked', at = now();
    delete from public.hall_cheers where from_id = him and to_id = uid and seen_at is null;
    return 'blocked';
  elsif p_do = 'unblock' then delete from public.thinkr_friends where lo = l and hi = h and status = 'blocked' and by_ = uid; return null;
  end if;
  raise exception 'Unknown action.';
end $f$;

create or replace function public.hall_cheer(p_username text, p_kind text) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); him uuid;
begin
  if uid is null then raise exception 'Log in first.'; end if;
  if not public.hall_can_open() then raise exception 'Study Hall isn''t open yet.'; end if;
  if p_kind is null or p_kind not in ('kudos', 'nudge') then raise exception 'Pick kudos or a nudge.'; end if;
  select user_id into him from public.thinkr_usernames where lower(username) = lower(regexp_replace(trim(coalesce(p_username, '')), '^@', ''));
  if him is null or public.thinkr_friend_state(him) is distinct from 'friends' then raise exception 'You can only do that with friends.'; end if;
  if p_kind = 'nudge' and exists (select 1 from public.hall_presence where user_id = him and last_at > now() - interval '75 seconds') then raise exception 'They''re studying right now.'; end if;
  insert into public.hall_cheers (from_id, to_id, kind, day) values (uid, him, p_kind, public.arena_today()) on conflict do nothing;
  if not found then raise exception '%', case when p_kind = 'kudos' then 'You already sent them kudos today.' else 'You already nudged them today.' end; end if;
  delete from public.hall_cheers where created_at < now() - interval '30 days';
end $f$;

create or replace function public.hall_seen() returns void language sql security definer set search_path to ''
as $f$ update public.hall_cheers set seen_at = now() where to_id = auth.uid() and seen_at is null $f$;

-- Your week, your calendar and your friends.
create or replace function public.hall_mine() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); dy date := public.arena_today(); mon date := date_trunc('week', public.arena_today()::timestamp)::date;
begin
  if uid is null or not public.hall_can_open() then return null; end if;
  return jsonb_build_object('today', dy, 'monday', mon, 'week', public.hall_week(uid), 'streak', public.arena_streaks(uid)->'now', 'best_streak', public.arena_streaks(uid)->'best',
    'last_week', (select coalesce(sum(seconds), 0)::int from public.hall_usage where user_id = uid and day >= mon - 7 and day < mon),
    'days', (select coalesce(jsonb_object_agg(day, seconds), '{}'::jsonb) from public.hall_usage where user_id = uid and day >= mon - 28),
    'counted', (select coalesce(jsonb_agg(d), '[]'::jsonb) from public.arena_played(uid) d where d >= mon - 28),
    'friends', (select coalesce(jsonb_agg(x.j order by (x.j->>'now')::boolean desc, (x.j->>'week')::int desc, x.j->>'username'), '[]'::jsonb) from (
      select case when coalesce(pr.hidden, false) then jsonb_build_object('username', u.username, 'hidden', true, 'now', false, 'week', 0)
        else jsonb_build_object('username', u.username, 'avatar', coalesce(pr.avatar, '{"kind":"pic","pic":"thinky"}'::jsonb), 'now', p.user_id is not null, 'class', p.class_name, 'doing', p.doing,
          'week', public.hall_week(u.user_id), 'streak', public.arena_streaks(u.user_id)->'now') end
        || jsonb_build_object('sent', (select coalesce(jsonb_agg(c.kind), '[]'::jsonb) from public.hall_cheers c where c.from_id = uid and c.to_id = u.user_id and c.day = dy)) j
      from public.thinkr_friends f join public.thinkr_usernames u on u.user_id = case when f.lo = uid then f.hi else f.lo end
      left join public.thinkr_profiles pr on pr.user_id = u.user_id left join public.hall_presence p on p.user_id = u.user_id and p.last_at > now() - interval '75 seconds'
      where uid in (f.lo, f.hi) and f.status = 'friends' order by f.at desc limit 100) x),
    'asks', (select coalesce(jsonb_agg(u.username order by f.at desc), '[]'::jsonb) from public.thinkr_friends f join public.thinkr_usernames u on u.user_id = f.by_ where uid in (f.lo, f.hi) and f.status = 'asked' and f.by_ <> uid),
    'sent', (select coalesce(jsonb_agg(u.username order by f.at desc), '[]'::jsonb) from public.thinkr_friends f join public.thinkr_usernames u on u.user_id = case when f.lo = uid then f.hi else f.lo end where f.by_ = uid and f.status = 'asked'),
    'inbox', (select coalesce(jsonb_agg(jsonb_build_object('from', u.username, 'kind', c.kind) order by c.id desc), '[]'::jsonb) from public.hall_cheers c join public.thinkr_usernames u on u.user_id = c.from_id where c.to_id = uid and c.seen_at is null));
end $f$;

-- One profile: the Arena's, plus hours studied this week and a friend button once Study Hall is open.
create or replace function public.thinkr_profile(p_username text) returns jsonb language plpgsql stable security definer set search_path to ''
as $f$
declare who public.thinkr_usernames; mine boolean; hid boolean; x int; lv int; hall jsonb := '{}';
begin
  if auth.uid() is null then raise exception 'Log in to see profiles.'; end if;
  select * into who from public.thinkr_usernames where lower(username) = lower(regexp_replace(trim(coalesce(p_username, '')), '^@', ''));
  if not found then return null; end if;
  mine := who.user_id = auth.uid(); hid := coalesce((select hidden from public.thinkr_profiles where user_id = who.user_id), false);
  if public.thinkr_friends_on() then hall := jsonb_build_object('friends_on', true, 'friend', case when mine then null else public.thinkr_friend_state(who.user_id) end); end if;
  if hid and not mine then return jsonb_build_object('username', who.username, 'hidden', true, 'me', false) || hall; end if;
  if public.hall_can_open() then hall := hall || jsonb_build_object('study_week', public.hall_week(who.user_id)); end if;
  x := public.arena_xp(who.user_id); lv := public.arena_level(x);
  return jsonb_build_object('username', who.username, 'me', mine, 'hidden', hid, 'xp', x, 'level', lv, 'at', (public.arena_levels())[lv], 'next', (public.arena_levels())[lv + 1],
    'streak', public.arena_streaks(who.user_id)->'now', 'best_streak', public.arena_streaks(who.user_id)->'best', 'badges', to_jsonb(public.arena_badges(who.user_id)), 'bests', public.arena_bests(who.user_id),
    'avatar', public.arena_card(who.user_id)->'avatar') || hall || case when mine then jsonb_build_object('parts', public.thinkr_avatar_parts()) else '{}'::jsonb end;
end $f$;

do $g$ declare f text; begin
  foreach f in array array['hall_set_doing(text)', 'thinkr_friend(text, text)', 'hall_cheer(text, text)', 'hall_seen()', 'hall_mine()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated'; end loop;
  foreach f in array array['hall_doings()', 'hall_add_time(public.hall_presence)', 'hall_week(uuid)', 'thinkr_friend_state(uuid)', 'thinkr_friends_on()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; end loop;
end $g$;
