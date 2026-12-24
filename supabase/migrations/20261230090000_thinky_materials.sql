-- Thinky learns from Made by Thinkr guides, makes study plans, and Cami can train it (Dec 30, 2026).
-- Only approved Made by Thinkr items are ever read or used, never something a student or tutor uploaded. If an item is taken down, Thinky stops using it at once.
-- Thinky only sees a guide's words when the student could open that guide themselves. For the rest it only knows the title.

insert into public.thinkr_settings (key, value) values ('thinky_free_items', '["ba962b59-55f0-4468-a387-f2f31d47a052"]') on conflict (key) do nothing; -- the free worksheet anyone can open

create table if not exists public.thinky_guides (
  item_id uuid primary key references public.study_items(id) on delete cascade, file_path text not null, pieces int not null default 0, error text, read_at timestamptz not null default now()
);
create table if not exists public.thinky_pieces (
  id bigserial primary key, item_id uuid not null references public.study_items(id) on delete cascade, n int not null, heading text not null default '', body text not null, answers boolean not null default false,
  tsv tsvector generated always as (setweight(to_tsvector('english'::regconfig, heading), 'A') || setweight(to_tsvector('english'::regconfig, body), 'D')) stored,
  unique (item_id, n)
);
create table if not exists public.thinky_plans (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, folder_id uuid not null references public.study_folders(id) on delete cascade,
  test_date date not null, plan jsonb not null, done text[] not null default '{}', created_at timestamptz not null default now(), unique (user_id, folder_id)
);
create table if not exists public.thinky_rules (id bigserial primary key, body text not null check (length(body) between 3 and 300), active boolean not null default true, created_at timestamptz not null default now());
create table if not exists public.thinky_examples (
  id bigserial primary key, folder_id uuid references public.study_folders(id) on delete cascade, said text not null check (length(said) between 1 and 500), better text not null check (length(better) between 1 and 1200),
  active boolean not null default true, created_at timestamptz not null default now()
);
alter table public.thinky_messages add column if not exists sources jsonb not null default '[]';

do $g$ declare t text; begin
  foreach t in array array['thinky_guides', 'thinky_pieces', 'thinky_plans', 'thinky_rules', 'thinky_examples'] loop
    execute 'alter table public.' || t || ' enable row level security'; execute 'revoke all on public.' || t || ' from anon, authenticated';
  end loop; end $g$;

-- ---------- which guides ----------
-- Guides in a class whose words Thinky may use for the signed-in student: all of them for members, families who paid for a session and the class's cram pack;
-- for a free account, the guide they picked this week and the free worksheet.
create or replace function public.thinky_open_items(p_folder uuid) returns setof uuid language sql stable security definer set search_path to ''
as $f$
  with me as materialized (select public.thinkr_vault_level() = 'member' or p_folder = any (public.thinkr_my_packs()) as everything)
  select i.id from public.study_items i, me where i.folder_id = p_folder and i.made_by_thinkr and i.status = 'approved' and (me.everything
    or exists (select 1 from public.thinkr_settings s where s.key = 'thinky_free_items' and s.value ? i.id::text)
    or exists (select 1 from public.thinkr_vault_downloads d where d.user_id = auth.uid() and d.item_id = i.id and d.counted and d.created_at > now() - interval '7 days'))
$f$;

-- Every guide in a class, with the topics inside for the ones the student can open.
create or replace function public.thinky_contents(p_folder uuid, p_open uuid[]) returns jsonb language sql stable security definer set search_path to ''
as $f$
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'kind', case when i.kind = 'Other' and i.title ilike '%flashcard%' then 'Flashcards' else i.kind end, 'open', i.id = any (p_open),
    'topics', case when i.id = any (p_open) then coalesce((select jsonb_agg(h.heading order by h.n) from (select p.heading, min(p.n) n from public.thinky_pieces p where p.item_id = i.id and not p.answers and p.heading <> '' group by p.heading order by 2 limit 24) h), '[]'::jsonb) else '[]'::jsonb end)
    order by i.title, i.id), '[]'::jsonb)
  from public.study_items i where i.folder_id = p_folder and i.made_by_thinkr and i.status = 'approved'
$f$;

