-- One Moderation page in Admin, and an AI moderator (Cami, Dec 25, 2026: "from admin i also want to moderate all games status and everything",
-- "we also need ai moderators for the groups").
-- The AI moderator reads what students write in Think Tanks and stream chat before anyone else sees it, and checks usernames and school names.
-- It only ever hides text or asks a person. Muting and banning an account is always done by an admin. It's off until ai_mod_on is true, and it stops at a monthly spending cap.

insert into public.thinkr_settings (key, value) values ('ai_mod_on', 'false'), ('ai_mod_cap_cents', '1000'), ('hall_closed_rooms', '[]'), ('safety_email_2', 'null') on conflict (key) do nothing;

create table if not exists public.mod_checks (
  id bigserial primary key, kind text not null check (kind in ('post', 'reply', 'chat', 'username', 'school')), ref text not null, user_id uuid references auth.users(id) on delete cascade, body text not null,
  status text not null default 'waiting' check (status in ('waiting', 'ok', 'hid', 'ask', 'gone')), category text, reason text,
  at timestamptz not null default now(), claimed_at timestamptz, tries int not null default 0, done_at timestamptz, decided text check (decided in ('kept', 'removed')), decided_by uuid, decided_at timestamptz
);
create index if not exists mod_checks_open on public.mod_checks (status, at) where decided_at is null;
create index if not exists mod_checks_ref on public.mod_checks (kind, ref);
create table if not exists public.mod_months (month date primary key, micros bigint not null default 0, checks int not null default 0, hid int not null default 0);
-- Accounts an admin muted (can read, can't post or chat) or banned (out of groups, Study Hall and the Arena). Tutoring, payments and the Vault aren't touched.
create table if not exists public.mod_people (
  user_id uuid primary key references auth.users(id) on delete cascade, level text not null check (level in ('mute', 'ban')), until timestamptz not null, reason text, by_ uuid, at timestamptz not null default now()
);
create table if not exists public.mod_log (id bigserial primary key, at timestamptz not null default now(), by_ uuid, ai boolean not null default false, did text not null, who uuid, what text);
create index if not exists mod_log_at on public.mod_log (at desc);
alter table public.hall_chat add column if not exists waiting boolean not null default false;
alter table public.arena_runs add column if not exists voided boolean not null default false;
alter table public.arena_daily add column if not exists voided boolean not null default false;
do $g$ declare t text; begin
  foreach t in array array['mod_checks', 'mod_months', 'mod_people', 'mod_log'] loop execute format('alter table public.%I enable row level security', t); execute format('revoke all on public.%I from anon, authenticated', t); end loop; end $g$;
revoke all on sequence public.mod_checks_id_seq, public.mod_log_id_seq from anon, authenticated;

create or replace function public.mod_set(p text) returns text language sql stable security definer set search_path to '' as $f$ select value #>> '{}' from public.thinkr_settings where key = p $f$;
create or replace function public.mod_on() returns boolean language sql stable security definer set search_path to '' as $f$ select coalesce(public.mod_set('ai_mod_on') = 'true', false) $f$;
create or replace function public.mod_capped() returns boolean language sql stable security definer set search_path to ''
as $f$ select coalesce((select micros from public.mod_months where month = date_trunc('month', public.arena_today())::date), 0) >= coalesce(public.mod_set('ai_mod_cap_cents')::bigint, 1000) * 10000 $f$;
create or replace function public.mod_note(p_did text, p_who uuid, p_what text, p_ai boolean default false) returns void language sql security definer set search_path to ''
as $f$ insert into public.mod_log (by_, ai, did, who, what) values (case when p_ai then null else auth.uid() end, p_ai, p_did, p_who, left(p_what, 300)) $f$;
create or replace function public.mod_name(p uuid) returns text language sql stable security definer set search_path to ''
as $f$ select coalesce((select '@' || username from public.thinkr_usernames where user_id = p), public.arena_person(p), 'No username') $f$;

-- What to tell someone who's muted or banned, or null. p_ban_only: only a ban stops this.
create or replace function public.thinkr_stopped(p uuid, p_ban_only boolean default false) returns text language sql stable security definer set search_path to ''
as $f$
  select case when m.level = 'ban' then 'Your account can''t use groups, Study Hall or the Arena' else 'You can''t post or chat' end
      || case when m.until > now() + interval '5 years' then '.' else ' until ' || to_char(m.until at time zone 'America/New_York', 'FMMonth FMDD') || '.' end || ' If you think that''s a mistake, email jointhinkr@gmail.com.'
    from public.mod_people m where m.user_id = p and m.until > now() and (m.level = 'ban' or not p_ban_only)
$f$;

-- ---------- text waits for the AI moderator ----------
create or replace function public.mod_queue() returns trigger
 language plpgsql security definer set search_path to ''
as $f$
declare k text; b text;
begin
  if not public.mod_on() then return new; end if;
  if tg_table_name = 'tank_posts' then k := 'post'; b := new.title || E'\n' || new.body;
  elsif tg_table_name = 'tank_replies' then k := 'reply'; b := new.body;
  else k := 'chat'; b := new.body; end if;
  -- already hidden with help lines on the screen: a person has it
  if k = 'chat' then new.waiting := true;
  else
    if new.held then return new; end if;
    new.held := true;
  end if;
  insert into public.mod_checks (kind, ref, user_id, body) values (k, new.id::text, new.user_id, b);
  return new;
end $f$;
create or replace trigger mod_queue before insert on public.tank_posts for each row execute function public.mod_queue();
create or replace trigger mod_queue before insert on public.tank_replies for each row execute function public.mod_queue();
create or replace trigger mod_queue before insert on public.hall_chat for each row execute function public.mod_queue();
-- A username or school works right away, because the word filter already passed it, and is taken off within seconds if the AI says so.
create or replace function public.mod_queue_name() returns trigger
 language plpgsql security definer set search_path to ''
as $f$
declare k text; b text;
begin
  if not public.mod_on() then return null; end if;
  if tg_table_name = 'thinkr_usernames' then k := 'username'; b := new.username; if tg_op = 'UPDATE' and old.username = new.username then return null; end if;
  else k := 'school'; b := new.school; if b is null or (tg_op = 'UPDATE' and old.school is not distinct from new.school) then return null; end if; end if;
  update public.mod_checks set status = 'gone', done_at = now() where kind = k and ref = new.user_id::text and status in ('waiting', 'ask') and decided_at is null;
  if b !~ '^student[0-9]{6}$' then insert into public.mod_checks (kind, ref, user_id, body) values (k, new.user_id::text, new.user_id, b); end if;
  return null;
end $f$;
create or replace trigger mod_queue_name after insert or update of username on public.thinkr_usernames for each row execute function public.mod_queue_name();
create or replace trigger mod_queue_name after insert or update of school on public.tank_members for each row execute function public.mod_queue_name();

-- Puts waiting text up for everyone. A chat message gets a new number, so people already watching see it arrive.
create or replace function public.mod_release(c public.mod_checks) returns void
 language plpgsql security definer set search_path to ''
as $f$
begin
  if c.kind = 'post' then update public.tank_posts set held = false where id = c.ref::bigint and removed_at is null;
  elsif c.kind = 'reply' then update public.tank_replies set held = false where id = c.ref::bigint and removed_at is null;
  elsif c.kind = 'chat' then
    with n as (update public.hall_chat set waiting = false, id = nextval('public.hall_chat_id_seq') where id = c.ref::bigint and waiting returning id)
      update public.mod_checks set ref = n.id::text from n where mod_checks.id = c.id;
  end if;
end $f$;
create or replace function public.mod_new_name(p uuid) returns void language plpgsql security definer set search_path to ''
as $f$
begin
  for i in 1..20 loop
    begin
      update public.thinkr_usernames set username = 'student' || lpad((floor(random() * 1000000))::int::text, 6, '0'), changed_at = now() - interval '31 days' where user_id = p; return;
    exception when unique_violation then null; end;
  end loop;
end $f$;

-- For the checker function only. Hands out text with no names, usernames, emails or schools beside it.
create or replace function public.mod_claim(p_limit int) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare out_ jsonb;
begin
  -- stream chat is gone after 30 days everywhere, the way the privacy page says, and everything else here after 90
  delete from public.hall_chat where created_at < now() - interval '30 days';
  delete from public.mod_checks where at < now() - interval '90 days' or (kind = 'chat' and at < now() - interval '30 days');
  update public.mod_log set what = null where what is not null and at < now() - interval '30 days' and did in ('Hid a chat message', 'Said it''s fine');
  if not public.mod_on() then return jsonb_build_object('on', false, 'items', '[]'::jsonb); end if;
  update public.mod_checks set status = 'ask', reason = case when public.mod_capped() then 'The AI moderator reached its monthly limit' else 'The AI moderator couldn''t check this' end, done_at = now()
    where status = 'waiting' and (public.mod_capped() or (tries >= 3 and claimed_at < now() - interval '40 seconds'));
  with n as (select id from public.mod_checks where status = 'waiting' and tries < 3 and (claimed_at is null or claimed_at < now() - interval '40 seconds') order by (kind <> 'chat'), at limit least(greatest(p_limit, 1), 10) for update skip locked),
    u as (update public.mod_checks m set claimed_at = now(), tries = m.tries + 1 from n where m.id = n.id returning m.*)
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'kind', u.kind, 'text', u.body, 'tutor', exists (select 1 from public.portal_tutors t where t.user_id = u.user_id and t.active),
      'before', case u.kind when 'reply' then (select jsonb_build_array(p.title || E'\n' || left(p.body, 600)) from public.tank_replies r join public.tank_posts p on p.id = r.post_id where r.id = u.ref::bigint)
        when 'chat' then (select coalesce(jsonb_agg(x.t order by x.id), '[]'::jsonb) from (select h.id, case when h.user_id = u.user_id then 'Same person: ' else 'Someone else: ' end || h.body t from public.hall_chat h
          where h.stream_id = (select stream_id from public.hall_chat where id = u.ref::bigint) and h.id <> u.ref::bigint and h.created_at > now() - interval '10 minutes' and h.created_at <= u.at order by h.id desc limit 6) x)
        else '[]'::jsonb end) order by u.at), '[]'::jsonb) into out_ from u;
  return jsonb_build_object('on', true, 'items', out_);
