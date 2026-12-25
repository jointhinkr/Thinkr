-- Arena games with friends (Cami, Dec 25, 2026: "multiplayer games so u can enter the arena and join with ur friends").
-- A private room with a 6 character code, 2 to 8 players, 10 questions, everyone on the same question at once. No strangers and no typing: players pick from set reactions.
-- Star Race: the most stars wins. Crew Dive: the whole crew shares 3 shields and loses one whenever fewer than half get it right.
-- The clock is the database's. Pages ask for the state every second or two, and whoever asks first after the time is up moves the game on.
-- Answers and scores for a question are never sent before it closes. Off until arena_party_open is true; testers and admins can try it first.
insert into public.thinkr_settings (key, value) values ('arena_party_open', 'false') on conflict (key) do nothing;

create table if not exists public.arena_parties (
  id uuid primary key default gen_random_uuid(), code text not null unique, class_slug text not null references public.arena_classes(slug) on delete cascade,
  mode text not null check (mode in ('race', 'crew')), pace text not null check (pace in ('quick', 'calm')), host uuid not null,
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'done', 'gone')), qids bigint[] not null default '{}', n int not null default 0,
  phase text not null default 'count' check (phase in ('count', 'ask', 'reveal')), phase_at timestamptz not null default now(), phase_end timestamptz not null default now(),
  shields int not null default 3, won boolean, free_game boolean not null default false, voided boolean not null default false, next_code text,
  created_at timestamptz not null default now(), started_at timestamptz, finished_at timestamptz
);
create index if not exists arena_parties_open on public.arena_parties (created_at) where status in ('lobby', 'playing');
create table if not exists public.arena_party_players (
  party uuid not null references public.arena_parties(id) on delete cascade, user_id uuid not null references auth.users(id) on delete cascade,
  day date not null, joined_at timestamptz not null default now(), seen_at timestamptz not null default now(), left_at timestamptz, kicked boolean not null default false, played boolean not null default false,
  score int not null default 0, streak int not null default 0, right_ int not null default 0, react text, react_at timestamptz, primary key (party, user_id)
);
create index if not exists arena_party_players_user on public.arena_party_players (user_id, day);
create table if not exists public.arena_party_answers (
  party uuid not null references public.arena_parties(id) on delete cascade, n int not null, user_id uuid not null references auth.users(id) on delete cascade,
  choice int not null, ok boolean not null, points int not null default 0, at timestamptz not null default now(), primary key (party, n, user_id)
);
create table if not exists public.arena_party_invites (
  party uuid not null references public.arena_parties(id) on delete cascade, to_id uuid not null references auth.users(id) on delete cascade, from_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now(), primary key (party, to_id)
);
create index if not exists arena_party_invites_to on public.arena_party_invites (to_id, at);
do $g$ declare t text; begin foreach t in array array['arena_parties', 'arena_party_players', 'arena_party_answers', 'arena_party_invites'] loop
  execute 'alter table public.' || t || ' enable row level security'; execute 'revoke all on public.' || t || ' from anon, authenticated'; end loop; end $g$;

