-- "Book with [name]" (Dec 4, 2026): a booking that names a tutor goes only to that tutor.
-- Other tutors don't see it on the board and can't claim it. If that tutor doesn't take it,
-- it stays open for Cami in Admin like any unclaimed booking.
alter table public.session_requests add column if not exists requested_tutor uuid;

create or replace function public.portal_submit_request(p jsonb)
 returns text language plpgsql security definer set search_path to ''
as $function$
declare rid uuid; tok text; c text := left(trim(coalesce(p->>'course','')), 120);
  hw boolean := coalesce(p->>'hours','') = '0.5';
  h int := case when coalesce(p->>'hours','') ~ '^[1-4]$' then (p->>'hours')::int else 1 end;
  c2 text := nullif(left(trim(coalesce(p->>'second_course','')), 120), '');
  rt uuid;
begin
  if c = '' then raise exception 'course required'; end if;
  if h = 1 then c2 := null; end if;
  -- Only a real, active, listed tutor counts. Homework help always goes to whoever is free.
  if not hw and coalesce(p->>'request_type','') = 'Book a tutor directly'
     and coalesce(p->>'preferred_tutor_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select t.user_id into rt from public.portal_tutors t
     where t.user_id = (p->>'preferred_tutor_id')::uuid and t.active and t.published;
  end if;
  insert into public.session_requests (source, request_type, tutor_type, student_grade, course, curriculum, needs, language,
    availability, preferred_time, last_minute, hours_requested, second_course, session_minutes, price_key, requested_tutor)
  values ('site', left(p->>'request_type',60),
    case when hw then 'Homework help, any available tutor' else left(p->>'tutor_type',80) end,
    left(p->>'student_grade',40), c,
    left(p->>'curriculum',40), left(p->>'needs',1200), left(p->>'language',40), left(p->>'availability',200),
    left(p->>'preferred_time',160), coalesce(p->>'last_minute','') in ('yes','true','on'), h, c2,
    case when hw then 30 end, case when hw then 'hw' end, rt)
  returning id, family_token into rid, tok;
  insert into public.session_request_contacts (request_id, parent_name, email, student_first_name, call_with, phone)
  values (rid, left(p->>'parent_name',120), left(p->>'email',200), left(p->>'student_first_name',60), left(p->>'call_with',60),
    nullif(left(btrim(coalesce(p->>'phone','')), 40), ''));
  return tok;
end $function$;

create or replace function public.portal_board_v3()
 returns table(id uuid, created_at timestamp with time zone, request_type text, tutor_type text, student_grade text, course text, curriculum text, needs text, language text, availability text, preferred_time text, last_minute boolean, status text, mine boolean, claimed_at timestamp with time zone, session_start timestamp with time zone, session_minutes integer, weekly boolean, meet_link text, hours_requested integer, second_course text, auto boolean, price_key text, paid boolean)
 language sql stable security definer set search_path to ''
as $function$
  select r.id, r.created_at, r.request_type, r.tutor_type, r.student_grade, r.course, r.curriculum,
    case when r.claimed_by = auth.uid() and r.status = 'matched' then r.needs end, r.language,
    r.availability, r.preferred_time, r.last_minute, r.status, coalesce(r.claimed_by = auth.uid(), false), r.claimed_at,
    case when r.claimed_by = auth.uid() then r.session_start end,
    case when r.claimed_by = auth.uid() or r.status = 'open' then r.session_minutes end,
    case when r.claimed_by = auth.uid() then r.weekly else false end,
    case when r.claimed_by = auth.uid() and r.status = 'matched' then r.meet_link end,
    r.hours_requested, r.second_course,
    public.portal_auto_claimable(r.request_type, r.tutor_type, r.price_key),
    case when r.claimed_by = auth.uid() then r.price_key end,
    case when r.claimed_by = auth.uid() then exists (select 1 from public.session_payments p where p.request_id = r.id) end
  from public.session_requests r
  where (public.portal_board_ready() or public.is_portal_admin())
    and ((r.status = 'open'
          and (r.requested_tutor = auth.uid()
               or (r.requested_tutor is null and public.portal_fits_me(r.tutor_type, r.price_key))))
         or (r.claimed_by = auth.uid() and r.status in ('claimed','matched')))
  order by r.last_minute desc, r.created_at;
$function$;

create or replace function public.portal_claim_request(p_id uuid, p_note text default null::text)
 returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if not public.portal_board_ready() then raise exception 'Finish your checklist before picking students.'; end if;
  update public.session_requests
     set status = 'claimed', claimed_by = auth.uid(), claimed_at = now(), claim_note = left(nullif(trim(p_note),''), 400)
   where id = p_id and status = 'open' and (requested_tutor is null or requested_tutor = auth.uid());
  if not found then raise exception 'Another tutor just picked this student, or the request was closed.'; end if;
end $function$;

create or replace function public.portal_claim_and_match(p_id uuid, p_start timestamp with time zone, p_weekly boolean default false, p_meet text default null::text, p_note text default null::text)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r record; lvl text; tl text; pk text; mins int; wk boolean; m text := btrim(coalesce(p_meet, ''));
begin
  if not public.portal_board_ready() then raise exception 'Finish your checklist before taking students.'; end if;
  select * into r from public.session_requests where id = p_id for update;
  if r.id is null or r.status <> 'open' then raise exception 'Another tutor just took this session, or it was closed.'; end if;
  if r.requested_tutor is not null and r.requested_tutor is distinct from auth.uid() then
    raise exception 'This family asked for a different tutor.'; end if;
  if not public.portal_auto_claimable(r.request_type, r.tutor_type, r.price_key) then
    raise exception 'Thinkr sets this one up. Use Send to Thinkr instead.'; end if;
  lvl := public.portal_request_level(r.tutor_type, r.price_key);
  select t.level into tl from public.portal_tutors t where t.user_id = auth.uid();
  -- The tutor a family asked for can always take it, at their own level's rate.
  if r.requested_tutor = auth.uid() then lvl := 'any'; end if;
  if lvl <> 'any' and tl is distinct from lvl then raise exception 'This booking is for a % tutor.', lower(lvl); end if;
  if p_start is null or p_start < now() - interval '30 minutes' or p_start > now() + interval '120 days' then
    raise exception 'Pick the date and time of the first session.'; end if;
  if m !~ '^https://meet\.google\.com/[A-Za-z0-9-]+(\?[^\s]*)?$' or char_length(m) > 200 then
    raise exception 'Paste your Google Meet link. It starts with https://meet.google.com/'; end if;
  pk := case when r.price_key = 'hw' then 'hw'
    when lvl = 'High school' then 'hs' when lvl = 'College' then 'college' when lvl = 'Graduate' then 'grad'
    else case tl when 'High school' then 'hs' when 'College' then 'college' when 'Graduate' then 'grad' end end;
  if pk is null then raise exception 'Your tutor level is missing from your profile. Ask Thinkr to add it.'; end if;
  mins := case when pk = 'hw' then 30 else least(240, greatest(60, coalesce(r.hours_requested, 1) * 60)) end;
  wk := pk <> 'hw' and coalesce(p_weekly, false);
  update public.session_requests
     set status = 'matched', claimed_by = auth.uid(), claimed_at = now(), claim_note = left(nullif(btrim(p_note), ''), 400),
         matched_at = now(), session_start = p_start, session_minutes = mins, weekly = wk, meet_link = m, price_key = pk
   where id = r.id;
  return jsonb_build_object('price_key', pk, 'minutes', mins, 'weekly', wk,
    'paid', exists (select 1 from public.session_payments p where p.request_id = r.id));
end $function$;

-- If the named tutor can't take it, Cami suggests another tutor in Admin and the family approves
-- or says no on their family page. Nothing is booked until they approve.
alter table public.session_requests add column if not exists suggested_tutor uuid;
alter table public.session_requests add column if not exists suggestion_status text;
alter table public.session_requests add column if not exists suggestion_at timestamptz;
do $$ begin
  alter table public.session_requests add constraint session_requests_suggestion_status_chk
    check (suggestion_status is null or suggestion_status in ('pending','approved','declined'));
exception when duplicate_object then null; end $$;

create or replace function public.admin_suggest_tutor(p_id uuid, p_tutor uuid)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r record; t record;
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  select * into r from public.session_requests where id = p_id for update;
  if r.id is null or r.status <> 'open' then raise exception 'This booking is not open anymore.'; end if;
  select user_id, first_name into t from public.portal_tutors where user_id = p_tutor and active;
  if t.user_id is null then raise exception 'Pick an active tutor.'; end if;
  if t.user_id = r.requested_tutor then raise exception 'That is the tutor they already asked for.'; end if;
  update public.session_requests
     set suggested_tutor = t.user_id, suggestion_status = 'pending', suggestion_at = now()
   where id = r.id;
  return jsonb_build_object('tutor', t.first_name);
end $function$;
revoke all on function public.admin_suggest_tutor(uuid, uuid) from public, anon;
grant execute on function public.admin_suggest_tutor(uuid, uuid) to authenticated;

-- What the family page shows about the tutor they asked for and any suggestion. First names only.
create or replace function public.family_tutor_choice(p_token text)
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select case when r.id is null then null else jsonb_build_object(
    'requested', (select t.first_name from public.portal_tutors t where t.user_id = r.requested_tutor),
    'status', r.suggestion_status,
    'suggested', case when r.suggestion_status = 'pending' then (
      select jsonb_build_object('first_name', t.first_name, 'level', t.level, 'one_line', t.one_line, 'classes', t.classes)
        from public.portal_tutors t where t.user_id = r.suggested_tutor) end,
    'open', r.status = 'open') end
  from (select 1) x left join public.session_requests r on r.family_token = p_token and p_token ~ '^[0-9a-f]{48}$';
$function$;
grant execute on function public.family_tutor_choice(text) to anon, authenticated;

-- The family's answer. Yes: the booking goes only to the suggested tutor (emailed by the
-- suggestion-answer function). No: it comes back to Cami in Admin.
create or replace function public.family_answer_suggestion(p_token text, p_yes boolean)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r record; nm text;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{48}$' then raise exception 'Bad link.'; end if;
  select * into r from public.session_requests where family_token = p_token for update;
  if r.id is null or r.status <> 'open' or r.suggestion_status is distinct from 'pending' then
    return jsonb_build_object('ok', false); end if;
  select first_name into nm from public.portal_tutors where user_id = r.suggested_tutor;
  if p_yes then
    update public.session_requests
       set requested_tutor = r.suggested_tutor, suggestion_status = 'approved', tutors_alerted_at = null,
           needs = left('Family approved tutor: ' || coalesce(nm, 'suggested tutor') || '.' ||
                   coalesce(' ' || nullif(regexp_replace(coalesce(r.needs, ''), '^(Asked for tutor|Family approved tutor): [^.]*\.\s*', ''), ''), ''), 1200)
     where id = r.id;
  else
    update public.session_requests set suggestion_status = 'declined' where id = r.id;
  end if;
  return jsonb_build_object('ok', true, 'yes', p_yes, 'tutor', nm);
end $function$;
revoke all on function public.family_answer_suggestion(text, boolean) from public;
grant execute on function public.family_answer_suggestion(text, boolean) to anon, authenticated;