end $f$;

-- p: id, verdict (ok, hide, ask), category, reason, micros
create or replace function public.mod_result(p jsonb) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare c public.mod_checks; v text := p->>'verdict'; cat text := left(coalesce(p->>'category', ''), 30); why text := left(nullif(trim(regexp_replace(coalesce(p->>'reason', ''), '\s+', ' ', 'g')), ''), 160); urgent boolean; cost bigint := greatest(0, coalesce((p->>'micros')::bigint, 0));
begin
  insert into public.mod_months (month, micros, checks, hid) values (date_trunc('month', public.arena_today())::date, cost, 1, case when v = 'hide' then 1 else 0 end)
    on conflict (month) do update set micros = public.mod_months.micros + excluded.micros, checks = public.mod_months.checks + 1, hid = public.mod_months.hid + excluded.hid;
  select * into c from public.mod_checks where id = (p->>'id')::bigint and status = 'waiting' for update;
  if not found then return jsonb_build_object('ok', false); end if;
  urgent := cat in ('self_harm', 'at_risk', 'threat', 'adult_approach');
  if urgent then v := 'hide'; elsif v is null or v not in ('ok', 'hide', 'ask') then v := 'ask'; end if;
  update public.mod_checks set status = case v when 'ok' then 'ok' when 'hide' then 'hid' else 'ask' end, category = nullif(cat, ''), reason = why, done_at = now() where id = c.id returning * into c;
  if v = 'ok' then perform public.mod_release(c);
  else
    if v = 'hide' and c.kind = 'username' and (select username from public.thinkr_usernames where user_id = c.user_id) = c.body then perform public.mod_new_name(c.user_id); end if;
    if v = 'hide' and c.kind = 'school' then update public.tank_members set school = null, school_at = null where user_id = c.user_id and school = c.body; end if;
    if v = 'hide' then perform public.mod_note('Hid ' || case c.kind when 'post' then 'a post' when 'reply' then 'a reply' when 'chat' then 'a chat message' when 'username' then 'a username' else 'a school name' end, c.user_id, coalesce(why || ': ', '') || c.body, true); end if;
    if urgent then perform public.thinkr_safety_add(case when c.kind = 'chat' then 'hall' else 'tanks' end, 'crisis', c.user_id, coalesce(why || E'\n', '') || c.body, 'mod:' || c.id); end if;
  end if;
  return jsonb_build_object('ok', true, 'urgent', urgent);