create or replace function public.arena_party_ok() returns boolean language sql stable security definer set search_path to ''
as $f$ select coalesce((select value #>> '{}' from public.thinkr_settings where key = 'arena_party_open') = 'true', false) or public.thinkr_plus_is_tester() $f$;

-- Why this player can't take a seat, or null. A game hosted by someone with Thinkr+ or that class's cram pack is free for guests, up to 3 a day.
-- A game hosted by a free account is each free player's one game for the day.
create or replace function public.arena_party_cost(p_class text, p_free boolean) returns text language sql stable security definer set search_path to ''
as $f$
  select case when public.arena_unlimited(p_class) then null
    when p_free then case when public.arena_free_left() <= 0 then 'You''ve played your free game for today. A new one opens at midnight, and Thinkr+ has no daily limit.' end
    when (select count(*) from public.arena_party_players x join public.arena_parties p on p.id = x.party where x.user_id = auth.uid() and x.day = public.arena_today() and x.played and not p.free_game) >= 3
      then 'You''ve joined 3 games hosted by members today. More open at midnight, and Thinkr+ has no daily limit.' end
$f$;

create or replace function public.arena_party_code() returns text language plpgsql volatile security definer set search_path to ''
as $f$
declare a text := 'BCDFGHJKLMNPQRSTVWXZ23456789'; c text;
begin
  loop
    c := (select string_agg(substr(a, 1 + (get_byte(b, i) % 28), 1), '') from (select decode(replace(gen_random_uuid()::text, '-', ''), 'hex') b) z, generate_series(9, 14) i);
    exit when not exists (select 1 from public.arena_parties where code = c);
  end loop;
  return c;
end $f$;

-- Moves a game on when its time is up. Call it with nothing else locked but the player's own arena lock.
create or replace function public.arena_party_tick(p_id uuid) returns public.arena_parties
 language plpgsql security definer set search_path to ''
as $f$
declare p public.arena_parties; last_ timestamptz; h uuid; here int; done_ int; rights int; ends boolean;
begin
  select * into p from public.arena_parties where id = p_id for update;
  if p.id is null or p.status not in ('lobby', 'playing') then return p; end if;
  select max(seen_at) into last_ from public.arena_party_players where party = p_id and left_at is null;
  if last_ is null or (p.status = 'lobby' and (p.created_at < now() - interval '2 hours' or last_ < now() - interval '10 minutes')) or (p.status = 'playing' and last_ < now() - interval '90 seconds') then
    update public.arena_parties set status = 'gone', finished_at = now() where id = p_id returning * into p; return p; end if;
  -- the host left or lost their connection: the player who's been here longest takes over
  if not exists (select 1 from public.arena_party_players where party = p_id and user_id = p.host and left_at is null and seen_at > now() - interval '30 seconds') then
    select user_id into h from public.arena_party_players where party = p_id and left_at is null and seen_at > now() - interval '12 seconds' order by joined_at limit 1;
    if h is not null then update public.arena_parties set host = h where id = p_id returning * into p; end if;
  end if;
  if p.status <> 'playing' then return p; end if;
  if p.phase = 'count' and now() >= p.phase_end then
    update public.arena_parties set phase = 'ask', n = 1, phase_at = now(), phase_end = now() + make_interval(secs => case p.pace when 'quick' then 20 else 40 end) where id = p_id returning * into p;
  elsif p.phase = 'ask' then
    select count(*), count(*) filter (where exists (select 1 from public.arena_party_answers a where a.party = p_id and a.n = p.n and a.user_id = x.user_id)) into here, done_
      from public.arena_party_players x where x.party = p_id and x.left_at is null and x.seen_at > now() - interval '12 seconds';
    -- one extra second for an answer that's on its way
    if now() >= p.phase_end + interval '1 second' or (here > 0 and here = done_) then
      update public.arena_party_players x set score = x.score + coalesce(a.points, 0), right_ = x.right_ + case when a.ok then 1 else 0 end, streak = case when a.ok then x.streak + 1 else 0 end
        from public.arena_party_players y left join public.arena_party_answers a on a.party = y.party and a.user_id = y.user_id and a.n = p.n where y.party = p_id and x.party = y.party and x.user_id = y.user_id and x.left_at is null;
      insert into public.arena_mistakes (user_id, question_id) select user_id, p.qids[p.n] from public.arena_party_answers where party = p_id and n = p.n and not ok
        on conflict (user_id, question_id) do update set created_at = now(), cleared_at = null;
      select count(*) into rights from public.arena_party_answers a join public.arena_party_players x on x.party = a.party and x.user_id = a.user_id and x.left_at is null where a.party = p_id and a.n = p.n and a.ok;
      update public.arena_parties set phase = 'reveal', phase_at = now(), phase_end = now() + make_interval(secs => case p.pace when 'quick' then 7 else 12 end),
        shields = shields - case when p.mode = 'crew' and rights * 2 < greatest(here, done_, 1) then 1 else 0 end where id = p_id returning * into p;
    end if;
  elsif p.phase = 'reveal' and now() >= p.phase_end then
    ends := (p.mode = 'crew' and p.shields <= 0) or p.n >= cardinality(p.qids);
    if ends then update public.arena_parties set status = 'done', won = not (p.mode = 'crew' and p.shields <= 0), finished_at = now() where id = p_id returning * into p;
    else update public.arena_parties set phase = 'ask', n = p.n + 1, phase_at = now(), phase_end = now() + make_interval(secs => case p.pace when 'quick' then 20 else 40 end) where id = p_id returning * into p; end if;
  end if;
  return p;
end $f$;

-- What one player may see right now. Pictures and levels go out while people gather, at the end and when someone comes in, not on every tick of a game.
create or replace function public.arena_party_view(p public.arena_parties, p_cards boolean default false) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); q public.arena_questions; mine public.arena_party_answers; open_ boolean;
begin
  if p.status = 'playing' and p.phase <> 'count' then
    select * into q from public.arena_questions where id = p.qids[p.n]; select * into mine from public.arena_party_answers where party = p.id and n = p.n and user_id = uid; end if;
  open_ := p.status = 'playing' and p.phase = 'reveal';
  return jsonb_build_object('code', p.code, 'class', p.class_slug, 'class_name', (select name from public.arena_classes where slug = p.class_slug), 'mode', p.mode, 'pace', p.pace, 'status', p.status, 'host', p.host = uid, 'free_game', p.free_game,
    'n', p.n, 'total', greatest(cardinality(p.qids), 10), 'phase', p.phase, 'left_ms', greatest(0, round(extract(epoch from p.phase_end - now()) * 1000)), 'len_ms', round(extract(epoch from p.phase_end - p.phase_at) * 1000),
    'shields', p.shields, 'won', p.won, 'next', p.next_code,
    'question', case when q.id is not null then jsonb_build_object('id', q.id, 'q', q.q, 'options', q.options, 'unit', q.unit) end, 'chose', mine.choice,
    'reveal', case when open_ then jsonb_build_object('answer', q.answer, 'why', q.why, 'ok', coalesce(mine.ok, false), 'points', coalesce(mine.points, 0),
      'right', (select count(*) from public.arena_party_answers a where a.party = p.id and a.n = p.n and a.ok)) end,
    'players', (select coalesce(jsonb_agg(jsonb_build_object('name', u.username, 'me', x.user_id = uid, 'host', x.user_id = p.host, 'here', x.left_at is null and x.seen_at > now() - interval '12 seconds', 'left', x.left_at is not null,
        'score', x.score, 'streak', x.streak, 'right', x.right_, 'avatar', case when k.c ->> 'open' = 'true' then k.c -> 'avatar' end, 'level', case when k.c ->> 'open' = 'true' then k.c -> 'level' end,
        'answered', p.status = 'playing' and a.user_id is not null, 'ok', case when open_ then coalesce(a.ok, false) end, 'plus', case when open_ then coalesce(a.points, 0) end,
        'react', case when x.react_at > now() - interval '6 seconds' then jsonb_build_object('k', x.react, 'at', extract(epoch from x.react_at)) end) order by x.score desc, x.joined_at), '[]'::jsonb)
      from public.arena_party_players x join public.thinkr_usernames u on u.user_id = x.user_id cross join lateral (select case when p_cards or p.status <> 'playing' or p.phase = 'count' then public.arena_card(x.user_id) end c) k
      left join public.arena_party_answers a on a.party = p.id and a.n = p.n and a.user_id = x.user_id where x.party = p.id and not x.kicked and (x.left_at is null or x.played)));
end $f$;

-- Gets out of every other game first, so nobody sits in two at once.
create or replace function public.arena_party_quit(p_not uuid default null) returns void language plpgsql security definer set search_path to ''
as $f$
begin
  delete from public.arena_party_players x using public.arena_parties p where x.user_id = auth.uid() and p.id = x.party and p.status = 'lobby' and p.id is distinct from p_not and not x.kicked;
  update public.arena_party_players x set left_at = now() from public.arena_parties p where x.user_id = auth.uid() and x.left_at is null and p.id = x.party and p.status = 'playing' and p.id is distinct from p_not;
end $f$;
create or replace function public.arena_party_ready() returns uuid language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); stop_ text;
begin
  if uid is null then raise exception 'Log in to play.'; end if;
  if not public.arena_party_ok() then raise exception 'Games with friends aren''t open yet.'; end if;
  stop_ := public.thinkr_stopped(uid, true); if stop_ is not null then raise exception '%', stop_; end if;
  if not exists (select 1 from public.thinkr_usernames where user_id = uid) then raise exception 'Pick a username first.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('arena:' || uid::text, 0));
  return uid;
