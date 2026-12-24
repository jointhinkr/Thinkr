-- Study Hall (Dec 28, 2026): focus rooms with one shared timer, short study videos, and livestreams that only tutors can start.
-- Two switches, both off: hall_open (the page) and hall_live_open (livestreams, which also need the video service set up).
-- Video goes through LiveKit. netlify/functions/hall-live.js hands out the passes after asking the database here, and only a tutor's pass can send video.
-- Free accounts get 5 minutes a day. Students are never on camera or mic, and see usernames only.

insert into public.thinkr_settings (key, value) values ('hall_open', 'false'), ('hall_live_open', 'false'), ('hall_free_seconds', '300'),
  ('hall_cap_minutes', '4500'), ('hall_max_viewers', '90') on conflict (key) do nothing;

-- Tutors Cami picked to go live.
create table if not exists public.hall_hosts (user_id uuid primary key references auth.users(id) on delete cascade, added_by uuid, created_at timestamptz not null default now());
create table if not exists public.hall_streams (
  id uuid primary key default gen_random_uuid(), host uuid not null references auth.users(id) on delete cascade,
  title text not null, class_name text not null, starts_at timestamptz not null, minutes int not null check (minutes between 15 and 90),
  status text not null default 'scheduled' check (status in ('scheduled', 'live', 'ended', 'cancelled')),
  live_at timestamptz, ended_at timestamptz, ended_by uuid, created_at timestamptz not null default now()
);
create index if not exists hall_streams_when on public.hall_streams (starts_at) where status in ('scheduled', 'live');
-- Who is in Study Hall now. room is 'focus' or a stream's id.
create table if not exists public.hall_presence (
  user_id uuid primary key references auth.users(id) on delete cascade, room text not null, class_name text, plus boolean not null default false,
  since timestamptz not null default now(), last_at timestamptz not null default now()
);
create table if not exists public.hall_usage (user_id uuid not null references auth.users(id) on delete cascade, day date not null, seconds int not null default 0, primary key (user_id, day));
-- Seconds of video used each month, for the video service's limit.
create table if not exists public.hall_months (month date primary key, seconds bigint not null default 0);
create table if not exists public.hall_muted (stream_id uuid not null references public.hall_streams(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade, removed boolean not null default false, primary key (stream_id, user_id));
create table if not exists public.hall_chat (
  id bigserial primary key, stream_id uuid not null references public.hall_streams(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade,
  body text not null, hidden_at timestamptz, created_at timestamptz not null default now()
);
create index if not exists hall_chat_stream on public.hall_chat (stream_id, id);
create table if not exists public.hall_videos (
  id bigserial primary key, title text not null, class_name text, youtube text not null check (youtube ~ '^[A-Za-z0-9_-]{11}$'), sort int not null default 0, active boolean not null default true, created_at timestamptz not null default now()
);

do $g$ declare t text; begin
  foreach t in array array['hall_hosts', 'hall_streams', 'hall_presence', 'hall_usage', 'hall_months', 'hall_muted', 'hall_chat', 'hall_videos'] loop
    execute 'alter table public.' || t || ' enable row level security'; execute 'revoke all on public.' || t || ' from anon, authenticated';
  end loop; end $g$;

create or replace function public.hall_setting(p text) returns text language sql stable security definer set search_path to ''
as $f$ select value #>> '{}' from public.thinkr_settings where key = p $f$;
create or replace function public.hall_can_open() returns boolean language sql stable security definer set search_path to ''
as $f$ select coalesce(public.hall_setting('hall_open') = 'true', false) or public.thinkr_plus_is_tester() $f$;
create or replace function public.hall_live_ok() returns boolean language sql stable security definer set search_path to ''
as $f$ select public.hall_can_open() and (coalesce(public.hall_setting('hall_live_open') = 'true', false) or public.thinkr_plus_is_tester()) $f$;
create or replace function public.hall_is_host(uid uuid) returns boolean language sql stable security definer set search_path to ''
as $f$ select exists (select 1 from public.hall_hosts h join public.portal_tutors t on t.user_id = h.user_id and t.active where h.user_id = uid) $f$;
create or replace function public.hall_capped() returns boolean language sql stable security definer set search_path to ''
as $f$ select coalesce((select seconds from public.hall_months where month = date_trunc('month', public.arena_today())::date), 0) >= coalesce(public.hall_setting('hall_cap_minutes')::bigint, 4500) * 60 $f$;
-- Seconds left today for a free account. Null means no limit.
create or replace function public.hall_left() returns int language sql stable security definer set search_path to ''
as $f$ select case when public.thinkr_has_plus() then null else greatest(0, coalesce(public.hall_setting('hall_free_seconds')::int, 300)
  - coalesce((select seconds from public.hall_usage where user_id = auth.uid() and day = public.arena_today()), 0)) end $f$;
create or replace function public.hall_viewers(p_room text) returns int language sql stable security definer set search_path to ''
as $f$ select count(*)::int from public.hall_presence where room = p_room and last_at > now() - interval '75 seconds' $f$;
create or replace function public.hall_stream_json(s public.hall_streams) returns jsonb language sql stable security definer set search_path to ''
as $f$ select jsonb_build_object('id', s.id, 'title', s.title, 'class', s.class_name, 'starts_at', s.starts_at, 'minutes', s.minutes, 'status', s.status,
  'tutor', public.arena_person(s.host), 'mine', s.host is not distinct from auth.uid(), 'watching', case when s.status = 'live' then public.hall_viewers(s.id::text) else 0 end) $f$;

create or replace function public.hall_me() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid();
begin
  if not public.hall_can_open() then return jsonb_build_object('open', false, 'user', uid is not null); end if;
  return jsonb_build_object('open', true, 'user', uid is not null, 'live', public.hall_live_ok(), 'now', now(),
    'username', (select username from public.thinkr_usernames where user_id = uid), 'plus', public.thinkr_has_plus(),
    'left', case when uid is null then null else public.hall_left() end, 'free_minutes', coalesce(public.hall_setting('hall_free_seconds')::int, 300) / 60,
    'studying', public.hall_viewers('focus'),
    'classes', (select coalesce(jsonb_agg(f.name order by f.sort, f.name), '[]'::jsonb) from public.study_folders f),
    'streams', case when public.hall_live_ok() then (select coalesce(jsonb_agg(public.hall_stream_json(s) order by (s.status = 'live') desc, s.starts_at), '[]'::jsonb) from public.hall_streams s
      where s.status = 'live' or (s.status = 'scheduled' and s.starts_at + make_interval(mins => s.minutes) > now() and s.starts_at < now() + interval '21 days')) else '[]'::jsonb end,
    'videos', (select coalesce(jsonb_agg(jsonb_build_object('title', v.title, 'class', v.class_name, 'yt', v.youtube) order by v.sort, v.id desc), '[]'::jsonb) from public.hall_videos v where v.active));
end $f$;

-- Called every 25 seconds while someone is in a room. Counts their time and says who else is here.
create or replace function public.hall_beat(p_room text, p_class text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); was public.hall_presence; add_ int := 0; live_ boolean := false; s public.hall_streams; left_ int; host_ boolean := false;
begin
  if uid is null then return jsonb_build_object('ok', false, 'why', 'login'); end if;
  if not public.hall_can_open() then return jsonb_build_object('ok', false, 'why', 'closed'); end if;
  if not exists (select 1 from public.thinkr_usernames where user_id = uid) then return jsonb_build_object('ok', false, 'why', 'username'); end if;
  if p_room <> 'focus' then
    if p_room !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('ok', false, 'why', 'ended'); end if;
    select * into s from public.hall_streams where id = p_room::uuid;
    host_ := s.host = uid;
    if s.id is null or s.status not in ('live', 'scheduled') or (s.status = 'scheduled' and not host_) then return jsonb_build_object('ok', false, 'why', 'ended'); end if;
    if exists (select 1 from public.hall_muted where stream_id = s.id and user_id = uid and removed) then return jsonb_build_object('ok', false, 'why', 'removed'); end if;
    live_ := true;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hall:' || uid::text, 0));
  select * into was from public.hall_presence where user_id = uid;
  -- time since the last beat, unless they left and came back. A second tab doesn't count twice.
  if was.user_id is not null and was.last_at > now() - interval '75 seconds' then add_ := ceil(extract(epoch from now() - was.last_at)); end if;
  left_ := public.hall_left();
  if left_ is not null and left_ <= 0 and not host_ then delete from public.hall_presence where user_id = uid; return jsonb_build_object('ok', false, 'why', 'free'); end if;
  if live_ and not host_ and public.hall_capped() then delete from public.hall_presence where user_id = uid; return jsonb_build_object('ok', false, 'why', 'resting'); end if;
  insert into public.hall_presence (user_id, room, class_name, plus) values (uid, p_room, (select name from public.study_folders where name = p_class limit 1), left_ is null)
    on conflict (user_id) do update set room = excluded.room, class_name = excluded.class_name, plus = excluded.plus, last_at = now(),
      since = case when hall_presence.room = excluded.room and hall_presence.last_at > now() - interval '75 seconds' then hall_presence.since else now() end;
  if add_ > 0 then
    insert into public.hall_usage (user_id, day, seconds) values (uid, public.arena_today(), add_) on conflict (user_id, day) do update set seconds = hall_usage.seconds + excluded.seconds;
    if was.room <> 'focus' then insert into public.hall_months (month, seconds) values (date_trunc('month', public.arena_today())::date, add_) on conflict (month) do update set seconds = hall_months.seconds + excluded.seconds; end if;
  end if;
  return jsonb_build_object('ok', true, 'now', now(), 'left', public.hall_left(), 'count', public.hall_viewers(p_room), 'status', s.status,
    'people', case when p_room = 'focus' then (select coalesce(jsonb_agg(jsonb_build_object('name', u.username, 'class', x.class_name, 'me', x.user_id = uid) order by x.user_id = uid desc, x.since), '[]'::jsonb)
      from (select * from public.hall_presence where room = 'focus' and last_at > now() - interval '75 seconds' order by user_id = uid desc, since limit 40) x join public.thinkr_usernames u on u.user_id = x.user_id) end);
end $f$;

create or replace function public.hall_leave() returns void language sql security definer set search_path to ''
as $f$ delete from public.hall_presence where user_id = auth.uid() $f$;

-- May this person come into this stream, and as what? Asked by hall-live.js before it makes a pass.
create or replace function public.hall_join(p_id uuid) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); s public.hall_streams; b jsonb;
begin
  if uid is null then return jsonb_build_object('ok', false, 'why', 'login'); end if;
  if not public.hall_live_ok() then return jsonb_build_object('ok', false, 'why', 'closed'); end if;
  select * into s from public.hall_streams where id = p_id;
  if s.id is null or s.status in ('ended', 'cancelled') then return jsonb_build_object('ok', false, 'why', 'ended'); end if;
  if s.host = uid then
    if not public.hall_is_host(uid) then return jsonb_build_object('ok', false, 'why', 'nothost'); end if;
    if now() < s.starts_at - interval '15 minutes' then return jsonb_build_object('ok', false, 'why', 'early'); end if;
    if now() > s.starts_at + make_interval(mins => s.minutes) then return jsonb_build_object('ok', false, 'why', 'ended'); end if;
    if public.hall_capped() then return jsonb_build_object('ok', false, 'why', 'resting'); end if;
    b := public.hall_beat(p_id::text, s.class_name);
  else
    if s.status <> 'live' then return jsonb_build_object('ok', false, 'why', 'notyet'); end if;
    if not exists (select 1 from public.hall_presence where user_id = uid and room = p_id::text and last_at > now() - interval '75 seconds')
      and public.hall_viewers(p_id::text) >= coalesce(public.hall_setting('hall_max_viewers')::int, 90) then return jsonb_build_object('ok', false, 'why', 'full'); end if;
    b := public.hall_beat(p_id::text, s.class_name);
  end if;
  if not (b->>'ok')::boolean then return b; end if;
  -- the video service only ever sees this scrambled id
  return jsonb_build_object('ok', true, 'role', case when s.host = uid then 'host' else 'viewer' end, 'room', p_id, 'identity', md5(uid::text || p_id::text), 'stream', public.hall_stream_json(s), 'left', b->'left',
    'max', coalesce(public.hall_setting('hall_max_viewers')::int, 90) + 5, 'muted', exists (select 1 from public.hall_muted where stream_id = p_id and user_id = uid));
end $f$;

create or replace function public.hall_start(p_id uuid) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare s public.hall_streams;
begin
  if not public.hall_live_ok() then raise exception 'Livestreams are off right now.'; end if;
  update public.hall_streams set status = 'live', live_at = coalesce(live_at, now()) where id = p_id and host = auth.uid() and public.hall_is_host(auth.uid()) and status in ('scheduled', 'live')
    and now() between starts_at - interval '15 minutes' and starts_at + make_interval(mins => minutes) returning * into s;
  if s.id is null then raise exception 'This stream can''t start now.'; end if;
  return public.hall_stream_json(s);
end $f$;

-- The tutor or an admin ends it. hall-live.js then closes the video room, which cuts everyone off.
create or replace function public.hall_end(p_id uuid) returns boolean
 language plpgsql security definer set search_path to ''
as $f$
declare n int;
begin
  update public.hall_streams set status = case when live_at is null then 'cancelled' else 'ended' end, ended_at = now(), ended_by = auth.uid()
    where id = p_id and status in ('scheduled', 'live') and auth.uid() is not null and (host = auth.uid() or public.is_portal_admin());
  get diagnostics n = row_count;
  delete from public.hall_presence where room = p_id::text and n > 0;
  return n > 0 or (public.is_portal_admin() and exists (select 1 from public.hall_streams where id = p_id)) or exists (select 1 from public.hall_streams where id = p_id and host = auth.uid());
end $f$;

-- ---------- live chat ----------
create or replace function public.hall_in_stream(p_id uuid) returns boolean language sql stable security definer set search_path to ''
as $f$ select public.is_portal_admin() or exists (select 1 from public.hall_presence where user_id = auth.uid() and room = p_id::text and last_at > now() - interval '75 seconds') $f$;

create or replace function public.hall_chat_send(p_id uuid, p_text text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); b text := trim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')); why text; s public.hall_streams;
begin
  if uid is null then raise exception 'Log in first.'; end if;
  select * into s from public.hall_streams where id = p_id;
  -- help comes first, whatever else is going on
  if public.thinkr_crisis(b) then perform public.thinkr_safety_add('hall', 'crisis', uid, b, 'hall:' || uid || ':' || p_id); return jsonb_build_object('ok', false, 'help', true); end if;
  if s.id is null or s.status <> 'live' or not public.hall_in_stream(p_id) then raise exception 'This stream isn''t live.'; end if;
  if exists (select 1 from public.hall_muted where stream_id = p_id and user_id = uid) then raise exception 'The tutor turned off chat for you in this stream.'; end if;
  if b = '' or length(b) > 300 then raise exception 'Keep it to 300 characters.'; end if;
  why := public.tank_text_problem(b);
  if why is not null then raise exception '%', replace(why, 'in Think Tanks yet. Describe the resource instead.', 'here.'); end if;
  perform pg_advisory_xact_lock(hashtextextended('hallchat:' || uid::text, 0));
  if exists (select 1 from public.hall_chat where user_id = uid and created_at > now() - interval '4 seconds') and s.host <> uid then raise exception 'Wait a few seconds before you send another.'; end if;
  insert into public.hall_chat (stream_id, user_id, body) values (p_id, uid, b);
  delete from public.hall_chat where created_at < now() - interval '30 days';
  return jsonb_build_object('ok', true);
end $f$;

create or replace function public.hall_chat_get(p_id uuid, p_after bigint) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare s public.hall_streams; boss boolean;
begin
  select * into s from public.hall_streams where id = p_id;
  if s.id is null or auth.uid() is null then return jsonb_build_object('status', 'ended'); end if;
  if not public.hall_in_stream(p_id) then return jsonb_build_object('status', s.status, 'messages', '[]'::jsonb, 'gone', '[]'::jsonb, 'out', true); end if;
  boss := s.host = auth.uid() or public.is_portal_admin();
  return jsonb_build_object('status', s.status, 'watching', public.hall_viewers(p_id::text), 'boss', boss,
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', case when c.user_id = s.host then public.arena_person(c.user_id) else u.username end, 'host', c.user_id = s.host, 'me', c.user_id = auth.uid(), 'body', c.body) order by c.id), '[]'::jsonb)
      from (select * from public.hall_chat where stream_id = p_id and hidden_at is null and id > coalesce(p_after, 0) order by id desc limit 60) c left join public.thinkr_usernames u on u.user_id = c.user_id),
    'gone', (select coalesce(jsonb_agg(id), '[]'::jsonb) from public.hall_chat where stream_id = p_id and hidden_at > now() - interval '2 minutes'));