end $f$;

-- For the person who wrote it: is it up yet, and do they need help lines?
create or replace function public.mod_mine(p_kind text, p_ref text) returns jsonb language sql stable security definer set search_path to ''
as $f$
  select coalesce((select jsonb_build_object('state', case when c.status = 'ok' or c.decided = 'kept' then 'up' when c.status = 'waiting' then 'checking' else 'held' end, 'help', c.status = 'hid' and coalesce(c.category in ('self_harm', 'at_risk'), false))
    from public.mod_checks c where c.kind = p_kind and c.ref = p_ref and c.user_id = auth.uid() order by c.id desc limit 1), '{"state":"up","help":false}'::jsonb)
$f$;

-- ---------- stream chat, with messages waiting to be checked ----------
create or replace function public.hall_chat_send(p_id uuid, p_text text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); b text := trim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')); why text; s public.hall_streams; m public.hall_chat;
begin
  if uid is null then raise exception 'Log in first.'; end if;
  select * into s from public.hall_streams where id = p_id;
  -- help comes first, whatever else is going on
  if public.thinkr_crisis(b) then perform public.thinkr_safety_add('hall', 'crisis', uid, b, 'hall:' || uid || ':' || p_id); return jsonb_build_object('ok', false, 'help', true); end if;
  if s.id is null or s.status <> 'live' or not public.hall_in_stream(p_id) then raise exception 'This stream isn''t live.'; end if;
  why := public.thinkr_stopped(uid); if why is not null then raise exception '%', why; end if;
  if exists (select 1 from public.hall_muted where stream_id = p_id and user_id = uid) then raise exception 'The tutor turned off chat for you in this stream.'; end if;
  if b = '' or length(b) > 300 then raise exception 'Keep it to 300 characters.'; end if;
  why := public.tank_text_problem(b);
  if why is not null then raise exception '%', replace(why, 'in Think Tanks yet. Describe the resource instead.', 'here.'); end if;
  -- the AI moderator is resting or not answering, so nothing goes up unchecked
  if public.mod_on() and (public.mod_capped() or exists (select 1 from public.mod_checks where kind = 'chat' and status = 'waiting' and at < now() - interval '2 minutes' and at > now() - interval '1 hour')) then raise exception 'Chat is paused for now. You can keep watching.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('hallchat:' || uid::text, 0));
  if exists (select 1 from public.hall_chat where user_id = uid and created_at > now() - interval '4 seconds') and s.host <> uid then raise exception 'Wait a few seconds before you send another.'; end if;
  insert into public.hall_chat (stream_id, user_id, body) values (p_id, uid, b) returning * into m;
  delete from public.hall_chat where created_at < now() - interval '30 days';
  return jsonb_build_object('ok', true, 'id', m.id, 'waiting', m.waiting);
end $f$;

-- ---------- who did what ----------
create or replace function public.mod_watch() returns trigger
 language plpgsql security definer set search_path to ''