-- The parts of those guides that fit what the student is asking. Rare words count more than common ones, and headings count more than text.
create or replace function public.thinky_find(p_open uuid[], p_now text, p_before text, p_limit int) returns jsonb language sql stable security definer set search_path to ''
as $f$
  with q as (select w.lexeme, max(w.k) k from (
      select unnest(tsvector_to_array(to_tsvector('english'::regconfig, left(p_now, 2000)))) lexeme, 1.0 k
      union all select unnest(tsvector_to_array(to_tsvector('english'::regconfig, left(p_before, 3000)))), 0.35) w group by w.lexeme),
  c as (select p.id, p.item_id, p.n, p.heading, p.body, p.tsv, p.answers, i.title from public.thinky_pieces p join public.study_items i on i.id = p.item_id
    where p.item_id = any (p_open) and i.made_by_thinkr and i.status = 'approved'),
  size as (select count(*)::numeric n, avg(length(body))::numeric len from c),
  hit as (select c.id, u.lexeme, (coalesce(cardinality(u.positions), 1) + case when 'A' = any (u.weights) then 2 else 0 end)::numeric tf from c, lateral unnest(c.tsv) u(lexeme, positions, weights) where u.lexeme in (select lexeme from q)),
  rare as (select lexeme, count(*)::numeric df from hit group by lexeme),
  score as (select h.id, sum(q.k * ln(1 + (size.n - rare.df + 0.5) / (rare.df + 0.5)) * h.tf * 2.2 / (h.tf + 0.3 + 0.9 * length(c.body) / size.len)) s
    from hit h join c on c.id = h.id join q on q.lexeme = h.lexeme join rare on rare.lexeme = h.lexeme cross join size group by h.id),
  best as (select c.*, s.s, row_number() over (partition by c.answers order by s.s desc, c.id) r from score s join c on c.id = s.id where s.s > 0.6)
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'item', b.item_id, 'title', b.title, 'heading', b.heading, 'body', b.body, 'answers', b.answers) order by b.s desc), '[]'::jsonb)
  from best b where (not b.answers and b.r <= p_limit) or (b.answers and b.r = 1)
$f$;

-- ---------- how Cami trained it ----------
create or replace function public.thinky_coach(p_folder uuid) returns jsonb language sql stable security definer set search_path to ''
as $f$
  select jsonb_build_object('rules', coalesce((select jsonb_agg(r.body order by r.id) from public.thinky_rules r where r.active), '[]'::jsonb),
    'examples', coalesce((select jsonb_agg(jsonb_build_object('said', e.said, 'better', e.better) order by e.id) from (
      select * from public.thinky_examples where active and (folder_id is null or folder_id = p_folder) order by id desc limit 20) e), '[]'::jsonb))
$f$;

-- Everything Thinky gets besides the chat itself.
create or replace function public.thinky_brain(p_folder uuid, p_open uuid[], p_now text, p_before text) returns jsonb language sql stable security definer set search_path to ''
as $f$
  select jsonb_build_object('today', to_char(public.arena_today(), 'FMDay, FMMonth FMDD, YYYY'), 'guides', public.thinky_contents(p_folder, p_open), 'pieces', public.thinky_find(p_open, p_now, p_before, 5), 'coach', public.thinky_coach(p_folder),
    'plan', (select jsonb_build_object('test_date', to_char(p.test_date, 'FMDay, FMMonth FMDD'), 'today', coalesce((select jsonb_agg(jsonb_build_object('what', t.t->>'what', 'done', (d.n - 1) || '.' || (t.n - 1) = any (p.done)) order by t.n)
        from jsonb_array_elements(p.plan->'days') with ordinality d(d, n), jsonb_array_elements(d.d->'tasks') with ordinality t(t, n) where d.d->>'date' = public.arena_today()::text), '[]'::jsonb))
      from public.thinky_plans p where p.user_id = auth.uid() and p.folder_id = p_folder and p.test_date >= public.arena_today()))
$f$;

-- ---------- a message (same checks as before, plus the guides) ----------
create or replace function public.thinky_begin(p_chat uuid, p_class text, p_text text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); p public.thinky_people; t text := trim(coalesce(p_text, '')); cls text; ch uuid; mid bigint; arena text; before text;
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
  select string_agg(h.body, ' ') into before from (select body from public.thinky_messages where user_id = uid and chat = ch and status = 'ok' order by id desc limit 3) h;
  return jsonb_build_object('ok', true, 'id', mid, 'chat', ch, 'class', cls,
    'history', (select coalesce(jsonb_agg(jsonb_build_object('role', h.role, 'content', h.body) order by h.id), '[]'::jsonb) from (
      select id, role, body from public.thinky_messages where user_id = uid and chat = ch and (status = 'ok' or id = mid) order by id desc limit 17) h),
    'mistakes', (select coalesce(jsonb_agg(x.j), '[]'::jsonb) from (select jsonb_build_object('id', q.id, 'question', q.q, 'options', q.options, 'right_option', q.options->q.answer, 'why', q.why) j
      from public.arena_mistakes m join public.arena_questions q on q.id = m.question_id where m.user_id = uid and m.cleared_at is null and q.class_slug = arena order by m.created_at desc limit 5) x))
    || public.thinky_brain(p_class::uuid, array(select public.thinky_open_items(p_class::uuid)), t, coalesce(before, ''));
