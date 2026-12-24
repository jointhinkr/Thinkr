-- Thinky, the AI study buddy (Dec 27, 2026). Off until an admin opens it (setting thinky_open); testers and admins can try it first.
-- The page never talks to the AI directly. netlify/functions/thinky.js calls thinky_begin (as the student), then the AI, then thinky_finish (as the server).
-- Safety that doesn't depend on the AI: the help screen for anyone who writes that they might be in danger, the parent off switch,
-- daily limits, and a monthly spending cap for all of Thinky.

insert into public.thinkr_settings (key, value) values ('thinky_open', 'false'), ('thinky_cap_cents', '2000'), ('thinky_daily', '40'), ('thinky_free', '5') on conflict (key) do nothing;

create or replace function public.thinky_setting(p text) returns text language sql stable security definer set search_path to ''
as $f$ select value #>> '{}' from public.thinkr_settings where key = p $f$;

-- Who uses the account, asked once. 13 to 17: a parent gets an email with their own on/off page.
create table if not exists public.thinky_people (
  user_id uuid primary key references auth.users(id) on delete cascade,
  who text not null check (who in ('teen', 'adult', 'parent')),
  parent_email text, token_hash text unique, off_at timestamptz, off_by text check (off_by in ('parent', 'account', 'admin')),
  created_at timestamptz not null default now()
);
create table if not exists public.thinky_messages (
  id bigserial primary key, chat uuid not null, user_id uuid not null references auth.users(id) on delete cascade,
  class_name text, role text not null check (role in ('user', 'assistant')), body text not null, mood text, tutor boolean not null default false,
  status text not null default 'ok' check (status in ('pending', 'ok', 'failed', 'help')), created_at timestamptz not null default now()
);
create index if not exists thinky_messages_chat on public.thinky_messages (user_id, chat, id);
create index if not exists thinky_messages_age on public.thinky_messages (created_at);
-- Kept apart from the messages, so clearing a chat doesn't give messages back.
create table if not exists public.thinky_usage (
  user_id uuid not null references auth.users(id) on delete cascade, day date not null, n int not null default 0, micros bigint not null default 0,
  primary key (user_id, day)
);
-- What each month cost in total, in millionths of a dollar. Stays even if an account is deleted.
create table if not exists public.thinky_months (month date primary key, micros bigint not null default 0, messages int not null default 0);

do $g$ declare t text; begin
  foreach t in array array['thinky_people', 'thinky_messages', 'thinky_usage', 'thinky_months'] loop
    execute 'alter table public.' || t || ' enable row level security'; execute 'revoke all on public.' || t || ' from anon, authenticated';
  end loop; end $g$;

create or replace function public.thinky_can_open() returns boolean language sql stable security definer set search_path to ''
as $f$ select coalesce(public.thinky_setting('thinky_open') = 'true', false) or public.thinkr_plus_is_tester() $f$;

-- Members: a number a day. Free accounts: a few messages, once.
create or replace function public.thinky_left() returns int language sql stable security definer set search_path to ''
as $f$
  select greatest(0, case when public.thinkr_has_plus()
    then coalesce(public.thinky_setting('thinky_daily')::int, 40) - coalesce((select n from public.thinky_usage where user_id = auth.uid() and day = public.arena_today()), 0)
    else coalesce(public.thinky_setting('thinky_free')::int, 5) - coalesce((select sum(n)::int from public.thinky_usage where user_id = auth.uid()), 0) end)
$f$;

create or replace function public.thinky_capped() returns boolean language sql stable security definer set search_path to ''
as $f$
  select coalesce((select micros from public.thinky_months where month = date_trunc('month', public.arena_today())::date), 0)
    >= coalesce(public.thinky_setting('thinky_cap_cents')::bigint, 2000) * 10000
$f$;

create or replace function public.thinky_classes() returns table (id text, name text) language sql stable security definer set search_path to ''
as $f$ select f.id::text, f.name from public.study_folders f order by f.sort, f.name $f$;

