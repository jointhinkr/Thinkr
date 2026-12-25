-- Checking counts toward the Loyalty Ladder (Cami, Dec 25, 2026: "for like 25 worksheets checked or questions checked it counts as one session", "Make it 25 for both").
-- Any 25 finished checks, guides and Arena questions together, move a tutor's Ladder forward like one taught hour.
-- Only the Ladder step moves (and the Rising, Trusted or Star title that comes with it). Checks never pay anything by themselves, and they aren't sessions:
-- portal_tutor_sessions_done, payouts, ratings, reviews and the "sessions taught" line don't see them. Pay that was already set doesn't change.

insert into public.thinkr_settings (key, value) values ('checks_per_session', '25') on conflict (key) do nothing;

insert into public.thinkr_settings (key, value) values ('check_planted_every', '10') on conflict (key) do nothing;

-- One row for each guide or question a tutor finished checking. Each keeps what it was worth that day, so a new rate never takes anything away.
-- state: count, held (waits for an admin after a planted mistake was missed) or taken (an admin took it back). ver is the file for a guide, so a corrected guide is a new check.
create table if not exists public.portal_tutor_checks (
  id bigserial primary key, tutor uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('guide', 'question', 'word', 'links')), item text not null, ver text not null default '', label text,
  did text not null check (did in ('ok', 'fix')), note text, work jsonb not null default '{}'::jsonb, secs int, worth numeric not null, at timestamptz not null default now(),
  state text not null default 'count' check (state in ('count', 'held', 'taken')), decided_at timestamptz, decided_by uuid, unique (tutor, kind, item, ver)
);
-- One row each time a tutor is shown an Arena question to check. They answer it before our answer is sent to them.
-- planted = our answer was swapped for a wrong one in this copy only. The real question is never changed, so students can't see a planted mistake and nobody can approve one.
create table if not exists public.arena_check_tries (
  id bigserial primary key, tutor uuid not null references auth.users(id) on delete cascade, class_slug text not null references public.arena_classes(slug) on delete cascade,
  kind text not null check (kind in ('question', 'word', 'links')), item bigint not null, planted boolean not null default false, shown jsonb not null,
  pick jsonb, matched boolean, at timestamptz not null default now(), answered_at timestamptz, did text check (did in ('ok', 'fix', 'skip', 'gone')), done_at timestamptz
);
create index if not exists arena_check_tries_tutor on public.arena_check_tries (tutor, class_slug, kind, item);
create unique index if not exists arena_check_tries_open on public.arena_check_tries (tutor, class_slug, kind) where done_at is null;
-- What a tutor did in each guide: the pages they opened and the problems they worked.
create table if not exists public.study_check_work (
  tutor uuid not null references auth.users(id) on delete cascade, item uuid not null references public.study_items(id) on delete cascade, file_path text not null,
  pages int not null check (pages between 1 and 400), seen int[] not null default '{}', worked jsonb not null default '[]'::jsonb, at timestamptz not null default now(), primary key (tutor, item, file_path)
);
do $g$ declare t text; begin
  foreach t in array array['portal_tutor_checks', 'arena_check_tries', 'study_check_work'] loop
    execute format('alter table public.%I enable row level security', t); execute format('revoke all on public.%I from anon, authenticated', t); end loop; end $g$;
revoke all on sequence public.portal_tutor_checks_id_seq, public.arena_check_tries_id_seq from anon, authenticated;

