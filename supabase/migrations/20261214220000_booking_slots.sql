-- Simpler booking: each picked time is its own request (card) at that exact time, grouped by booking_group.
-- Old rows keep fixed_time = false and behave as before.
alter table public.session_requests
  add column if not exists booking_group uuid,
  add column if not exists fixed_time boolean not null default false,
  add column if not exists slot_no integer,
  add column if not exists slot_count integer;
create index if not exists session_requests_booking_group_idx on public.session_requests (booking_group) where booking_group is not null;

create or replace function public.portal_submit_request(p jsonb)
 returns text language plpgsql security definer set search_path to ''
as $function$
declare rid uuid; tok text; c text := left(trim(coalesce(p->>'course','')), 120);
  hw boolean := coalesce(p->>'hours','') = '0.5';
  h int := case when coalesce(p->>'hours','') ~ '^[1-4]$' then (p->>'hours')::int else 1 end;
  c2 text := nullif(left(trim(coalesce(p->>'second_course','')), 120), '');
  rt uuid; wa timestamptz; td date; bg uuid; sn int; sc int; fx boolean := false; sa text;
begin
  if c = '' then raise exception 'course required'; end if;
  if h = 1 then c2 := null; end if;
  if not hw and coalesce(p->>'request_type','') = 'Book a tutor directly'
     and coalesce(p->>'preferred_tutor_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select t.user_id into rt from public.portal_tutors t
     where t.user_id = (p->>'preferred_tutor_id')::uuid and t.active and t.published;
  end if;
  begin
    if coalesce(p->>'wanted_at','') ~ '^\d{4}-\d\d-\d\dT' then wa := (p->>'wanted_at')::timestamptz; end if;
  exception when others then wa := null; end;
  if wa is not null and (wa < now() - interval '1 day' or wa > now() + interval '1 year') then wa := null; end if;
  begin
    if coalesce(p->>'test_date','') ~ '^\d{4}-\d\d-\d\d$' then td := (p->>'test_date')::date; end if;
  exception when others then td := null; end;
  if td is not null and (td < public.portal_today() - 1 or td > public.portal_today() + 366) then td := null; end if;
  if coalesce(p->>'booking_group','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    bg := (p->>'booking_group')::uuid; end if;
  if coalesce(p->>'slot_no','') ~ '^\d{1,2}$' then sn := (p->>'slot_no')::int; end if;
  if coalesce(p->>'slot_count','') ~ '^\d{1,2}$' then sc := (p->>'slot_count')::int; end if;
  fx := coalesce(p->>'fixed','') = 'yes' and not hw and wa is not null
        and coalesce(p->>'request_type','') = 'Book a tutor directly'
        and coalesce(p->>'tutor_type','') !~* 'package of';
  sa := nullif(left(btrim(coalesce(p->>'student_age','')), 20), '');
  if sa is null then sa := case p->>'student_13' when 'yes' then '13 or older' when 'no' then 'Under 13' end; end if;
  insert into public.session_requests (source, request_type, tutor_type, student_grade, course, curriculum, needs, language,
    availability, preferred_time, last_minute, hours_requested, second_course, session_minutes, price_key, requested_tutor,
    wanted_at, test_date, heard_from, booking_group, slot_no, slot_count, fixed_time)
  values ('site', left(p->>'request_type',60),
    case when hw then 'Homework help, any available tutor' else left(p->>'tutor_type',80) end,
    left(p->>'student_grade',40), c,
    left(p->>'curriculum',40), left(p->>'needs',1200), left(p->>'language',40), left(p->>'availability',200),
    left(p->>'preferred_time',160), coalesce(p->>'last_minute','') in ('yes','true','on'), h, c2,
    case when hw then 30 end, case when hw then 'hw' end, rt, wa, td,
    nullif(left(btrim(coalesce(p->>'heard_from','')), 100), ''), bg, sn, sc, fx)
  returning id, family_token into rid, tok;
  insert into public.session_request_contacts (request_id, parent_name, email, student_first_name, call_with, phone,
    booker_role, student_age, student_email, guardian_name, guardian_email, guardian_phone, pronouns, nickname, state, city)
  values (rid, left(p->>'parent_name',120), left(p->>'email',200), left(p->>'student_first_name',60), left(p->>'call_with',60),
    nullif(left(btrim(coalesce(p->>'phone','')), 40), ''),
    nullif(left(btrim(coalesce(p->>'booker_role','')), 40), ''), sa,
    nullif(left(btrim(coalesce(p->>'student_email','')), 200), ''), nullif(left(btrim(coalesce(p->>'guardian_name','')), 120), ''),
    nullif(left(btrim(coalesce(p->>'guardian_email','')), 200), ''), nullif(left(btrim(coalesce(p->>'guardian_phone','')), 40), ''),
    public.portal_clean_pronouns(p->>'pronouns'), public.portal_clean_nickname(p->>'nickname'),
    public.portal_clean_state(p->>'state'), public.portal_clean_city(p->>'city'));
  return tok;
end $function$;

create or replace function public.portal_claim_and_match(p_id uuid, p_start timestamp with time zone, p_weekly boolean DEFAULT false, p_meet text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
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
  if r.requested_tutor = auth.uid() then lvl := 'any'; end if;
  if lvl <> 'any' and tl is distinct from lvl then raise exception 'This booking is for a % tutor.', lower(lvl); end if;
  if r.fixed_time and r.wanted_at is not null then
    if r.wanted_at < now() then raise exception 'This session time has passed.'; end if;
    if p_start is null or abs(extract(epoch from (p_start - r.wanted_at))) > 60 then
      raise exception 'This family booked this exact time. Claim it at that time, or use Offer a different time.'; end if;
  end if;
  if p_start is null or p_start < now() - interval '30 minutes' or p_start > now() + interval '120 days' then
    raise exception 'Pick the date and time of the first session.'; end if;
  if not public.portal_before_test(p_start, r.test_date) then
    raise exception 'The student has a test on %. Pick a time on or before that day.', to_char(r.test_date, 'Mon FMDD'); end if;
  if m <> '' and (m !~ '^https://meet\.google\.com/[A-Za-z0-9-]+(\?[^\s]*)?$' or char_length(m) > 200) then
    raise exception 'That does not look like a Google Meet link. Leave it blank and Thinkr adds one.'; end if;
  pk := case when r.price_key = 'hw' then 'hw'
    when lvl = 'High school' then 'hs' when lvl = 'College' then 'college' when lvl = 'Graduate' then 'grad'
    else case tl when 'High school' then 'hs' when 'College' then 'college' when 'Graduate' then 'grad' end end;
  if pk is null then raise exception 'Your tutor level is missing from your profile. Ask Thinkr to add it.'; end if;
  mins := case when pk = 'hw' then 30 else least(240, greatest(60, coalesce(r.hours_requested, 1) * 60)) end;
  wk := pk <> 'hw' and coalesce(p_weekly, false) and not r.fixed_time;
  update public.session_requests
     set status = 'matched', claimed_by = auth.uid(), claimed_at = now(), claim_note = left(nullif(btrim(p_note), ''), 400),
         matched_at = now(), session_start = p_start, session_minutes = mins, weekly = wk,
         meet_link = coalesce(nullif(m, ''), r.meet_link), price_key = pk
   where id = r.id;
  return jsonb_build_object('price_key', pk, 'minutes', mins, 'weekly', wk,
    'paid', exists (select 1 from public.session_payments p where p.request_id = r.id));
end $function$;

-- Board with slot info. Open exact-time slots whose time has passed drop off the board.
create or replace function public.portal_board_v6()
returns table(id uuid, created_at timestamptz, request_type text, tutor_type text, student_grade text, course text,
  curriculum text, needs text, language text, availability text, preferred_time text, last_minute boolean, status text,
  mine boolean, claimed_at timestamptz, session_start timestamptz, session_minutes integer, weekly boolean, meet_link text,
  hours_requested integer, second_course text, auto boolean, price_key text, paid boolean, wanted_at timestamptz,
  test_date date, asked_me boolean, gold boolean, fixed_time boolean, slot_no integer, slot_count integer, booking_group uuid)
language sql stable security definer set search_path to ''
as $function$
  select b.*, coalesce(s.fixed_time, false), s.slot_no, s.slot_count, s.booking_group
  from public.portal_board_v5() b join public.session_requests s on s.id = b.id
  where not (b.status = 'open' and coalesce(s.fixed_time, false) and s.wanted_at < now())
  order by b.gold desc, b.last_minute desc, b.test_date nulls last, s.booking_group nulls last, s.slot_no nulls last, b.created_at;
$function$;
revoke all on function public.portal_board_v6() from public, anon;
grant execute on function public.portal_board_v6() to authenticated;

-- Tutor: offer a different time; the family approves or says no on their family page.
create or replace function public.portal_offer_new_time(p_id uuid, p_start timestamptz)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r record; lvl text; tl text;
begin
  if not public.portal_board_ready() then raise exception 'Finish your checklist before taking students.'; end if;
  select * into r from public.session_requests where id = p_id for update;
  if r.id is null or r.status <> 'open' then raise exception 'Another tutor just took this session, or it was closed.'; end if;
  if r.requested_tutor is not null and r.requested_tutor is distinct from auth.uid() then
    raise exception 'This family asked for a different tutor.'; end if;
  if r.suggestion_status in ('tutor','tutor_ok','family') then
    raise exception 'This one is already waiting on an answer.'; end if;
  if not public.portal_auto_claimable(r.request_type, r.tutor_type, r.price_key) then
    raise exception 'Thinkr sets this one up. Use Send to Thinkr instead.'; end if;
  lvl := public.portal_request_level(r.tutor_type, r.price_key);
  select t.level into tl from public.portal_tutors t where t.user_id = auth.uid();
  if r.requested_tutor = auth.uid() then lvl := 'any'; end if;
  if lvl <> 'any' and tl is distinct from lvl then raise exception 'This booking is for a % tutor.', lower(lvl); end if;
  if p_start is null or p_start < now() + interval '1 hour' or p_start > now() + interval '120 days' then
    raise exception 'Pick a new time at least an hour from now.'; end if;
  if r.wanted_at is not null and abs(extract(epoch from (p_start - r.wanted_at))) <= 60 then
    raise exception 'That is the time the family picked. Use Claim instead.'; end if;
  if not public.portal_before_test(p_start, r.test_date) then
    raise exception 'The student has a test on %. Pick a time on or before that day.', to_char(r.test_date, 'Mon FMDD'); end if;
  if r.price_key is distinct from 'hw' and public.portal_level_key(tl) is null then
    raise exception 'Your tutor level is missing from your profile. Ask Thinkr to add it.'; end if;
  update public.session_requests
     set suggested_tutor = auth.uid(), suggested_start = p_start, suggested_meet = null,
         suggestion_status = 'family', suggestion_at = now()
   where id = r.id;
  return jsonb_build_object('ok', true, 'id', r.id);
end $function$;
revoke all on function public.portal_offer_new_time(uuid, timestamptz) from public, anon;
grant execute on function public.portal_offer_new_time(uuid, timestamptz) to authenticated;

-- Admin: assign a tutor straight to a booking.
create or replace function public.portal_admin_assign(p_id uuid, p_tutor uuid, p_start timestamptz default null)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r record; t record; pk text; st timestamptz;
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  select * into r from public.session_requests where id = p_id for update;
  if r.id is null or r.status <> 'open' then raise exception 'This booking is not open anymore.'; end if;
  select user_id, first_name, level into t from public.portal_tutors where user_id = p_tutor and active;
  if t.user_id is null then raise exception 'Pick an active tutor.'; end if;
  pk := case when r.price_key = 'hw' then 'hw' else public.portal_level_key(t.level) end;
  if pk is null then raise exception 'That tutor has no level on their profile yet.'; end if;
  st := coalesce(p_start, r.wanted_at);
  if st is null then raise exception 'Pick the session time.'; end if;
  update public.session_requests
     set status = 'matched', claimed_by = t.user_id, claimed_at = now(), matched_at = now(), session_start = st,
         price_key = pk, weekly = false, requested_tutor = t.user_id,
         session_minutes = case when pk = 'hw' then 30 else least(240, greatest(60, coalesce(r.hours_requested, 1) * 60)) end,
         suggestion_status = case when r.suggestion_status is null then null else 'approved' end
   where id = r.id;
  return jsonb_build_object('ok', true, 'id', r.id, 'tutor', t.first_name);
end $function$;
revoke all on function public.portal_admin_assign(uuid, uuid, timestamptz) from public, anon;
grant execute on function public.portal_admin_assign(uuid, uuid, timestamptz) to authenticated;

-- No-shows: a tutor who claims and doesn't teach loses 15% of that session's pay from the next payout.
create table if not exists public.tutor_no_shows (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.session_requests(id) on delete cascade,
  session_no integer not null default 1,
  tutor_id uuid not null,
  cents integer not null check (cents >= 0),
  marked_at timestamptz not null default now(),
  applied_at timestamptz,
  unique (request_id, session_no)
);
alter table public.tutor_no_shows enable row level security;
revoke all on table public.tutor_no_shows from anon, authenticated;

create or replace function public.portal_admin_no_show(p_request uuid, p_on boolean, p_session_no integer default 1)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r record; pay int; c int;
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  if not coalesce(p_on, false) then
    delete from public.tutor_no_shows where request_id = p_request and session_no = coalesce(p_session_no, 1) and applied_at is null;
    return jsonb_build_object('ok', true, 'on', false);
  end if;
  select * into r from public.session_requests where id = p_request;
  if r.id is null or r.claimed_by is null then raise exception 'No tutor is on this session.'; end if;
  select greatest(0, p.tutor_share_cents - coalesce(p.amb_cut_cents, 0)) into pay
    from public.session_payments p where p.request_id = r.id order by p.paid_at limit 1;
  if pay is null then
    pay := public.portal_tutor_cents_at(coalesce(r.price_key, 'hs'), coalesce(r.session_minutes, 60), 1,
      public.portal_tutor_sessions_done(r.claimed_by) + 1);
  end if;
  c := round(coalesce(pay, 0) * 0.15);
  insert into public.tutor_no_shows (request_id, session_no, tutor_id, cents)
    values (r.id, coalesce(p_session_no, 1), r.claimed_by, c)
    on conflict (request_id, session_no) do nothing;
  return jsonb_build_object('ok', true, 'on', true, 'cents', c);
end $function$;
revoke all on function public.portal_admin_no_show(uuid, boolean, integer) from public, anon;
grant execute on function public.portal_admin_no_show(uuid, boolean, integer) to authenticated;

create or replace function public.portal_admin_no_shows()
 returns table(request_id uuid, session_no integer, tutor_id uuid, cents integer, marked_at timestamptz, applied_at timestamptz)
 language plpgsql stable security definer set search_path to ''
as $function$
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  return query select n.request_id, n.session_no, n.tutor_id, n.cents, n.marked_at, n.applied_at
    from public.tutor_no_shows n where n.applied_at is null or n.applied_at > now() - interval '120 days'
    order by n.marked_at desc;
end $function$;
revoke all on function public.portal_admin_no_shows() from public, anon;
grant execute on function public.portal_admin_no_shows() to authenticated;

create or replace function public.portal_admin_apply_no_shows(p_tutor uuid)
 returns integer language plpgsql security definer set search_path to ''
as $function$
declare c int;
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  update public.tutor_no_shows set applied_at = now() where tutor_id = p_tutor and applied_at is null;
  get diagnostics c = row_count;
  return c;
end $function$;
revoke all on function public.portal_admin_apply_no_shows(uuid) from public, anon;
grant execute on function public.portal_admin_apply_no_shows(uuid) to authenticated;

create or replace function public.portal_my_no_shows()
 returns table(request_id uuid, course text, session_start timestamptz, cents integer, marked_at timestamptz, applied_at timestamptz)
 language sql stable security definer set search_path to ''
as $function$
  select n.request_id, s.course, s.session_start, n.cents, n.marked_at, n.applied_at
  from public.tutor_no_shows n join public.session_requests s on s.id = n.request_id
  where n.tutor_id = auth.uid() order by n.marked_at desc;
$function$;
revoke all on function public.portal_my_no_shows() from public, anon;
grant execute on function public.portal_my_no_shows() to authenticated;

-- A guardian agrees once for the whole booking.
create or replace function public.portal_guardian_consent(p_token text, p_name text)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
declare n text := left(btrim(coalesce(p_name, '')), 120); c record;
begin
  if char_length(coalesce(p_token, '')) <> 48 or char_length(n) < 3 then return false; end if;
  update public.session_request_contacts
    set guardian_consent_at = coalesce(guardian_consent_at, now()), guardian_consent_name = coalesce(guardian_consent_name, n)
    where guardian_token = p_token;
  if not found then return false; end if;
  select k.guardian_email, s.booking_group into c
    from public.session_request_contacts k join public.session_requests s on s.id = k.request_id
   where k.guardian_token = p_token limit 1;
  if c.booking_group is not null and c.guardian_email is not null then
    update public.session_request_contacts k
       set guardian_consent_at = coalesce(k.guardian_consent_at, now()), guardian_consent_name = coalesce(k.guardian_consent_name, n)
      from public.session_requests s
     where s.id = k.request_id and s.booking_group = c.booking_group
       and lower(k.guardian_email) = lower(c.guardian_email);
  end if;
  return true;
end $function$;