create or replace function public.thinky_me() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); p public.thinky_people; plus boolean; last uuid; cls text;
begin
  if not public.thinky_can_open() then return jsonb_build_object('open', false); end if;
  if uid is null then return jsonb_build_object('open', true, 'user', false); end if;
  select * into p from public.thinky_people where user_id = uid;
  plus := public.thinkr_has_plus();
  select chat, class_name into last, cls from public.thinky_messages where user_id = uid and created_at > now() - interval '1 day' and status = 'ok' order by id desc limit 1;
  return jsonb_build_object('open', true, 'user', true, 'plus', plus, 'left', public.thinky_left(),
    'limit', case when plus then coalesce(public.thinky_setting('thinky_daily')::int, 40) else coalesce(public.thinky_setting('thinky_free')::int, 5) end,
    'who', p.who, 'off', p.off_at is not null, 'off_by', p.off_by, 'resting', public.thinky_capped(),
    'parent_email', case when p.parent_email is not null then regexp_replace(p.parent_email, '^(.).*(@.*)$', '\1***\2') end,
    'classes', (select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name)) from public.thinky_classes() c),
    'chat', last, 'class', cls,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'role', m.role, 'body', m.body, 'mood', m.mood, 'tutor', m.tutor) order by m.id)
      from public.thinky_messages m where m.user_id = uid and m.chat = last and m.status = 'ok'), '[]'::jsonb));
end $f$;

-- ---------- setup and the parent switch ----------
create or replace function public.thinky_hash(p text) returns text language sql immutable set search_path to ''
as $f$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $f$;

