-- Think Tanks beta (Dec 22, 2026): class hubs where students ask questions and share tips.
-- Safety rules built in: log in to read or post, agree to the rules first, usernames only, no teacher names
-- (Thinkr's rule), no phone numbers, emails or links, rate limits, Report on everything, posts with 3 reports
-- hide until the Thinkr team checks them, and Admin can remove posts and pause accounts.
-- Every table is locked; the page only talks to the functions below.

create table if not exists public.tank_hubs (
  slug text primary key, name text not null, blurb text, live boolean not null default false, sort int not null default 100
);
create table if not exists public.tank_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  rules_version int, rules_at timestamptz, school text,
  banned_until timestamptz, ban_reason text
);
create table if not exists public.tank_posts (
  id bigserial primary key,
  hub text not null references public.tank_hubs(slug) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'question' check (kind in ('question','tip','resource')),
  title text not null, body text not null, school text,
  created_at timestamptz not null default now(),
  held boolean not null default false,
  removed_at timestamptz, removed_by uuid, remove_reason text
);
create index if not exists tank_posts_feed_idx on public.tank_posts (hub, created_at desc) where removed_at is null;
create table if not exists public.tank_replies (
  id bigserial primary key,
  post_id bigint not null references public.tank_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null, created_at timestamptz not null default now(),
  held boolean not null default false,
  removed_at timestamptz, removed_by uuid, remove_reason text
);
create index if not exists tank_replies_post_idx on public.tank_replies (post_id, created_at);
create table if not exists public.tank_likes (
  user_id uuid not null references auth.users(id) on delete cascade,
  post_id bigint references public.tank_posts(id) on delete cascade,
  reply_id bigint references public.tank_replies(id) on delete cascade,
  created_at timestamptz not null default now(),
  check ((post_id is null) <> (reply_id is null))
);
create unique index if not exists tank_likes_post_uq on public.tank_likes (user_id, post_id) where post_id is not null;
create unique index if not exists tank_likes_reply_uq on public.tank_likes (user_id, reply_id) where reply_id is not null;
create table if not exists public.tank_reports (
  id bigserial primary key,
  user_id uuid references auth.users(id) on delete set null,
  post_id bigint references public.tank_posts(id) on delete cascade,
  reply_id bigint references public.tank_replies(id) on delete cascade,
  reason text not null, note text, created_at timestamptz not null default now(), resolved_at timestamptz, resolution text
);

alter table public.tank_hubs enable row level security;
alter table public.tank_members enable row level security;
alter table public.tank_posts enable row level security;
alter table public.tank_replies enable row level security;
alter table public.tank_likes enable row level security;
alter table public.tank_reports enable row level security;
revoke all on public.tank_hubs, public.tank_members, public.tank_posts, public.tank_replies, public.tank_likes, public.tank_reports from anon, authenticated;

-- Current rules version. Bump it when the rules change and everyone agrees again.
create or replace function public.tank_rules_version() returns int language sql immutable set search_path to '' as $f$ select 1 $f$;

-- What's wrong with a piece of text, or null if it's fine.
create or replace function public.tank_text_problem(t text) returns text
 language plpgsql immutable set search_path to ''
as $f$
declare s text := lower(coalesce(t, ''));
begin
  -- Teacher names: a title + a name ("Mr. Smith", "Mrs Lopez", "Dr. Kim", "Coach Ray", "Profe Ana", "Sra. Diaz").
  -- The name has to start with a capital letter, except after Mr, Mrs and Dr, so "miss a question" is fine.
  if t ~ '(^|[^A-Za-z])([Mm][Rr][Ss]?|[Mm][Ss]|[Mm]iss|[Mm]x|[Dd][Rr]|[Pp]rof|[Pp]rofessor|[Pp]rofe|[Pp]rofesora?|[Cc]oach|[Ss]r|[Ss]ra|[Ss]rta|[Ss]e[nñ]ora?|[Mm]adame|[Mm]me|[Mm]onsieur|[Hh]err|[Ff]rau|[Mm]aestr[oa])\.?\s+[A-Z]'
     or s ~ '(^|[^a-z])(mr|mrs|dr)\.?\s+[a-z]' or s ~ 'teacher(''s)?\s+(name\s+is|named|called)' or s ~ '(^|[^a-z])(mr|mrs|ms|dr)\.[a-z]' then
    return 'Thinkr doesn''t allow teacher names. Say "my teacher" instead.';
  end if;
  if s ~ '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' then return 'Please don''t share email addresses. Keep it to the class.'; end if;
  if s ~ '(^|[^0-9.])\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}([^0-9]|$)' then return 'Please don''t share phone numbers.'; end if;
  if s ~ '(https?://|www\.|\m[a-z0-9-]+\.(com|net|org|io|gg|co|me|ly|app|xyz)\M)' then return 'Links aren''t allowed in Think Tanks yet. Describe the resource instead.'; end if;
  if s ~ '(snap(chat)?|insta(gram)?|tiktok|discord|whatsapp|telegram|kik)\s*(:|is|me|at|@)' or s ~ '(^|\s)@[a-z0-9._]{3,}' then return 'Please don''t share social media handles here.'; end if;
  if s ~ '(fuck|shit|bitch|cunt|pussy|nigg|faggot|slut|whore|porn|retard|kys|kill yourself)' then return 'Let''s keep it school-friendly. Please reword that.'; end if;
  return null;
