-- Thinkr Arena for the Dec 30 launch.
-- 1) Free accounts get 1 game a day. Thinkr+ has no limit, and a cram pack has no limit in its own class. Ranked stays 3 runs a day for everyone.
-- 2) A streak counts any day you play.
-- 3) Ranked: the clock for the next question starts when the player opens it, not while they read why the last answer was right.
-- 4) Everyone gets the same Terminal word and Think Links puzzle all day, and the longest-unused one comes up next.
-- 5) Class checkers: an admin picks which tutors check a class. Tutors can suggest questions. Nothing is approved here.

-- ---------- play limits ----------
insert into public.thinkr_settings (key, value) values ('arena_free_games', '1'), ('arena_suggest_open', 'false') on conflict (key) do nothing;

-- No daily limit for this person in this class.
create or replace function public.arena_unlimited(p_class text) returns boolean
 language sql stable security definer set search_path to ''
as $f$
  select public.thinkr_has_plus()
    or exists (select 1 from public.arena_classes c where c.slug = p_class and c.folder_id = any (public.thinkr_my_packs()))
$f$;

-- Games started today. Opening Terminal or Think Links doesn't count until the first guess. Cram pack classes don't count.
create or replace function public.arena_used_today() returns int
 language sql stable security definer set search_path to ''
as $f$
  with mine as (select slug from public.arena_classes where folder_id = any (public.thinkr_my_packs()))
  select ((select count(*) from public.arena_daily d where d.user_id = auth.uid() and d.day = public.arena_today()
             and jsonb_array_length(coalesce(d.state->'guesses', '[]'::jsonb)) > 0 and d.class_slug not in (select slug from mine))
        + (select count(*) from public.arena_runs r where r.user_id = auth.uid()
             and (r.created_at at time zone 'America/New_York')::date = public.arena_today() and r.class_slug not in (select slug from mine)))::int
$f$;

create or replace function public.arena_free_left() returns int
 language sql stable security definer set search_path to ''
