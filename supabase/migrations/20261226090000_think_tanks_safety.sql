-- Think Tanks before opening, plus the safety alerts that Think Tanks, Thinky and Study Hall share.
-- 1) "Just for my school" posts are now only shown to people from that school (they were in everyone's feed).
-- 2) Someone who writes that they might hurt themselves, or that someone is hurting them, sees real help lines. The post stays hidden and the Thinkr team gets an email.
-- 3) Every report emails the Thinkr team. Admin sees who wrote it, newest replies, and paused accounts.
-- 4) Better word filter: "skyscraper" was blocked, and phone numbers with no dashes weren't.

-- ---------- safety alerts ----------
create table if not exists public.thinkr_safety_alerts (
  id bigserial primary key,
  source text not null check (source in ('tanks', 'thinky', 'hall')),
  kind text not null check (kind in ('crisis', 'unsafe_report', 'report')),
  user_id uuid references auth.users(id) on delete cascade,
  detail text, ref text, created_at timestamptz not null default now(),
  emailed_at timestamptz, tries int not null default 0, handled_at timestamptz, handled_by uuid
);
create index if not exists thinkr_safety_open on public.thinkr_safety_alerts (created_at) where handled_at is null;
alter table public.thinkr_safety_alerts enable row level security;
revoke all on public.thinkr_safety_alerts from anon, authenticated;
revoke all on sequence public.thinkr_safety_alerts_id_seq from anon, authenticated;

-- True when someone writes about themselves being in danger. English and Spanish. It errs on the side of showing help.
create or replace function public.thinkr_crisis(t text) returns boolean
 language sql immutable set search_path to ''