end $f$;

create or replace function public.tank_can_post(uid uuid) returns text
 language plpgsql stable security definer set search_path to ''
as $f$
declare m public.tank_members;
begin
  if uid is null then return 'Log in to post.'; end if;
  if not exists (select 1 from public.thinkr_usernames where user_id = uid) then return 'Pick a username first.'; end if;
  select * into m from public.tank_members where user_id = uid;
  if m.rules_version is distinct from public.tank_rules_version() then return 'Please agree to the Think Tanks rules first.'; end if;
  if m.banned_until is not null and m.banned_until > now() then return 'Your Think Tanks account is paused until ' || to_char(m.banned_until at time zone 'America/New_York', 'FMMonth FMDD') || '.'; end if;
  return null;
end $f$;

-- ---------- reading ----------
create or replace function public.tank_hubs_list() returns jsonb
 language sql stable security definer set search_path to ''
as $f$
  select coalesce(jsonb_agg(jsonb_build_object('slug', h.slug, 'name', h.name, 'blurb', h.blurb, 'live', h.live,
    'posts', (select count(*) from public.tank_posts p where p.hub = h.slug and p.removed_at is null and not p.held)) order by h.sort, h.name), '[]'::jsonb)
  from public.tank_hubs h where h.live or public.is_portal_admin();
$f$;

create or replace function public.tank_me() returns jsonb
 language sql stable security definer set search_path to ''
as $f$
  select jsonb_build_object('username', (select username from public.thinkr_usernames where user_id = auth.uid()),
    'rules_ok', coalesce(m.rules_version = public.tank_rules_version(), false), 'school', m.school,
    'paused_until', case when m.banned_until > now() then m.banned_until end, 'admin', public.is_portal_admin())
  from (select 1) x left join public.tank_members m on m.user_id = auth.uid();
$f$;

create or replace function public.tank_post_json(p public.tank_posts, uid uuid) returns jsonb
 language sql stable security definer set search_path to ''
as $f$
  select jsonb_build_object('id', p.id, 'hub', p.hub, 'kind', p.kind, 'title', p.title, 'body', p.body, 'school', p.school, 'created_at', p.created_at,
    'username', (select username from public.thinkr_usernames where user_id = p.user_id),
    'tutor', exists (select 1 from public.portal_tutors t where t.user_id = p.user_id and t.active),
    'likes', (select count(*) from public.tank_likes l where l.post_id = p.id),
    'liked', exists (select 1 from public.tank_likes l where l.post_id = p.id and l.user_id = uid),
    'replies', (select count(*) from public.tank_replies r where r.post_id = p.id and r.removed_at is null and not r.held),
    'mine', p.user_id = uid, 'held', p.held)
$f$;

-- p_scope: 'all' or 'school' (posts tagged with the reader's own school). Newest first, 20 at a time.
create or replace function public.tank_feed(p_hub text, p_scope text, p_before timestamptz) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); sch text;
begin
  if uid is null then raise exception 'Log in to read Think Tanks.'; end if;
  if not exists (select 1 from public.tank_hubs where slug = p_hub and (live or public.is_portal_admin())) then raise exception 'That Think Tank isn''t open yet.'; end if;
  select school into sch from public.tank_members where user_id = uid;
  return (select coalesce(jsonb_agg(public.tank_post_json(p, uid) order by p.created_at desc), '[]'::jsonb) from (
    select * from public.tank_posts p where p.hub = p_hub and p.removed_at is null and (not p.held or p.user_id = uid)
      and (p_scope is distinct from 'school' or (sch is not null and p.school = sch))
      and (p_before is null or p.created_at < p_before)
    order by p.created_at desc limit 20) p);
