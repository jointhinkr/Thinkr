-- Thinkr Arena (Dec 21, 2026): Daily Spark (Terminal and Think Links) and Thinkrillion.
-- Everything is checked on the server. The page never gets an answer before the player commits, so answers
-- can't be read out of the page code. Every table is locked; the page only talks to the functions below.
-- Days run on Miami time (America/New_York).

create table if not exists public.arena_classes (
  slug text primary key,
  name text not null,
  live boolean not null default false,
  sort int not null default 100
);

create table if not exists public.arena_questions (
  id bigserial primary key,
  class_slug text not null references public.arena_classes(slug) on delete cascade,
  ladder int not null, rung int not null check (rung between 1 and 15),
  q text not null, options jsonb not null, answer int not null check (answer between 0 and 3),
  why text, hint text, unit text, source text, flag text,
  status text not null default 'draft' check (status in ('draft','live','retired')),
  reviewed_by uuid, reviewed_at timestamptz, created_at timestamptz not null default now()
);
create index if not exists arena_questions_live_idx on public.arena_questions (class_slug, rung) where status = 'live';

create table if not exists public.arena_words (
  id bigserial primary key,
  class_slug text not null references public.arena_classes(slug) on delete cascade,
  word text not null, clue text not null, unit text, flag text,
  status text not null default 'draft' check (status in ('draft','live','retired')),
  reviewed_by uuid, reviewed_at timestamptz, created_at timestamptz not null default now()
);

create table if not exists public.arena_links (
  id bigserial primary key,
  class_slug text not null references public.arena_classes(slug) on delete cascade,
  groups jsonb not null, flag text,
  status text not null default 'draft' check (status in ('draft','live','retired')),
  reviewed_by uuid, reviewed_at timestamptz, created_at timestamptz not null default now()
);

-- One row per player, class, game and day.
create table if not exists public.arena_daily (
  user_id uuid not null references auth.users(id) on delete cascade,
  class_slug text not null, game text not null check (game in ('terminal','links')), day date not null,
  item_id bigint not null, state jsonb not null default '{}'::jsonb, done boolean not null default false, score int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, class_slug, game, day)
);

create table if not exists public.arena_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  class_slug text not null, mode text not null check (mode in ('practice','ranked')),
  qids bigint[] not null, rung int not null default 1, asked_at timestamptz not null default now(),
  points int not null default 0, status text not null default 'playing' check (status in ('playing','won','lost','walked')),
  lifelines jsonb not null default '{"ff":true,"hint":true,"swap":true}'::jsonb,
  hidden int[] not null default '{}', created_at timestamptz not null default now(), finished_at timestamptz
);
create index if not exists arena_runs_board_idx on public.arena_runs (class_slug, mode, created_at);

create table if not exists public.arena_mistakes (
  user_id uuid not null references auth.users(id) on delete cascade,
  question_id bigint not null references public.arena_questions(id) on delete cascade,
  created_at timestamptz not null default now(), cleared_at timestamptz,
  primary key (user_id, question_id)
);

create table if not exists public.arena_reports (
  id bigserial primary key,
  user_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('question','word','links')), item_id bigint not null,
  note text, created_at timestamptz not null default now(), resolved_at timestamptz
);

alter table public.arena_classes enable row level security;
alter table public.arena_questions enable row level security;
alter table public.arena_words enable row level security;
alter table public.arena_links enable row level security;
alter table public.arena_daily enable row level security;
alter table public.arena_runs enable row level security;
alter table public.arena_mistakes enable row level security;
alter table public.arena_reports enable row level security;
revoke all on public.arena_classes, public.arena_questions, public.arena_words, public.arena_links, public.arena_daily,
  public.arena_runs, public.arena_mistakes, public.arena_reports from anon, authenticated;

-- ---------- helpers ----------
create or replace function public.arena_today() returns date language sql stable set search_path to ''
as $f$ select (now() at time zone 'America/New_York')::date $f$;