as $f$
  select s ~ '\m(kill(ing)? (myself|my self)|end(ing)? (my life|it all)|tak(e|ing) my (own )?life|want(ed)? to die|wanna die|wish i (was|were) dead|better off dead|no reason to live|(do not|dont|don''t) (want to|wanna) (live|be alive|exist|be here any ?more)|(hurt(ing)?|cut(ting)?|harm(ing)?) myself|self[- ]?harm(ing)?|(i am|im|i''m|i feel|feeling|been) suicidal|my suicide)\M'
      or s ~ '\m(quiero morir(me)?|me quiero morir|quitarme la vida|matarme|suicidarme|hacerme da[nñ]o|no quiero (vivir|seguir viviendo))\M'
      or s ~ '\mmy (dad|mom|mother|father|step ?dad|step ?mom|parents?|uncle|brother|boyfriend|girlfriend|teacher|coach|tutor|cousin) (hits|hit|beats|beat|touches|touched|hurts|abuses|abused|threatens) me\M'
      or s ~ '\m((i am|im|i''m|am i) being abused|someone is hurting me|(i am|im|i''m) not safe at home|(i am|im|i''m) (scared|afraid) to go home)\M'
      or s ~ '\mmi (papa|papá|mama|mamá|padrastro|madrastra|t[ií]o|novio|profe|profesor) me (pega|golpea|toca|amenaza)\M'
  from (select replace(lower(coalesce(t, '')), '’', '''') s) x
$f$;

create or replace function public.thinkr_safety_add(p_source text, p_kind text, p_user uuid, p_detail text, p_ref text) returns void
 language plpgsql security definer set search_path to ''
as $f$
begin
  -- one open alert for each post, reply or chat
  if p_ref is not null and exists (select 1 from public.thinkr_safety_alerts where ref = p_ref and kind = p_kind and handled_at is null) then return; end if;
  insert into public.thinkr_safety_alerts (source, kind, user_id, detail, ref) values (p_source, p_kind, p_user, left(p_detail, 600), p_ref);
end $f$;

-- For the alert email job: what still needs an email. It is marked sent only after the email goes out, and tried up to 20 times.
create or replace function public.thinkr_safety_claim() returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare out_ jsonb;
begin
  with n as (update public.thinkr_safety_alerts set tries = tries + 1 where id in (
      select id from public.thinkr_safety_alerts where emailed_at is null and tries < 20 order by created_at limit 20) returning id, source, kind, created_at)
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'source', source, 'kind', kind, 'at', created_at) order by created_at), '[]'::jsonb) into out_ from n;
  return jsonb_build_object('to', (select value from public.site_settings where key = 'alert_email'), 'items', out_);
end $f$;
create or replace function public.thinkr_safety_sent(p_id bigint) returns void
 language sql security definer set search_path to ''
as $f$ update public.thinkr_safety_alerts set emailed_at = now() where id = p_id $f$;

create or replace function public.thinkr_admin_safety() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'source', a.source, 'kind', a.kind, 'detail', a.detail, 'at', a.created_at,
      'username', (select username from public.thinkr_usernames where user_id = a.user_id), 'email', (select email from auth.users where id = a.user_id)) order by (a.kind = 'report'), a.created_at desc), '[]'::jsonb)
    from public.thinkr_safety_alerts a where a.handled_at is null and a.kind <> 'report');
end $f$;
create or replace function public.thinkr_admin_safety_done(p_id bigint) returns void
 language plpgsql security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  update public.thinkr_safety_alerts set handled_at = now(), handled_by = auth.uid() where id = p_id;
end $f$;

-- ---------- word filter ----------
create or replace function public.tank_text_problem(t text) returns text
 language plpgsql immutable set search_path to ''
as $f$
declare s text; u text;
begin
  -- people from history and books who aren't anyone's teacher
  u := regexp_replace(coalesce(t, ''), '\m(Dr|dr|DR)\.?\s+(Martin Luther King|King|Seuss|Jekyll|Frankenstein)\M', '', 'g');
  s := lower(u);
  if u ~ '(^|[^A-Za-z])([Mm][Rr][Ss]?|[Mm][Ss]|[Mm]iss|[Mm]x|[Dd][Rr]|[Pp]rof|[Pp]rofessor|[Pp]rofe|[Pp]rofesora?|[Cc]oach|[Ss]r|[Ss]ra|[Ss]rta|[Ss]e[nñ]ora?|[Mm]adame|[Mm]me|[Mm]onsieur|[Hh]err|[Ff]rau|[Mm]aestr[oa])\.?\s+[A-Z]'
     or s ~ '(^|[^a-z])(mr|mrs|dr)\.?\s+[a-z]' or s ~ 'teacher(''s)?\s+(name\s+is|named|called)' or s ~ '(^|[^a-z])(mr|mrs|ms|dr)\.[a-z]' then
    return 'Thinkr doesn''t allow teacher names. Say "my teacher" instead.';
  end if;
  if s ~ '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' or s ~ '\m(g ?mail|hotmail|yahoo|outlook|icloud) ?(dot|\.) ?com\M' then return 'Please don''t share email addresses. Keep it to the class.'; end if;
  if s ~ '(^|[^0-9.])(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}([^0-9]|$)' or s ~ '(^|[^0-9.,])1?[2-9]\d{9}([^0-9.,]|[.,]?$|[.,]\s)' then return 'Please don''t share phone numbers.'; end if;
  if s ~ '(https?://|www\.|\m[a-z0-9-]+\.(com|net|org|io|gg|co|me|ly|app|xyz|edu)\M)' then return 'Links aren''t allowed in Think Tanks yet. Describe the resource instead.'; end if;
  if s ~ '\m(snap(chat)?|insta(gram)?|ig|tiktok|discord|whatsapp|telegram|kik)\s*(:|@|(is|me|at)\M)' or s ~ '\m(add|dm|follow|text) me (on|at)\M' or s ~ '(^|\s)@[a-z0-9._]{3,}' then return 'Please don''t share social media or ways to message you here.'; end if;
  if s ~ '(fuck|bitch|nigg(a|er)|faggot|motherf)' or s ~ '\m((bull)?shit(ty)?|cunts?|pussy|sluts?|whores?|porn(o|hub)?|retard(ed|s)?|kys|kill (yourself|urself|ur self)|go die|dumbass|asshole|dickhead)\M' then return 'Let''s keep it school-friendly. Please reword that.'; end if;
  return null;
end $f$;

-- ---------- schools ----------
alter table public.tank_members add column if not exists school_at timestamptz;
-- "Carrollton", "carrollton " and "CARROLLTON" are the same school.
create or replace function public.tank_school_key(p text) returns text language sql immutable set search_path to ''
as $f$ select nullif(regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]+|\m(the|school|high|hs|of)\M', '', 'g'), '') $f$;

create or replace function public.tank_open(p_hub text) returns boolean language sql stable security definer set search_path to ''
as $f$ select exists (select 1 from public.tank_hubs where slug = p_hub and (live or public.thinkr_plus_is_tester())) $f$;

-- Posts for one school are only for people from that school, whoever wrote it, and admins.
create or replace function public.tank_can_see(p public.tank_posts, uid uuid) returns boolean
 language sql stable security definer set search_path to ''
as $f$
  select p.removed_at is null and (not p.held or p.user_id = uid or public.is_portal_admin()) and public.tank_open(p.hub)
    and (p.school is null or p.user_id = uid or public.is_portal_admin()
      or public.tank_school_key(p.school) = (select public.tank_school_key(m.school) from public.tank_members m where m.user_id = uid))
$f$;

create or replace function public.tank_hubs_list() returns jsonb
 language sql stable security definer set search_path to ''
as $f$
  select coalesce(jsonb_agg(jsonb_build_object('slug', h.slug, 'name', h.name, 'blurb', h.blurb, 'live', h.live,
    'posts', (select count(*) from public.tank_posts p where p.hub = h.slug and p.removed_at is null and not p.held and p.school is null)) order by h.sort, h.name), '[]'::jsonb)
  from public.tank_hubs h where h.live or public.thinkr_plus_is_tester();
$f$;

create or replace function public.tank_me() returns jsonb
 language sql stable security definer set search_path to ''
as $f$
  select jsonb_build_object('username', (select username from public.thinkr_usernames where user_id = auth.uid()),
    'rules_ok', coalesce(m.rules_version = public.tank_rules_version(), false), 'school', m.school,
    'school_locked_until', case when m.school is not null and m.school_at > now() - interval '30 days' then m.school_at + interval '30 days' end,
    'paused_until', case when m.banned_until > now() then m.banned_until end, 'admin', public.is_portal_admin())
  from (select 1) x left join public.tank_members m on m.user_id = auth.uid();
$f$;

create or replace function public.tank_feed(p_hub text, p_scope text, p_before timestamptz) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); sch text;
begin
  if uid is null then raise exception 'Log in to read Think Tanks.'; end if;
  if not public.tank_open(p_hub) then raise exception 'That Think Tank isn''t open yet.'; end if;
  select public.tank_school_key(school) into sch from public.tank_members where user_id = uid;
  return (select coalesce(jsonb_agg(public.tank_post_json(p, uid) order by p.created_at desc), '[]'::jsonb) from (
    select * from public.tank_posts p where p.hub = p_hub and p.removed_at is null and (not p.held or p.user_id = uid)
      and (p.school is null or p.user_id = uid or public.is_portal_admin() or public.tank_school_key(p.school) = sch)
      and (p_scope is distinct from 'school' or (sch is not null and public.tank_school_key(p.school) = sch))
      and (p_before is null or p.created_at < p_before)
    order by p.created_at desc limit 20) p);
end $f$;

create or replace function public.tank_post_get(p_id bigint) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); p public.tank_posts;
begin
  if uid is null then raise exception 'Log in to read Think Tanks.'; end if;
  select * into p from public.tank_posts where id = p_id;
  if not found or not public.tank_can_see(p, uid) then raise exception 'That post isn''t available.'; end if;
  return public.tank_post_json(p, uid) || jsonb_build_object('thread', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'body', r.body, 'created_at', r.created_at,
      'username', (select username from public.thinkr_usernames where user_id = r.user_id),
      'tutor', exists (select 1 from public.portal_tutors t where t.user_id = r.user_id and t.active),
      'likes', (select count(*) from public.tank_likes l where l.reply_id = r.id),
      'liked', exists (select 1 from public.tank_likes l where l.reply_id = r.id and l.user_id = uid),
      'mine', r.user_id = uid, 'held', r.held) order by r.created_at), '[]'::jsonb)
    from public.tank_replies r where r.post_id = p.id and r.removed_at is null and (not r.held or r.user_id = uid)));
end $f$;

create or replace function public.tank_put_school(uid uuid, p_school text) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare s text := public.tank_clean_school(p_school); bad text; m public.tank_members;
begin
  select * into m from public.tank_members where user_id = uid;
  if s is not distinct from m.school or (s is null and m.school is null) then return; end if;
  if s is not null then
    bad := public.tank_text_problem(s); if bad is not null then raise exception '%', bad; end if;
    if public.tank_school_key(s) is null then raise exception 'Type your school''s name.'; end if;
  end if;
  if m.school is not null and m.school_at > now() - interval '30 days' and public.tank_school_key(s) is distinct from public.tank_school_key(m.school) then
    raise exception 'You can change your school once every 30 days. Email jointhinkr@gmail.com if you made a mistake.'; end if;
  update public.tank_members set school = s, school_at = now() where user_id = uid;
end $f$;

create or replace function public.tank_accept_rules(p_school text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
begin
  if auth.uid() is null then raise exception 'Log in first.'; end if;
  insert into public.tank_members (user_id, rules_version, rules_at) values (auth.uid(), public.tank_rules_version(), now())
  on conflict (user_id) do update set rules_version = excluded.rules_version, rules_at = now();
  if public.tank_clean_school(p_school) is not null then perform public.tank_put_school(auth.uid(), p_school); end if;
  return public.tank_me();
end $f$;

create or replace function public.tank_set_school(p_school text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
begin
  if auth.uid() is null then raise exception 'Log in first.'; end if;
  if not exists (select 1 from public.tank_members where user_id = auth.uid()) then raise exception 'Agree to the rules first.'; end if;
  perform public.tank_put_school(auth.uid(), p_school);
  return public.tank_me();
end $f$;

-- ---------- posting ----------
create or replace function public.tank_post_create(p_hub text, p_kind text, p_title text, p_body text, p_school_only boolean) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); why text; t text := trim(coalesce(p_title, '')); b text := trim(coalesce(p_body, '')); sch text; p public.tank_posts; help boolean;
begin
  why := public.tank_can_post(uid); if why is not null then raise exception '%', why; end if;
  if not public.tank_open(p_hub) then raise exception 'That Think Tank isn''t open yet.'; end if;
  if p_kind is null or p_kind not in ('question', 'tip', 'resource') then raise exception 'Pick Question, Tip or Resource.'; end if;
  help := public.thinkr_crisis(t || ' ' || b);
  if not help then
    if length(t) < 4 or length(t) > 120 then raise exception 'Give your post a title (4 to 120 characters).'; end if;
    if length(b) < 10 or length(b) > 2000 then raise exception 'Write at least a sentence (up to 2,000 characters).'; end if;
    why := coalesce(public.tank_text_problem(t), public.tank_text_problem(b)); if why is not null then raise exception '%', why; end if;
    perform pg_advisory_xact_lock(hashtextextended('tank:' || uid::text, 0));
    if (select count(*) from public.tank_posts where user_id = uid and created_at > now() - interval '1 day') >= 10 then raise exception 'That''s 10 posts today. Come back tomorrow!'; end if;
    if exists (select 1 from public.tank_posts where user_id = uid and created_at > now() - interval '30 seconds') then raise exception 'Wait a few seconds before posting again.'; end if;
  end if;
  if p_school_only then select school into sch from public.tank_members where user_id = uid; if sch is null and not help then raise exception 'Add your school first to post just for your school.'; end if; end if;
  -- someone might be in danger: nobody else sees it, they see help lines, and the team gets an email
  insert into public.tank_posts (hub, user_id, kind, title, body, school, held) values (p_hub, uid, p_kind, left(coalesce(nullif(t, ''), 'Post'), 120), left(b, 2000), sch, help) returning * into p;
  if help then perform public.thinkr_safety_add('tanks', 'crisis', uid, t || ': ' || b, 'post:' || p.id); end if;
  return public.tank_post_json(p, uid) || jsonb_build_object('help', help);
end $f$;

create or replace function public.tank_reply_create(p_post bigint, p_body text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); why text; b text := trim(coalesce(p_body, '')); p public.tank_posts; help boolean; rid bigint;
begin
  why := public.tank_can_post(uid); if why is not null then raise exception '%', why; end if;
  select * into p from public.tank_posts where id = p_post;
  if not found or p.held or not public.tank_can_see(p, uid) then raise exception 'That post isn''t available.'; end if;
  help := public.thinkr_crisis(b);
  if not help then
    if length(b) < 2 or length(b) > 1500 then raise exception 'Replies are 2 to 1,500 characters.'; end if;
    why := public.tank_text_problem(b); if why is not null then raise exception '%', why; end if;
    perform pg_advisory_xact_lock(hashtextextended('tank:' || uid::text, 0));
    if (select count(*) from public.tank_replies where user_id = uid and created_at > now() - interval '1 day') >= 60 then raise exception 'That''s a lot of replies today. Come back tomorrow!'; end if;
    if exists (select 1 from public.tank_replies where user_id = uid and created_at > now() - interval '10 seconds') then raise exception 'Wait a few seconds before replying again.'; end if;
  end if;
  insert into public.tank_replies (post_id, user_id, body, held) values (p_post, uid, left(b, 1500), help) returning id into rid;
  if help then perform public.thinkr_safety_add('tanks', 'crisis', uid, b, 'reply:' || rid); end if;
  return public.tank_post_get(p_post) || jsonb_build_object('help', help);
end $f$;

create or replace function public.tank_like(p_post bigint, p_reply bigint) returns boolean
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); n int; p public.tank_posts;
begin
  if uid is null then raise exception 'Log in first.'; end if;
  select * into p from public.tank_posts where id = coalesce(p_post, (select post_id from public.tank_replies where id = p_reply and removed_at is null and not held));
  if not found or not public.tank_can_see(p, uid) then raise exception 'That post isn''t available.'; end if;
  if p_post is not null then
    delete from public.tank_likes where user_id = uid and post_id = p_post; get diagnostics n = row_count;
    if n = 0 then insert into public.tank_likes (user_id, post_id) values (uid, p_post) on conflict do nothing; return true; end if;
  else
    delete from public.tank_likes where user_id = uid and reply_id = p_reply; get diagnostics n = row_count;
    if n = 0 then insert into public.tank_likes (user_id, reply_id) values (uid, p_reply) on conflict do nothing; return true; end if;
  end if;
  return false;
end $f$;

create or replace function public.tank_report(p_post bigint, p_reply bigint, p_reason text, p_note text) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); p public.tank_posts; r public.tank_replies; ref_ text; who uuid; txt text;
begin
  if uid is null then raise exception 'Log in first.'; end if;
  if p_reason is null or p_reason not in ('teacher', 'mean', 'personal', 'off_topic', 'cheating', 'unsafe', 'other') then raise exception 'Pick a reason.'; end if;
  if (select count(*) from public.tank_reports where user_id = uid and created_at > now() - interval '1 day') >= 30 then raise exception 'Thanks! You''ve sent a lot of reports today.'; end if;
  if p_post is null then select * into r from public.tank_replies where id = p_reply and removed_at is null; if not found then raise exception 'That reply isn''t available.'; end if; end if;
  select * into p from public.tank_posts where id = coalesce(p_post, r.post_id);
  if not found or not public.tank_can_see(p, uid) then raise exception 'That post isn''t available.'; end if;
  -- the same person reporting the same thing twice counts once
  if not exists (select 1 from public.tank_reports x where x.user_id = uid and x.resolved_at is null and x.reason = p_reason and x.post_id is not distinct from p_post and x.reply_id is not distinct from case when p_post is null then p_reply end) then
    insert into public.tank_reports (user_id, post_id, reply_id, reason, note) values (uid, p_post, case when p_post is null then p_reply end, p_reason, left(nullif(trim(p_note), ''), 500));
  end if;
  if p_post is not null then
    ref_ := 'post:' || p_post; who := p.user_id; txt := p.title || ': ' || p.body;
    if p_reason = 'unsafe' or (select count(distinct user_id) from public.tank_reports where post_id = p_post and resolved_at is null) >= 3 then update public.tank_posts set held = true where id = p_post; end if;
  else
    ref_ := 'reply:' || p_reply; who := r.user_id; txt := r.body;
    if p_reason = 'unsafe' or (select count(distinct user_id) from public.tank_reports where reply_id = p_reply and resolved_at is null) >= 3 then update public.tank_replies set held = true where id = p_reply; end if;
  end if;
  perform public.thinkr_safety_add('tanks', case when p_reason = 'unsafe' then 'unsafe_report' else 'report' end, who, txt, ref_);
end $f$;

-- ---------- Admin ----------
create or replace function public.tank_admin_queue() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  return jsonb_build_object(
    'reports', (select coalesce(jsonb_agg(jsonb_build_object('post_id', s.post_id, 'reply_id', s.reply_id, 'count', s.n, 'reasons', s.reasons, 'notes', s.notes, 'last', s.last_,
        'text', coalesce(p.title || ' · ' || p.body, q.body), 'author_id', u.id, 'author', (select username from public.thinkr_usernames x where x.user_id = u.id), 'email', u.email,
        'held', coalesce(p.held, q.held), 'removed', coalesce(p.removed_at, q.removed_at) is not null) order by ('unsafe' = any (s.rs)) desc, s.last_ desc), '[]'::jsonb)
      from (select r.post_id, r.reply_id, count(distinct r.user_id) n, jsonb_agg(distinct r.reason) reasons, array_agg(r.reason) rs, jsonb_agg(r.note) filter (where r.note is not null) notes, max(r.created_at) last_
              from public.tank_reports r where r.resolved_at is null group by r.post_id, r.reply_id) s
      left join public.tank_posts p on p.id = s.post_id left join public.tank_replies q on q.id = s.reply_id left join auth.users u on u.id = coalesce(p.user_id, q.user_id)),
    'recent', (select coalesce(jsonb_agg(z.j order by z.at desc), '[]'::jsonb) from (
      select x.at, jsonb_build_object('id', case when x.kind = 'post' then x.id end, 'reply_id', case when x.kind = 'reply' then x.id end, 'hub', x.hub, 'title', x.title, 'body', x.body, 'created_at', x.at, 'held', x.held, 'school', x.school,
          'author', (select username from public.thinkr_usernames u where u.user_id = x.user_id), 'author_id', x.user_id) j
        from (select 'post' kind, id, hub, title, body, created_at at, held, school, user_id from public.tank_posts where removed_at is null
              union all select 'reply', r.id, p.hub, 'Reply to: ' || p.title, r.body, r.created_at, r.held, p.school, r.user_id from public.tank_replies r join public.tank_posts p on p.id = r.post_id where r.removed_at is null and p.removed_at is null) x
        order by x.at desc limit 40) z),
    'paused', (select coalesce(jsonb_agg(jsonb_build_object('id', m.user_id, 'until', m.banned_until, 'username', (select username from public.thinkr_usernames u where u.user_id = m.user_id)) order by m.banned_until), '[]'::jsonb)
      from public.tank_members m where m.banned_until > now()),
    'hubs', (select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'name', name, 'live', live) order by sort), '[]'::jsonb) from public.tank_hubs));
end $f$;

-- Deciding on a report also closes its email alert, but never a safety one: those stay open until someone marks them handled.
create or replace function public.tank_admin_act(p_post bigint, p_reply bigint, p_action text, p_reason text) returns void
 language plpgsql security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_action = 'remove' then
    if p_post is not null then update public.tank_posts set removed_at = now(), removed_by = auth.uid(), remove_reason = left(p_reason, 200) where id = p_post;
    else update public.tank_replies set removed_at = now(), removed_by = auth.uid(), remove_reason = left(p_reason, 200) where id = p_reply; end if;
  elsif p_action in ('restore', 'dismiss') then
    -- something its author deleted stays deleted
    if p_post is not null then update public.tank_posts set held = false, removed_at = case when removed_by = user_id then removed_at end, removed_by = case when removed_by = user_id then removed_by end, remove_reason = case when removed_by = user_id then remove_reason end where id = p_post;
    else update public.tank_replies set held = false, removed_at = case when removed_by = user_id then removed_at end, removed_by = case when removed_by = user_id then removed_by end, remove_reason = case when removed_by = user_id then remove_reason end where id = p_reply; end if;
  else raise exception 'Unknown action.'; end if;
  update public.tank_reports set resolved_at = now(), resolution = p_action
   where resolved_at is null and ((p_post is not null and post_id = p_post) or (p_post is null and reply_id = p_reply));
  update public.thinkr_safety_alerts set handled_at = now(), handled_by = auth.uid() where kind = 'report' and handled_at is null and ref = case when p_post is not null then 'post:' || p_post else 'reply:' || p_reply end;
end $f$;

do $g$
declare f text;
begin
  foreach f in array array['thinkr_admin_safety()', 'thinkr_admin_safety_done(bigint)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  foreach f in array array['thinkr_safety_claim()', 'thinkr_safety_sent(bigint)', 'thinkr_safety_add(text, text, uuid, text, text)', 'thinkr_crisis(text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
  foreach f in array array['tank_open(text)', 'tank_can_see(public.tank_posts, uuid)', 'tank_put_school(uuid, text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
  end loop;
end $g$;