end $f$;

-- ---------- a study plan ----------
-- Days to study: today through the day before the test, on the weekdays they picked (0 is Sunday), at most 10 and spread out evenly.
create or replace function public.thinky_plan_days(p_test date, p_days int[]) returns date[] language sql stable security definer set search_path to ''
as $f$
  with d as (select g::date d, row_number() over (order by g) - 1 n, count(*) over () c from generate_series(public.arena_today(), greatest(p_test - 1, public.arena_today()), interval '1 day') g
    where extract(dow from g)::int = any (p_days))
  select coalesce(array_agg(d order by d), '{}') from d where c <= 10 or n in (select round(k * (c - 1) / 9.0) from generate_series(0, 9) k)
$f$;

create or replace function public.thinky_plan_begin(p_class text, p_test date, p_days int[], p_minutes int, p_note text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare note text := left(trim(coalesce(p_note, '')), 400); days date[]; r jsonb;
begin
  if public.thinkr_crisis(note) then return public.thinky_begin(null, p_class, note); end if;
  if p_test is null or p_test < public.arena_today() or p_test > public.arena_today() + 180 then return jsonb_build_object('ok', false, 'why', 'date'); end if;
  if coalesce(p_minutes, 0) not between 10 and 180 then return jsonb_build_object('ok', false, 'why', 'minutes'); end if;
  days := public.thinky_plan_days(p_test, coalesce(p_days, '{}'));
  if cardinality(days) = 0 then return jsonb_build_object('ok', false, 'why', 'days'); end if;
  r := public.thinky_begin(null, p_class, 'Make me a study plan. My test is ' || to_char(p_test, 'FMDay, FMMonth FMDD') || ' and I can study ' || p_minutes || ' minutes a day.' || case when note <> '' then ' What feels shaky: ' || note else '' end);
  if not (r->>'ok')::boolean then return r; end if;
  return r || jsonb_build_object('plan_days', (select jsonb_agg(jsonb_build_object('date', d, 'name', to_char(d, 'FMDay, FMMonth FMDD')) order by d) from unnest(days) d), 'minutes', p_minutes, 'test_date', p_test, 'folder', p_class,
    'arena', exists (select 1 from public.arena_classes a where a.folder_id::text = p_class and a.live));
end $f$;

create or replace function public.thinky_plans_mine() returns jsonb language sql stable security definer set search_path to ''
as $f$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'class_id', p.folder_id, 'class', f.name, 'test_date', p.test_date, 'days', p.plan->'days', 'done', to_jsonb(p.done), 'today', public.arena_today()) order by p.test_date), '[]'::jsonb)
  from public.thinky_plans p join public.study_folders f on f.id = p.folder_id where p.user_id = auth.uid() and p.test_date >= public.arena_today() - 1
$f$;
create or replace function public.thinky_plan_tick(p_id uuid, p_task text, p_on boolean) returns jsonb language plpgsql security definer set search_path to ''
as $f$
begin
  if p_task !~ '^\d{1,2}\.\d{1,2}$' then raise exception 'That step isn''t in the plan.'; end if;
  update public.thinky_plans set done = case when p_on then array(select distinct unnest(done || p_task) order by 1) else array_remove(done, p_task) end where id = p_id and user_id = auth.uid() and cardinality(done) < 200;
  return public.thinky_plans_mine();
end $f$;
create or replace function public.thinky_plan_drop(p_id uuid) returns jsonb language plpgsql security definer set search_path to ''
as $f$ begin delete from public.thinky_plans where id = p_id and user_id = auth.uid(); return public.thinky_plans_mine(); end $f$;