-- Points for each rung of the ladder, and the two safe rungs (5 and 10).
create or replace function public.arena_ladder() returns int[] language sql immutable set search_path to ''
as $f$ select array[100,200,300,500,1000,2000,4000,8000,16000,32000,64000,125000,250000,500000,1000000] $f$;

create or replace function public.arena_banked(r int) returns int language sql immutable set search_path to ''
as $f$ select case when r > 10 then 32000 when r > 5 then 1000 else 0 end $f$;

-- Seconds allowed per question in Ranked (3 seconds of grace is added when checking).
create or replace function public.arena_seconds(r int) returns int language sql immutable set search_path to ''
as $f$ select case when r >= 11 then 30 else 20 end $f$;

-- Today's item for a class: walks through the live items in order, one per day, starting Dec 30, 2026.
create or replace function public.arena_pick(p_kind text, p_class text, p_day date) returns bigint
 language plpgsql stable security definer set search_path to ''
as $f$
declare ids bigint[]; n int;
begin
  if p_kind = 'terminal' then select array_agg(id order by id) into ids from public.arena_words where class_slug = p_class and status = 'live';
  else select array_agg(id order by id) into ids from public.arena_links where class_slug = p_class and status = 'live'; end if;
  n := coalesce(array_length(ids, 1), 0);
  if n = 0 then return null; end if;
  return ids[1 + (((p_day - date '2026-12-30') % n) + n) % n];
end $f$;

create or replace function public.arena_class_ok(p_class text) returns boolean language sql stable security definer set search_path to ''
as $f$ select exists (select 1 from public.arena_classes where slug = p_class and (live or public.is_portal_admin())) $f$;

-- ---------- classes ----------
create or replace function public.arena_classes_list() returns jsonb
 language sql stable security definer set search_path to ''
as $f$
  select coalesce(jsonb_agg(jsonb_build_object('slug', c.slug, 'name', c.name, 'live', c.live,
    'ladder', (select count(distinct rung) = 15 from public.arena_questions q where q.class_slug = c.slug and q.status = 'live'),
    'terminal', exists (select 1 from public.arena_words w where w.class_slug = c.slug and w.status = 'live'),
    'links', exists (select 1 from public.arena_links l where l.class_slug = c.slug and l.status = 'live'))
    order by c.sort, c.name), '[]'::jsonb)
  from public.arena_classes c where c.live or public.is_portal_admin();
$f$;

-- ---------- Terminal ----------
create or replace function public.arena_terminal_view(d public.arena_daily, w public.arena_words) returns jsonb
 language sql stable set search_path to ''
as $f$
  select jsonb_build_object('length', length(w.word), 'guesses', coalesce(d.state->'guesses', '[]'::jsonb), 'done', d.done, 'score', d.score,
    'win', coalesce((d.state->>'win')::boolean, false), 'tries', 6,
    'clue', case when d.done or jsonb_array_length(coalesce(d.state->'guesses','[]'::jsonb)) >= 3 then w.clue end,
    'word', case when d.done then w.word end, 'item_id', w.id)
$f$;

create or replace function public.arena_terminal(p_class text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); dy date := public.arena_today(); wid bigint; d public.arena_daily; w public.arena_words;
begin
  if uid is null then raise exception 'Log in to play.'; end if;
  if not public.arena_class_ok(p_class) then raise exception 'That class isn''t open yet.'; end if;
  select * into d from public.arena_daily where user_id = uid and class_slug = p_class and game = 'terminal' and day = dy;
  if not found then
    wid := public.arena_pick('terminal', p_class, dy);
    if wid is null then return jsonb_build_object('none', true); end if;
    insert into public.arena_daily (user_id, class_slug, game, day, item_id, state) values (uid, p_class, 'terminal', dy, wid, '{"guesses":[]}')
    returning * into d;
  end if;
  select * into w from public.arena_words where id = d.item_id;
  return public.arena_terminal_view(d, w);
end $f$;