-- Called by thinky-setup.js after it has emailed the parent their switch. Once a parent is set, only the parent or an admin can change things.
create or replace function public.thinky_setup(p_uid uuid, p_who text, p_parent text, p_token text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
begin
  if p_who not in ('teen', 'adult', 'parent') then raise exception 'Pick who uses this account.'; end if;
  if p_who <> 'adult' and (coalesce(p_parent, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(coalesce(p_token, '')) < 32) then raise exception 'Add a parent''s email.'; end if;
  insert into public.thinky_people (user_id, who, parent_email, token_hash) values (p_uid, p_who, case when p_who <> 'adult' then lower(trim(p_parent)) end, case when p_who <> 'adult' then public.thinky_hash(p_token) end)
    on conflict (user_id) do nothing;
  return jsonb_build_object('ok', found);
end $f$;

-- The parent's page (thinkr.social/thinky-parent). The link in their email holds the only key.
create or replace function public.thinky_parent(p_token text) returns jsonb
 language sql stable security definer set search_path to ''
as $f$
  select jsonb_build_object('username', (select username from public.thinkr_usernames u where u.user_id = p.user_id), 'off', p.off_at is not null, 'own', p.who = 'parent')
  from public.thinky_people p where length(p_token) >= 32 and p.token_hash = public.thinky_hash(p_token)
$f$;
create or replace function public.thinky_parent_set(p_token text, p_off boolean) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
begin
  update public.thinky_people set off_at = case when p_off then coalesce(off_at, now()) end, off_by = case when p_off then 'parent' end
   where length(p_token) >= 32 and token_hash = public.thinky_hash(p_token);
  if not found then raise exception 'This link doesn''t work anymore. Email jointhinkr@gmail.com and we''ll do it for you.'; end if;
  return public.thinky_parent(p_token);
end $f$;

-- Anyone signed in to the account can turn Thinky off. Only the parent's link or an admin turns it back on (an adult's own account can too).
create or replace function public.thinky_set_off(p_off boolean) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare p public.thinky_people;
begin
  select * into p from public.thinky_people where user_id = auth.uid();
  if not found then raise exception 'Set up Thinky first.'; end if;
  if p_off then update public.thinky_people set off_at = coalesce(off_at, now()), off_by = coalesce(off_by, 'account') where user_id = auth.uid();
  elsif p.who = 'adult' and p.off_by = 'account' then update public.thinky_people set off_at = null, off_by = null where user_id = auth.uid();
  else raise exception 'Only a parent can turn Thinky back on, with the link in their email.'; end if;
  return public.thinky_me();
end $f$;

create or replace function public.thinky_clear() returns void language sql security definer set search_path to ''
as $f$ delete from public.thinky_messages where user_id = auth.uid() $f$;

-- ---------- a message ----------
-- Checks everything, saves the message and counts it. Returns what the AI needs, or why it can't answer.
create or replace function public.thinky_begin(p_chat uuid, p_class text, p_text text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); p public.thinky_people; t text := trim(coalesce(p_text, '')); cls text; ch uuid; mid bigint; arena text;
begin
  if uid is null then return jsonb_build_object('ok', false, 'why', 'login'); end if;
  if not public.thinky_can_open() then return jsonb_build_object('ok', false, 'why', 'closed'); end if;
  if length(t) < 1 then return jsonb_build_object('ok', false, 'why', 'empty'); end if;
  if length(t) > 2000 then return jsonb_build_object('ok', false, 'why', 'long'); end if;
  if p_chat is not null and exists (select 1 from public.thinky_messages where chat = p_chat and user_id = uid) then ch := p_chat; else ch := gen_random_uuid(); end if;
  select name into cls from public.thinky_classes() where id = p_class;
  -- Help comes first, before setup, limits or anything else, and never costs a message.
  if public.thinkr_crisis(t) then
    insert into public.thinky_messages (chat, user_id, class_name, role, body, status) values (ch, uid, cls, 'user', t, 'help');
    perform public.thinkr_safety_add('thinky', 'crisis', uid, t, 'thinky:' || uid || to_char(now(), ':YYYYMMDDHH24'));
    return jsonb_build_object('ok', false, 'why', 'help');
  end if;
  select * into p from public.thinky_people where user_id = uid;
  if not found then return jsonb_build_object('ok', false, 'why', 'setup'); end if;
  if p.off_at is not null then return jsonb_build_object('ok', false, 'why', 'off'); end if;
  if cls is null then return jsonb_build_object('ok', false, 'why', 'class'); end if;
  perform pg_advisory_xact_lock(hashtextextended('thinky:' || uid::text, 0));
  if public.thinky_left() <= 0 then return jsonb_build_object('ok', false, 'why', case when public.thinkr_has_plus() then 'limit' else 'free' end); end if;
  if public.thinky_capped() then return jsonb_build_object('ok', false, 'why', 'resting'); end if;
  if exists (select 1 from public.thinky_messages where user_id = uid and status = 'pending' and created_at > now() - interval '40 seconds') then return jsonb_build_object('ok', false, 'why', 'wait'); end if;
  delete from public.thinky_messages where id in (select id from public.thinky_messages where created_at < now() - interval '30 days' limit 200);
  insert into public.thinky_usage (user_id, day, n) values (uid, public.arena_today(), 1) on conflict (user_id, day) do update set n = public.thinky_usage.n + 1;
  insert into public.thinky_messages (chat, user_id, class_name, role, body, status) values (ch, uid, cls, 'user', t, 'pending') returning id into mid;
  select slug into arena from public.arena_classes where folder_id::text = p_class;
  return jsonb_build_object('ok', true, 'id', mid, 'chat', ch, 'class', cls,
    'history', (select coalesce(jsonb_agg(jsonb_build_object('role', h.role, 'content', h.body) order by h.id), '[]'::jsonb) from (
      select id, role, body from public.thinky_messages where user_id = uid and chat = ch and (status = 'ok' or id = mid) order by id desc limit 17) h),
    'mistakes', (select coalesce(jsonb_agg(x.j), '[]'::jsonb) from (select jsonb_build_object('id', q.id, 'question', q.q, 'options', q.options, 'right_option', q.options->q.answer, 'why', q.why) j
      from public.arena_mistakes m join public.arena_questions q on q.id = m.question_id where m.user_id = uid and m.cleared_at is null and q.class_slug = arena order by m.created_at desc limit 5) x));
end $f$;

-- p: {id, reply, mood, tutor, micros, solved, danger} or {id, failed: true, micros}. Server only.
create or replace function public.thinky_finish(p jsonb) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare m public.thinky_messages; rid bigint; cost bigint := greatest(0, coalesce((p->>'micros')::bigint, 0));
begin
  select * into m from public.thinky_messages where id = (p->>'id')::bigint and role = 'user' and status = 'pending' for update;
  if not found then return jsonb_build_object('ok', false); end if;
  update public.thinky_usage set micros = micros + cost where user_id = m.user_id and day = (m.created_at at time zone 'America/New_York')::date;
  insert into public.thinky_months (month, micros, messages) values (date_trunc('month', public.arena_today())::date, cost, 1)
    on conflict (month) do update set micros = public.thinky_months.micros + excluded.micros, messages = public.thinky_months.messages + 1;
  if coalesce((p->>'danger')::boolean, false) or coalesce((p->>'failed')::boolean, false) then
    -- no answer: the student gets the message back
    update public.thinky_usage set n = greatest(0, n - 1) where user_id = m.user_id and day = (m.created_at at time zone 'America/New_York')::date;
    update public.thinky_messages set status = case when coalesce((p->>'danger')::boolean, false) then 'help' else 'failed' end where id = m.id;
    if coalesce((p->>'danger')::boolean, false) then perform public.thinkr_safety_add('thinky', 'crisis', m.user_id, m.body, 'thinky:' || m.user_id || to_char(now(), ':YYYYMMDDHH24')); end if;
    return jsonb_build_object('ok', true);
  end if;
  update public.thinky_messages set status = 'ok' where id = m.id;
  insert into public.thinky_messages (chat, user_id, class_name, role, body, mood, tutor) values (m.chat, m.user_id, m.class_name, 'assistant', left(p->>'reply', 6000), p->>'mood', coalesce((p->>'tutor')::boolean, false)) returning id into rid;
  if p->>'solved' is not null then update public.arena_mistakes set cleared_at = now() where user_id = m.user_id and question_id = (p->>'solved')::bigint and cleared_at is null; end if;
  return jsonb_build_object('ok', true, 'id', rid);
end $f$;

create or replace function public.thinky_report(p_id bigint, p_note text) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare m public.thinky_messages;
begin
  select * into m from public.thinky_messages where id = p_id and user_id = auth.uid() and role = 'assistant';
  if not found then raise exception 'That answer isn''t here anymore.'; end if;
  perform public.thinkr_safety_add('thinky', 'report', auth.uid(), coalesce(nullif(left(trim(p_note), 200), ''), 'No note') || ' | Thinky said (' || coalesce(m.class_name, '') || '): ' || m.body, 'thinky-answer:' || p_id);
end $f$;

-- ---------- Admin ----------
create or replace function public.thinky_admin() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare mo date := date_trunc('month', public.arena_today())::date;
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  return jsonb_build_object('open', public.thinky_setting('thinky_open') = 'true', 'cap_cents', public.thinky_setting('thinky_cap_cents')::int, 'capped', public.thinky_capped(),
    'month_micros', coalesce((select micros from public.thinky_months where month = mo), 0), 'month_messages', coalesce((select messages from public.thinky_months where month = mo), 0),
    'today', (select coalesce(sum(n), 0) from public.thinky_usage where day = public.arena_today()), 'people', (select count(*) from public.thinky_people),
    'off', (select coalesce(jsonb_agg(jsonb_build_object('email', u.email, 'by', p.off_by, 'at', p.off_at) order by p.off_at desc), '[]'::jsonb) from public.thinky_people p join auth.users u on u.id = p.user_id where p.off_at is not null),
    'reports', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'detail', a.detail, 'at', a.created_at) order by a.created_at desc), '[]'::jsonb) from public.thinkr_safety_alerts a where a.source = 'thinky' and a.kind = 'report' and a.handled_at is null));