end $f$;

-- The tutor or an admin: 'hide' a message, 'mute' its writer in this stream, or 'remove' them from it.
create or replace function public.hall_chat_act(p_msg bigint, p_do text) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare c public.hall_chat; s public.hall_streams;
begin
  select * into c from public.hall_chat where id = p_msg; select * into s from public.hall_streams where id = c.stream_id;
  if s.id is null or auth.uid() is null or not (s.host = auth.uid() or public.is_portal_admin()) then raise exception 'Only the tutor or Thinkr can do that.'; end if;
  if p_do not in ('hide', 'mute', 'remove') then raise exception 'Pick what to do.'; end if;
  if p_do = 'hide' then update public.hall_chat set hidden_at = now() where id = p_msg and hidden_at is null;
  else
    if c.user_id = s.host then raise exception 'You can''t do that to the tutor.'; end if;
    update public.hall_chat set hidden_at = now() where stream_id = s.id and user_id = c.user_id and hidden_at is null;
    insert into public.hall_muted (stream_id, user_id, removed) values (s.id, c.user_id, p_do = 'remove') on conflict (stream_id, user_id) do update set removed = hall_muted.removed or excluded.removed;
    if p_do = 'remove' then delete from public.hall_presence where user_id = c.user_id and room = s.id::text; end if;
  end if;