create or replace function public.arena_terminal_guess(p_class text, p_guess text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); dy date := public.arena_today(); d public.arena_daily; w public.arena_words;
        g text := upper(regexp_replace(coalesce(p_guess, ''), '\s', '', 'g')); target text; res text[]; left_ jsonb := '{}'::jsonb;
        i int; ch text; n int; gs jsonb; win boolean; sc int;
begin
  if uid is null then raise exception 'Log in to play.'; end if;
  perform public.arena_terminal(p_class);
  select * into d from public.arena_daily where user_id = uid and class_slug = p_class and game = 'terminal' and day = dy for update;
  if d.done then raise exception 'You already finished today''s Terminal.'; end if;
  select * into w from public.arena_words where id = d.item_id; target := upper(w.word);
  if g !~ '^[A-Z]+$' or length(g) <> length(target) then raise exception 'Guess a % letter word.', length(target); end if;
  res := array_fill('x'::text, array[length(target)]);
  for i in 1..length(target) loop
    if substr(g, i, 1) = substr(target, i, 1) then res[i] := 'g';
    else ch := substr(target, i, 1); left_ := jsonb_set(left_, array[ch], to_jsonb(coalesce((left_->>ch)::int, 0) + 1)); end if;
  end loop;
  for i in 1..length(target) loop
    ch := substr(g, i, 1);
    if res[i] <> 'g' and coalesce((left_->>ch)::int, 0) > 0 then res[i] := 'b'; left_ := jsonb_set(left_, array[ch], to_jsonb((left_->>ch)::int - 1)); end if;
  end loop;
  gs := coalesce(d.state->'guesses', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('w', g, 'r', array_to_string(res, '')));
  n := jsonb_array_length(gs); win := g = target;
  sc := case when win then (array[1000,800,600,450,300,200])[n] when n >= 6 then 50 else 0 end;
  update public.arena_daily set state = jsonb_build_object('guesses', gs, 'win', win), done = win or n >= 6, score = sc, updated_at = now()
   where user_id = uid and class_slug = p_class and game = 'terminal' and day = dy returning * into d;
  return public.arena_terminal_view(d, w);
end $f$;

-- ---------- Think Links ----------
create or replace function public.arena_links_view(d public.arena_daily, l public.arena_links) returns jsonb
 language plpgsql stable set search_path to ''
as $f$
declare solved jsonb := coalesce(d.state->'solved', '[]'::jsonb); out_ jsonb := '[]'::jsonb; gi int; tiles jsonb;
begin
  -- solved groups (or all of them once the game is over), in the order they were found
  for gi in select (x)::int from jsonb_array_elements_text(case when d.done then
      solved || coalesce((select jsonb_agg(k) from generate_series(0, 3) k where not solved @> to_jsonb(k)), '[]'::jsonb) else solved end) x loop
    out_ := out_ || jsonb_build_array(jsonb_build_object('i', gi, 'name', l.groups->gi->>'name', 'why', l.groups->gi->>'why', 'words', l.groups->gi->'words'));
  end loop;
  -- tiles still in play, in this player's shuffled order
  select coalesce(jsonb_agg(t order by md5(t || d.user_id::text || d.day::text)), '[]'::jsonb) into tiles
    from (select jsonb_array_elements_text(g->'words') t from jsonb_array_elements(l.groups) with ordinality e(g, k)
          where not solved @> to_jsonb((k - 1)::int)) s;
  if d.done then tiles := '[]'::jsonb; end if;
  return jsonb_build_object('tiles', tiles, 'solved', out_, 'mistakes', coalesce((d.state->>'mistakes')::int, 0), 'done', d.done, 'score', d.score,
    'guesses', coalesce(d.state->'guesses', '[]'::jsonb), 'item_id', l.id);
end $f$;