as $f$
declare staff boolean := auth.uid() is not null and public.is_portal_admin();
begin
  if tg_table_name in ('tank_posts', 'tank_replies') then
    if new.removed_at is not null and old.removed_at is null and new.removed_by is distinct from new.user_id then perform public.mod_note(case when tg_table_name = 'tank_posts' then 'Removed a post' else 'Removed a reply' end, new.user_id, new.body);
    elsif staff and ((old.removed_at is not null and new.removed_at is null) or (old.held and not new.held)) then perform public.mod_note(case when tg_table_name = 'tank_posts' then 'Put a post back up' else 'Put a reply back up' end, new.user_id, new.body); end if;
  elsif tg_table_name = 'hall_chat' then
    if new.hidden_at is not null and old.hidden_at is null and (staff or exists (select 1 from public.hall_streams s where s.id = new.stream_id and s.host = auth.uid())) then perform public.mod_note('Hid a chat message', new.user_id, new.body); end if;
  elsif tg_table_name = 'hall_muted' then perform public.mod_note(case when new.removed then 'Removed someone from a stream' else 'Turned off chat for someone in a stream' end, new.user_id, (select title from public.hall_streams where id = new.stream_id));
  elsif tg_table_name = 'hall_streams' then
    if new.status in ('ended', 'cancelled') and old.status not in ('ended', 'cancelled') and new.ended_by is not null and new.ended_by <> new.host then perform public.mod_note('Ended a stream', new.host, new.title); end if;
  end if;
  return null;
end $f$;
create or replace trigger mod_watch after update on public.tank_posts for each row execute function public.mod_watch();
create or replace trigger mod_watch after update on public.tank_replies for each row execute function public.mod_watch();
create or replace trigger mod_watch after update of hidden_at on public.hall_chat for each row execute function public.mod_watch();
create or replace trigger mod_watch after insert or update on public.hall_muted for each row execute function public.mod_watch();
create or replace trigger mod_watch after update of status on public.hall_streams for each row execute function public.mod_watch();

-- ---------- mutes, bans and closed rooms are followed everywhere ----------
create or replace function pg_temp.swap(fn text, old_ text, new_ text, times int) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(fn::regprocedure); c int := (length(d) - length(replace(d, old_, ''))) / length(old_);
begin
  if c <> times then raise exception 'moderation: % expected % of [%], found %', fn, times, old_, c; end if;
  execute replace(d, old_, new_);
end $f$;
do $g$ begin
  perform pg_temp.swap('public.tank_can_post(uuid)', '  select * into m from public.tank_members where user_id = uid;', '  if public.thinkr_stopped(uid) is not null then return public.thinkr_stopped(uid); end if;' || E'\n' || '  select * into m from public.tank_members where user_id = uid;', 1);
  perform pg_temp.swap('public.hall_beat(text,text)', '  cls := (select name from public.study_folders where name = p_class limit 1);', '  if public.thinkr_stopped(uid, true) is not null then delete from public.hall_presence where user_id = uid; return jsonb_build_object(''ok'', false, ''why'', ''stopped''); end if;'
    || E'\n' || '  if coalesce((select value ? p_room from public.thinkr_settings where key = ''hall_closed_rooms''), false) then return jsonb_build_object(''ok'', false, ''why'', ''roomclosed''); end if;' || E'\n' || '  cls := (select name from public.study_folders where name = p_class limit 1);', 1);
  perform pg_temp.swap('public.hall_cheer(text,text)', '  if not public.hall_can_open() then', '  if public.thinkr_stopped(uid) is not null then raise exception ''%'', public.thinkr_stopped(uid); end if;' || E'\n' || '  if not public.hall_can_open() then', 1);
  perform pg_temp.swap('public.thinkr_friend(text,text)', '  if p_do = ''add'' then', '  if p_do = ''add'' then' || E'\n' || '    if public.thinkr_stopped(uid, true) is not null then raise exception ''%'', public.thinkr_stopped(uid, true); end if;', 1);
  perform pg_temp.swap('public.arena_gate(text)', '  if not public.arena_unlimited(p_class)', '  if public.thinkr_stopped(auth.uid(), true) is not null then raise exception ''%'', public.thinkr_stopped(auth.uid(), true); end if;' || E'\n' || '  if not public.arena_unlimited(p_class)', 1);
  perform pg_temp.swap('public.arena_board(text,text,text)', 'and a.day >= from_ and a.done group', 'and a.day >= from_ and a.done and not a.voided group', 1);
  perform pg_temp.swap('public.arena_board(text,text,text)', 'and r.status <> ''playing''', 'and r.status <> ''playing'' and not r.voided', 1);
  perform pg_temp.swap('public.arena_board(text,text,text)', 'where s.score > 0)', 'where s.score > 0 and public.thinkr_stopped(s.user_id, true) is null)', 1);
  perform pg_temp.swap('public.hall_chat_get(uuid,bigint)', 'where stream_id = p_id and hidden_at is null and id >', 'where stream_id = p_id and hidden_at is null and not waiting and id >', 1);
end $g$;
-- A banned account can't start or go on with a game, whichever game it is.
create or replace function public.mod_stop_game() returns trigger language plpgsql security definer set search_path to ''
as $f$ begin if auth.uid() = new.user_id and public.thinkr_stopped(new.user_id, true) is not null then raise exception '%', public.thinkr_stopped(new.user_id, true); end if; return new; end $f$;
create or replace trigger mod_stop_game before insert or update on public.arena_runs for each row execute function public.mod_stop_game();
create or replace trigger mod_stop_game before insert or update on public.arena_daily for each row execute function public.mod_stop_game();