end $f$;

-- Anyone in the stream can report the stream or a message. Two different people reporting a message hides it.
create or replace function public.hall_report(p_id uuid, p_msg bigint, p_unsafe boolean, p_note text) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); s public.hall_streams; c public.hall_chat; k text; who_ uuid;
begin
  if uid is null then raise exception 'Log in first.'; end if;
  select * into s from public.hall_streams where id = p_id; if s.id is null then raise exception 'That stream isn''t available.'; end if;
  if not public.hall_in_stream(p_id) and s.ended_at is null then raise exception 'Join the stream first.'; end if;
  if (select count(*) from public.thinkr_safety_alerts where source = 'hall' and ref like 'hallrep:' || uid || ':%' and created_at > now() - interval '1 day') >= 10 then raise exception 'You''ve sent a lot of reports today. Email jointhinkr@gmail.com if you need us.'; end if;
  if p_msg is not null then select * into c from public.hall_chat where id = p_msg and stream_id = p_id; if c.id is null then raise exception 'That message is gone.'; end if; end if;
  k := case when coalesce(p_unsafe, false) then 'unsafe_report' else 'report' end; who_ := coalesce(c.user_id, s.host);
  perform public.thinkr_safety_add('hall', k, who_, 'Stream: ' || s.title || ' (' || coalesce(public.arena_person(s.host), 'tutor') || E')\n' || case when c.id is not null then 'Message: ' || c.body || E'\n' else '' end
    || 'Reported by ' || coalesce((select username from public.thinkr_usernames where user_id = uid), 'someone') || ': ' || left(coalesce(nullif(trim(p_note), ''), 'no note'), 300), 'hallrep:' || uid || ':' || coalesce(p_msg::text, p_id::text));
  if c.id is not null and (coalesce(p_unsafe, false) or (select count(*) from public.thinkr_safety_alerts where source = 'hall' and ref like 'hallrep:%:' || p_msg) >= 2) and c.user_id <> s.host then
    update public.hall_chat set hidden_at = now() where id = p_msg and hidden_at is null; end if;