as $f$
  select greatest(0, coalesce((select (value #>> '{}')::int from public.thinkr_settings where key = 'arena_free_games'), 1) - public.arena_used_today())
$f$;

-- Called right before a new game starts. The lock stops two games being started at the same moment.
create or replace function public.arena_gate(p_class text) returns void
 language plpgsql security definer set search_path to ''
as $f$
begin
  perform pg_advisory_xact_lock(hashtextextended('arena:' || auth.uid()::text, 0));
  if not public.arena_unlimited(p_class) and public.arena_free_left() <= 0 then
    raise exception 'You''ve played your free game for today. A new one opens at midnight, and Thinkr+ has no daily limit.';
  end if;
end $f$;

-- Testers can open classes that aren't live yet, the same as admins. They still only get approved questions.
create or replace function public.arena_class_ok(p_class text) returns boolean language sql stable security definer set search_path to ''
as $f$ select exists (select 1 from public.arena_classes where slug = p_class and (live or public.thinkr_plus_is_tester())) $f$;

create or replace function public.arena_classes_list() returns jsonb
 language sql stable security definer set search_path to ''
as $f$
  select coalesce(jsonb_agg(jsonb_build_object('slug', c.slug, 'name', c.name, 'live', c.live,
    'ladder', (select count(distinct rung) = 15 from public.arena_questions q where q.class_slug = c.slug and q.status = 'live'),
    'terminal', exists (select 1 from public.arena_words w where w.class_slug = c.slug and w.status = 'live'),
    'links', exists (select 1 from public.arena_links l where l.class_slug = c.slug and l.status = 'live'))
    order by c.sort, c.name), '[]'::jsonb)
  from public.arena_classes c where c.live or public.thinkr_plus_is_tester();
$f$;

-- ---------- the item of the day ----------
create table if not exists public.arena_days (
  class_slug text not null references public.arena_classes(slug) on delete cascade,
  game text not null check (game in ('terminal','links')), day date not null, item_id bigint not null,
  primary key (class_slug, game, day)
);
alter table public.arena_days enable row level security;
revoke all on public.arena_days from anon, authenticated;

create or replace function public.arena_pick(p_kind text, p_class text, p_day date) returns bigint
 language plpgsql volatile security definer set search_path to ''
as $f$
declare got bigint; pick bigint;
begin
  select item_id into got from public.arena_days d where d.class_slug = p_class and d.game = p_kind and d.day = p_day
    and case when p_kind = 'terminal' then exists (select 1 from public.arena_words w where w.id = d.item_id and w.status = 'live')
             else exists (select 1 from public.arena_links l where l.id = d.item_id and l.status = 'live') end;
  if got is not null then return got; end if;
  if p_kind = 'terminal' then
    select w.id into pick from public.arena_words w where w.class_slug = p_class and w.status = 'live'
     order by (select max(d.day) from public.arena_days d where d.game = 'terminal' and d.item_id = w.id and d.day < p_day) nulls first, w.id limit 1;
  else
    select l.id into pick from public.arena_links l where l.class_slug = p_class and l.status = 'live'
     order by (select max(d.day) from public.arena_days d where d.game = 'links' and d.item_id = l.id and d.day < p_day) nulls first, l.id limit 1;
  end if;
  if pick is null then return null; end if;
  insert into public.arena_days (class_slug, game, day, item_id) values (p_class, p_kind, p_day, pick)
    on conflict (class_slug, game, day) do update set item_id = excluded.item_id;  -- today's item was pulled, so this one replaces it
  return pick;
end $f$;

-- ---------- Terminal and Think Links with the limit ----------
create or replace function public.arena_terminal(p_class text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); dy date := public.arena_today(); wid bigint; d public.arena_daily; w public.arena_words;
begin
  if uid is null then raise exception 'Log in to play.'; end if;
  if not public.arena_class_ok(p_class) then raise exception 'That class isn''t open yet.'; end if;
  select * into d from public.arena_daily where user_id = uid and class_slug = p_class and game = 'terminal' and day = dy;
  if jsonb_array_length(coalesce(d.state->'guesses', '[]'::jsonb)) = 0 and not public.arena_unlimited(p_class) and public.arena_free_left() <= 0 then
    return jsonb_build_object('limit', true); end if;
  if d.user_id is null then
    wid := public.arena_pick('terminal', p_class, dy);
    if wid is null then return jsonb_build_object('none', true); end if;
    insert into public.arena_daily (user_id, class_slug, game, day, item_id, state) values (uid, p_class, 'terminal', dy, wid, '{"guesses":[]}')
      on conflict do nothing;
    select * into d from public.arena_daily where user_id = uid and class_slug = p_class and game = 'terminal' and day = dy;
  end if;
  select * into w from public.arena_words where id = d.item_id;
  return public.arena_terminal_view(d, w);
end $f$;

create or replace function public.arena_terminal_guess(p_class text, p_guess text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); dy date := public.arena_today(); d public.arena_daily; w public.arena_words; v jsonb;
        g text := upper(regexp_replace(coalesce(p_guess, ''), '\s', '', 'g')); target text; res text[]; left_ jsonb := '{}'::jsonb;
        i int; ch text; n int; gs jsonb; win boolean; sc int;
begin
  if uid is null then raise exception 'Log in to play.'; end if;
  v := public.arena_terminal(p_class);
  if v ? 'limit' then perform public.arena_gate(p_class); end if;
  if v ? 'none' then raise exception 'There''s no Terminal word for this class yet.'; end if;
  select * into d from public.arena_daily where user_id = uid and class_slug = p_class and game = 'terminal' and day = dy for update;
  if d.done then raise exception 'You already finished today''s Terminal.'; end if;
  select * into w from public.arena_words where id = d.item_id; target := upper(w.word);
  if g !~ '^[A-Z]+$' or length(g) <> length(target) then raise exception 'Guess a % letter word.', length(target); end if;
  if jsonb_array_length(coalesce(d.state->'guesses', '[]'::jsonb)) = 0 then perform public.arena_gate(p_class); end if;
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

create or replace function public.arena_links(p_class text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); dy date := public.arena_today(); lid bigint; d public.arena_daily; l public.arena_links;
begin
  if uid is null then raise exception 'Log in to play.'; end if;
  if not public.arena_class_ok(p_class) then raise exception 'That class isn''t open yet.'; end if;
  select * into d from public.arena_daily where user_id = uid and class_slug = p_class and game = 'links' and day = dy;
  if jsonb_array_length(coalesce(d.state->'guesses', '[]'::jsonb)) = 0 and not public.arena_unlimited(p_class) and public.arena_free_left() <= 0 then
    return jsonb_build_object('limit', true); end if;
  if d.user_id is null then
    lid := public.arena_pick('links', p_class, dy);
    if lid is null then return jsonb_build_object('none', true); end if;
    insert into public.arena_daily (user_id, class_slug, game, day, item_id, state) values (uid, p_class, 'links', dy, lid, '{"solved":[],"mistakes":0,"guesses":[]}')
      on conflict do nothing;
    select * into d from public.arena_daily where user_id = uid and class_slug = p_class and game = 'links' and day = dy;
  end if;
  select * into l from public.arena_links where id = d.item_id;
  return public.arena_links_view(d, l);
end $f$;

create or replace function public.arena_links_guess(p_class text, p_words text[]) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); dy date := public.arena_today(); d public.arena_daily; l public.arena_links; v jsonb;
        solved jsonb; mis int; picks int[] := '{}'; w text; k int; found_ int; best int; one_away boolean := false; hit int := null; done_ boolean; sc int;
begin
  if uid is null then raise exception 'Log in to play.'; end if;
  v := public.arena_links(p_class);
  if v ? 'limit' then perform public.arena_gate(p_class); end if;
  if v ? 'none' then raise exception 'There''s no Think Links puzzle for this class yet.'; end if;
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
  if jsonb_array_length(coalesce(d.state->'guesses', '[]'::jsonb)) = 0 then perform public.arena_gate(p_class); end if;
  select max(c) into best from (select count(*) c from unnest(picks) p group by p) s;
  if best = 4 then hit := picks[1]; solved := solved || to_jsonb(hit); else mis := mis + 1; one_away := best = 3; end if;
  done_ := jsonb_array_length(solved) = 4 or mis >= 4;
  sc := case when not done_ then 0 when mis >= 4 then 100 else (array[1000,750,500,300])[mis + 1] end;
  update public.arena_daily set state = jsonb_build_object('solved', solved, 'mistakes', mis,
      'guesses', coalesce(d.state->'guesses', '[]'::jsonb) || jsonb_build_array(to_jsonb(picks))), done = done_, score = sc, updated_at = now()
   where user_id = uid and class_slug = p_class and game = 'links' and day = dy returning * into d;
  return public.arena_links_view(d, l) || jsonb_build_object('hit', hit, 'one_away', one_away);
end $f$;

-- ---------- Thinkrillion ----------
-- shown = the player has opened the current question. After a right answer it's false until they ask for the next one.
alter table public.arena_runs add column if not exists shown boolean not null default true;

create or replace function public.arena_run_view(r public.arena_runs) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare q public.arena_questions; secs int;
begin
  if r.status = 'playing' and r.shown then select * into q from public.arena_questions where id = r.qids[r.rung]; end if;
  secs := case when r.mode = 'ranked' and r.status = 'playing' and r.shown then greatest(0, public.arena_seconds(r.rung) - floor(extract(epoch from now() - r.asked_at))::int) end;
  return jsonb_build_object('run', r.id, 'mode', r.mode, 'class', r.class_slug, 'rung', r.rung, 'status', r.status, 'points', r.points,
    'banked', public.arena_banked(r.rung), 'walk', case when r.rung > 1 then (public.arena_ladder())[r.rung - 1] else 0 end,
    'ladder', to_jsonb(public.arena_ladder()), 'lifelines', r.lifelines, 'hidden', to_jsonb(r.hidden), 'seconds_left', secs, 'shown', r.shown,
    'seconds', case when r.mode = 'ranked' then public.arena_seconds(r.rung) end,
    'question', case when q.id is not null then jsonb_build_object('id', q.id, 'q', q.q, 'options', q.options, 'unit', q.unit) end);
end $f$;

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
  update public.arena_runs set status = 'lost', points = public.arena_banked(rung), finished_at = now() where user_id = uid and status = 'playing';
  insert into public.arena_runs (user_id, class_slug, mode, qids) values (uid, p_class, p_mode, ids) returning * into run;
  return public.arena_run_view(run);
end $f$;

create or replace function public.arena_run_answer(p_run uuid, p_choice int) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare run public.arena_runs; q public.arena_questions; ok boolean; late boolean; res jsonb;
begin
  select * into run from public.arena_runs where id = p_run and user_id = auth.uid() for update;
  if not found or run.status <> 'playing' then raise exception 'That game is over. Start a new one.'; end if;
  if not run.shown then raise exception 'Open the next question first.'; end if;
  select * into q from public.arena_questions where id = run.qids[run.rung];
  late := run.mode = 'ranked' and now() > run.asked_at + make_interval(secs => public.arena_seconds(run.rung) + 3);
  ok := not late and coalesce(p_choice = q.answer, false);
  res := jsonb_build_object('correct', ok, 'late', late, 'answer', q.answer, 'why', q.why, 'question_id', q.id, 'chose', p_choice);
  if ok then
    if run.rung = 15 then
      update public.arena_runs set status = 'won', points = (public.arena_ladder())[15], finished_at = now() where id = run.id returning * into run;
    else
      update public.arena_runs set rung = rung + 1, points = (public.arena_ladder())[run.rung], shown = false, hidden = '{}' where id = run.id returning * into run;
    end if;
  else
    insert into public.arena_mistakes (user_id, question_id) values (auth.uid(), q.id)
      on conflict (user_id, question_id) do update set created_at = now(), cleared_at = null;
    update public.arena_runs set status = 'lost', points = public.arena_banked(run.rung), finished_at = now() where id = run.id returning * into run;
  end if;
  return res || jsonb_build_object('state', public.arena_run_view(run));
end $f$;

-- Opens the next question and starts its clock. Asking twice doesn't restart the clock.
create or replace function public.arena_run_next(p_run uuid) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare run public.arena_runs;
begin
  select * into run from public.arena_runs where id = p_run and user_id = auth.uid() for update;
  if not found or run.status <> 'playing' then raise exception 'That game is over. Start a new one.'; end if;
  if not run.shown then update public.arena_runs set shown = true, asked_at = now() where id = run.id returning * into run; end if;
  return public.arena_run_view(run);
end $f$;

create or replace function public.arena_run_lifeline(p_run uuid, p_kind text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare run public.arena_runs; q public.arena_questions; nq bigint; hid int[]; extra jsonb := '{}'::jsonb;
begin
  select * into run from public.arena_runs where id = p_run and user_id = auth.uid() for update;
  if not found or run.status <> 'playing' then raise exception 'That game is over.'; end if;
  if not run.shown then raise exception 'Open the next question first.'; end if;
  if run.mode = 'ranked' and now() > run.asked_at + make_interval(secs => public.arena_seconds(run.rung) + 3) then raise exception 'Time''s up for this question.'; end if;
  if p_kind is null or p_kind not in ('ff', 'hint', 'swap') or coalesce((run.lifelines->>p_kind)::boolean, false) = false then raise exception 'That lifeline is used up.'; end if;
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

-- ---------- stats ----------
-- Streak: days in a row with at least one finished game, in any class. Today doesn't break it until it's over.
create or replace function public.arena_my_stats() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); dy date := public.arena_today(); days date[]; d date; streak int := 0; plus boolean;
begin
  if uid is null then return null; end if;
  select coalesce(array_agg(distinct x.day), '{}') into days from (
    select a.day from public.arena_daily a where a.user_id = uid and a.done
    union select (r.created_at at time zone 'America/New_York')::date from public.arena_runs r where r.user_id = uid and r.status <> 'playing') x;
  d := case when dy = any (days) then dy else dy - 1 end;
  while d = any (days) loop streak := streak + 1; d := d - 1; end loop;
  plus := public.thinkr_has_plus();
  return jsonb_build_object('streak', streak, 'today_done', dy = any (days),
    'plus', plus, 'free_left', case when plus then null else public.arena_free_left() end,
    'packs', (select coalesce(jsonb_agg(c.slug), '[]'::jsonb) from public.arena_classes c where c.folder_id = any (public.thinkr_my_packs())),
    'ranked_left', greatest(0, 3 - (select count(*) from public.arena_runs where user_id = uid and mode = 'ranked' and (created_at at time zone 'America/New_York')::date = dy)),
    'mistakes', (select count(*) from public.arena_mistakes where user_id = uid and cleared_at is null),
    'username', (select username from public.thinkr_usernames where user_id = uid));
end $f$;

-- ---------- class checkers and tutor suggestions ----------
create table if not exists public.arena_reviewers (
  class_slug text not null references public.arena_classes(slug) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  added_by uuid, created_at timestamptz not null default now(), primary key (class_slug, user_id)
);
alter table public.arena_reviewers enable row level security;
revoke all on public.arena_reviewers from anon, authenticated;
alter table public.arena_questions add column if not exists suggested_by uuid references auth.users(id) on delete set null;
alter table public.arena_words add column if not exists suggested_by uuid references auth.users(id) on delete set null;

create or replace function public.arena_can_review(p_class text) returns boolean
 language sql stable security definer set search_path to ''
as $f$
  select public.is_portal_admin() or (public.is_active_tutor()
    and exists (select 1 from public.arena_reviewers r where r.class_slug = p_class and r.user_id = auth.uid()))
$f$;

create or replace function public.arena_person(p uuid) returns text
 language sql stable security definer set search_path to ''
as $f$
  select coalesce((select trim(t.first_name || ' ' || coalesce(t.last_initial, '')) from public.portal_tutors t where t.user_id = p),
                  case when exists (select 1 from public.portal_admins a where a.user_id = p) then 'Thinkr' end)
$f$;

create or replace function public.arena_admin_items(p_class text, p_kind text) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare out_ jsonb;
begin
  if not public.arena_can_review(p_class) then raise exception 'You''re not checking this class.'; end if;
  if p_kind = 'question' then
    -- the alias can't be q: the table has a column called q, and to_jsonb(q) would return only the question text
    select jsonb_agg(to_jsonb(x) - 'reviewed_by' - 'suggested_by' || jsonb_build_object('checked_by', case when x.reviewed_at is not null then public.arena_person(x.reviewed_by) end,
        'by', public.arena_person(x.suggested_by), 'own', coalesce(x.suggested_by = auth.uid(), false),
        'reports', (select coalesce(jsonb_agg(r.note), '[]'::jsonb) from public.arena_reports r where r.kind = 'question' and r.item_id = x.id and r.resolved_at is null))
      order by (x.status <> 'draft'), (x.flag is null), x.rung, x.ladder, x.id) into out_ from public.arena_questions x where x.class_slug = p_class;
  elsif p_kind = 'word' then
    select jsonb_agg(to_jsonb(w) - 'reviewed_by' - 'suggested_by' || jsonb_build_object('checked_by', case when w.reviewed_at is not null then public.arena_person(w.reviewed_by) end,
        'by', public.arena_person(w.suggested_by), 'own', coalesce(w.suggested_by = auth.uid(), false),
        'reports', (select coalesce(jsonb_agg(r.note), '[]'::jsonb) from public.arena_reports r where r.kind = 'word' and r.item_id = w.id and r.resolved_at is null))
      order by (w.status <> 'draft'), (w.flag is null), w.id) into out_ from public.arena_words w where w.class_slug = p_class;
  else
    select jsonb_agg(to_jsonb(l) - 'reviewed_by' || jsonb_build_object('checked_by', case when l.reviewed_at is not null then public.arena_person(l.reviewed_by) end, 'own', false,
        'reports', (select coalesce(jsonb_agg(r.note), '[]'::jsonb) from public.arena_reports r where r.kind = 'links' and r.item_id = l.id and r.resolved_at is null))
      order by (l.status <> 'draft'), (l.flag is null), l.id) into out_ from public.arena_links l where l.class_slug = p_class;
  end if;
  return coalesce(out_, '[]'::jsonb);
end $f$;

create or replace function public.arena_admin_save(p_kind text, p_id bigint, p_status text, p_data jsonb) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare opts jsonb; cls text; sug uuid; ans int; gs jsonb;
begin
  p_data := coalesce(p_data, '{}'::jsonb);
  if p_kind = 'question' then select class_slug, suggested_by into cls, sug from public.arena_questions where id = p_id;
  elsif p_kind = 'word' then select class_slug, suggested_by into cls, sug from public.arena_words where id = p_id;
  elsif p_kind = 'links' then select class_slug into cls from public.arena_links where id = p_id;
  else raise exception 'Unknown item.'; end if;
  if cls is null or not public.arena_can_review(cls) then raise exception 'You''re not checking this class.'; end if;
  if p_status is null or p_status not in ('draft', 'live', 'retired') then raise exception 'Unknown status.'; end if;
  if p_status = 'live' and sug = auth.uid() and not public.is_portal_admin() then raise exception 'Someone else has to check a question you wrote.'; end if;
  if p_kind = 'question' then
    select coalesce(p_data->'options', options), coalesce((p_data->>'answer')::int, answer) into opts, ans from public.arena_questions where id = p_id;
    if jsonb_typeof(opts) <> 'array' or jsonb_array_length(opts) <> 4 or (select count(distinct lower(trim(o))) from jsonb_array_elements_text(opts) o where trim(o) <> '') <> 4 then
      raise exception 'A question needs 4 different options.'; end if;
    if ans not between 0 and 3 then raise exception 'Pick which option is right.'; end if;
    update public.arena_questions set status = p_status, reviewed_by = auth.uid(), reviewed_at = now(),
      q = coalesce(nullif(trim(p_data->>'q'), ''), q), options = opts, answer = ans, rung = coalesce((p_data->>'rung')::int, rung),
      why = coalesce(p_data->>'why', why), hint = coalesce(p_data->>'hint', hint), flag = case when p_data ? 'flag' then nullif(p_data->>'flag', '') else flag end
     where id = p_id;
  elsif p_kind = 'word' then
    if p_data ? 'word' and upper(p_data->>'word') !~ '^[A-Z]{4,10}$' then raise exception 'Words are 4 to 10 letters, A to Z.'; end if;
    update public.arena_words set status = p_status, reviewed_by = auth.uid(), reviewed_at = now(),
      word = coalesce(upper(nullif(trim(p_data->>'word'), '')), word), clue = coalesce(nullif(trim(p_data->>'clue'), ''), clue),
      flag = case when p_data ? 'flag' then nullif(p_data->>'flag', '') else flag end where id = p_id;
  else
    gs := p_data->'groups';
    if gs is not null and (jsonb_array_length(gs) <> 4 or (select count(distinct upper(trim(x))) from jsonb_array_elements(gs) g, jsonb_array_elements_text(g->'words') x where trim(x) <> '') <> 16
        or exists (select 1 from jsonb_array_elements(gs) g where jsonb_array_length(g->'words') <> 4)) then
      raise exception 'Each group needs exactly 4 words, and no word can repeat.'; end if;
    update public.arena_links set status = p_status, reviewed_by = auth.uid(), reviewed_at = now(),
      groups = coalesce(gs, groups), flag = case when p_data ? 'flag' then nullif(p_data->>'flag', '') else flag end where id = p_id;
  end if;
  update public.arena_reports set resolved_at = now() where kind = p_kind and item_id = p_id and resolved_at is null and p_status <> 'draft';
end $f$;

-- A checker leaves a note for the next person without approving anything.
create or replace function public.arena_flag(p_kind text, p_id bigint, p_note text) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare cls text; n text := left(nullif(trim(p_note), ''), 500);
begin
  if p_kind = 'question' then select class_slug into cls from public.arena_questions where id = p_id;
  elsif p_kind = 'word' then select class_slug into cls from public.arena_words where id = p_id;
  elsif p_kind = 'links' then select class_slug into cls from public.arena_links where id = p_id; end if;
  if cls is null or not public.arena_can_review(cls) then raise exception 'You''re not checking this class.'; end if;
  if n is null then raise exception 'Write what needs a second look.'; end if;
  if p_kind = 'question' then update public.arena_questions set flag = n, status = 'draft' where id = p_id;
  elsif p_kind = 'word' then update public.arena_words set flag = n, status = 'draft' where id = p_id;
  else update public.arena_links set flag = n, status = 'draft' where id = p_id; end if;
end $f$;

create or replace function public.arena_counts(p_class text) returns jsonb
 language sql stable security definer set search_path to ''
as $f$
  select jsonb_build_object(
    'q', (select jsonb_build_object('draft', count(*) filter (where status = 'draft'), 'live', count(*) filter (where status = 'live'),
            'flagged', count(*) filter (where status = 'draft' and flag is not null), 'rungs', count(distinct rung) filter (where status = 'live')) from public.arena_questions where class_slug = p_class),
    'w', (select jsonb_build_object('draft', count(*) filter (where status = 'draft'), 'live', count(*) filter (where status = 'live')) from public.arena_words where class_slug = p_class),
    'l', (select jsonb_build_object('draft', count(*) filter (where status = 'draft'), 'live', count(*) filter (where status = 'live')) from public.arena_links where class_slug = p_class),
    'reports', (select count(*) from public.arena_reports r where r.resolved_at is null and (
        (r.kind = 'question' and exists (select 1 from public.arena_questions x where x.id = r.item_id and x.class_slug = p_class)) or
        (r.kind = 'word' and exists (select 1 from public.arena_words x where x.id = r.item_id and x.class_slug = p_class)) or
        (r.kind = 'links' and exists (select 1 from public.arena_links x where x.id = r.item_id and x.class_slug = p_class)))))
$f$;

create or replace function public.arena_admin_overview() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('slug', c.slug, 'name', c.name, 'live', c.live,
      'reviewers', (select coalesce(jsonb_agg(jsonb_build_object('id', r.user_id, 'name', public.arena_person(r.user_id)) order by r.created_at), '[]'::jsonb) from public.arena_reviewers r where r.class_slug = c.slug))
      || public.arena_counts(c.slug) order by c.sort, c.name), '[]'::jsonb) from public.arena_classes c);