end $f$;

create or replace function public.tank_post_get(p_id bigint) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); p public.tank_posts;
begin
  if uid is null then raise exception 'Log in to read Think Tanks.'; end if;
  select * into p from public.tank_posts where id = p_id and removed_at is null and (not held or user_id = uid or public.is_portal_admin());
  if not found then raise exception 'That post isn''t available.'; end if;
  return public.tank_post_json(p, uid) || jsonb_build_object('thread', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'body', r.body, 'created_at', r.created_at,
      'username', (select username from public.thinkr_usernames where user_id = r.user_id),
      'tutor', exists (select 1 from public.portal_tutors t where t.user_id = r.user_id and t.active),
      'likes', (select count(*) from public.tank_likes l where l.reply_id = r.id),
      'liked', exists (select 1 from public.tank_likes l where l.reply_id = r.id and l.user_id = uid),
      'mine', r.user_id = uid, 'held', r.held) order by r.created_at), '[]'::jsonb)
    from public.tank_replies r where r.post_id = p.id and r.removed_at is null and (not r.held or r.user_id = uid)));
end $f$;

-- ---------- joining ----------
create or replace function public.tank_clean_school(p text) returns text language sql immutable set search_path to ''
as $f$ select nullif(left(regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g'), 80), '') $f$;

create or replace function public.tank_accept_rules(p_school text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare s text := public.tank_clean_school(p_school); bad text;
begin
  if auth.uid() is null then raise exception 'Log in first.'; end if;
  if s is not null then bad := public.tank_text_problem(s); if bad is not null then raise exception '%', bad; end if; end if;
  insert into public.tank_members (user_id, rules_version, rules_at, school) values (auth.uid(), public.tank_rules_version(), now(), s)
  on conflict (user_id) do update set rules_version = excluded.rules_version, rules_at = now(), school = coalesce(excluded.school, public.tank_members.school);
  return public.tank_me();
end $f$;

create or replace function public.tank_set_school(p_school text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare s text := public.tank_clean_school(p_school); bad text;
begin
  if auth.uid() is null then raise exception 'Log in first.'; end if;
  if s is not null then bad := public.tank_text_problem(s); if bad is not null then raise exception '%', bad; end if; end if;
  update public.tank_members set school = s where user_id = auth.uid();
  return public.tank_me();
end $f$;

-- ---------- posting ----------
create or replace function public.tank_post_create(p_hub text, p_kind text, p_title text, p_body text, p_school_only boolean) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); why text; t text := trim(coalesce(p_title, '')); b text := trim(coalesce(p_body, '')); sch text; p public.tank_posts;
begin
  why := public.tank_can_post(uid); if why is not null then raise exception '%', why; end if;
  if not exists (select 1 from public.tank_hubs where slug = p_hub and (live or public.is_portal_admin())) then raise exception 'That Think Tank isn''t open yet.'; end if;
  if p_kind not in ('question', 'tip', 'resource') then raise exception 'Pick Question, Tip or Resource.'; end if;
  if length(t) < 4 or length(t) > 120 then raise exception 'Give your post a title (4 to 120 characters).'; end if;
  if length(b) < 10 or length(b) > 2000 then raise exception 'Write at least a sentence (up to 2,000 characters).'; end if;
  why := coalesce(public.tank_text_problem(t), public.tank_text_problem(b)); if why is not null then raise exception '%', why; end if;
  if (select count(*) from public.tank_posts where user_id = uid and created_at > now() - interval '1 day') >= 10 then raise exception 'That''s 10 posts today. Come back tomorrow!'; end if;
  if exists (select 1 from public.tank_posts where user_id = uid and created_at > now() - interval '30 seconds') then raise exception 'Wait a few seconds before posting again.'; end if;
  if p_school_only then select school into sch from public.tank_members where user_id = uid; if sch is null then raise exception 'Add your school first to post just for your school.'; end if; end if;
  insert into public.tank_posts (hub, user_id, kind, title, body, school) values (p_hub, uid, p_kind, t, b, sch) returning * into p;
  return public.tank_post_json(p, uid);
end $f$;

create or replace function public.tank_reply_create(p_post bigint, p_body text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); why text; b text := trim(coalesce(p_body, ''));
begin
  why := public.tank_can_post(uid); if why is not null then raise exception '%', why; end if;
  if not exists (select 1 from public.tank_posts p join public.tank_hubs h on h.slug = p.hub where p.id = p_post and p.removed_at is null and not p.held and (h.live or public.is_portal_admin())) then raise exception 'That post isn''t available.'; end if;
  if length(b) < 2 or length(b) > 1500 then raise exception 'Replies are 2 to 1,500 characters.'; end if;
  why := public.tank_text_problem(b); if why is not null then raise exception '%', why; end if;
  if (select count(*) from public.tank_replies where user_id = uid and created_at > now() - interval '1 day') >= 60 then raise exception 'That''s a lot of replies today. Come back tomorrow!'; end if;
  if exists (select 1 from public.tank_replies where user_id = uid and created_at > now() - interval '10 seconds') then raise exception 'Wait a few seconds before replying again.'; end if;
  insert into public.tank_replies (post_id, user_id, body) values (p_post, uid, b);
  return public.tank_post_get(p_post);
end $f$;

create or replace function public.tank_like(p_post bigint, p_reply bigint) returns boolean
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); n int;
begin
  if uid is null then raise exception 'Log in first.'; end if;
  if p_post is not null then
    delete from public.tank_likes where user_id = uid and post_id = p_post; get diagnostics n = row_count;
    if n = 0 then insert into public.tank_likes (user_id, post_id) values (uid, p_post); return true; end if;
  else
    delete from public.tank_likes where user_id = uid and reply_id = p_reply; get diagnostics n = row_count;
    if n = 0 then insert into public.tank_likes (user_id, reply_id) values (uid, p_reply); return true; end if;
  end if;
  return false;
end $f$;

create or replace function public.tank_delete_mine(p_post bigint, p_reply bigint) returns void
 language plpgsql security definer set search_path to ''
as $f$
begin
  if p_post is not null then update public.tank_posts set removed_at = now(), removed_by = auth.uid(), remove_reason = 'Deleted by the author' where id = p_post and user_id = auth.uid();
  else update public.tank_replies set removed_at = now(), removed_by = auth.uid(), remove_reason = 'Deleted by the author' where id = p_reply and user_id = auth.uid(); end if;
end $f$;

-- Reasons: teacher, mean, personal, off_topic, cheating, unsafe, other. Three reports from different people hide it until reviewed.
create or replace function public.tank_report(p_post bigint, p_reply bigint, p_reason text, p_note text) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Log in first.'; end if;
  if p_reason not in ('teacher', 'mean', 'personal', 'off_topic', 'cheating', 'unsafe', 'other') then raise exception 'Pick a reason.'; end if;
  if (select count(*) from public.tank_reports where user_id = uid and created_at > now() - interval '1 day') >= 30 then raise exception 'Thanks! You''ve sent a lot of reports today.'; end if;
  insert into public.tank_reports (user_id, post_id, reply_id, reason, note) values (uid, p_post, case when p_post is null then p_reply end, p_reason, left(nullif(trim(p_note), ''), 500));
  if p_post is not null and (select count(distinct user_id) from public.tank_reports where post_id = p_post and resolved_at is null) >= 3 then update public.tank_posts set held = true where id = p_post; end if;
  if p_post is null and (select count(distinct user_id) from public.tank_reports where reply_id = p_reply and resolved_at is null) >= 3 then update public.tank_replies set held = true where id = p_reply; end if;
  -- anything that sounds unsafe is hidden right away until the team looks
  if p_reason = 'unsafe' then
    if p_post is not null then update public.tank_posts set held = true where id = p_post; else update public.tank_replies set held = true where id = p_reply; end if;
  end if;
end $f$;

-- ---------- Admin ----------
create or replace function public.tank_admin_queue() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  return jsonb_build_object(
    'reports', (select coalesce(jsonb_agg(x order by x->>'last' desc), '[]'::jsonb) from (
      select jsonb_build_object('post_id', r.post_id, 'reply_id', r.reply_id, 'count', count(*), 'reasons', jsonb_agg(distinct r.reason), 'notes', jsonb_agg(r.note) filter (where r.note is not null),
        'last', max(r.created_at),
        'text', coalesce((select p.title || ' · ' || p.body from public.tank_posts p where p.id = r.post_id), (select q.body from public.tank_replies q where q.id = r.reply_id)),
        'author', (select username from public.thinkr_usernames u where u.user_id = coalesce((select p.user_id from public.tank_posts p where p.id = r.post_id), (select q.user_id from public.tank_replies q where q.id = r.reply_id))),
        'author_id', coalesce((select p.user_id from public.tank_posts p where p.id = r.post_id), (select q.user_id from public.tank_replies q where q.id = r.reply_id)),
        'held', coalesce((select p.held from public.tank_posts p where p.id = r.post_id), (select q.held from public.tank_replies q where q.id = r.reply_id)),
        'removed', coalesce((select p.removed_at is not null from public.tank_posts p where p.id = r.post_id), (select q.removed_at is not null from public.tank_replies q where q.id = r.reply_id))) x
      from public.tank_reports r where r.resolved_at is null group by r.post_id, r.reply_id) s),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'hub', p.hub, 'title', p.title, 'body', p.body, 'created_at', p.created_at, 'held', p.held,
        'author', (select username from public.thinkr_usernames u where u.user_id = p.user_id), 'author_id', p.user_id) order by p.created_at desc), '[]'::jsonb)
      from (select * from public.tank_posts where removed_at is null order by created_at desc limit 30) p),
    'hubs', (select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'name', name, 'live', live) order by sort), '[]'::jsonb) from public.tank_hubs));