end $f$;

-- ---------- tutors ----------
create or replace function public.hall_tutor_home() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid();
begin
  if uid is null or not public.hall_is_host(uid) then return jsonb_build_object('show', false); end if;
  return jsonb_build_object('show', true, 'open', public.hall_live_ok(), 'classes', (select coalesce(jsonb_agg(f.name order by f.sort, f.name), '[]'::jsonb) from public.study_folders f),
    'streams', (select coalesce(jsonb_agg(public.hall_stream_json(s) order by s.starts_at), '[]'::jsonb) from public.hall_streams s where s.host = uid and s.status in ('scheduled', 'live') and s.starts_at + make_interval(mins => s.minutes) > now()),
    'past', (select coalesce(jsonb_agg(jsonb_build_object('title', p.title, 'starts_at', p.starts_at) order by p.starts_at desc), '[]'::jsonb) from (select * from public.hall_streams where host = uid and status = 'ended' order by starts_at desc limit 5) p));
end $f$;

create or replace function public.hall_schedule(p_title text, p_class text, p_starts timestamptz, p_minutes int) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); t text := trim(regexp_replace(coalesce(p_title, ''), '\s+', ' ', 'g')); why text; ends timestamptz; l timestamp;
begin
  if uid is null or not public.hall_is_host(uid) then raise exception 'Ask Thinkr to turn on livestreams for you first.'; end if;
  if length(t) < 5 or length(t) > 80 then raise exception 'Give it a title of 5 to 80 characters.'; end if;
  why := public.tank_text_problem(t); if why is not null then raise exception '%', replace(why, 'in Think Tanks yet. Describe the resource instead.', 'in titles.'); end if;
  if not exists (select 1 from public.study_folders where name = p_class) then raise exception 'Pick a class.'; end if;
  if p_minutes is null or p_minutes not in (15, 30, 45, 60, 75, 90) then raise exception 'Pick how long it is.'; end if;
  if p_starts is null or p_starts < now() + interval '10 minutes' then raise exception 'Pick a time at least 10 minutes from now.'; end if;
  if p_starts > now() + interval '21 days' then raise exception 'You can schedule up to 3 weeks ahead.'; end if;
  ends := p_starts + make_interval(mins => p_minutes); l := p_starts at time zone 'America/New_York';
  if l::time < '07:00' or (ends at time zone 'America/New_York') > l::date + time '22:00' then raise exception 'Streams run between 7 AM and 10 PM Miami time.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('hallsched', 0));
  if exists (select 1 from public.hall_streams s where s.host = uid and s.status in ('scheduled', 'live') and s.starts_at < ends and s.starts_at + make_interval(mins => s.minutes) > p_starts) then raise exception 'You already have a stream then.'; end if;
  if (select count(*) from public.hall_streams where host = uid and status = 'scheduled' and starts_at > now()) >= 10 then raise exception 'You have 10 streams scheduled. Finish or cancel one first.'; end if;
  insert into public.hall_streams (host, title, class_name, starts_at, minutes) values (uid, t, p_class, p_starts, p_minutes);
  return public.hall_tutor_home();
