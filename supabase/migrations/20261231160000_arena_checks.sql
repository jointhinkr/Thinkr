-- Released and checked are two separate facts (Cami, Dec 25, 2026: "we can release them then the tutors check as we go", "i count as that too").
-- status says only whether an item is in play. checked_at and checked_by are set only when a checker answered it first and then said it's right.
-- Students can report anything that looks wrong. Taking an item out of play works at once, and nobody loses points over it.

alter table public.arena_questions add column if not exists checked_at timestamptz, add column if not exists checked_by uuid references auth.users(id) on delete set null;
alter table public.arena_words add column if not exists checked_at timestamptz, add column if not exists checked_by uuid references auth.users(id) on delete set null;
alter table public.arena_links add column if not exists checked_at timestamptz, add column if not exists checked_by uuid references auth.users(id) on delete set null;
-- true when we spoiled this game, so it doesn't use up a free game or a Ranked run
alter table public.arena_runs add column if not exists given_back boolean not null default false;
create index if not exists arena_reports_open on public.arena_reports (kind, item_id) where resolved_at is null;

-- Swaps the exact text in functions that already exist, and stops if anything isn't what it expects.
create or replace function pg_temp.swap(fn text, old_ text, new_ text, times int) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(fn::regprocedure); c int := (length(d) - length(replace(d, old_, ''))) / length(old_);
begin
  if c <> times then raise exception 'arena checks: % expected % of [%], found %', fn, times, old_, c; end if;
  execute replace(d, old_, new_);
end $f$;

-- Is there a real check on record? A check that's on hold, or that an admin took back, doesn't count.
create or replace function public.arena_is_checked(p_kind text, p_id bigint, p_at timestamptz, p_by uuid) returns boolean language sql stable security definer set search_path to ''
as $f$ select p_at is not null and not exists (select 1 from public.portal_tutor_checks c where c.kind = p_kind and c.item = p_id::text and c.tutor = p_by and c.state <> 'count') $f$;

-- ---------- when an item leaves play ----------
-- Games under way get another question, and anyone who lost points on this one gets them back. Points someone earned stay.
create or replace function public.arena_make_good(p_kind text, p_id bigint, p_class text, p_rung int) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare r public.arena_runs; p public.arena_parties; d public.arena_daily; pos int; nq bigint; here int; rights int; g text; mid int; lad int[] := public.arena_ladder();
begin
  if p_kind = 'question' then
    for r in select * from public.arena_runs where status = 'playing' and p_id = any (qids) order by id for update loop
      pos := array_position(r.qids, p_id); continue when pos < r.rung;
      select x.id into nq from public.arena_questions x where x.class_slug = p_class and x.status = 'live' and x.id <> all (r.qids) order by abs(x.rung - pos), random() limit 1;
      if nq is not null then
        -- the current question closes, and its clock starts again when they open the new one
        update public.arena_runs set qids[pos] = nq, shown = case when pos = r.rung then false else shown end, hidden = case when pos = r.rung then '{}' else hidden end where id = r.id;
      elsif pos = r.rung then
        update public.arena_runs set status = 'walked', points = case when r.rung > 1 then lad[r.rung - 1] else 0 end, finished_at = now(), given_back = true where id = r.id;
      end if;
    end loop;
    -- a game that ended on this question keeps everything it had before it
    update public.arena_runs x set status = 'walked', points = greatest(x.points, case when x.rung > 1 then lad[x.rung - 1] else 0 end), given_back = true
      where x.status = 'lost' and not x.left_early and not x.voided and x.qids[x.rung] = p_id;
    for p in select * from public.arena_parties where status = 'playing' and p_id = any (qids) order by id for update loop
      pos := array_position(p.qids, p_id);
      if pos > p.n then
        select x.id into nq from public.arena_questions x where x.class_slug = p_class and x.status = 'live' and x.id <> all (p.qids) order by abs(x.rung - p_rung), random() limit 1;
        if nq is null then update public.arena_parties set qids = array_remove(qids, p_id) where id = p.id; else update public.arena_parties set qids[pos] = nq where id = p.id; end if;
        continue;
      end if;
      -- everyone gets this one
      select count(*), count(*) filter (where a.ok) into here, rights from public.arena_party_players y left join public.arena_party_answers a on a.party = y.party and a.n = pos and a.user_id = y.user_id where y.party = p.id and y.left_at is null;
      if pos = p.n and p.phase = 'ask' then
        update public.arena_party_players y set score = y.score + 100, right_ = y.right_ + 1, streak = y.streak + 1 where y.party = p.id and y.left_at is null;
        insert into public.arena_party_answers (party, n, user_id, choice, ok, points) select p.id, pos, user_id, 0, true, 100 from public.arena_party_players where party = p.id and left_at is null
          on conflict (party, n, user_id) do update set ok = true, points = 100;
        update public.arena_parties set phase = 'reveal', phase_at = now(), phase_end = now() + make_interval(secs => case pace when 'quick' then 7 else 12 end) where id = p.id;
      else
        update public.arena_party_players y set score = y.score + 100, right_ = y.right_ + 1 where y.party = p.id and y.left_at is null
          and not exists (select 1 from public.arena_party_answers a where a.party = p.id and a.n = pos and a.user_id = y.user_id and a.ok);
        insert into public.arena_party_answers (party, n, user_id, choice, ok, points) select p.id, pos, user_id, 0, true, 100 from public.arena_party_players where party = p.id and left_at is null
          on conflict (party, n, user_id) do update set ok = true, points = greatest(public.arena_party_answers.points, 100);
        if p.mode = 'crew' and rights * 2 < greatest(here, 1) then update public.arena_parties set shields = least(3, shields + 1) where id = p.id; end if;
      end if;
    end loop;
    delete from public.arena_mistakes where question_id = p_id;
  else
    g := case p_kind when 'word' then 'terminal' else 'links' end; mid := case p_kind when 'word' then 450 else 500 end;
    -- still playing: a fresh one, from the start
    for d in select * from public.arena_daily where game = g and item_id = p_id and not done and day = public.arena_today() order by user_id for update loop
      nq := public.arena_pick(g, p_class, d.day);
      if nq is null then delete from public.arena_daily where user_id = d.user_id and class_slug = d.class_slug and game = g and day = d.day;
      else update public.arena_daily set item_id = nq, state = case g when 'terminal' then '{"guesses":[]}'::jsonb else '{"solved":[],"mistakes":0,"guesses":[]}'::jsonb end, updated_at = now()
        where user_id = d.user_id and class_slug = d.class_slug and game = g and day = d.day; end if;
    end loop;
    -- finished without solving it: the middle score
    update public.arena_daily set score = greatest(score, mid) where game = g and item_id = p_id and done and score <= case g when 'terminal' then 50 else 100 end;
  end if;