create or replace function public.arena_links(p_class text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); dy date := public.arena_today(); lid bigint; d public.arena_daily; l public.arena_links;
begin
  if uid is null then raise exception 'Log in to play.'; end if;
  if not public.arena_class_ok(p_class) then raise exception 'That class isn''t open yet.'; end if;
  select * into d from public.arena_daily where user_id = uid and class_slug = p_class and game = 'links' and day = dy;
  if not found then
    lid := public.arena_pick('links', p_class, dy);
    if lid is null then return jsonb_build_object('none', true); end if;
    insert into public.arena_daily (user_id, class_slug, game, day, item_id, state) values (uid, p_class, 'links', dy, lid, '{"solved":[],"mistakes":0,"guesses":[]}')
    returning * into d;
  end if;
  select * into l from public.arena_links where id = d.item_id;
  return public.arena_links_view(d, l);
end $f$;

create or replace function public.arena_links_guess(p_class text, p_words text[]) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); dy date := public.arena_today(); d public.arena_daily; l public.arena_links;
        solved jsonb; mis int; picks int[] := '{}'; w text; k int; found_ int; best int; one_away boolean := false; hit int := null; done_ boolean; sc int;
begin
  if uid is null then raise exception 'Log in to play.'; end if;
  perform public.arena_links(p_class);
  select * into d from public.arena_daily where user_id = uid and class_slug = p_class and game = 'links' and day = dy for update;
  if d.done then raise exception 'You already finished today''s Think Links.'; end if;
  select * into l from public.arena_links where id = d.item_id;
  if coalesce(array_length(p_words, 1), 0) <> 4 or (select count(distinct upper(x)) from unnest(p_words) x) <> 4 then raise exception 'Pick 4 different words.'; end if;
  solved := coalesce(d.state->'solved', '[]'::jsonb); mis := coalesce((d.state->>'mistakes')::int, 0);
  foreach w in array p_words loop
    found_ := null;
    for k in 0..3 loop
      if not solved @> to_jsonb(k) and exists (select 1 from jsonb_array_elements_text(l.groups->k->'words') t where upper(t) = upper(w)) then found_ := k; end if;
    end loop;
    if found_ is null then raise exception 'One of those words isn''t on the board.'; end if;
    picks := picks || found_;
  end loop;
  select max(c) into best from (select count(*) c from unnest(picks) p group by p) s;
  if best = 4 then hit := picks[1]; solved := solved || to_jsonb(hit); else mis := mis + 1; one_away := best = 3; end if;
  done_ := jsonb_array_length(solved) = 4 or mis >= 4;
  sc := case when not done_ then 0 when mis >= 4 then 100 else (array[1000,750,500,300])[mis + 1] end;
  update public.arena_daily set state = jsonb_build_object('solved', solved, 'mistakes', mis,
      'guesses', coalesce(d.state->'guesses', '[]'::jsonb) || to_jsonb(picks)), done = done_, score = sc, updated_at = now()
   where user_id = uid and class_slug = p_class and game = 'links' and day = dy returning * into d;
  return public.arena_links_view(d, l) || jsonb_build_object('hit', hit, 'one_away', one_away);
end $f$;

-- ---------- Thinkrillion ----------
create or replace function public.arena_run_view(r public.arena_runs) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare q public.arena_questions; secs int;
begin
  if r.status = 'playing' then select * into q from public.arena_questions where id = r.qids[r.rung]; end if;
  secs := case when r.mode = 'ranked' and r.status = 'playing' then greatest(0, public.arena_seconds(r.rung) - floor(extract(epoch from now() - r.asked_at))::int) end;
  return jsonb_build_object('run', r.id, 'mode', r.mode, 'class', r.class_slug, 'rung', r.rung, 'status', r.status, 'points', r.points,
    'banked', public.arena_banked(r.rung), 'walk', case when r.rung > 1 then (public.arena_ladder())[r.rung - 1] else 0 end,
    'ladder', to_jsonb(public.arena_ladder()), 'lifelines', r.lifelines, 'hidden', to_jsonb(r.hidden), 'seconds_left', secs,
    'seconds', case when r.mode = 'ranked' then public.arena_seconds(r.rung) end,
    'question', case when q.id is not null then jsonb_build_object('id', q.id, 'q', q.q, 'options', q.options, 'unit', q.unit) end);
end $f$;