end $f$;

-- ---------- admin ----------
create or replace function public.hall_admin() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  return jsonb_build_object('open', public.hall_setting('hall_open') = 'true', 'live_open', public.hall_setting('hall_live_open') = 'true', 'cap', public.hall_setting('hall_cap_minutes')::int, 'capped', public.hall_capped(),
    'used', coalesce((select ceil(seconds / 60.0)::int from public.hall_months where month = date_trunc('month', public.arena_today())::date), 0), 'studying', public.hall_viewers('focus'),
    'hosts', (select coalesce(jsonb_agg(jsonb_build_object('id', h.user_id, 'name', public.arena_person(h.user_id)) order by h.created_at), '[]'::jsonb) from public.hall_hosts h),
    'tutors', (select coalesce(jsonb_agg(jsonb_build_object('id', t.user_id, 'name', coalesce(nullif(trim(t.full_name), ''), trim(t.first_name || ' ' || coalesce(t.last_initial, '')))) order by t.first_name), '[]'::jsonb)
      from public.portal_tutors t where t.active and not exists (select 1 from public.hall_hosts h where h.user_id = t.user_id)),
    'streams', (select coalesce(jsonb_agg(public.hall_stream_json(s) order by s.starts_at), '[]'::jsonb) from public.hall_streams s where s.status in ('scheduled', 'live')),
    'videos', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'title', v.title, 'class', v.class_name, 'yt', v.youtube) order by v.id desc), '[]'::jsonb) from public.hall_videos v where v.active),
    'classes', (select coalesce(jsonb_agg(f.name order by f.sort, f.name), '[]'::jsonb) from public.study_folders f),
    'reports', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'detail', a.detail, 'at', a.created_at) order by a.created_at desc), '[]'::jsonb) from public.thinkr_safety_alerts a where a.source = 'hall' and a.kind = 'report' and a.handled_at is null));