-- p: {id, reply, mood, tutor, micros, solved, danger, pieces: [piece ids it used], plan: {folder, test_date, days}} or {id, failed: true, micros}. Server only.
create or replace function public.thinky_finish(p jsonb) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare m public.thinky_messages; rid bigint; cost bigint := greatest(0, coalesce((p->>'micros')::bigint, 0)); src jsonb; pl uuid;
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
  select coalesce(jsonb_agg(x.j), '[]'::jsonb) into src from (select distinct jsonb_build_object('id', i.id, 'title', i.title) j from public.thinky_pieces k join public.study_items i on i.id = k.item_id
    where k.id in (select v::bigint from jsonb_array_elements_text(coalesce(p->'pieces', '[]'::jsonb)) v) and i.made_by_thinkr and i.status = 'approved' limit 3) x;
  insert into public.thinky_messages (chat, user_id, class_name, role, body, mood, tutor, sources) values (m.chat, m.user_id, m.class_name, 'assistant', left(p->>'reply', 6000), p->>'mood', coalesce((p->>'tutor')::boolean, false), src) returning id into rid;
  if p->>'solved' is not null then update public.arena_mistakes set cleared_at = now() where user_id = m.user_id and question_id = (p->>'solved')::bigint and cleared_at is null; end if;
  if p->'plan' is not null and jsonb_typeof(p->'plan') = 'object' then
    delete from public.thinky_plans where user_id = m.user_id and (folder_id = (p->'plan'->>'folder')::uuid or test_date < public.arena_today() - 30);
    insert into public.thinky_plans (user_id, folder_id, test_date, plan) values (m.user_id, (p->'plan'->>'folder')::uuid, (p->'plan'->>'test_date')::date, jsonb_build_object('days', p->'plan'->'days')) returning id into pl;
  end if;
  return jsonb_build_object('ok', true, 'id', rid, 'sources', src, 'plan', pl);
end $f$;

create or replace function public.thinky_clear() returns void language sql security definer set search_path to ''
as $f$ delete from public.thinky_plans where user_id = auth.uid(); delete from public.thinky_messages where user_id = auth.uid() $f$;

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
    'classes', (select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'guides', coalesce(g.n, 0))) from public.thinky_classes() c
      left join (select folder_id::text fid, count(*)::int n from public.study_items where made_by_thinkr and status = 'approved' group by 1) g on g.fid = c.id),
    'chat', last, 'class', cls, 'today', public.arena_today(), 'plans', public.thinky_plans_mine(), 'free', (select value from public.thinkr_settings where key = 'thinky_free_items'),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'role', m.role, 'body', m.body, 'mood', m.mood, 'tutor', m.tutor, 'sources', m.sources) order by m.id)
      from public.thinky_messages m where m.user_id = uid and m.chat = last and m.status = 'ok'), '[]'::jsonb));
end $f$;

-- ---------- reading the guides (server only) ----------
create or replace function public.thinky_guides_todo(p_limit int) returns jsonb language sql stable security definer set search_path to ''
as $f$
  select jsonb_build_object('left', count(*), 'items', coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'path', t.file_path, 'title', t.title) order by t.created_at) filter (where t.n <= p_limit), '[]'::jsonb))
  from (select i.id, i.file_path, i.title, i.created_at, row_number() over (order by i.created_at, i.id) n from public.study_items i left join public.thinky_guides g on g.item_id = i.id and g.file_path = i.file_path
    where i.made_by_thinkr and i.status = 'approved' and (g.item_id is null or (g.error is not null and g.read_at < now() - interval '20 hours'))) t
$f$;
create or replace function public.thinky_guide_save(p_item uuid, p_path text, p_pieces jsonb, p_error text) returns boolean language plpgsql security definer set search_path to ''
as $f$
declare it public.study_items;
begin
  select * into it from public.study_items where id = p_item and made_by_thinkr and status = 'approved' and file_path = p_path for update;
  if not found then return false; end if;
  delete from public.thinky_pieces where item_id = p_item;
  if p_error is null then
    insert into public.thinky_pieces (item_id, n, heading, body, answers) select p_item, e.n, left(coalesce(e.j->>'heading', ''), 160), left(e.j->>'body', 4000), coalesce((e.j->>'answers')::boolean, false) or it.title ~* 'solutions|answer key'
      from jsonb_array_elements(p_pieces) with ordinality e(j, n) where length(coalesce(e.j->>'body', '')) > 0 limit 400;
  end if;
  insert into public.thinky_guides (item_id, file_path, pieces, error, read_at) values (p_item, p_path, (select count(*) from public.thinky_pieces where item_id = p_item), left(p_error, 200), now())
    on conflict (item_id) do update set file_path = excluded.file_path, pieces = excluded.pieces, error = excluded.error, read_at = now();
  return true;