end $f$;

create or replace function public.arena_party_create(p_class text, p_mode text, p_pace text, p_from text default null) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := public.arena_party_ready(); free_ boolean; why text; p public.arena_parties; old_ public.arena_parties;
begin
  if p_mode is null or p_mode not in ('race', 'crew') or p_pace is null or p_pace not in ('quick', 'calm') then raise exception 'Pick a game first.'; end if;
  if not public.arena_class_ok(p_class) then raise exception 'That class isn''t open yet.'; end if;
  if (select count(distinct rung) from public.arena_questions where class_slug = p_class and status = 'live') < 10 then raise exception 'This class doesn''t have enough questions yet.'; end if;
  if (select count(*) from public.arena_parties where host = uid and created_at > now() - interval '1 day') >= 60 then raise exception 'That''s a lot of games today. Try again tomorrow.'; end if;
  -- play again: everyone from the last game gets pointed to one new room
  if p_from is not null then
    select * into old_ from public.arena_parties where code = upper(p_from) and status = 'done' for update;
    if old_.next_code is not null then return public.arena_party_join(old_.next_code); end if;
    if old_.host is distinct from uid then old_ := null; end if;
  end if;
  perform public.arena_party_quit();
  free_ := not public.arena_unlimited(p_class); why := public.arena_party_cost(p_class, free_); if why is not null then raise exception '%', why; end if;
  insert into public.arena_parties (code, class_slug, mode, pace, host, free_game) values (public.arena_party_code(), p_class, p_mode, p_pace, uid, free_) returning * into p;
  insert into public.arena_party_players (party, user_id, day) values (p.id, uid, public.arena_today());
  if old_.id is not null then update public.arena_parties set next_code = p.code where id = old_.id; end if;
  delete from public.arena_party_answers where at < now() - interval '30 days'; delete from public.arena_party_invites where at < now() - interval '1 day';
  return public.arena_party_view(p);