end $f$;
create or replace function public.hall_admin_set(p_open boolean, p_live boolean, p_cap int) returns void
 language plpgsql security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_open is not null then update public.thinkr_settings set value = to_jsonb(p_open) where key = 'hall_open'; end if;
  if p_live is not null then update public.thinkr_settings set value = to_jsonb(p_live) where key = 'hall_live_open'; end if;
  if p_cap is not null then if p_cap < 0 or p_cap > 1000000 then raise exception 'Pick a number of minutes from 0 to 1,000,000.'; end if; update public.thinkr_settings set value = to_jsonb(p_cap) where key = 'hall_cap_minutes'; end if;
end $f$;
create or replace function public.hall_admin_host(p_user uuid, p_on boolean) returns void
 language plpgsql security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_on then
    if not exists (select 1 from public.portal_tutors where user_id = p_user and active) then raise exception 'Pick an active tutor.'; end if;
    insert into public.hall_hosts (user_id, added_by) values (p_user, auth.uid()) on conflict do nothing;
  else
    delete from public.hall_hosts where user_id = p_user;
    update public.hall_streams set status = 'cancelled', ended_at = now(), ended_by = auth.uid() where host = p_user and status = 'scheduled';
  end if;
end $f$;
create or replace function public.hall_admin_video(p_title text, p_class text, p_link text, p_remove bigint) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare y text;
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_remove is not null then update public.hall_videos set active = false where id = p_remove; return; end if;
  y := substring(coalesce(p_link, '') from '(?:v=|youtu\.be/|/shorts/|/embed/|/live/)([A-Za-z0-9_-]{11})');
  if y is null then raise exception 'Paste a YouTube link.'; end if;
  if length(trim(coalesce(p_title, ''))) < 3 then raise exception 'Give the video a title.'; end if;
  insert into public.hall_videos (title, class_name, youtube) values (left(trim(p_title), 100), (select name from public.study_folders where name = p_class limit 1), y);