-- ---------- the Moderation page ----------
create or replace function public.mod_admin() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare mo public.mod_months;
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  select * into mo from public.mod_months where month = date_trunc('month', public.arena_today())::date;
  return jsonb_build_object(
    'ai', jsonb_build_object('on', public.mod_on(), 'cap_cents', public.mod_set('ai_mod_cap_cents')::int, 'capped', public.mod_capped(), 'micros', coalesce(mo.micros, 0), 'checks', coalesce(mo.checks, 0), 'hid', coalesce(mo.hid, 0),
      'waiting', (select count(*) from public.mod_checks where status = 'waiting'), 'stuck', (select count(*) from public.mod_checks where status = 'waiting' and at < now() - interval '10 minutes'), 'second', public.mod_set('safety_email_2')),
    -- one list: what students reported, what the AI hid and what it wasn't sure about
    'list', (select coalesce(jsonb_agg(z.j order by z.pri, z.at desc), '[]'::jsonb) from (
      select 1 pri, c.at, jsonb_build_object('ref', 'check:' || c.id, 'where', case c.kind when 'chat' then 'Stream chat' when 'username' then 'Username' when 'school' then 'School name' else 'Think Tanks' end, 'text', c.body, 'who', public.mod_name(c.user_id), 'who_id', c.user_id,
          'why', case c.status when 'waiting' then 'Waiting for the AI moderator' when 'hid' then 'The AI hid this' else 'The AI wants you to decide' end || coalesce(': ' || c.reason, ''), 'state', 'hidden', 'at', c.at, 'name', c.kind in ('username', 'school'), 'ai', true) j
        from public.mod_checks c where c.decided_at is null and (c.status = 'ask' or (c.status = 'hid' and c.at > now() - interval '14 days') or (c.status = 'waiting' and c.at < now() - interval '10 minutes'))
      union all
      select case when 'unsafe' = any (s.rs) then 0 else 1 end, s.last_, jsonb_build_object('ref', case when s.post_id is not null then 'post:' || s.post_id else 'reply:' || s.reply_id end, 'where', 'Think Tanks', 'text', coalesce(p.title || ': ' || p.body, q.body), 'who', public.mod_name(coalesce(p.user_id, q.user_id)), 'who_id', coalesce(p.user_id, q.user_id),
          'reasons', to_jsonb(s.rd), 'n', s.n, 'notes', s.notes, 'state', case when coalesce(p.removed_at, q.removed_at) is not null then 'removed' when coalesce(p.held, q.held) then 'hidden' else 'up' end, 'at', s.last_)
        from (select r.post_id, r.reply_id, count(distinct r.user_id) n, array_agg(r.reason) rs, array_agg(distinct r.reason) rd, jsonb_agg(r.note) filter (where r.note is not null) notes, max(r.created_at) last_ from public.tank_reports r where r.resolved_at is null group by 1, 2) s
        left join public.tank_posts p on p.id = s.post_id left join public.tank_replies q on q.id = s.reply_id
      union all
      select 1, a.created_at, jsonb_build_object('ref', 'alert:' || a.id, 'where', case a.source when 'hall' then 'Study Hall' when 'thinky' then 'Thinky' else 'Think Tanks' end, 'text', a.detail, 'who', public.mod_name(a.user_id), 'who_id', a.user_id, 'why', 'Someone reported this', 'state', 'reported', 'at', a.created_at)
        from public.thinkr_safety_alerts a where a.kind = 'report' and a.handled_at is null and a.source <> 'tanks') z),
    'streams', (select coalesce(jsonb_agg(public.hall_stream_json(s) || jsonb_build_object('chat', (select coalesce(jsonb_agg(jsonb_build_object('ref', 'chat:' || c.id, 'who', public.mod_name(c.user_id), 'who_id', c.user_id, 'text', c.body, 'at', c.created_at, 'hidden', c.hidden_at is not null) order by c.id desc), '[]'::jsonb)
        from (select * from public.hall_chat where stream_id = s.id and not waiting order by id desc limit 40) c)) order by (s.status = 'live') desc, s.starts_at), '[]'::jsonb) from public.hall_streams s where s.status in ('live', 'scheduled') or s.ended_at > now() - interval '1 day'),
    'rooms', (select coalesce(jsonb_agg(jsonb_build_object('room', x.room, 'name', x.name, 'closed', coalesce((select value ? x.room from public.thinkr_settings where key = 'hall_closed_rooms'), false),
        'people', (select coalesce(jsonb_agg(jsonb_build_object('who', public.mod_name(h.user_id), 'who_id', h.user_id, 'since', h.since) order by h.since), '[]'::jsonb) from public.hall_presence h where h.room = x.room and h.last_at > now() - interval '75 seconds')) order by x.o, x.name), '[]'::jsonb)
      from (select 'focus' room, 'Open room' as name, 0 o union all select 'class:' || f.id, f.name, 1 from public.study_folders f) x
      where x.o = 0 or exists (select 1 from public.hall_presence h where h.room = x.room and h.last_at > now() - interval '75 seconds') or coalesce((select value ? x.room from public.thinkr_settings where key = 'hall_closed_rooms'), false)),
    'games', (select coalesce(jsonb_agg(g.j order by g.at desc), '[]'::jsonb) from (select * from (
        select coalesce(r.finished_at, r.asked_at, r.created_at) at, jsonb_build_object('ref', 'run:' || r.id, 'game', 'Thinkrillion' || case when r.mode = 'ranked' then ', Ranked' else '' end, 'class', c.name, 'who', public.mod_name(r.user_id), 'who_id', r.user_id, 'score', r.points,
            'state', case when r.status = 'playing' and coalesce(r.asked_at, r.created_at) > now() - interval '30 minutes' then 'playing' when r.status = 'playing' then 'left' else r.status end, 'off', r.voided, 'at', coalesce(r.finished_at, r.asked_at, r.created_at)) j from public.arena_runs r join public.arena_classes c on c.slug = r.class_slug
        union all select d.updated_at, jsonb_build_object('ref', 'daily:' || d.user_id || ':' || d.class_slug || ':' || d.game || ':' || d.day, 'game', case d.game when 'terminal' then 'Terminal' else 'Think Links' end, 'class', c.name, 'who', public.mod_name(d.user_id), 'who_id', d.user_id, 'score', d.score,
            'state', case when d.done then 'finished' when d.updated_at > now() - interval '30 minutes' then 'playing' else 'left' end, 'off', d.voided, 'at', d.updated_at) from public.arena_daily d join public.arena_classes c on c.slug = d.class_slug) y order by y.at desc limit 60) g),
    'recent', (select coalesce(jsonb_agg(z.j order by z.at desc), '[]'::jsonb) from (select x.at, jsonb_build_object('ref', x.kind || ':' || x.id, 'hub', x.hub, 'text', x.t, 'who', public.mod_name(x.user_id), 'who_id', x.user_id, 'state', case when x.held then 'hidden' else 'up' end, 'at', x.at) j
        from (select 'post' kind, p.id, h.name hub, p.title || ': ' || p.body t, p.created_at at, p.held, p.user_id from public.tank_posts p join public.tank_hubs h on h.slug = p.hub where p.removed_at is null
              union all select 'reply', r.id, h.name, r.body, r.created_at, r.held, r.user_id from public.tank_replies r join public.tank_posts p on p.id = r.post_id join public.tank_hubs h on h.slug = p.hub where r.removed_at is null and p.removed_at is null) x order by x.at desc limit 40) z),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('who', public.mod_name(m.user_id), 'who_id', m.user_id, 'level', m.level, 'until', case when m.until > now() + interval '5 years' then null else m.until end, 'reason', m.reason) order by m.at desc), '[]'::jsonb) from public.mod_people m where m.until > now()),
    'log', (select coalesce(jsonb_agg(jsonb_build_object('at', l.at, 'by', case when l.ai then 'AI moderator' else coalesce(public.arena_person(l.by_), 'Thinkr') end, 'did', l.did, 'who', case when l.who is not null then public.mod_name(l.who) end, 'what', l.what) order by l.id desc), '[]'::jsonb) from (select * from public.mod_log order by id desc limit 100) l));