end $f$;
create or replace function public.thinky_admin_set(p_open boolean, p_cap_cents int) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_cap_cents is not null and p_cap_cents not between 0 and 100000 then raise exception 'Pick a limit from $0 to $1,000 a month.'; end if;
  if p_open is not null then update public.thinkr_settings set value = to_jsonb(p_open), updated_at = now() where key = 'thinky_open'; end if;
  if p_cap_cents is not null then update public.thinkr_settings set value = to_jsonb(p_cap_cents), updated_at = now() where key = 'thinky_cap_cents'; end if;
  return public.thinky_admin();
end $f$;
-- For a parent who emails us: turn an account's Thinky off or on, or 'reset' to ask who uses it again (for a wrong parent email).
create or replace function public.thinky_admin_person(p_email text, p_action text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid;
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email));
  if uid is null then raise exception 'No account uses that email.'; end if;
  if p_action = 'off' then
    insert into public.thinky_people (user_id, who, off_at, off_by) values (uid, 'teen', now(), 'admin') on conflict (user_id) do update set off_at = coalesce(public.thinky_people.off_at, now()), off_by = 'admin';
  elsif p_action = 'on' then
    delete from public.thinky_people where user_id = uid and who <> 'adult' and parent_email is null;  -- never set up, so they still go through the parent step
    update public.thinky_people set off_at = null, off_by = null where user_id = uid;
  elsif p_action = 'reset' then
    if exists (select 1 from public.thinky_people where user_id = uid and off_at is not null) then raise exception 'Thinky is off for this account. Turn it on first if a parent said yes.'; end if;
    delete from public.thinky_people where user_id = uid;
  else raise exception 'Unknown action.'; end if;
  return public.thinky_admin();
end $f$;

do $g$ declare f text; begin
  foreach f in array array['thinky_set_off(boolean)', 'thinky_clear()', 'thinky_begin(uuid, text, text)', 'thinky_report(bigint, text)', 'thinky_admin()', 'thinky_admin_set(boolean, int)', 'thinky_admin_person(text, text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated'; end loop;
  foreach f in array array['thinky_me()', 'thinky_parent(text)', 'thinky_parent_set(text, boolean)'] loop
    execute 'revoke all on function public.' || f || ' from public'; execute 'grant execute on function public.' || f || ' to anon, authenticated'; end loop;
  foreach f in array array['thinky_setup(uuid, text, text, text)', 'thinky_finish(jsonb)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role'; end loop;
  foreach f in array array['thinky_setting(text)', 'thinky_can_open()', 'thinky_left()', 'thinky_capped()', 'thinky_classes()', 'thinky_hash(text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; end loop;
end $g$;