end $f$;

-- ---------- the 5 minute check (server only) ----------
-- Ends streams that ran 10 minutes over, lost their tutor for 10 minutes, or whose tutor was turned off. Says who may stay in each live room; hall-live's sweep removes the rest.
create or replace function public.hall_sweep() returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare ended jsonb;
begin
  with e as (update public.hall_streams s set status = 'ended', ended_at = now() where s.status = 'live' and (now() > s.starts_at + make_interval(mins => s.minutes + 10)
      or not public.hall_is_host(s.host) or public.hall_setting('hall_live_open') is distinct from 'true' and not exists (select 1 from public.portal_admins a where a.user_id = s.host) and not exists (select 1 from public.thinkr_plus_testers t where t.user_id = s.host)
      or (s.live_at < now() - interval '10 minutes' and not exists (select 1 from public.hall_presence p where p.user_id = s.host and p.room = s.id::text and p.last_at > now() - interval '10 minutes'))) returning s.id)
  select coalesce(jsonb_agg(id), '[]'::jsonb) into ended from e;
  update public.hall_streams set status = 'cancelled', ended_at = now() where status = 'scheduled' and starts_at + make_interval(mins => minutes) < now();
  delete from public.hall_presence where last_at < now() - interval '1 day';
  return jsonb_build_object('ended', ended, 'live', (select coalesce(jsonb_agg(jsonb_build_object('room', s.id, 'allowed', (select coalesce(jsonb_agg(md5(p.user_id::text || s.id::text)), '[]'::jsonb)
      from public.hall_presence p where p.room = s.id::text and p.last_at > now() - interval '150 seconds'
        and (p.user_id = s.host or not public.hall_capped() and (p.plus or coalesce((select seconds from public.hall_usage u where u.user_id = p.user_id and u.day = public.arena_today()), 0) <= coalesce(public.hall_setting('hall_free_seconds')::int, 300) + 60))))), '[]'::jsonb)
    from public.hall_streams s where s.status = 'live'));
end $f$;

-- ---------- who may call what ----------
do $g$ declare f record; begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'hall\_%' loop
    execute 'revoke all on function ' || f.sig || ' from public, anon, authenticated';
    if f.proname = 'hall_sweep' then execute 'grant execute on function ' || f.sig || ' to service_role';
    elsif f.proname = 'hall_me' then execute 'grant execute on function ' || f.sig || ' to anon, authenticated';
    elsif f.proname in ('hall_beat', 'hall_leave', 'hall_join', 'hall_start', 'hall_end', 'hall_chat_send', 'hall_chat_get', 'hall_chat_act', 'hall_report', 'hall_tutor_home', 'hall_schedule', 'hall_admin', 'hall_admin_set', 'hall_admin_host', 'hall_admin_video')
      then execute 'grant execute on function ' || f.sig || ' to authenticated'; end if;
  end loop; end $g$;