create or replace function public.arena_run_start(p_class text, p_mode text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); ids bigint[] := '{}'; r int; qid bigint; run public.arena_runs;
begin
  if uid is null then raise exception 'Log in to play.'; end if;
  if p_mode not in ('practice', 'ranked') then raise exception 'Pick Practice or Ranked.'; end if;
  if not public.arena_class_ok(p_class) then raise exception 'That class isn''t open yet.'; end if;
  -- free accounts: 3 Ranked runs a day (Thinkr+ will lift this)
  if p_mode = 'ranked' and (select count(*) from public.arena_runs where user_id = uid and mode = 'ranked'
        and (created_at at time zone 'America/New_York')::date = public.arena_today()) >= 3 then
    raise exception 'You''ve used your 3 Ranked runs for today. Practice is unlimited, and Ranked resets at midnight.'; end if;
  update public.arena_runs set status = 'lost', finished_at = now() where user_id = uid and status = 'playing';
  for r in 1..15 loop
    select id into qid from public.arena_questions where class_slug = p_class and rung = r and status = 'live' order by random() limit 1;
    if qid is null then raise exception 'This class doesn''t have a full ladder yet.'; end if;
    ids := ids || qid;
  end loop;
  insert into public.arena_runs (user_id, class_slug, mode, qids) values (uid, p_class, p_mode, ids) returning * into run;
  return public.arena_run_view(run);
end $f$;

create or replace function public.arena_run_get(p_run uuid) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare run public.arena_runs;
begin
  select * into run from public.arena_runs where id = p_run and user_id = auth.uid();
  if not found then raise exception 'That game is gone. Start a new one.'; end if;
  return public.arena_run_view(run);
end $f$;

-- p_choice: 0 to 3, or -1 for "left the tab" or "time ran out". Returns the result and the next question.
create or replace function public.arena_run_answer(p_run uuid, p_choice int) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare run public.arena_runs; q public.arena_questions; ok boolean; late boolean; res jsonb;
begin
  select * into run from public.arena_runs where id = p_run and user_id = auth.uid() for update;
  if not found or run.status <> 'playing' then raise exception 'That game is over. Start a new one.'; end if;
  select * into q from public.arena_questions where id = run.qids[run.rung];
  late := run.mode = 'ranked' and now() > run.asked_at + make_interval(secs => public.arena_seconds(run.rung) + 3);
  ok := not late and p_choice = q.answer;
  res := jsonb_build_object('correct', ok, 'late', late, 'answer', q.answer, 'why', q.why, 'question_id', q.id, 'chose', p_choice);
  if ok then
    if run.rung = 15 then
      update public.arena_runs set status = 'won', points = (public.arena_ladder())[15], finished_at = now() where id = run.id returning * into run;
    else
      update public.arena_runs set rung = rung + 1, points = (public.arena_ladder())[run.rung], asked_at = now(), hidden = '{}' where id = run.id returning * into run;
    end if;
  else
    insert into public.arena_mistakes (user_id, question_id) values (auth.uid(), q.id)
      on conflict (user_id, question_id) do update set created_at = now(), cleared_at = null;
    update public.arena_runs set status = 'lost', points = public.arena_banked(run.rung), finished_at = now() where id = run.id returning * into run;
  end if;
  return res || jsonb_build_object('state', public.arena_run_view(run));
end $f$;

create or replace function public.arena_run_walk(p_run uuid) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare run public.arena_runs;
begin
  update public.arena_runs set status = 'walked', finished_at = now(),
         points = case when rung > 1 then (public.arena_ladder())[rung - 1] else 0 end
   where id = p_run and user_id = auth.uid() and status = 'playing' returning * into run;
  if not found then raise exception 'That game is over.'; end if;
  return public.arena_run_view(run);
end $f$;

