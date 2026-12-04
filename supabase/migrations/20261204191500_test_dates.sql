-- Specific date and time, and test or quiz date (Dec 4, 2026, Cami): a family can name the exact
-- time they want and the date of a test. Sessions must be before the test. Once the test date has
-- passed with nothing booked, the request leaves tutor boards and Admin's open lists (the row stays).
alter table public.session_requests add column if not exists wanted_at timestamptz;
alter table public.session_requests add column if not exists test_date date;

create or replace function public.portal_today() returns date language sql stable set search_path to ''
as $$ select (now() at time zone 'America/New_York')::date $$;

-- A session time works for a test if it starts on or before the test day (Eastern).
create or replace function public.portal_before_test(p_start timestamptz, p_test date) returns boolean
 language sql immutable set search_path to ''
as $$ select p_test is null or p_start is null or (p_start at time zone 'America/New_York')::date <= p_test $$;

create or replace function public.portal_submit_request(p jsonb)
 returns text language plpgsql security definer set search_path to ''
as $function$
declare rid uuid; tok text; c text := left(trim(coalesce(p->>'course','')), 120);
  hw boolean := coalesce(p->>'hours','') = '0.5';
  h int := case when coalesce(p->>'hours','') ~ '^[1-4]$' then (p->>'hours')::int else 1 end;
  c2 text := nullif(left(trim(coalesce(p->>'second_course','')), 120), '');
  rt uuid; wa timestamptz; td date;