end $f$;

-- Who can be picked as a checker, and whether tutors can suggest questions.
create or replace function public.arena_admin_people() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  return jsonb_build_object('suggest_open', coalesce((select value = 'true'::jsonb from public.thinkr_settings where key = 'arena_suggest_open'), false),
    'tutors', (select coalesce(jsonb_agg(jsonb_build_object('id', t.user_id, 'name', coalesce(nullif(trim(t.full_name), ''), trim(t.first_name || ' ' || coalesce(t.last_initial, '')))) order by t.first_name), '[]'::jsonb)
                 from public.portal_tutors t where t.active));
end $f$;

create or replace function public.arena_admin_reviewer(p_class text, p_user uuid, p_on boolean) returns void
 language plpgsql security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_on then
    if not exists (select 1 from public.portal_tutors t where t.user_id = p_user and t.active) then raise exception 'Pick a tutor who''s active on Thinkr.'; end if;
    insert into public.arena_reviewers (class_slug, user_id, added_by) values (p_class, p_user, auth.uid()) on conflict do nothing;
  else delete from public.arena_reviewers where class_slug = p_class and user_id = p_user; end if;
end $f$;

create or replace function public.arena_admin_suggest_open(p_on boolean) returns void
 language plpgsql security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  insert into public.thinkr_settings (key, value) values ('arena_suggest_open', to_jsonb(coalesce(p_on, false))) on conflict (key) do update set value = excluded.value, updated_at = now();