end $f$;

-- ---------- training (admins) ----------
-- Takes out emails, phone numbers, links, handles and "my name is ..." before anyone reads a question.
create or replace function public.thinky_scrub(p text) returns text language sql immutable set search_path to ''
as $f$
  select regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(coalesce(p, ''),
    '[[:alnum:]._%+-]+@[[:alnum:].-]+\.[[:alpha:]]{2,}', '[email]', 'g'),
    '(https?://|www\.)\S+', '[link]', 'gi'),
    '\+?(\d[ ().-]*){9,}\d', '[number]', 'g'),
    '(^|\s)@[[:alnum:]_.]{3,}', '\1[handle]', 'g'),
    '(\m[Mm]y name is|\m[Mm]y name[''’]?s|\m[Cc]all me|\m[Mm]e llamo|\m[Mm]i nombre es|\m[Mm]y teacher is|\m[Mm]y teacher,|\m[Mm]y school is|\m[Ii] go to|\m[Vv]oy a)(\s+)([[:alpha:]''’.-]+)(\s+[[:upper:]][[:alpha:]''’-]*){0,4}', '\1\2[name]', 'g'),
    '(\m[Ii][''’]?m|\m[Ii] am|\m[Ss]oy)(\s+)([[:upper:]][[:lower:]''’-]+)(\s+[[:upper:]][[:alpha:]''’-]*){0,3}', '\1\2[name]', 'g')
$f$;

create or replace function public.thinky_coach_admin(p_class text) returns jsonb language plpgsql stable security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  return jsonb_build_object(
    'classes', (select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name)) from public.thinky_classes() c),
    'guides', (select jsonb_build_object('total', count(*), 'read', count(g.item_id) filter (where g.error is null), 'failed', coalesce(jsonb_agg(i.title) filter (where g.error is not null), '[]'::jsonb))
      from public.study_items i left join public.thinky_guides g on g.item_id = i.id and g.file_path = i.file_path where i.made_by_thinkr and i.status = 'approved'),
    'rules', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'body', r.body, 'active', r.active) order by r.id), '[]'::jsonb) from public.thinky_rules r),
    'examples', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'said', e.said, 'better', e.better, 'active', e.active, 'class', f.name) order by e.id desc), '[]'::jsonb) from public.thinky_examples e left join public.study_folders f on f.id = e.folder_id),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'class_id', a.fid, 'class', a.class_name, 'asked', public.thinky_scrub(a.asked), 'said', public.thinky_scrub(a.body), 'sources', a.sources, 'day', a.day) order by a.id desc), '[]'::jsonb) from (
      select m.id, m.class_name, m.body, m.sources, (m.created_at at time zone 'America/New_York')::date as day, f.id fid,
        (select u.body from public.thinky_messages u where u.chat = m.chat and u.user_id = m.user_id and u.role = 'user' and u.status = 'ok' and u.id < m.id order by u.id desc limit 1) asked
      from public.thinky_messages m left join public.study_folders f on f.name = m.class_name
      where m.role = 'assistant' and m.status = 'ok' and m.created_at > now() - interval '30 days' and (p_class is null or f.id::text = p_class) order by m.id desc limit 25) a where a.asked is not null));
end $f$;

create or replace function public.thinky_coach_save(p_kind text, p_id bigint, p jsonb) returns void language plpgsql security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_kind = 'rule' then
    if p_id is null then
      if length(trim(coalesce(p->>'body', ''))) not between 3 and 300 then raise exception 'Keep a rule between 3 and 300 characters.'; end if;
      if (select count(*) from public.thinky_rules) >= 40 then raise exception 'That''s 40 rules already. Delete one first, because Thinky follows a short list better.'; end if;
      insert into public.thinky_rules (body) values (trim(p->>'body'));
    else update public.thinky_rules set body = coalesce(nullif(trim(p->>'body'), ''), body), active = coalesce((p->>'active')::boolean, active) where id = p_id; end if;
  elsif p_kind = 'example' then
    if p_id is null then
      if length(trim(coalesce(p->>'said', ''))) not between 1 and 500 or length(trim(coalesce(p->>'better', ''))) not between 1 and 1200 then raise exception 'An example needs what the student says (up to 500 characters) and what Thinky should say (up to 1,200).'; end if;
      if (select count(*) from public.thinky_examples) >= 100 then raise exception 'That''s 100 examples already. Delete one first.'; end if;
      insert into public.thinky_examples (folder_id, said, better) values (nullif(p->>'class', '')::uuid, public.thinky_scrub(trim(p->>'said')), trim(p->>'better'));
    else update public.thinky_examples set better = coalesce(nullif(trim(p->>'better'), ''), better), active = coalesce((p->>'active')::boolean, active) where id = p_id; end if;
  else raise exception 'Unknown.'; end if;