-- Lifelines: 'ff' hides two wrong options, 'hint' shows a tutor hint, 'swap' changes the question. One of each per run.
create or replace function public.arena_run_lifeline(p_run uuid, p_kind text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare run public.arena_runs; q public.arena_questions; nq bigint; hid int[]; extra jsonb := '{}'::jsonb;
begin
  select * into run from public.arena_runs where id = p_run and user_id = auth.uid() for update;
  if not found or run.status <> 'playing' then raise exception 'That game is over.'; end if;
  if p_kind not in ('ff', 'hint', 'swap') or coalesce((run.lifelines->>p_kind)::boolean, false) = false then raise exception 'That lifeline is used up.'; end if;
  select * into q from public.arena_questions where id = run.qids[run.rung];
  if p_kind = 'ff' then
    select array_agg(k order by random()) into hid from generate_series(0, 3) k where k <> q.answer;
    hid := hid[1:2];
    update public.arena_runs set hidden = hid, lifelines = jsonb_set(lifelines, '{ff}', 'false') where id = run.id returning * into run;
  elsif p_kind = 'hint' then
    extra := jsonb_build_object('hint', coalesce(q.hint, 'Think about what the question is really asking.'));
    update public.arena_runs set lifelines = jsonb_set(lifelines, '{hint}', 'false') where id = run.id returning * into run;
  else
    select id into nq from public.arena_questions where class_slug = run.class_slug and rung = run.rung and status = 'live' and id <> all(run.qids) order by random() limit 1;
    if nq is null then raise exception 'There''s no other question at this level yet.'; end if;
    update public.arena_runs set qids[run.rung] = nq, asked_at = now(), hidden = '{}', lifelines = jsonb_set(lifelines, '{swap}', 'false') where id = run.id returning * into run;
  end if;
  return public.arena_run_view(run) || extra;
end $f$;

-- ---------- leaderboards, streaks, mistakes, reports ----------
-- Daily Spark: Terminal + Think Links points today. Thinkrillion: best Ranked run today.
create or replace function public.arena_leaderboard(p_class text, p_board text) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare dy date := public.arena_today(); rows_ jsonb; me jsonb;
begin
  if not public.arena_class_ok(p_class) then return '{}'::jsonb; end if;
  with s as (
    select user_id, sum(score)::int score from public.arena_daily where p_board = 'daily' and class_slug = p_class and day = dy and done group by user_id
    union all
    select user_id, max(points)::int from public.arena_runs where p_board = 'thinkrillion' and class_slug = p_class and mode = 'ranked' and status <> 'playing'
      and (created_at at time zone 'America/New_York')::date = dy group by user_id
  ), r as (
    select s.user_id, u.username, s.score, rank() over (order by s.score desc) rk from s join public.thinkr_usernames u on u.user_id = s.user_id where s.score > 0
  )
  select coalesce((select jsonb_agg(jsonb_build_object('rank', rk, 'username', username, 'score', score, 'me', user_id = auth.uid()) order by rk, username)
                     from (select * from r order by rk, username limit 20) t), '[]'::jsonb),
         (select jsonb_build_object('rank', rk, 'score', score) from r where user_id = auth.uid())
    into rows_, me;
  return jsonb_build_object('rows', rows_, 'me', me, 'day', dy);
end $f$;

-- Streak: days in a row with both Daily Spark games finished (any class).
create or replace function public.arena_my_stats() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); dy date := public.arena_today(); d date; streak int := 0; today_done boolean;
begin
  if uid is null then return null; end if;
  select exists (select 1 from public.arena_daily a where a.user_id = uid and a.day = dy and a.done and a.game = 'terminal')
     and exists (select 1 from public.arena_daily a where a.user_id = uid and a.day = dy and a.done and a.game = 'links') into today_done;
  d := case when today_done then dy else dy - 1 end;
  loop
    exit when not (exists (select 1 from public.arena_daily a where a.user_id = uid and a.day = d and a.done and a.game = 'terminal')
               and exists (select 1 from public.arena_daily a where a.user_id = uid and a.day = d and a.done and a.game = 'links'));
    streak := streak + 1; d := d - 1;
    exit when streak > 3650;
  end loop;
  return jsonb_build_object('streak', streak, 'today_done', today_done,
    'ranked_left', greatest(0, 3 - (select count(*) from public.arena_runs where user_id = uid and mode = 'ranked' and (created_at at time zone 'America/New_York')::date = dy)),
    'mistakes', (select count(*) from public.arena_mistakes where user_id = uid and cleared_at is null),
    'username', (select username from public.thinkr_usernames where user_id = uid));