begin
  if c = '' then raise exception 'course required'; end if;
  if h = 1 then c2 := null; end if;
  if not hw and coalesce(p->>'request_type','') = 'Book a tutor directly'
     and coalesce(p->>'preferred_tutor_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select t.user_id into rt from public.portal_tutors t
     where t.user_id = (p->>'preferred_tutor_id')::uuid and t.active and t.published;
  end if;
  -- Optional dates. Anything that doesn't parse, or is far in the past or future, is left out.
  begin
    if coalesce(p->>'wanted_at','') ~ '^\d{4}-\d\d-\d\dT' then wa := (p->>'wanted_at')::timestamptz; end if;
  exception when others then wa := null; end;
  if wa is not null and (wa < now() - interval '1 day' or wa > now() + interval '1 year') then wa := null; end if;
  begin
    if coalesce(p->>'test_date','') ~ '^\d{4}-\d\d-\d\d$' then td := (p->>'test_date')::date; end if;
  exception when others then td := null; end;
  if td is not null and (td < public.portal_today() - 1 or td > public.portal_today() + 366) then td := null; end if;
  insert into public.session_requests (source, request_type, tutor_type, student_grade, course, curriculum, needs, language,
    availability, preferred_time, last_minute, hours_requested, second_course, session_minutes, price_key, requested_tutor,
    wanted_at, test_date)
  values ('site', left(p->>'request_type',60),
    case when hw then 'Homework help, any available tutor' else left(p->>'tutor_type',80) end,
    left(p->>'student_grade',40), c,
    left(p->>'curriculum',40), left(p->>'needs',1200), left(p->>'language',40), left(p->>'availability',200),
    left(p->>'preferred_time',160), coalesce(p->>'last_minute','') in ('yes','true','on'), h, c2,
    case when hw then 30 end, case when hw then 'hw' end, rt, wa, td)
  returning id, family_token into rid, tok;
  insert into public.session_request_contacts (request_id, parent_name, email, student_first_name, call_with, phone)
  values (rid, left(p->>'parent_name',120), left(p->>'email',200), left(p->>'student_first_name',60), left(p->>'call_with',60),
    nullif(left(btrim(coalesce(p->>'phone','')), 40), ''));
  return tok;
end $function$;

-- New name so nothing has to be dropped; the site now reads v4.
create or replace function public.portal_board_v4()
 returns table(id uuid, created_at timestamp with time zone, request_type text, tutor_type text, student_grade text, course text, curriculum text, needs text, language text, availability text, preferred_time text, last_minute boolean, status text, mine boolean, claimed_at timestamp with time zone, session_start timestamp with time zone, session_minutes integer, weekly boolean, meet_link text, hours_requested integer, second_course text, auto boolean, price_key text, paid boolean, wanted_at timestamptz, test_date date, asked_me boolean)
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
    case when r.claimed_by = auth.uid() then exists (select 1 from public.session_payments p where p.request_id = r.id) end,
    r.wanted_at, r.test_date, coalesce(r.requested_tutor = auth.uid(), false)
  from public.session_requests r
  where (public.portal_board_ready() or public.is_portal_admin())
    and ((r.status = 'open' and (r.suggestion_status is null or r.suggestion_status in ('tutor_no','family_no'))
          and (r.test_date is null or r.test_date >= public.portal_today())
          and ((r.requested_tutor = auth.uid() and r.requested_passed_at is null)
               or (r.requested_tutor is null and public.portal_fits_me(r.tutor_type, r.price_key))))
         or (r.claimed_by = auth.uid() and r.status in ('claimed','matched')))
  order by r.last_minute desc, r.test_date nulls last, r.created_at;
$function$;
revoke all on function public.portal_board_v4() from public, anon;
grant execute on function public.portal_board_v4() to authenticated;

create or replace function public.portal_offers_for_me()
 returns table(id uuid, course text, second_course text, student_grade text, curriculum text, language text,
   session_minutes integer, hours_requested integer, suggested_start timestamptz, availability text, price_key text, test_date date)
 language sql stable security definer set search_path to ''
as $function$
  select r.id, r.course, r.second_course, r.student_grade, r.curriculum, r.language,
    case when r.price_key = 'hw' then 30 else least(240, greatest(60, coalesce(r.hours_requested, 1) * 60)) end,
    r.hours_requested, r.suggested_start, r.availability,
    case when r.price_key = 'hw' then 'hw' else public.portal_level_key(t.level) end, r.test_date
  from public.session_requests r
  left join public.portal_tutors t on t.user_id = r.suggested_tutor
  where r.status = 'open' and r.suggestion_status = 'tutor' and r.suggested_tutor = auth.uid()
  order by r.suggested_start;
$function$;
revoke all on function public.portal_offers_for_me() from public, anon;
grant execute on function public.portal_offers_for_me() to authenticated;
revoke all on function public.portal_my_offers() from public, anon;

create or replace function public.portal_claim_request(p_id uuid, p_note text default null::text)
 returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if not public.portal_board_ready() then raise exception 'Finish your checklist before picking students.'; end if;
  update public.session_requests
     set status = 'claimed', claimed_by = auth.uid(), claimed_at = now(), claim_note = left(nullif(trim(p_note),''), 400)
   where id = p_id and status = 'open' and (requested_tutor is null or requested_tutor = auth.uid())
     and (suggestion_status is null or suggestion_status in ('tutor_no','family_no'))
     and (test_date is null or test_date >= public.portal_today());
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
  if r.suggestion_status in ('tutor','tutor_ok','family') then
    raise exception 'Thinkr is setting this one up with another tutor.'; end if;
  if not public.portal_auto_claimable(r.request_type, r.tutor_type, r.price_key) then
    raise exception 'Thinkr sets this one up. Use Send to Thinkr instead.'; end if;
  lvl := public.portal_request_level(r.tutor_type, r.price_key);
  select t.level into tl from public.portal_tutors t where t.user_id = auth.uid();
  -- The tutor a family asked for can always take it, at their own level's rate.
  if r.requested_tutor = auth.uid() then lvl := 'any'; end if;
  if lvl <> 'any' and tl is distinct from lvl then raise exception 'This booking is for a % tutor.', lower(lvl); end if;
  if p_start is null or p_start < now() - interval '30 minutes' or p_start > now() + interval '120 days' then
    raise exception 'Pick the date and time of the first session.'; end if;
  if not public.portal_before_test(p_start, r.test_date) then
    raise exception 'The student has a test on %. Pick a time on or before that day.', to_char(r.test_date, 'Mon FMDD'); end if;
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

create or replace function public.admin_offer_tutor(p_id uuid, p_tutor uuid, p_start timestamptz)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r record; t record;
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  select * into r from public.session_requests where id = p_id for update;
  if r.id is null or r.status <> 'open' then raise exception 'This booking is not open anymore.'; end if;
  if r.suggestion_status in ('tutor','family') then raise exception 'This booking is already waiting on an answer.'; end if;
  select user_id, first_name, level into t from public.portal_tutors where user_id = p_tutor and active;
  if t.user_id is null then raise exception 'Pick an active tutor.'; end if;
  if r.price_key is distinct from 'hw' and public.portal_level_key(t.level) is null then
    raise exception 'That tutor has no level on their profile yet.'; end if;
  if p_start is null or p_start < now() or p_start > now() + interval '120 days' then
    raise exception 'Pick a first session time in the future.'; end if;
  if not public.portal_before_test(p_start, r.test_date) then
    raise exception 'The student has a test on %. Pick a time on or before that day.', to_char(r.test_date, 'Mon FMDD'); end if;
  update public.session_requests
     set suggested_tutor = t.user_id, suggested_start = p_start, suggested_meet = null,
         suggestion_status = 'tutor', suggestion_at = now()
   where id = r.id;
  return jsonb_build_object('tutor', t.first_name);
end $function$;