create or replace function public.portal_check_setting(p_key text, p_else int) returns int language sql stable security definer set search_path to ''
as $f$ select greatest(1, coalesce((select (value #>> '{}')::int from public.thinkr_settings where key = p_key), p_else)) $f$;

-- Records a finished check. Once for each item and tutor. While a tutor's credit is on hold, new checks wait with it.
create or replace function public.portal_check_credit(p_kind text, p_item text, p_ver text, p_label text, p_did text, p_note text, p_work jsonb, p_secs int) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid();
begin
  if not public.is_active_tutor() then return; end if;
  insert into public.portal_tutor_checks (tutor, kind, item, ver, label, did, note, work, secs, worth, state)
    values (uid, p_kind, p_item, p_ver, left(p_label, 160), p_did, p_note, coalesce(p_work, '{}'::jsonb), p_secs, 1.0 / public.portal_check_setting('checks_per_session', 25),
      case when exists (select 1 from public.portal_tutor_checks c where c.tutor = uid and c.state = 'held') then 'held' else 'count' end)
    on conflict (tutor, kind, item, ver) do nothing;
end $f$;

-- ---------- Arena: one question at a time ----------
-- The old save becomes the inner one. Only admins can open the full list with answers or save straight to a question.
do $g$ declare d text := pg_get_functiondef('public.arena_admin_save(text,bigint,text,jsonb)'::regprocedure); begin
  if position('FUNCTION public.arena_admin_save(' in d) = 0 or position('arena_can_review(cls)' in d) = 0 then raise exception 'check credits: arena_admin_save changed'; end if;
  execute replace(d, 'FUNCTION public.arena_admin_save(', 'FUNCTION public.arena_item_save(');
end $g$;
create or replace function public.arena_admin_save(p_kind text, p_id bigint, p_status text, p_data jsonb) returns void
 language plpgsql security definer set search_path to ''
as $f$ begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  perform public.arena_item_save(p_kind, p_id, p_status, p_data);
end $f$;

-- What the tutor sees. Our answer is only in it once they've answered.
create or replace function public.arena_try_view(t public.arena_check_tries) returns jsonb language sql stable set search_path to ''
as $f$
  select case when t.id is null then null else jsonb_build_object('try', t.id, 'kind', t.kind, 'answered', t.answered_at is not null) || case t.kind
      when 'question' then jsonb_build_object('q', t.shown->'q', 'options', t.shown->'options', 'unit', t.shown->'unit', 'rung', t.shown->'rung')
      when 'word' then jsonb_build_object('clue', t.shown->'clue', 'letters', length(t.shown->>'word'), 'unit', t.shown->'unit')
      else jsonb_build_object('tiles', t.shown->'tiles') end
    || case when t.answered_at is null then '{}'::jsonb else jsonb_build_object('pick', t.pick, 'matched', t.matched, 'note', t.shown->'flag') || case t.kind
      when 'question' then jsonb_build_object('answer', t.shown->'answer', 'why', t.shown->'why', 'hint', t.shown->'hint')
      when 'word' then jsonb_build_object('word', t.shown->'word') else jsonb_build_object('groups', t.shown->'groups') end end end
$f$;

create or replace function public.arena_item_now(p_kind text, p_id bigint) returns jsonb language sql stable security definer set search_path to ''
as $f$
  select case p_kind when 'question' then (select jsonb_build_object('q', q, 'options', options, 'answer', answer, 'why', why, 'hint', hint, 'unit', unit, 'rung', rung, 'flag', flag) from public.arena_questions where id = p_id and status = 'draft')
    when 'word' then (select jsonb_build_object('word', word, 'clue', clue, 'unit', unit, 'flag', flag) from public.arena_words where id = p_id and status = 'draft')
    else (select jsonb_build_object('groups', groups, 'flag', flag) from public.arena_links where id = p_id and status = 'draft') end
$f$;

create or replace function public.arena_check_next(p_class text, p_kind text) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); t public.arena_check_tries; it bigint; s jsonb; pl boolean := false; since int; caught int; every int := public.portal_check_setting('check_planted_every', 10); alt jsonb;
begin
  if not public.arena_can_review(p_class) then raise exception 'You''re not checking this class.'; end if;
  if p_kind is null or p_kind not in ('question', 'word', 'links') then raise exception 'Unknown item.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('arena_check:' || uid::text, 0));
  -- the one they already have open comes back first, unless it was changed or checked by someone else since
  select * into t from public.arena_check_tries where tutor = uid and class_slug = p_class and kind = p_kind and done_at is null;
  if found then
    if t.planted or public.arena_item_now(p_kind, t.item) = t.shown - 'tiles' then return public.arena_try_view(t); end if;
    update public.arena_check_tries set did = 'gone', done_at = now() where id = t.id;
  end if;
  -- how long since the last planted mistake they answered
  select count(*) into since from public.arena_check_tries x where x.tutor = uid and x.did in ('ok', 'fix') and x.kind <> 'links'
    and x.id > coalesce((select max(y.id) from public.arena_check_tries y where y.tutor = uid and y.planted and y.did in ('ok', 'fix')), 0);
  if p_kind <> 'links' and since >= 2 then pl := random() < 1.0 / every or since >= every + every / 2; end if;
  if pl then
    -- a question someone else already checked, or failing that one still waiting. Never one this tutor has seen.
    if p_kind = 'question' then
      select x.id, jsonb_build_object('q', x.q, 'options', x.options, 'answer', (x.answer + 1 + floor(random() * 3)::int) % 4, 'why', x.why, 'hint', x.hint, 'unit', x.unit, 'rung', x.rung, 'flag', null) into it, s
        from public.arena_questions x where x.class_slug = p_class and x.status in ('live', 'draft') and x.flag is null and x.suggested_by is distinct from uid
          and not exists (select 1 from public.arena_check_tries y where y.tutor = uid and y.kind = 'question' and y.item = x.id) order by (x.status = 'draft'), random() limit 1;
    else
      select x.id, jsonb_build_object('word', o.word, 'clue', x.clue, 'unit', x.unit, 'flag', null) into it, s
        from public.arena_words x cross join lateral (select w.word from public.arena_words w where w.class_slug = p_class and upper(w.word) <> upper(x.word) order by (length(w.word) <> length(x.word)), random() limit 1) o
        where x.class_slug = p_class and x.status in ('live', 'draft') and x.flag is null and x.suggested_by is distinct from uid
          and not exists (select 1 from public.arena_check_tries y where y.tutor = uid and y.kind = 'word' and y.item = x.id) order by (x.status = 'draft'), random() limit 1;
    end if;
    pl := it is not null;
  end if;
  if not pl then
    -- waiting to be checked, not their own, not one they've finished (unless someone corrected it after), not open in front of another tutor
    select x.id into it from (
        select id, class_slug, flag, suggested_by, reviewed_by, reviewed_at, rung o from public.arena_questions where p_kind = 'question' and status = 'draft'
        union all select id, class_slug, flag, suggested_by, reviewed_by, reviewed_at, 0 from public.arena_words where p_kind = 'word' and status = 'draft'
        union all select id, class_slug, flag, null, reviewed_by, reviewed_at, 0 from public.arena_links where p_kind = 'links' and status = 'draft') x
      where x.class_slug = p_class and x.suggested_by is distinct from uid
        and not exists (select 1 from public.arena_check_tries y where y.tutor = uid and y.kind = p_kind and y.item = x.id and not y.planted and y.did in ('ok', 'fix', 'skip')
          and not (coalesce(x.reviewed_at, '-infinity') > y.done_at and x.reviewed_by is distinct from uid))
        and not exists (select 1 from public.arena_check_tries y where y.tutor <> uid and y.kind = p_kind and y.item = x.id and y.done_at is null and y.at > now() - interval '30 minutes')
      order by exists (select 1 from public.arena_check_tries y where y.tutor = uid and y.kind = p_kind and y.item = x.id and y.planted and y.done_at > now() - interval '1 day'), (x.flag is null), x.o, x.id limit 1;
    if it is null then return null; end if;
    s := public.arena_item_now(p_kind, it);
  end if;
  if p_kind = 'links' then s := s || jsonb_build_object('tiles', (select jsonb_agg(w order by random()) from jsonb_array_elements(s->'groups') g, jsonb_array_elements(g->'words') w)); end if;
  insert into public.arena_check_tries (tutor, class_slug, kind, item, planted, shown) values (uid, p_class, p_kind, it, pl, s) returning * into t;
  return public.arena_try_view(t);
end $f$;

-- p_pick: an option number, {word}, or four lists of four words
create or replace function public.arena_check_answer(p_try bigint, p_pick jsonb) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare t public.arena_check_tries; m boolean;
begin
  select * into t from public.arena_check_tries where id = p_try and tutor = auth.uid() for update;
  if not found or not public.arena_can_review(t.class_slug) then raise exception 'You''re not checking this class.'; end if;
  if t.answered_at is not null or t.done_at is not null then return public.arena_try_view(t); end if;
  if t.kind = 'question' then
    if jsonb_typeof(p_pick) is distinct from 'number' or (p_pick #>> '{}') !~ '^[0-3]$' then raise exception 'Pick an answer first.'; end if;
    m := p_pick = t.shown->'answer';
  elsif t.kind = 'word' then
    if jsonb_typeof(p_pick) = 'object' then p_pick := p_pick->'word'; end if;
    if jsonb_typeof(p_pick) is distinct from 'string' or trim(p_pick #>> '{}') = '' then raise exception 'Type your answer first.'; end if;
    p_pick := to_jsonb(left(upper(trim(p_pick #>> '{}')), 20)); m := p_pick #>> '{}' = upper(t.shown->>'word');
  else
    if jsonb_typeof(p_pick) is distinct from 'array' or jsonb_array_length(p_pick) <> 4 or (select count(distinct w) from jsonb_array_elements(p_pick) g, jsonb_array_elements_text(g) w where t.shown->'tiles' ? w) <> 16
      or exists (select 1 from jsonb_array_elements(p_pick) g where jsonb_array_length(g) <> 4) then raise exception 'Sort all 16 words into four groups first.'; end if;
    m := not exists (select 1 from jsonb_array_elements(p_pick) g where not exists (select 1 from jsonb_array_elements(t.shown->'groups') o where o->'words' @> g));
  end if;
  update public.arena_check_tries set pick = p_pick, matched = m, answered_at = now() where id = t.id returning * into t;
  return public.arena_try_view(t);
end $f$;

-- p_do: ok (it's right), fix (say what's wrong, with corrected wording in p_data if they have it) or skip (not sure).
-- A corrected question stays out of the games until someone else checks it.
create or replace function public.arena_check_finish(p_try bigint, p_do text, p_note text default null, p_data jsonb default null) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); t public.arena_check_tries; n text := left(nullif(trim(p_note), ''), 500); lab text; w jsonb; secs int;
begin
  select * into t from public.arena_check_tries where id = p_try and tutor = uid for update;
  if not found or not public.arena_can_review(t.class_slug) then raise exception 'You''re not checking this class.'; end if;
  if t.done_at is not null then return jsonb_build_object('ok', true); end if;
  if p_do is null or p_do not in ('ok', 'fix', 'skip') then raise exception 'Unknown action.'; end if;
  if p_do <> 'skip' and t.answered_at is null then raise exception 'Answer it yourself first.'; end if;
  if p_do = 'fix' and length(regexp_replace(coalesce(n, ''), '\s+', ' ', 'g')) < 15 then raise exception 'Say what''s wrong and what it should be, in a full sentence.'; end if;
  update public.arena_check_tries set did = p_do, done_at = now() where id = t.id;
  if p_do = 'skip' then return jsonb_build_object('ok', true); end if;
  if t.planted then
    if p_do = 'ok' then
      -- everything they approved in the Arena since the last planted mistake they caught waits for an admin
      update public.portal_tutor_checks c set state = 'held' where c.tutor = uid and c.state = 'count' and c.kind <> 'guide' and c.decided_at is null
        and c.at > coalesce((select max(y.done_at) from public.arena_check_tries y where y.tutor = uid and y.planted and y.did = 'fix'), '-infinity');
    end if;
    return jsonb_build_object('ok', true, 'planted', true, 'caught', p_do = 'fix', 'right', case t.kind when 'question' then (select options->>answer from public.arena_questions where id = t.item) else (select word from public.arena_words where id = t.item) end);
  end if;
  if public.arena_item_now(t.kind, t.item) is distinct from t.shown - 'tiles' then
    update public.arena_check_tries set did = 'gone' where id = t.id; return jsonb_build_object('ok', true, 'gone', true); end if;
  lab := case t.kind when 'question' then t.shown->>'q' when 'word' then (t.shown->>'word') || ': ' || (t.shown->>'clue') else 'Think Links puzzle ' || t.item end;
  if p_do = 'ok' then perform public.arena_item_save(t.kind, t.item, 'live', '{"flag":""}'::jsonb);
  else perform public.arena_item_save(t.kind, t.item, 'draft', case when p_data is null or p_data = '{}'::jsonb then jsonb_build_object('flag', n)
    else (p_data - 'rung') || jsonb_build_object('flag', 'Corrected by ' || coalesce(public.arena_person(uid), 'a tutor') || ', needs a fresh check: ' || n) end); end if;
  w := jsonb_build_object('pick', t.pick, 'matched', t.matched) || case when p_do = 'fix' then jsonb_build_object('was', t.shown - 'tiles', 'now', p_data) else '{}'::jsonb end;
  secs := extract(epoch from now() - t.at)::int;
  perform public.portal_check_credit(t.kind, t.item::text, '', lab, p_do, n, w, secs);
  return jsonb_build_object('ok', true);
end $f$;

-- ---------- guides: every page, and a few problems worked ----------
create or replace function public.study_check_view(w public.study_check_work) returns jsonb language sql stable set search_path to ''
as $f$ select jsonb_build_object('pages', w.pages, 'seen', to_jsonb(w.seen), 'worked', w.worked, 'need', least(3, w.pages)) $f$;
create or replace function public.study_check_page(p_id uuid, p_page int, p_pages int) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare it public.study_items; w public.study_check_work;
begin
  select * into it from public.study_items where id = p_id and made_by_thinkr and status = 'approved';
  if not found or not public.study_can_check(it.folder_id) then raise exception 'You''re not checking this class.'; end if;
  if p_pages is null or p_pages not between 1 and 400 or p_page is null or p_page not between 1 and p_pages then raise exception 'That page doesn''t exist.'; end if;
  insert into public.study_check_work as x (tutor, item, file_path, pages, seen) values (auth.uid(), p_id, it.file_path, p_pages, array[p_page])
    on conflict (tutor, item, file_path) do update set pages = greatest(x.pages, excluded.pages), seen = case when p_page = any (x.seen) then x.seen else x.seen || p_page end returning * into w;
  return public.study_check_view(w);
end $f$;
create or replace function public.study_check_worked(p_id uuid, p_rows jsonb) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare w public.study_check_work;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 6 then raise exception 'That didn''t save. Try again.'; end if;
  update public.study_check_work x set worked = (select coalesce(jsonb_agg(jsonb_build_object('page', (r->>'page')::int, 'what', left(trim(r->>'what'), 200), 'got', left(trim(r->>'got'), 200))), '[]'::jsonb) from jsonb_array_elements(p_rows) r
      where (r->>'page') ~ '^[0-9]{1,3}$' and (r->>'page')::int between 1 and x.pages and length(trim(coalesce(r->>'what', ''))) >= 3 and trim(coalesce(r->>'got', '')) <> '')
    from public.study_items i where i.id = x.item and i.file_path = x.file_path and x.tutor = auth.uid() and x.item = p_id returning x.* into w;
  if w.tutor is null then raise exception 'Open the guide first.'; end if;
  return public.study_check_view(w);
end $f$;
-- Runs inside study_check_save for tutors: is the work there, and what is it worth?
create or replace function public.study_check_proof(p_id uuid, p_do text, p_note text) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare it public.study_items; w public.study_check_work; picked boolean;
begin
  select * into it from public.study_items where id = p_id;
  select * into w from public.study_check_work where tutor = auth.uid() and item = p_id and file_path = it.file_path;
  picked := exists (select 1 from public.study_checkers c where c.folder_id = it.folder_id and c.user_id = auth.uid());
  if not public.is_portal_admin() then
    if w.tutor is null then raise exception 'Open the guide first.'; end if;
    if p_do = 'ok' then
      if it.check_note is not null then raise exception 'This one is waiting for a fix. Check it again once there''s a new version.'; end if;
      if cardinality(w.seen) < w.pages then raise exception 'You haven''t opened every page yet.'; end if;
      if (select count(distinct r->>'page') from jsonb_array_elements(w.worked) r) < least(3, w.pages) then raise exception 'Work the problems first, each from a different page.'; end if;
      if now() - w.at < make_interval(secs => 8 * w.pages) then raise exception 'That was quick for % pages. Read it through once more, then tap It''s right.', w.pages; end if;
    elsif length(regexp_replace(coalesce(p_note, ''), '\s+', ' ', 'g')) < 15 then raise exception 'Say which page, what''s wrong and what it should say.'; end if;
  end if;
  if not picked or w.tutor is null or (p_do = 'ok' and (it.checked_at is not null or cardinality(w.seen) < w.pages)) or length(coalesce(p_note, '')) < 15 and p_do = 'fix' then return; end if;
  perform public.portal_check_credit('guide', p_id::text, it.file_path, it.title, p_do, p_note, jsonb_build_object('pages', w.pages, 'seen', cardinality(w.seen), 'worked', w.worked), extract(epoch from now() - w.at)::int);
end $f$;
-- A new file also clears the note about the old one, so the guide goes back to "to check".
create or replace function public.study_check_reset() returns trigger
 language plpgsql security definer set search_path to ''
as $f$
begin
  if new.file_path is distinct from old.file_path or new.folder_id is distinct from old.folder_id or new.made_by_thinkr is distinct from old.made_by_thinkr then
    new.checked_at := null; new.checked_by := null;
    if new.file_path is distinct from old.file_path then new.check_note := null; new.noted_by := null; end if;
  end if;
  return new;
end $f$;

-- ---------- the Ladder ----------
-- Sessions' worth of checks, like 1.4.
create or replace function public.portal_ladder_credits(p_tutor uuid) returns numeric language sql stable security definer set search_path to ''
as $f$ select round(coalesce(sum(worth), 0), 6) from public.portal_tutor_checks where tutor = p_tutor and state = 'count' $f$;

-- Paid one-on-one hours taught, with halves. portal_tutor_sessions_done keeps meaning exactly what it did.
create or replace function public.portal_tutor_hours(p_tutor uuid) returns numeric language sql stable security definer set search_path to ''
as $f$
  select coalesce(sum(coalesce(q.session_minutes, 60) / 60.0), 0) from public.session_payments p left join public.session_requests q on q.id = p.request_id
  where p.tutor_id = p_tutor and coalesce(q.price_key, '') not in ('group', 'class')
$f$;
-- How far up the Ladder a tutor is: hours taught plus checking.
create or replace function public.portal_ladder_done(p_tutor uuid) returns int language sql stable security definer set search_path to ''
as $f$ select floor(round(public.portal_tutor_hours(p_tutor) + public.portal_ladder_credits(p_tutor), 6))::int $f$;

-- Swaps the exact text in functions that already exist, and stops if anything isn't what it expects.
create or replace function pg_temp.swap(fn text, old_ text, new_ text, times int) returns void language plpgsql as $f$
declare d text := pg_get_functiondef(fn::regprocedure); c int := (length(d) - length(replace(d, old_, ''))) / length(old_);
begin
  if c <> times then raise exception 'check credits: % expected % of [%], found %', fn, times, old_, c; end if;
  execute replace(d, old_, new_);
end $f$;
do $g$ begin
  -- the Ladder step
  perform pg_temp.swap('public.portal_insert_payment(uuid,text,integer,text,text)', 'public.portal_tutor_sessions_done(r.claimed_by)', 'public.portal_ladder_done(r.claimed_by)', 1);
  perform pg_temp.swap('public.portal_backup_set_pay(uuid,integer,uuid)', 'public.portal_tutor_sessions_done(p_tutor)', 'public.portal_ladder_done(p_tutor)', 1);
  perform pg_temp.swap('public.portal_admin_no_show(uuid,boolean,integer)', 'public.portal_tutor_sessions_done(r.claimed_by)', 'public.portal_ladder_done(r.claimed_by)', 1);
  perform pg_temp.swap('public.portal_tutor_title(uuid)', 'public.portal_tutor_sessions_done(p_tutor)', 'public.portal_ladder_done(p_tutor)', 1);
  perform pg_temp.swap('public.public_tutor_cards_ranked()', 'public.portal_tutor_sessions_done(t.user_id)', 'public.portal_ladder_done(t.user_id)', 1);
  perform pg_temp.swap('public.portal_my_earnings()', 'v_done := public.portal_tutor_sessions_done(uid);', 'v_done := public.portal_ladder_done(uid);', 1);
  perform pg_temp.swap('public.portal_my_earnings()', '''done'', v_done, ''pct''', '''done'', v_done, ''taught'', public.portal_tutor_hours(uid), ''credits'', public.portal_ladder_credits(uid), ''pct''', 1);
  -- the checks
  perform pg_temp.swap('public.study_check_save(uuid,text,text)', '  if p_do = ''ok'' then', '  if p_do in (''ok'', ''fix'') then perform public.study_check_proof(p_id, p_do, n); end if;' || E'\n' || '  if p_do = ''ok'' then', 1);
  perform pg_temp.swap('public.arena_admin_items(text,text)', 'if not public.arena_can_review(p_class) then raise exception ''You''''re not checking this class.'';', 'if not public.is_portal_admin() then raise exception ''Admins only.'';', 1);
  perform pg_temp.swap('public.arena_flag(text,bigint,text)', 'or not public.arena_can_review(cls) then raise exception ''You''''re not checking this class.'';', 'or not public.is_portal_admin() then raise exception ''Admins only.'';', 1);
end $g$;

-- A tutor's own progress, for the check tabs and Earnings.
create or replace function public.portal_my_checks() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); d int; j jsonb;
begin
  if uid is null or not public.is_active_tutor() then return null; end if;
  d := public.portal_ladder_done(uid);
  select jsonb_build_object('guides', count(*) filter (where state = 'count' and kind = 'guide'), 'questions', count(*) filter (where state = 'count' and kind <> 'guide'), 'held', count(*) filter (where state = 'held'), 'taken', count(*) filter (where state = 'taken'))
    into j from public.portal_tutor_checks where tutor = uid;
  return j || jsonb_build_object('per', public.portal_check_setting('checks_per_session', 25), 'credits', public.portal_ladder_credits(uid), 'taught', public.portal_tutor_hours(uid), 'done', d);
end $f$;

-- Admin: everyone who has checked something, and one tutor's checks with the work behind each.
create or replace function public.portal_check_admin(p_tutor uuid default null) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_tutor is not null then
    return jsonb_build_object(
      'checks', (select coalesce(jsonb_agg(to_jsonb(x) order by x.at desc, x.id desc), '[]'::jsonb) from (select c.id, c.kind, c.label, c.did, c.note, c.work, c.secs, c.at, c.state from public.portal_tutor_checks c where c.tutor = p_tutor order by c.at desc, c.id desc limit 300) x),
      'planted', (select coalesce(jsonb_agg(jsonb_build_object('at', t.done_at, 'kind', t.kind, 'caught', t.did = 'fix', 'text', coalesce(t.shown->>'q', t.shown->>'clue'),
          'said', case t.kind when 'question' then t.shown->'options'->>((t.shown->>'answer')::int) else t.shown->>'word' end,
          'right', case t.kind when 'question' then (select options->>answer from public.arena_questions where id = t.item) else (select word from public.arena_words where id = t.item) end) order by t.done_at desc), '[]'::jsonb)
        from public.arena_check_tries t where t.tutor = p_tutor and t.planted and t.did in ('ok', 'fix')));
  end if;
  return jsonb_build_object('per', public.portal_check_setting('checks_per_session', 25),
    'tutors', (select coalesce(jsonb_agg(z.j order by (z.held > 0) desc, z.n desc), '[]'::jsonb) from (
      select s.held, s.n, to_jsonb(s) || jsonb_build_object('id', u.tutor, 'name', coalesce((select nullif(trim(t.full_name), '') from public.portal_tutors t where t.user_id = u.tutor), public.arena_person(u.tutor), 'Tutor'),
        'credits', public.portal_ladder_credits(u.tutor), 'taught', public.portal_tutor_hours(u.tutor), 'title', public.portal_title_for(public.portal_ladder_done(u.tutor)), 'title_taught', public.portal_title_for(public.portal_tutor_sessions_done(u.tutor)))
        || (select jsonb_build_object('caught', count(*) filter (where planted and did = 'fix'), 'missed', count(*) filter (where planted and did = 'ok'), 'answered', count(*) filter (where not planted and answered_at is not null), 'matched', count(*) filter (where not planted and matched)) from public.arena_check_tries where tutor = u.tutor) j
      from (select tutor from public.portal_tutor_checks union select tutor from public.arena_check_tries where done_at is not null) u cross join lateral (
        select count(*) filter (where state = 'count') n, count(*) filter (where state = 'count' and kind = 'guide') guides, count(*) filter (where state = 'count' and kind <> 'guide') questions,
          count(*) filter (where did = 'fix') fixes, count(*) filter (where state = 'held') held, count(*) filter (where state = 'taken') taken from public.portal_tutor_checks c where c.tutor = u.tutor) s) z));
end $f$;
-- Count checks, or take them back. p_again also puts what they approved back in the "to check" pile.
create or replace function public.portal_check_decide(p_ids bigint[], p_count boolean, p_again boolean default false) returns int
 language plpgsql security definer set search_path to ''
as $f$
declare n int; c record;
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  update public.portal_tutor_checks set state = case when p_count then 'count' else 'taken' end, decided_at = now(), decided_by = auth.uid() where id = any (p_ids) and state <> case when p_count then 'count' else 'taken' end;
  get diagnostics n = row_count;
  if p_again and not p_count then
    for c in select * from public.portal_tutor_checks where id = any (p_ids) and did = 'ok' loop
      if c.kind = 'guide' then update public.study_items set checked_at = null, checked_by = null where id = c.item::uuid and checked_by = c.tutor;
      elsif c.kind = 'question' then update public.arena_questions set status = 'draft' where id = c.item::bigint and reviewed_by = c.tutor and status = 'live';
      elsif c.kind = 'word' then update public.arena_words set status = 'draft' where id = c.item::bigint and reviewed_by = c.tutor and status = 'live';
      else update public.arena_links set status = 'draft' where id = c.item::bigint and reviewed_by = c.tutor and status = 'live'; end if;
    end loop;
  end if;
  return n;
end $f$;

do $g$ declare f text; begin
  foreach f in array array['portal_my_checks()', 'portal_check_admin(uuid)', 'portal_check_decide(bigint[], boolean, boolean)', 'arena_check_next(text, text)', 'arena_check_answer(bigint, jsonb)', 'arena_check_finish(bigint, text, text, jsonb)',
      'study_check_page(uuid, int, int)', 'study_check_worked(uuid, jsonb)', 'arena_admin_save(text, bigint, text, jsonb)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated, service_role'; end loop;
  foreach f in array array['portal_check_credit(text, text, text, text, text, text, jsonb, int)', 'portal_check_setting(text, int)', 'portal_ladder_credits(uuid)', 'portal_tutor_hours(uuid)', 'portal_ladder_done(uuid)', 'arena_item_save(text, bigint, text, jsonb)',
      'arena_item_now(text, bigint)', 'arena_try_view(public.arena_check_tries)', 'study_check_view(public.study_check_work)', 'study_check_proof(uuid, text, text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated'; execute 'grant execute on function public.' || f || ' to service_role'; end loop;
end $g$;