end $f$;

-- Mistake Review: questions this player missed, with the answer and why (they've already seen them).
create or replace function public.arena_my_mistakes(p_class text) returns jsonb
 language sql stable security definer set search_path to ''
as $f$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'q', q.q, 'options', q.options, 'answer', q.answer, 'why', q.why, 'unit', q.unit) order by m.created_at desc), '[]'::jsonb)
  from public.arena_mistakes m join public.arena_questions q on q.id = m.question_id
  where m.user_id = auth.uid() and m.cleared_at is null and (p_class is null or q.class_slug = p_class);
$f$;

create or replace function public.arena_clear_mistake(p_question bigint) returns void
 language sql security definer set search_path to ''
as $f$ update public.arena_mistakes set cleared_at = now() where user_id = auth.uid() and question_id = p_question $f$;

create or replace function public.arena_report(p_kind text, p_item bigint, p_note text) returns void
 language plpgsql security definer set search_path to ''
as $f$
begin
  if auth.uid() is null then raise exception 'Log in to report.'; end if;
  if p_kind not in ('question', 'word', 'links') then raise exception 'Unknown item.'; end if;
  if (select count(*) from public.arena_reports where user_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then raise exception 'Thanks! You''ve sent a lot of reports today.'; end if;
  insert into public.arena_reports (user_id, kind, item_id, note) values (auth.uid(), p_kind, p_item, left(nullif(trim(p_note), ''), 500));
end $f$;

-- ---------- Admin ----------
create or replace function public.arena_admin_overview() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('slug', c.slug, 'name', c.name, 'live', c.live,
    'q', (select jsonb_build_object('draft', count(*) filter (where status = 'draft'), 'live', count(*) filter (where status = 'live'),
            'flagged', count(*) filter (where status = 'draft' and flag is not null), 'rungs', count(distinct rung) filter (where status = 'live')) from public.arena_questions where class_slug = c.slug),
    'w', (select jsonb_build_object('draft', count(*) filter (where status = 'draft'), 'live', count(*) filter (where status = 'live')) from public.arena_words where class_slug = c.slug),
    'l', (select jsonb_build_object('draft', count(*) filter (where status = 'draft'), 'live', count(*) filter (where status = 'live')) from public.arena_links where class_slug = c.slug),
    'reports', (select count(*) from public.arena_reports r where r.resolved_at is null and (
        (r.kind = 'question' and exists (select 1 from public.arena_questions x where x.id = r.item_id and x.class_slug = c.slug)) or
        (r.kind = 'word' and exists (select 1 from public.arena_words x where x.id = r.item_id and x.class_slug = c.slug)) or
        (r.kind = 'links' and exists (select 1 from public.arena_links x where x.id = r.item_id and x.class_slug = c.slug)))))
    order by c.sort, c.name), '[]'::jsonb) from public.arena_classes c);
end $f$;

create or replace function public.arena_admin_items(p_class text, p_kind text) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_kind = 'question' then
    return (select coalesce(jsonb_agg(to_jsonb(q) || jsonb_build_object('reports', (select coalesce(jsonb_agg(r.note), '[]'::jsonb) from public.arena_reports r where r.kind = 'question' and r.item_id = q.id and r.resolved_at is null))
      order by (q.flag is null), q.status, q.rung, q.ladder), '[]'::jsonb) from public.arena_questions q where q.class_slug = p_class);
  elsif p_kind = 'word' then
    return (select coalesce(jsonb_agg(to_jsonb(w) || jsonb_build_object('reports', (select coalesce(jsonb_agg(r.note), '[]'::jsonb) from public.arena_reports r where r.kind = 'word' and r.item_id = w.id and r.resolved_at is null))
      order by (w.flag is null), w.status, w.id), '[]'::jsonb) from public.arena_words w where w.class_slug = p_class);
  else
    return (select coalesce(jsonb_agg(to_jsonb(l) || jsonb_build_object('reports', (select coalesce(jsonb_agg(r.note), '[]'::jsonb) from public.arena_reports r where r.kind = 'links' and r.item_id = l.id and r.resolved_at is null))
      order by (l.flag is null), l.status, l.id), '[]'::jsonb) from public.arena_links l where l.class_slug = p_class);
  end if;