end $f$;
create or replace function public.thinky_coach_drop(p_kind text, p_id bigint) returns void language plpgsql security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_kind = 'rule' then delete from public.thinky_rules where id = p_id; elsif p_kind = 'example' then delete from public.thinky_examples where id = p_id; end if;
end $f$;

-- Try a question as an admin. Nothing is saved as a student's chat. p_free shows what a free account would get.
create or replace function public.thinky_try(p_class text, p_history jsonb, p_free boolean) returns jsonb language plpgsql stable security definer set search_path to ''
as $f$
declare cls text; t text; before text; items uuid[];
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if public.thinky_capped() then return jsonb_build_object('ok', false, 'why', 'resting'); end if;
  select name into cls from public.thinky_classes() where id = p_class; if cls is null then return jsonb_build_object('ok', false, 'why', 'class'); end if;
  if jsonb_typeof(p_history) <> 'array' or jsonb_array_length(p_history) not between 1 and 17 or p_history->-1->>'role' <> 'user' then return jsonb_build_object('ok', false, 'why', 'empty'); end if;
  t := left(trim(p_history->-1->>'content'), 2000); if t = '' then return jsonb_build_object('ok', false, 'why', 'empty'); end if;
  if public.thinkr_crisis(t) then return jsonb_build_object('ok', false, 'why', 'help'); end if;
  select string_agg(left(h.e->>'content', 2000), ' ') into before from jsonb_array_elements(p_history) with ordinality h(e, n) where h.n < jsonb_array_length(p_history) and h.n >= jsonb_array_length(p_history) - 3;
  items := array(select i.id from public.study_items i where i.folder_id::text = p_class and i.made_by_thinkr and i.status = 'approved'
    and (not coalesce(p_free, false) or exists (select 1 from public.thinkr_settings s where s.key = 'thinky_free_items' and s.value ? i.id::text)));
  return jsonb_build_object('ok', true, 'class', cls, 'mistakes', '[]'::jsonb, 'history', (select jsonb_agg(jsonb_build_object('role', case when h.e->>'role' = 'assistant' then 'assistant' else 'user' end, 'content', left(h.e->>'content', 6000)) order by h.n) from jsonb_array_elements(p_history) with ordinality h(e, n)))
    || public.thinky_brain(p_class::uuid, items, t, coalesce(before, '')) || jsonb_build_object('plan', null);
end $f$;
create or replace function public.thinky_try_cost(p_micros bigint) returns boolean language sql security definer set search_path to ''
as $f$ insert into public.thinky_months (month, micros, messages) values (date_trunc('month', public.arena_today())::date, greatest(0, p_micros), 1)
  on conflict (month) do update set micros = public.thinky_months.micros + excluded.micros, messages = public.thinky_months.messages + 1 returning true $f$;

do $g$ declare f text; begin
  foreach f in array array['thinky_begin(uuid, text, text)', 'thinky_clear()', 'thinky_plan_begin(text, date, int[], int, text)', 'thinky_plan_tick(uuid, text, boolean)', 'thinky_plan_drop(uuid)',
      'thinky_coach_admin(text)', 'thinky_coach_save(text, bigint, jsonb)', 'thinky_coach_drop(text, bigint)', 'thinky_try(text, jsonb, boolean)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated'; end loop;
  execute 'revoke all on function public.thinky_me() from public'; execute 'grant execute on function public.thinky_me() to anon, authenticated';
  foreach f in array array['thinky_finish(jsonb)', 'thinky_guides_todo(int)', 'thinky_guide_save(uuid, text, jsonb, text)', 'thinky_try_cost(bigint)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role'; end loop;
  foreach f in array array['thinky_open_items(uuid)', 'thinky_contents(uuid, uuid[])', 'thinky_find(uuid[], text, text, int)', 'thinky_coach(uuid)', 'thinky_brain(uuid, uuid[], text, text)',
      'thinky_plan_days(date, int[])', 'thinky_plans_mine()', 'thinky_scrub(text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated, service_role'; end loop;
end $g$;