end $f$;

-- Looks someone up by username or email.
create or replace function public.mod_find(p text) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare u uuid; k text := lower(regexp_replace(trim(coalesce(p, '')), '^@', ''));
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  select user_id into u from public.thinkr_usernames where lower(username) = k;
  if u is null then select id into u from auth.users where lower(email) = k; end if;
  if u is null and k ~ '^[0-9a-f-]{36}$' then select id into u from auth.users where id = k::uuid; end if;
  if u is null then return null; end if;
  return jsonb_build_object('id', u, 'who', public.mod_name(u), 'email', (select email from auth.users where id = u), 'tutor', exists (select 1 from public.portal_tutors t where t.user_id = u and t.active),
    'school', (select school from public.tank_members where user_id = u), 'avatar', (select avatar from public.thinkr_profiles where user_id = u), 'hidden', coalesce((select hidden from public.thinkr_profiles where user_id = u), false),
    'stop', (select jsonb_build_object('level', level, 'until', case when until > now() + interval '5 years' then null else until end, 'reason', reason) from public.mod_people where user_id = u and until > now()),
    'posts', (select count(*) from public.tank_posts where user_id = u) + (select count(*) from public.tank_replies where user_id = u), 'removed', (select count(*) from public.tank_posts where user_id = u and removed_by is distinct from user_id and removed_at is not null) + (select count(*) from public.tank_replies where user_id = u and removed_by is distinct from user_id and removed_at is not null),
    'games', (select count(*) from public.arena_runs where user_id = u) + (select count(*) from public.arena_daily where user_id = u and done),
    'hid', (select count(*) from public.mod_checks where user_id = u and status = 'hid' and decided is distinct from 'kept'),
    'text', (select coalesce(jsonb_agg(jsonb_build_object('at', x.at, 'text', x.t, 'where', x.w) order by x.at desc), '[]'::jsonb) from (
      select * from (select created_at at, title || ': ' || body t, 'Think Tanks' w from public.tank_posts where user_id = u union all select created_at, body, 'Think Tanks' from public.tank_replies where user_id = u union all select created_at, body, 'Stream chat' from public.hall_chat where user_id = u) y order by y.at desc limit 15) x));