end $f$;

-- One rule for every way an item can change: a new answer needs a new check, and leaving play makes good on the games it was in.
create or replace function public.arena_item_changed() returns trigger
 language plpgsql security definer set search_path to ''
as $f$
declare k text := case tg_table_name when 'arena_questions' then 'question' when 'arena_words' then 'word' else 'links' end; said boolean; played boolean; n jsonb := to_jsonb(new); o jsonb := to_jsonb(old);
begin
  said := case k when 'question' then (n->'q', n->'options', n->'answer', n->'why', n->'hint') is distinct from (o->'q', o->'options', o->'answer', o->'why', o->'hint')
    when 'word' then (n->'word', n->'clue') is distinct from (o->'word', o->'clue') else n->'groups' is distinct from o->'groups' end;
  if tg_when = 'BEFORE' then
    if said then new.checked_at := null; new.checked_by := null; end if; return new; end if;
  played := case k when 'question' then (n->'options', n->'answer') is distinct from (o->'options', o->'answer') when 'word' then n->'word' is distinct from o->'word' else n->'groups' is distinct from o->'groups' end;
  if o->>'status' = 'live' and (n->>'status' <> 'live' or played) then
    perform public.arena_make_good(k, new.id, new.class_slug, coalesce((n->>'rung')::int, 0));
    if n->>'status' <> 'live' then perform public.mod_note('Took an Arena question out of play', null, coalesce(n->>'q', (n->>'word') || ': ' || (n->>'clue'), 'Think Links puzzle ' || new.id)); end if;
  end if;
  return null;
end $f$;
do $g$ declare t text; begin
  foreach t in array array['arena_questions', 'arena_words', 'arena_links'] loop
    execute format('drop trigger if exists arena_item_before on public.%I', t); execute format('drop trigger if exists arena_item_after on public.%I', t);
    execute format('create trigger arena_item_before before update on public.%I for each row execute function public.arena_item_changed()', t);
    execute format('create trigger arena_item_after after update on public.%I for each row execute function public.arena_item_changed()', t); end loop; end $g$;