end $f$;

-- The Arena tab in the tutor portal: classes this tutor checks, and the questions they've suggested.
create or replace function public.arena_tutor_home() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); sug boolean; rev jsonb;
begin
  if uid is null or not public.is_active_tutor() then return jsonb_build_object('show', false); end if;
  sug := coalesce((select value = 'true'::jsonb from public.thinkr_settings where key = 'arena_suggest_open'), false);
  select coalesce(jsonb_agg(jsonb_build_object('slug', c.slug, 'name', c.name, 'live', c.live) || public.arena_counts(c.slug) order by c.sort), '[]'::jsonb) into rev
    from public.arena_reviewers r join public.arena_classes c on c.slug = r.class_slug where r.user_id = uid;
  return jsonb_build_object('show', sug or jsonb_array_length(rev) > 0, 'suggest', sug, 'review', rev,
    'classes', (select coalesce(jsonb_agg(jsonb_build_object('slug', slug, 'name', name) order by sort, name), '[]'::jsonb) from public.arena_classes),
    'mine', (select coalesce(jsonb_agg(m order by m->>'at' desc), '[]'::jsonb) from (
        select jsonb_build_object('text', q.q, 'class', c.name, 'status', q.status, 'at', q.created_at) m from public.arena_questions q join public.arena_classes c on c.slug = q.class_slug where q.suggested_by = uid
        union all
        select jsonb_build_object('text', w.word || ': ' || w.clue, 'class', c.name, 'status', w.status, 'at', w.created_at) from public.arena_words w join public.arena_classes c on c.slug = w.class_slug where w.suggested_by = uid) s));