end $f$;

-- Every button on the page. p_do: mute, ban, unpause, name, school, picture, room_close, room_open, game_end, game_off, game_on, keep, remove, done
create or replace function public.mod_act(p_do text, p_ref text default null, p_who uuid default null, p_days int default null, p_note text default null) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare k text := split_part(coalesce(p_ref, ''), ':', 1); v text := substr(coalesce(p_ref, ''), length(split_part(coalesce(p_ref, ''), ':', 1)) + 2); c public.mod_checks; a text[]; n text := left(nullif(trim(p_note), ''), 200); w uuid; lab text;
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_do in ('mute', 'ban') then
    if p_who is null or not exists (select 1 from auth.users where id = p_who) then raise exception 'Pick an account first.'; end if;
    if exists (select 1 from public.portal_admins where user_id = p_who) then raise exception 'You can''t do that to an admin.'; end if;
    if p_days is null or p_days not between 1 and 36500 then raise exception 'Pick how long.'; end if;
    insert into public.mod_people (user_id, level, until, reason, by_) values (p_who, p_do, now() + make_interval(days => p_days), n, auth.uid()) on conflict (user_id) do update set level = excluded.level, until = excluded.until, reason = excluded.reason, by_ = excluded.by_, at = now();
    if p_do = 'ban' then
      delete from public.hall_presence where user_id = p_who; update public.arena_runs set status = 'lost', finished_at = now() where user_id = p_who and status = 'playing';
      update public.hall_streams set status = case when live_at is null then 'cancelled' else 'ended' end, ended_at = now(), ended_by = auth.uid() where host = p_who and status in ('scheduled', 'live');
    end if;
    perform public.mod_note(case p_do when 'ban' then 'Banned' else 'Muted' end || case when p_days >= 3650 then ' for good' else ' for ' || p_days || case when p_days = 1 then ' day' else ' days' end end, p_who, n);
  elsif p_do = 'unpause' then delete from public.mod_people where user_id = p_who; update public.tank_members set banned_until = null where user_id = p_who; perform public.mod_note('Let back in', p_who, null);
  elsif p_do = 'name' then lab := public.mod_name(p_who); perform public.mod_new_name(p_who); perform public.mod_note('Took away a username', p_who, lab);
  elsif p_do = 'school' then lab := (select school from public.tank_members where user_id = p_who); update public.tank_members set school = null, school_at = null where user_id = p_who; perform public.mod_note('Took off a school name', p_who, lab);
  elsif p_do = 'picture' then update public.thinkr_profiles set avatar = '{"kind":"pic","pic":"thinky"}', updated_at = now() where user_id = p_who; perform public.mod_note('Reset a profile picture', p_who, null);
  elsif p_do in ('room_close', 'room_open') then
    if p_ref is null or not (p_ref = 'focus' or exists (select 1 from public.study_folders where 'class:' || id = p_ref)) then raise exception 'That room isn''t there.'; end if;
    update public.thinkr_settings set value = (value - p_ref) || case when p_do = 'room_close' then jsonb_build_array(p_ref) else '[]'::jsonb end, updated_at = now() where key = 'hall_closed_rooms';
    if p_do = 'room_close' then delete from public.hall_presence where room = p_ref; end if;
    perform public.mod_note(case p_do when 'room_close' then 'Closed a study room' else 'Opened a study room' end, null, case when p_ref = 'focus' then 'Open room' else (select name from public.study_folders where 'class:' || id = p_ref) end);
  elsif p_do in ('game_end', 'game_off', 'game_on') then
    if k = 'run' then
      if p_do = 'game_end' then update public.arena_runs set status = 'lost', finished_at = now(), voided = true where id = v::uuid and status = 'playing' returning user_id into w; else update public.arena_runs set voided = p_do = 'game_off' where id = v::uuid returning user_id into w; end if;
    elsif k = 'daily' then a := string_to_array(v, ':'); update public.arena_daily set voided = p_do <> 'game_on', done = done or p_do = 'game_end' where user_id = a[1]::uuid and class_slug = a[2] and game = a[3] and day = a[4]::date returning user_id into w; end if;
    if w is null then raise exception 'That game already ended.'; end if;
    perform public.mod_note(case p_do when 'game_end' then 'Ended a game' when 'game_off' then 'Took a score off the leaderboard' else 'Put a score back on the leaderboard' end, w, n);
  elsif k = 'check' then
    select * into c from public.mod_checks where id = v::bigint and decided_at is null for update; if not found then raise exception 'Someone already decided that one.'; end if;
    if p_do = 'keep' then
      perform public.mod_release(c);
      if c.kind = 'username' and c.status = 'hid' then
        if exists (select 1 from public.thinkr_usernames where lower(username) = lower(c.body) and user_id <> c.user_id) then raise exception 'Someone else has that username now.'; end if;
        update public.mod_checks set decided = 'kept', decided_at = now(), decided_by = auth.uid(), status = 'ok' where id = c.id;
        update public.thinkr_usernames set username = c.body, changed_at = now() where user_id = c.user_id; delete from public.mod_checks where kind = 'username' and user_id = c.user_id and status = 'waiting';
      elsif c.kind = 'school' and c.status = 'hid' then update public.tank_members set school = c.body, school_at = now() where user_id = c.user_id and school is null; delete from public.mod_checks where kind = 'school' and user_id = c.user_id and status = 'waiting'; end if;
      if c.kind not in ('post', 'reply') then perform public.mod_note('Said it''s fine', c.user_id, c.body); end if;
    elsif p_do = 'remove' then
      if c.kind = 'post' then perform public.tank_admin_act(c.ref::bigint, null, 'remove', 'Removed by the Thinkr team');
      elsif c.kind = 'reply' then perform public.tank_admin_act(null, c.ref::bigint, 'remove', 'Removed by the Thinkr team');
      elsif c.kind = 'chat' then update public.hall_chat set hidden_at = now() where id = c.ref::bigint and hidden_at is null;
      elsif c.status <> 'hid' and c.kind = 'username' then perform public.mod_act('name', null, c.user_id);
      elsif c.status <> 'hid' then perform public.mod_act('school', null, c.user_id); end if;
    else raise exception 'Unknown action.'; end if;
    update public.mod_checks set decided = case p_do when 'keep' then 'kept' else 'removed' end, decided_at = now(), decided_by = auth.uid() where id = c.id;
    update public.thinkr_safety_alerts set handled_at = now(), handled_by = auth.uid() where ref = 'mod:' || c.id and handled_at is null and p_do = 'keep';
  elsif k in ('post', 'reply') then perform public.tank_admin_act(case when k = 'post' then v::bigint end, case when k = 'reply' then v::bigint end, case p_do when 'remove' then 'remove' when 'keep' then 'dismiss' else p_do end, 'Removed by the Thinkr team');
    update public.mod_checks set decided = case p_do when 'keep' then 'kept' else 'removed' end, decided_at = now(), decided_by = auth.uid() where kind = k and ref = v and decided_at is null;
  elsif k = 'chat' and p_do = 'remove' then perform public.hall_chat_act(v::bigint, 'hide');
  elsif k = 'alert' and p_do = 'done' then update public.thinkr_safety_alerts set handled_at = now(), handled_by = auth.uid() where id = v::bigint returning user_id into w; perform public.mod_note('Closed a report', w, null);
  else raise exception 'Unknown action.'; end if;