end $f$;

-- Set status ('draft','live','retired') and optionally change the content. p_data keys match the columns.
create or replace function public.arena_admin_save(p_kind text, p_id bigint, p_status text, p_data jsonb) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare opts jsonb;
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_status not in ('draft', 'live', 'retired') then raise exception 'Unknown status.'; end if;
  if p_kind = 'question' then
    opts := coalesce(p_data->'options', (select options from public.arena_questions where id = p_id));
    if jsonb_array_length(opts) <> 4 then raise exception 'A question needs exactly 4 options.'; end if;
    update public.arena_questions set status = p_status, reviewed_by = auth.uid(), reviewed_at = now(),
      q = coalesce(nullif(trim(p_data->>'q'), ''), q), options = opts, answer = coalesce((p_data->>'answer')::int, answer),
      why = coalesce(p_data->>'why', why), hint = coalesce(p_data->>'hint', hint), flag = case when p_data ? 'flag' then nullif(p_data->>'flag', '') else flag end
     where id = p_id;
  elsif p_kind = 'word' then
    if p_data ? 'word' and upper(p_data->>'word') !~ '^[A-Z]{4,10}$' then raise exception 'Words are 4 to 10 letters, A to Z.'; end if;
    update public.arena_words set status = p_status, reviewed_by = auth.uid(), reviewed_at = now(),
      word = coalesce(upper(nullif(trim(p_data->>'word'), '')), word), clue = coalesce(nullif(trim(p_data->>'clue'), ''), clue),
      flag = case when p_data ? 'flag' then nullif(p_data->>'flag', '') else flag end where id = p_id;
  elsif p_kind = 'links' then
    update public.arena_links set status = p_status, reviewed_by = auth.uid(), reviewed_at = now(),
      groups = coalesce(p_data->'groups', groups), flag = case when p_data ? 'flag' then nullif(p_data->>'flag', '') else flag end where id = p_id;
  else raise exception 'Unknown item.'; end if;
  update public.arena_reports set resolved_at = now() where kind = p_kind and item_id = p_id and resolved_at is null and p_status <> 'draft';
end $f$;

create or replace function public.arena_admin_set_class(p_class text, p_live boolean) returns void
 language plpgsql security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  update public.arena_classes set live = p_live where slug = p_class;
end $f$;

do $g$
declare f text;
begin
  foreach f in array array['arena_classes_list()', 'arena_terminal(text)', 'arena_terminal_guess(text, text)', 'arena_links(text)', 'arena_links_guess(text, text[])',
    'arena_run_start(text, text)', 'arena_run_get(uuid)', 'arena_run_answer(uuid, int)', 'arena_run_walk(uuid)', 'arena_run_lifeline(uuid, text)',
    'arena_leaderboard(text, text)', 'arena_my_stats()', 'arena_my_mistakes(text)', 'arena_clear_mistake(bigint)', 'arena_report(text, bigint, text)',
    'arena_admin_overview()', 'arena_admin_items(text, text)', 'arena_admin_save(text, bigint, text, jsonb)', 'arena_admin_set_class(text, boolean)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  -- the class list and leaderboards can be read without logging in
  grant execute on function public.arena_classes_list() to anon;
  grant execute on function public.arena_leaderboard(text, text) to anon;
  foreach f in array array['arena_pick(text, text, date)', 'arena_class_ok(text)', 'arena_run_view(public.arena_runs)',
    'arena_terminal_view(public.arena_daily, public.arena_words)', 'arena_links_view(public.arena_daily, public.arena_links)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
  end loop;
end $g$;