end $f$;

-- p_action: 'remove', 'restore' (shows it again) or 'dismiss' (report was wrong; keeps it up).
create or replace function public.tank_admin_act(p_post bigint, p_reply bigint, p_action text, p_reason text) returns void
 language plpgsql security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_action = 'remove' then
    if p_post is not null then update public.tank_posts set removed_at = now(), removed_by = auth.uid(), remove_reason = left(p_reason, 200) where id = p_post;
    else update public.tank_replies set removed_at = now(), removed_by = auth.uid(), remove_reason = left(p_reason, 200) where id = p_reply; end if;
  elsif p_action in ('restore', 'dismiss') then
    if p_post is not null then update public.tank_posts set held = false, removed_at = null, removed_by = null, remove_reason = null where id = p_post;
    else update public.tank_replies set held = false, removed_at = null, removed_by = null, remove_reason = null where id = p_reply; end if;
  else raise exception 'Unknown action.'; end if;
  update public.tank_reports set resolved_at = now(), resolution = p_action
   where resolved_at is null and ((p_post is not null and post_id = p_post) or (p_post is null and reply_id = p_reply));
end $f$;

create or replace function public.tank_admin_pause(p_user uuid, p_days int, p_reason text) returns void
 language plpgsql security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  insert into public.tank_members (user_id, banned_until, ban_reason) values (p_user, case when p_days > 0 then now() + make_interval(days => p_days) end, left(p_reason, 200))
  on conflict (user_id) do update set banned_until = excluded.banned_until, ban_reason = excluded.ban_reason;