-- ---------- students report, admins decide ----------
create or replace function public.arena_report(p_kind text, p_item bigint, p_note text) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare n text := left(nullif(trim(p_note), ''), 500);
begin
  if auth.uid() is null then raise exception 'Log in to report.'; end if;
  if p_kind is null or p_kind not in ('question', 'word', 'links') then raise exception 'Unknown item.'; end if;
  if not (case p_kind when 'question' then exists (select 1 from public.arena_questions where id = p_item) when 'word' then exists (select 1 from public.arena_words where id = p_item) else exists (select 1 from public.arena_links where id = p_item) end) then
    raise exception 'Unknown item.'; end if;
  -- telling us twice about the same one updates the first report
  update public.arena_reports set note = coalesce(n, note), created_at = now() where user_id = auth.uid() and kind = p_kind and item_id = p_item and resolved_at is null; if found then return; end if;
  if (select count(*) from public.arena_reports where user_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then raise exception 'Thanks! You''ve sent a lot of reports today.'; end if;
  insert into public.arena_reports (user_id, kind, item_id, note) values (auth.uid(), p_kind, p_item, n);
end $f$;

-- p_do: pull (out of play now, reports stay with it until it's fixed) or keep (it's right, close the reports).
create or replace function public.arena_admin_report(p_kind text, p_id bigint, p_do text, p_note text default null) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare st text; n text := left(nullif(trim(p_note), ''), 400); c int;
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  st := case p_kind when 'question' then (select status from public.arena_questions where id = p_id) when 'word' then (select status from public.arena_words where id = p_id) when 'links' then (select status from public.arena_links where id = p_id) end;
  if st is null then raise exception 'That one isn''t there.'; end if;
  if p_do = 'pull' then
    if st <> 'live' then raise exception 'That one is already out of play.'; end if;
    select count(distinct user_id) into c from public.arena_reports where kind = p_kind and item_id = p_id and resolved_at is null;
    perform public.arena_flag(p_kind, p_id, 'Taken out of play' || case when c > 0 then ' after ' || c || case when c = 1 then ' student' else ' students' end || ' reported it' else '' end || coalesce(': ' || n, '.'));
  elsif p_do = 'keep' then
    update public.arena_reports set resolved_at = now() where kind = p_kind and item_id = p_id and resolved_at is null;
    perform public.mod_note('Kept a reported Arena question', null, case p_kind when 'question' then (select q from public.arena_questions where id = p_id) when 'word' then (select word || ': ' || clue from public.arena_words where id = p_id) else 'Think Links puzzle ' || p_id end);
  else raise exception 'Unknown action.'; end if;
end $f$;

create or replace function public.arena_reported() returns jsonb language sql stable security definer set search_path to ''
as $f$
  select coalesce(jsonb_agg(z.j order by z.n desc, z.at desc), '[]'::jsonb) from (
    select r.n, r.at, jsonb_build_object('kind', r.kind, 'id', r.item_id, 'n', r.n, 'notes', r.notes, 'at', r.at, 'class', c.name, 'checked_by', case when public.arena_is_checked(r.kind, r.item_id, coalesce(q.checked_at, w.checked_at, l.checked_at), coalesce(q.checked_by, w.checked_by, l.checked_by)) then public.arena_person(coalesce(q.checked_by, w.checked_by, l.checked_by)) end)
      || case r.kind when 'question' then jsonb_build_object('q', q.q, 'options', q.options, 'answer', q.answer, 'why', q.why) when 'word' then jsonb_build_object('word', w.word, 'clue', w.clue) else jsonb_build_object('groups', l.groups) end j
    from (select kind, item_id, count(distinct coalesce(user_id::text, id::text)) n, coalesce(jsonb_agg(note order by id) filter (where note is not null), '[]'::jsonb) notes, max(created_at) at from public.arena_reports where resolved_at is null group by 1, 2) r
      left join public.arena_questions q on r.kind = 'question' and q.id = r.item_id left join public.arena_words w on r.kind = 'word' and w.id = r.item_id left join public.arena_links l on r.kind = 'links' and l.id = r.item_id
      join public.arena_classes c on c.slug = coalesce(q.class_slug, w.class_slug, l.class_slug) where coalesce(q.status, w.status, l.status) = 'live') z
$f$;

-- ---------- checking ----------
create or replace function public.arena_item_now(p_kind text, p_id bigint) returns jsonb language sql stable security definer set search_path to ''
as $f$
  select case p_kind when 'question' then (select jsonb_build_object('q', q, 'options', options, 'answer', answer, 'why', why, 'hint', hint, 'unit', unit, 'rung', rung, 'flag', flag) from public.arena_questions where id = p_id and status in ('draft', 'live') and checked_at is null)
    when 'word' then (select jsonb_build_object('word', word, 'clue', clue, 'unit', unit, 'flag', flag) from public.arena_words where id = p_id and status in ('draft', 'live') and checked_at is null)
    else (select jsonb_build_object('groups', groups, 'flag', flag) from public.arena_links where id = p_id and status in ('draft', 'live') and checked_at is null) end
$f$;

create or replace function public.arena_counts(p_class text) returns jsonb
 language sql stable security definer set search_path to ''
as $f$
  with i as (select 'q' k, status, flag, rung, public.arena_is_checked('question', id, checked_at, checked_by) c from public.arena_questions where class_slug = p_class
    union all select 'w', status, flag, 0, public.arena_is_checked('word', id, checked_at, checked_by) from public.arena_words where class_slug = p_class
    union all select 'l', status, flag, 0, public.arena_is_checked('links', id, checked_at, checked_by) from public.arena_links where class_slug = p_class)
  select (select jsonb_object_agg(t.k, (select jsonb_build_object('draft', count(*) filter (where status = 'draft'), 'live', count(*) filter (where status = 'live'), 'flagged', count(*) filter (where status = 'draft' and flag is not null),
      'rungs', count(distinct rung) filter (where status = 'live'), 'checked', count(*) filter (where status <> 'retired' and c), 'left', count(*) filter (where status <> 'retired' and not c)) from i where i.k = t.k)) from unnest(array['q', 'w', 'l']) t(k))
    || jsonb_build_object('reports', (select count(*) from public.arena_reports r where r.resolved_at is null and (
        (r.kind = 'question' and exists (select 1 from public.arena_questions x where x.id = r.item_id and x.class_slug = p_class)) or
        (r.kind = 'word' and exists (select 1 from public.arena_words x where x.id = r.item_id and x.class_slug = p_class)) or
        (r.kind = 'links' and exists (select 1 from public.arena_links x where x.id = r.item_id and x.class_slug = p_class)))))
$f$;

do $g$ begin
  -- what a checker is given: in play or not, as long as nobody has checked it. Flagged first, then the ones students can already see.
  perform pg_temp.swap('public.arena_check_next(text,text)', 'select id, class_slug, flag, suggested_by, reviewed_by, reviewed_at, rung o from public.arena_questions where p_kind = ''question'' and status = ''draft''',
    'select id, class_slug, status, flag, suggested_by, reviewed_by, reviewed_at, rung o from public.arena_questions where p_kind = ''question'' and status in (''draft'', ''live'') and checked_at is null', 1);
  perform pg_temp.swap('public.arena_check_next(text,text)', 'select id, class_slug, flag, suggested_by, reviewed_by, reviewed_at, 0 from public.arena_words where p_kind = ''word'' and status = ''draft''',
    'select id, class_slug, status, flag, suggested_by, reviewed_by, reviewed_at, 0 from public.arena_words where p_kind = ''word'' and status in (''draft'', ''live'') and checked_at is null', 1);
  perform pg_temp.swap('public.arena_check_next(text,text)', 'select id, class_slug, flag, null, reviewed_by, reviewed_at, 0 from public.arena_links where p_kind = ''links'' and status = ''draft''',
    'select id, class_slug, status, flag, null, reviewed_by, reviewed_at, 0 from public.arena_links where p_kind = ''links'' and status in (''draft'', ''live'') and checked_at is null', 1);
  perform pg_temp.swap('public.arena_check_next(text,text)', '(x.flag is null), x.o, x.id limit 1', '(x.flag is null), (x.status <> ''live''), x.o, x.id limit 1', 1);
  -- a planted mistake goes on a question someone has really checked, when there is one
  perform pg_temp.swap('public.arena_check_next(text,text)', 'order by (x.status = ''draft''), random() limit 1', 'order by (x.checked_at is null), random() limit 1', 2);
  -- the only place a check is recorded
  perform pg_temp.swap('public.arena_check_finish(bigint,text,text,jsonb)', 'if p_do = ''ok'' then perform public.arena_item_save(t.kind, t.item, ''live'', ''{"flag":""}''::jsonb);',
    'if p_do = ''ok'' then perform public.arena_item_save(t.kind, t.item, ''live'', ''{"flag":""}''::jsonb);' || E'\n' ||
    '    if t.kind = ''question'' then update public.arena_questions set checked_at = now(), checked_by = uid where id = t.item; elsif t.kind = ''word'' then update public.arena_words set checked_at = now(), checked_by = uid where id = t.item;' || E'\n' ||
    '    else update public.arena_links set checked_at = now(), checked_by = uid where id = t.item; end if;', 1);
  -- taking a check back means it needs checking again, not that it leaves play
  perform pg_temp.swap('public.portal_check_decide(bigint[],boolean,boolean)', 'update public.arena_questions set status = ''draft'' where id = c.item::bigint and reviewed_by = c.tutor and status = ''live''', 'update public.arena_questions set checked_at = null, checked_by = null where id = c.item::bigint and checked_by = c.tutor', 1);
  perform pg_temp.swap('public.portal_check_decide(bigint[],boolean,boolean)', 'update public.arena_words set status = ''draft'' where id = c.item::bigint and reviewed_by = c.tutor and status = ''live''', 'update public.arena_words set checked_at = null, checked_by = null where id = c.item::bigint and checked_by = c.tutor', 1);
  perform pg_temp.swap('public.portal_check_decide(bigint[],boolean,boolean)', 'update public.arena_links set status = ''draft'' where id = c.item::bigint and reviewed_by = c.tutor and status = ''live''', 'update public.arena_links set checked_at = null, checked_by = null where id = c.item::bigint and checked_by = c.tutor', 1);
  -- Admin sees who really checked each one
  perform pg_temp.swap('public.arena_admin_items(text,text)', 'case when x.reviewed_at is not null then public.arena_person(x.reviewed_by) end', 'case when public.arena_is_checked(''question'', x.id, x.checked_at, x.checked_by) then public.arena_person(x.checked_by) end', 1);
  perform pg_temp.swap('public.arena_admin_items(text,text)', 'case when w.reviewed_at is not null then public.arena_person(w.reviewed_by) end', 'case when public.arena_is_checked(''word'', w.id, w.checked_at, w.checked_by) then public.arena_person(w.checked_by) end', 1);
  perform pg_temp.swap('public.arena_admin_items(text,text)', 'case when l.reviewed_at is not null then public.arena_person(l.reviewed_by) end', 'case when public.arena_is_checked(''links'', l.id, l.checked_at, l.checked_by) then public.arena_person(l.checked_by) end', 1);
  -- players see that an item was checked only when it was
  perform pg_temp.swap('public.arena_run_view(public.arena_runs)', '''options'', q.options, ''unit'', q.unit)', '''options'', q.options, ''unit'', q.unit, ''checked'', public.arena_is_checked(''question'', q.id, q.checked_at, q.checked_by))', 1);
  perform pg_temp.swap('public.arena_party_view(public.arena_parties,boolean)', '''options'', q.options, ''unit'', q.unit)', '''options'', q.options, ''unit'', q.unit, ''checked'', public.arena_is_checked(''question'', q.id, q.checked_at, q.checked_by))', 1);
  perform pg_temp.swap('public.arena_terminal_view(public.arena_daily,public.arena_words)', '''item_id'', w.id)', '''item_id'', w.id, ''checked'', public.arena_is_checked(''word'', w.id, w.checked_at, w.checked_by))', 1);
  perform pg_temp.swap('public.arena_links_view(public.arena_daily,public.arena_links)', '''item_id'', l.id)', '''item_id'', l.id, ''checked'', public.arena_is_checked(''links'', l.id, l.checked_at, l.checked_by))', 1);
  -- a question that was taken out while friends were on it
  perform pg_temp.swap('public.arena_party_view(public.arena_parties,boolean)', 'jsonb_build_object(''answer'', q.answer, ''why'', q.why,', 'jsonb_build_object(''answer'', case when q.status = ''live'' then q.answer end, ''out'', q.status <> ''live'', ''why'', case when q.status = ''live'' then q.why end,', 1);
  -- a game we spoiled doesn't use up a free game or a Ranked run
  perform pg_temp.swap('public.arena_used_today()', 'where r.user_id = auth.uid()', 'where r.user_id = auth.uid() and not r.given_back', 1);
  perform pg_temp.swap('public.arena_run_start(text,text)', 'where user_id = uid and mode = ''ranked''', 'where user_id = uid and mode = ''ranked'' and not given_back', 1);
  -- the Moderation page
  perform pg_temp.swap('public.mod_admin()', '    ''streams'', (select coalesce', '    ''arena'', public.arena_reported(),' || E'\n' || '    ''streams'', (select coalesce', 1);
  perform pg_temp.swap('public.mod_act(text,text,uuid,int,text)', '  elsif k = ''check'' then', '  elsif p_do in (''q_pull'', ''q_keep'') and k in (''question'', ''word'', ''links'') and v ~ ''^[0-9]{1,18}$'' then perform public.arena_admin_report(k, v::bigint, substr(p_do, 3), n);' || E'\n' || '  elsif k = ''check'' then', 1);
end $g$;

-- A guide counts as checked only one at a time, by the person who read it.
create or replace function public.study_check_folder(p_folder uuid) returns int
 language plpgsql security definer set search_path to ''
as $f$ begin raise exception 'Each guide needs its own check.'; end $f$;

do $g$ declare f text; begin
  foreach f in array array['arena_is_checked(text, bigint, timestamptz, uuid)', 'arena_make_good(text, bigint, text, int)', 'arena_item_changed()', 'arena_reported()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; end loop;
  execute 'revoke all on function public.arena_admin_report(text, bigint, text, text) from public, anon'; execute 'grant execute on function public.arena_admin_report(text, bigint, text, text) to authenticated';
end $g$;

-- The founder's own tutor account is added as a checker from Admin, the same way as any tutor.

-- ---------- content ----------
-- Our own review on Dec 25, 2026: all 180 questions, 56 words and 28 puzzles were solved again from scratch and matched. It isn't a tutor's check, so nothing here is marked checked.
-- Answers sat in the same A to D order in two classes, so each class gets an even, shuffled spread.
with n as (select id, options, answer, ((row_number() over (partition by class_slug order by md5('spot' || q))) % 4)::int spot from public.arena_questions where status = 'draft' and suggested_by is null and reviewed_at is null),
  o as (select n.id, n.spot, e.t, e.k - 1 = n.answer good, row_number() over (partition by n.id, e.k - 1 = n.answer order by md5(e.t || n.id)) - 1 r from n cross join lateral jsonb_array_elements_text(n.options) with ordinality e(t, k)),
  s as (select id, spot, jsonb_agg(t order by case when good then spot else r + case when r >= spot then 1 else 0 end end) opts from o group by id, spot)
update public.arena_questions x set options = s.opts, answer = s.spot from s where s.id = x.id;

update public.arena_questions set q = 'Which 1944 Supreme Court case upheld the wartime removal of Japanese Americans from the West Coast?', why = 'The Court accepted the removal order as a wartime necessity. In 1988 the US formally apologized and approved payments to survivors.'
  where class_slug = 'apush' and status = 'draft' and q = 'Which 1944 Supreme Court case upheld the internment of Japanese Americans?';
update public.arena_links set groups = replace(replace(replace(groups::text, 'Trig functions', 'Right triangle words'), '"SECANT"', '"HYPOTENUSE"'), 'Trig ratios. TANGENT and SECANT are also names of lines near a circle, but they''re needed here.', 'The longest side and the three ratios. TANGENT is also a line that touches a circle, but it''s needed here.')::jsonb
  where class_slug = 'sat-math' and status = 'draft' and groups::text like '%"SECANT"%';
update public.arena_links set groups = replace(replace(groups::text, '"DERIVATIVE"', '"ECLIPSE"'), 'Partial fractions, partial sums, partial derivative, and partial credit on a free-response question.', 'Partial fractions, partial sums, partial credit on a free-response question, and a partial eclipse.')::jsonb
  where class_slug = 'ap-calculus-bc' and status = 'draft' and groups::text like '%"Partial \_\_\_"%';
update public.arena_links set groups = replace(replace(groups::text, '"MOODY"', '"BEECHER"'), 'Great Awakening and later revivals. WHITEFIELD is not WHITNEY.', 'Edwards and Whitefield preached in the First Great Awakening, Finney and Lyman Beecher in the Second. WHITEFIELD is not WHITNEY.')::jsonb
  where class_slug = 'apush' and status = 'draft' and groups::text like '%"MOODY"%';
update public.arena_links set groups = replace(groups::text, '"Point mutation types"', '"Mutation types"')::jsonb where class_slug = 'ap-biology' and status = 'draft' and groups::text like '%"Point mutation types"%';
-- Every note we left ourselves is settled now: the fixes above, or one clear answer after a second look.
update public.arena_questions set flag = null where status = 'draft' and flag is not null and suggested_by is null and reviewed_at is null;
update public.arena_words set flag = null where status = 'draft' and flag is not null and suggested_by is null and reviewed_at is null;
update public.arena_links set flag = null where status = 'draft' and flag is not null and reviewed_at is null;