end $f$;

-- p_level: 1 easier (rungs 1 to 5), 2 medium (6 to 10), 3 hard (11 and 12), 4 niche (13 to 15). It lands on the rung that needs questions most.
create or replace function public.arena_suggest(p_class text, p_kind text, p_level int, p_data jsonb) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); lo int; hi int; r int; opts jsonb := p_data->'options'; ans int; w text := upper(trim(coalesce(p_data->>'word', '')));
begin
  if uid is null or not public.is_active_tutor() then raise exception 'Only Thinkr tutors can suggest questions.'; end if;
  if not coalesce((select value = 'true'::jsonb from public.thinkr_settings where key = 'arena_suggest_open'), false) then raise exception 'Question suggestions aren''t open yet.'; end if;
  if not exists (select 1 from public.arena_classes where slug = p_class) then raise exception 'Pick a class.'; end if;
  if (select count(*) from public.arena_questions where suggested_by = uid and created_at > now() - interval '1 day')
   + (select count(*) from public.arena_words where suggested_by = uid and created_at > now() - interval '1 day') >= 30 then raise exception 'That''s 30 today, thank you! Send more tomorrow.'; end if;
  if p_kind = 'question' then
    if length(trim(coalesce(p_data->>'q', ''))) not between 10 and 600 then raise exception 'Write the question (10 to 600 characters).'; end if;
    if opts is null or jsonb_typeof(opts) <> 'array' or jsonb_array_length(opts) <> 4 or (select count(distinct lower(trim(o))) from jsonb_array_elements_text(opts) o where trim(o) <> '' and length(o) <= 200) <> 4 then
      raise exception 'Fill in 4 different options.'; end if;
    ans := (p_data->>'answer')::int;
    if ans is null or ans not between 0 and 3 then raise exception 'Pick which option is right.'; end if;
    if length(trim(coalesce(p_data->>'why', ''))) not between 10 and 800 then raise exception 'Add a line on why the answer is right.'; end if;
    if p_level is null or p_level not between 1 and 4 then raise exception 'Pick how hard it is.'; end if;
    lo := (array[1, 6, 11, 13])[p_level]; hi := (array[5, 10, 12, 15])[p_level];
    select g into r from generate_series(lo, hi) g order by (select count(*) from public.arena_questions x where x.class_slug = p_class and x.rung = g and x.status <> 'retired'), g limit 1;
    insert into public.arena_questions (class_slug, ladder, rung, q, options, answer, why, hint, unit, source, suggested_by)
    values (p_class, 0, r, trim(p_data->>'q'), (select jsonb_agg(trim(o) order by k) from jsonb_array_elements_text(opts) with ordinality e(o, k)), ans, trim(p_data->>'why'),
            left(nullif(trim(p_data->>'hint'), ''), 300), left(nullif(trim(p_data->>'unit'), ''), 80), 'Suggested by a Thinkr tutor', uid);
  elsif p_kind = 'word' then
    if w !~ '^[A-Z]{4,10}$' then raise exception 'Words are 4 to 10 letters, with no spaces.'; end if;
    if length(trim(coalesce(p_data->>'clue', ''))) not between 10 and 300 then raise exception 'Write a clue (10 to 300 characters).'; end if;
    if exists (select 1 from public.arena_words where class_slug = p_class and upper(word) = w) then raise exception 'We already have that word for this class.'; end if;
    insert into public.arena_words (class_slug, word, clue, unit, suggested_by) values (p_class, w, trim(p_data->>'clue'), left(nullif(trim(p_data->>'unit'), ''), 80), uid);
  else raise exception 'Unknown item.'; end if;
end $f$;

do $g$
declare f text;
begin
  foreach f in array array['arena_run_next(uuid)', 'arena_flag(text, bigint, text)', 'arena_admin_people()', 'arena_admin_reviewer(text, uuid, boolean)', 'arena_admin_suggest_open(boolean)',
    'arena_tutor_home()', 'arena_suggest(text, text, int, jsonb)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
  foreach f in array array['arena_unlimited(text)', 'arena_used_today()', 'arena_free_left()', 'arena_gate(text)', 'arena_pick(text, text, date)', 'arena_can_review(text)', 'arena_person(uuid)', 'arena_counts(text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
  end loop;
end $g$;

-- Two more drafts worth a second look before anyone approves them.
update public.arena_links set flag = 'FRAMESHIFT comes from an insertion or deletion, so some teachers don''t call it a point mutation. "Mutation types" may be a safer group name.'
 where class_slug = 'ap-biology' and status = 'draft' and flag is null and groups::text like '%"FRAMESHIFT"%';
update public.arena_links set flag = 'SECANT isn''t on the SAT. Consider a different trig word.'
 where class_slug = 'sat-math' and status = 'draft' and flag is null and groups::text like '%"SECANT"%';