end $f$;

create or replace function public.mod_admin_set(p_on boolean default null, p_cap_cents int default null, p_second text default null) returns void
 language plpgsql security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_cap_cents is not null then if p_cap_cents not between 0 and 100000 then raise exception 'Pick a limit from $0 to $1,000.'; end if; update public.thinkr_settings set value = to_jsonb(p_cap_cents), updated_at = now() where key = 'ai_mod_cap_cents'; end if;
  if p_on is not null then update public.thinkr_settings set value = to_jsonb(p_on), updated_at = now() where key = 'ai_mod_on'; perform public.mod_note(case when p_on then 'Turned on the AI moderator' else 'Turned off the AI moderator' end, null, null);
    -- turned off with text still waiting: a person decides on those
    if not p_on then update public.mod_checks set status = 'ask', reason = 'The AI moderator was turned off', done_at = now() where status = 'waiting'; end if; end if;
  if p_second is not null then if trim(p_second) <> '' and trim(p_second) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That email doesn''t look right.'; end if;
    update public.thinkr_settings set value = case when trim(p_second) = '' then 'null'::jsonb else to_jsonb(lower(trim(p_second))) end, updated_at = now() where key = 'safety_email_2'; end if;
end $f$;

-- Trying it out from Admin: allowed for admins under the monthly limit, and the cost is counted.
create or replace function public.mod_try_ok() returns jsonb language sql stable security definer set search_path to ''
as $f$ select jsonb_build_object('ok', public.is_portal_admin() and not public.mod_capped(), 'why', case when not public.is_portal_admin() then 'Admins only.' else 'The AI moderator reached its monthly limit.' end) $f$;
create or replace function public.mod_try_cost(p_micros bigint) returns void language sql security definer set search_path to ''
as $f$ insert into public.mod_months (month, micros) values (date_trunc('month', public.arena_today())::date, greatest(0, p_micros)) on conflict (month) do update set micros = public.mod_months.micros + excluded.micros $f$;

-- Urgent emails can go to a second adult too.
do $g$ begin perform pg_temp.swap('public.thinkr_safety_claim()', '''items'', out_)', '''second'', public.mod_set(''safety_email_2''), ''items'', out_)', 1); end $g$;

do $g$ declare f text; begin
  foreach f in array array['mod_admin()', 'mod_find(text)', 'mod_act(text, text, uuid, int, text)', 'mod_admin_set(boolean, int, text)', 'mod_mine(text, text)', 'mod_try_ok()', 'hall_chat_send(uuid, text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated, service_role'; end loop;
  foreach f in array array['mod_set(text)', 'mod_on()', 'mod_capped()', 'mod_note(text, uuid, text, boolean)', 'mod_name(uuid)', 'thinkr_stopped(uuid, boolean)', 'mod_queue()', 'mod_queue_name()', 'mod_release(public.mod_checks)', 'mod_new_name(uuid)', 'mod_claim(int)', 'mod_result(jsonb)', 'mod_try_cost(bigint)', 'mod_watch()', 'mod_stop_game()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role'; end loop;
end $g$;