end $f$;

create or replace function public.tank_admin_set_hub(p_hub text, p_live boolean) returns void
 language plpgsql security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  update public.tank_hubs set live = p_live where slug = p_hub;
end $f$;

insert into public.tank_hubs (slug, name, blurb, sort) values
  ('sat', 'SAT', 'Math and Reading and Writing: strategies, tricky questions and test-day tips.', 10),
  ('ap-calculus', 'AP Calculus', 'AB and BC: limits, derivatives, integrals, series and FRQs.', 20),
  ('apush', 'AP US History', 'Periods 1 to 9, DBQs, LEQs and SAQs.', 30),
  ('ap-biology', 'AP Biology', 'Cells, genetics, evolution, ecology and the labs.', 40)
on conflict (slug) do nothing;

do $g$
declare f text;
begin
  foreach f in array array['tank_me()', 'tank_feed(text, text, timestamptz)', 'tank_post_get(bigint)', 'tank_accept_rules(text)', 'tank_set_school(text)',
    'tank_post_create(text, text, text, text, boolean)', 'tank_reply_create(bigint, text)', 'tank_like(bigint, bigint)', 'tank_delete_mine(bigint, bigint)',
    'tank_report(bigint, bigint, text, text)', 'tank_admin_queue()', 'tank_admin_act(bigint, bigint, text, text)', 'tank_admin_pause(uuid, int, text)',
    'tank_admin_set_hub(text, boolean)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  revoke all on function public.tank_hubs_list() from public;
  grant execute on function public.tank_hubs_list() to anon, authenticated;
  foreach f in array array['tank_can_post(uuid)', 'tank_post_json(public.tank_posts, uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
  end loop;
end $g$;