end $f$;

create or replace function public.arena_party_join(p_code text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := public.arena_party_ready(); p public.arena_parties; me public.arena_party_players; why text;
begin
  select * into p from public.arena_parties where code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  if p.id is null or p.status = 'gone' then raise exception 'We couldn''t find that game. Check the code, or ask for a new one.'; end if;
  if not public.arena_class_ok(p.class_slug) then raise exception 'That class isn''t open yet.'; end if;
  p := public.arena_party_tick(p.id);
  select * into me from public.arena_party_players where party = p.id and user_id = uid;
  if me.kicked then raise exception 'The host took you out of this game.'; end if;
  if p.status = 'gone' then raise exception 'We couldn''t find that game. Check the code, or ask for a new one.'; end if;
  if me.user_id is not null then
    if p.status in ('lobby', 'playing') then perform public.arena_party_quit(p.id); update public.arena_party_players set left_at = null, seen_at = now() where party = p.id and user_id = uid; end if;
    return public.arena_party_view(p, true);
  end if;
  if p.status = 'done' then raise exception 'That game is over. Ask your friend for a new code.'; end if;
  if p.status = 'playing' then raise exception 'That game already started. Ask your friend to play again and send you the new code.'; end if;
  if (select count(*) from public.arena_party_players where party = p.id and left_at is null) >= 8 then raise exception 'That game is full. 8 players is the most.'; end if;
  if exists (select 1 from public.arena_party_players x join public.thinkr_friends f on f.lo = least(x.user_id, uid) and f.hi = greatest(x.user_id, uid) and f.status = 'blocked' where x.party = p.id and x.left_at is null) then raise exception 'You can''t join this game.'; end if;
  perform public.arena_party_quit(p.id);
  why := public.arena_party_cost(p.class_slug, p.free_game); if why is not null then raise exception '%', why; end if;
  insert into public.arena_party_players (party, user_id, day) values (p.id, uid, public.arena_today());
  delete from public.arena_party_invites where party = p.id and to_id = uid;
  return public.arena_party_view(p);
end $f$;

create or replace function public.arena_party_state(p_code text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare p public.arena_parties; me public.arena_party_players;
begin
  if auth.uid() is null then raise exception 'Log in to play.'; end if;
  select * into p from public.arena_parties where code = upper(p_code);
  select * into me from public.arena_party_players where party = p.id and user_id = auth.uid();
  if me.user_id is null then return jsonb_build_object('status', 'out'); end if;
  if me.kicked then return jsonb_build_object('status', 'kicked'); end if;
  if public.thinkr_stopped(auth.uid(), true) is not null then return jsonb_build_object('status', 'stopped', 'why', public.thinkr_stopped(auth.uid(), true)); end if;
  if p.status in ('lobby', 'playing') then
    p := public.arena_party_tick(p.id);
    if p.status in ('lobby', 'playing') and me.left_at is null then update public.arena_party_players set seen_at = now() where party = p.id and user_id = auth.uid(); end if;
  end if;
  return public.arena_party_view(p);
end $f$;

create or replace function public.arena_party_start(p_code text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := public.arena_party_ready(); p public.arena_parties; ids bigint[];
begin
  select * into p from public.arena_parties where code = upper(p_code) for update;
  if p.id is null or p.status <> 'lobby' then raise exception 'That game already started.'; end if;
  if p.host <> uid then raise exception 'Only the host can start the game.'; end if;
  update public.arena_party_players set seen_at = now() where party = p.id and user_id = uid;
  -- anyone who closed the page isn't in the game
  delete from public.arena_party_players where party = p.id and not kicked and seen_at < now() - interval '20 seconds';
  if (select count(*) from public.arena_party_players where party = p.id and left_at is null) < 2 then raise exception 'You need at least one friend here to start.'; end if;
  -- one question from each of 10 different levels, easy to hard, and ones these players haven't had together lately come first
  select array_agg(id order by rung) into ids from (
    select * from (select distinct on (q.rung) q.id, q.rung from public.arena_questions q where q.class_slug = p.class_slug and q.status = 'live'
      order by q.rung, (select count(*) from public.arena_parties o join public.arena_party_players x on x.party = o.id and x.played join public.arena_party_players y on y.party = p.id and y.user_id = x.user_id
        where o.created_at > now() - interval '14 days' and q.id = any (o.qids)), random()) one_each order by random() limit 10) ten;
  if coalesce(cardinality(ids), 0) < 10 then raise exception 'This class doesn''t have enough questions yet.'; end if;
  update public.arena_party_players set played = true, day = public.arena_today() where party = p.id and left_at is null;
  update public.arena_parties set status = 'playing', qids = ids, phase = 'count', n = 0, phase_at = now(), phase_end = now() + interval '4 seconds', started_at = now() where id = p.id returning * into p;
  return public.arena_party_view(p);
end $f$;

create or replace function public.arena_party_answer(p_code text, p_n int, p_choice int) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); p public.arena_parties; me public.arena_party_players; good boolean; left_ numeric; pts int := 0;
begin
  if uid is null then raise exception 'Log in to play.'; end if;
  if p_choice is null or p_choice not between 0 and 3 then raise exception 'Pick an answer.'; end if;
  select * into p from public.arena_parties where code = upper(p_code) for update;
  select * into me from public.arena_party_players where party = p.id and user_id = uid;
  if me.user_id is null or me.left_at is not null or me.kicked then raise exception 'You aren''t in this game.'; end if;
  if p.status <> 'playing' or p.phase <> 'ask' or p.n is distinct from p_n or now() > p.phase_end + interval '1 second' then return jsonb_build_object('late', true) || public.arena_party_view(p); end if;
  good := (select answer = p_choice from public.arena_questions where id = p.qids[p.n]);
  if good then
    left_ := greatest(0, extract(epoch from p.phase_end - now()) / extract(epoch from p.phase_end - p.phase_at));
    pts := 100 + case when p.mode = 'race' and p.pace = 'quick' then round(50 * left_)::int else 0 end + case when p.mode = 'race' then least(50, 10 * me.streak) else 0 end;
  end if;
  insert into public.arena_party_answers (party, n, user_id, choice, ok, points) values (p.id, p.n, uid, p_choice, good, pts) on conflict do nothing;
  update public.arena_party_players set seen_at = now() where party = p.id and user_id = uid;
  p := public.arena_party_tick(p.id);
  return public.arena_party_view(p);
end $f$;

create or replace function public.arena_party_react(p_code text, p_kind text) returns void language plpgsql security definer set search_path to ''
as $f$
begin
  if p_kind is null or p_kind not in ('nice', 'gg', 'wow', 'close', 'hurry', 'thanks', 'ready', 'oops') then raise exception 'Pick one from the list.'; end if;
  if public.thinkr_stopped(auth.uid()) is not null then raise exception '%', public.thinkr_stopped(auth.uid()); end if;
  update public.arena_party_players x set react = p_kind, react_at = now() from public.arena_parties p where p.code = upper(p_code) and x.party = p.id and x.user_id = auth.uid() and x.left_at is null and (x.react_at is null or x.react_at < now() - interval '2 seconds');
end $f$;

create or replace function public.arena_party_leave(p_code text) returns void language plpgsql security definer set search_path to ''
as $f$
declare p public.arena_parties;
begin
  select * into p from public.arena_parties where code = upper(p_code) for update; if p.id is null or auth.uid() is null then return; end if;
  if p.status = 'lobby' then delete from public.arena_party_players where party = p.id and user_id = auth.uid() and not kicked;
  elsif p.status = 'playing' then update public.arena_party_players set left_at = now() where party = p.id and user_id = auth.uid() and left_at is null; end if;
  perform public.arena_party_tick(p.id);
end $f$;

create or replace function public.arena_party_kick(p_code text, p_username text) returns jsonb language plpgsql security definer set search_path to ''
as $f$
declare p public.arena_parties; him uuid;
begin
  select * into p from public.arena_parties where code = upper(p_code) for update;
  if p.id is null or p.status not in ('lobby', 'playing') or p.host is distinct from auth.uid() then raise exception 'Only the host can do that.'; end if;
  select user_id into him from public.thinkr_usernames where lower(username) = lower(p_username);
  if him = auth.uid() then raise exception 'Use Leave to get out of the game.'; end if;
  update public.arena_party_players set kicked = true, left_at = coalesce(left_at, now()) where party = p.id and user_id = him;
  if not found then raise exception 'They already left.'; end if;
  p := public.arena_party_tick(p.id);
  return public.arena_party_view(p);
end $f$;

create or replace function public.arena_party_invite(p_code text, p_username text) returns void language plpgsql security definer set search_path to ''
as $f$
declare p public.arena_parties; him uuid;
begin
  select x.* into p from public.arena_parties x join public.arena_party_players y on y.party = x.id and y.user_id = auth.uid() and y.left_at is null where x.code = upper(p_code) and x.status = 'lobby';
  if p.id is null then raise exception 'That game already started.'; end if;
  select user_id into him from public.thinkr_usernames where lower(username) = lower(p_username);
  if him is null or public.thinkr_friend_state(him) is distinct from 'friends' then raise exception 'You can only invite friends.'; end if;
  if exists (select 1 from public.arena_party_players where party = p.id and user_id = him) then raise exception 'They''re already in, or the host took them out.'; end if;
  insert into public.arena_party_invites (party, to_id, from_id) values (p.id, him, auth.uid()) on conflict do nothing;
end $f$;

-- For the Arena's front page: a game to go back to, invites from friends, and the friends you could invite.
create or replace function public.arena_party_home() returns jsonb language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid();
begin
  if uid is null or not public.arena_party_ok() then return jsonb_build_object('open', false); end if;
  return jsonb_build_object('open', true,
    'mine', (select p.code from public.arena_parties p join public.arena_party_players x on x.party = p.id where x.user_id = uid and x.left_at is null and p.status in ('lobby', 'playing') and x.seen_at > now() - interval '5 minutes' order by x.joined_at desc limit 1),
    'invites', (select coalesce(jsonb_agg(jsonb_build_object('from', u.username, 'code', p.code, 'mode', p.mode, 'class_name', c.name) order by i.at desc), '[]'::jsonb) from public.arena_party_invites i join public.arena_parties p on p.id = i.party and p.status = 'lobby' and p.created_at > now() - interval '2 hours'
      join public.arena_classes c on c.slug = p.class_slug join public.thinkr_usernames u on u.user_id = i.from_id
      where i.to_id = uid and public.thinkr_friend_state(i.from_id) = 'friends' and exists (select 1 from public.arena_party_players x where x.party = p.id and x.left_at is null and x.seen_at > now() - interval '1 minute')),
    'friends', (select coalesce(jsonb_agg(jsonb_build_object('username', u.username, 'avatar', case when public.arena_card(u.user_id) ->> 'open' = 'true' then public.arena_card(u.user_id) -> 'avatar' end) order by u.username), '[]'::jsonb)
      from (select case when f.lo = uid then f.hi else f.lo end o from public.thinkr_friends f where uid in (f.lo, f.hi) and f.status = 'friends' limit 100) z join public.thinkr_usernames u on u.user_id = z.o));
end $f$;

create or replace function public.arena_party_set(p_open boolean) returns void language plpgsql security definer set search_path to ''
as $f$ begin if not public.is_portal_admin() then raise exception 'Admins only.'; end if; update public.thinkr_settings set value = to_jsonb(coalesce(p_open, false)), updated_at = now() where key = 'arena_party_open'; end $f$;

-- ---------- the rest of the Arena knows about these games ----------
create or replace function pg_temp.swap(fn text, old_ text, new_ text, times int) returns void language plpgsql as $s$
declare d text := pg_get_functiondef(fn::regprocedure); n int;
begin
  n := (length(d) - length(replace(d, old_, ''))) / length(old_);
  if n <> times then raise exception 'swap: % has % of "%", expected %', fn, n, old_, times; end if;
  execute replace(d, old_, new_);
end $s$;
do $g$ declare f text; begin
  -- a game hosted by a free account is a free player's game for the day, from the moment they take a seat
  perform pg_temp.swap('public.arena_used_today()', 'and r.class_slug not in (select slug from mine)))::int', 'and r.class_slug not in (select slug from mine))' || E'\n' ||
    '        + (select count(*) from public.arena_party_players x join public.arena_parties p on p.id = x.party where x.user_id = auth.uid() and x.day = public.arena_today() and p.free_game and p.class_slug not in (select slug from mine)' || E'\n' ||
    '             and (x.played or (p.status = ''lobby'' and x.left_at is null and p.created_at > now() - interval ''2 hours''))))::int', 1);
  -- 10 XP for each right answer, inside the same 500 a day. It counts for your streak if you stayed to the end.
  perform pg_temp.swap('public.arena_xp(uuid,date)', 'where r.user_id = p and r.status <> ''playing'') g', 'where r.user_id = p and r.status <> ''playing''' || E'\n' ||
    '    union all select x.day, 10 * x.right_ from public.arena_party_players x join public.arena_parties y on y.id = x.party where x.user_id = p and x.played and y.status in (''done'', ''gone'') and not y.voided) g', 1);
  perform pg_temp.swap('public.arena_played(uuid)', '  union select h.day from public.hall_usage h', '  union select x.day from public.arena_party_players x join public.arena_parties y on y.id = x.party where x.user_id = p and x.played and x.left_at is null and y.status = ''done''' || E'\n' || '  union select h.day from public.hall_usage h', 1);
  perform pg_temp.swap('public.thinkr_friends_on()', 'select public.hall_can_open()', 'select public.hall_can_open() or public.arena_party_ok()', 1);
  perform pg_temp.swap('public.arena_admin_people()', 'jsonb_build_object(''suggest_open'',', 'jsonb_build_object(''party_open'', coalesce((select value = ''true''::jsonb from public.thinkr_settings where key = ''arena_party_open''), false), ''suggest_open'',', 1);
  -- Moderation: see them, end them, and a ban takes the player out
  perform pg_temp.swap('public.mod_admin()', 'from public.arena_daily d join public.arena_classes c on c.slug = d.class_slug) y', 'from public.arena_daily d join public.arena_classes c on c.slug = d.class_slug' || E'\n' ||
    '        union all select coalesce(p.finished_at, p.started_at, p.created_at), jsonb_build_object(''ref'', ''party:'' || p.id, ''game'', case p.mode when ''crew'' then ''Crew Dive'' else ''Star Race'' end || '' with friends ('' || (select string_agg(''@'' || u.username, '', '' order by x.joined_at) from public.arena_party_players x join public.thinkr_usernames u on u.user_id = x.user_id where x.party = p.id and not x.kicked) || '')'', ''class'', c.name, ''who'', public.mod_name(p.host), ''who_id'', p.host, ''score'', (select max(x.score) from public.arena_party_players x where x.party = p.id),' || E'\n' ||
    '            ''state'', case when p.status in (''lobby'', ''playing'') and (select max(x.seen_at) from public.arena_party_players x where x.party = p.id) > now() - interval ''2 minutes'' then ''playing'' when p.status = ''done'' then ''finished'' else ''left'' end, ''off'', p.voided, ''at'', coalesce(p.finished_at, p.started_at, p.created_at))' || E'\n' ||
    '          from public.arena_parties p join public.arena_classes c on c.slug = p.class_slug where exists (select 1 from public.arena_party_players x where x.party = p.id)) y', 1);
  perform pg_temp.swap('public.mod_act(text,text,uuid,int,text)', '    elsif k = ''daily'' then a := string_to_array', '    elsif k = ''party'' then' || E'\n' ||
    '      if p_do = ''game_end'' then update public.arena_parties set status = ''gone'', finished_at = now(), voided = true where id = v::uuid and status in (''lobby'', ''playing'') returning host into w; else update public.arena_parties set voided = p_do = ''game_off'' where id = v::uuid returning host into w; end if;' || E'\n' ||
    '    elsif k = ''daily'' then a := string_to_array', 1);
  perform pg_temp.swap('public.mod_act(text,text,uuid,int,text)', '      delete from public.hall_presence where user_id = p_who; update public.arena_runs', '      update public.arena_party_players x set left_at = now() from public.arena_parties y where y.id = x.party and y.status in (''lobby'', ''playing'') and x.user_id = p_who and x.left_at is null;' || E'\n' || '      delete from public.hall_presence where user_id = p_who; update public.arena_runs', 1);
  foreach f in array array['arena_party_create(text, text, text, text)', 'arena_party_join(text)', 'arena_party_state(text)', 'arena_party_start(text)', 'arena_party_answer(text, int, int)', 'arena_party_react(text, text)', 'arena_party_leave(text)', 'arena_party_kick(text, text)', 'arena_party_invite(text, text)', 'arena_party_home()', 'arena_party_set(boolean)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated'; end loop;
  foreach f in array array['arena_party_ok()', 'arena_party_cost(text, boolean)', 'arena_party_code()', 'arena_party_tick(uuid)', 'arena_party_view(public.arena_parties, boolean)', 'arena_party_quit(uuid)', 'arena_party_ready()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; end loop;
end $g$;
