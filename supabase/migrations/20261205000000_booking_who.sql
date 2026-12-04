-- Dec 4, 2026: Book now asks "Are you a student or a parent?". Students say if they are under 18,
-- and students under 18 give a parent or guardian's name, email and phone. The student's own email
-- is asked too. All of it is kept with the other contact details, which only admins can read
-- (policy "admin all contacts"). Tutors never see these columns.

alter table public.session_request_contacts
  add column if not exists booker_role text,
  add column if not exists student_age text,
  add column if not exists student_email text,
  add column if not exists guardian_name text,
  add column if not exists guardian_email text,
  add column if not exists guardian_phone text;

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
  insert into public.session_request_contacts (request_id, parent_name, email, student_first_name, call_with, phone,
    booker_role, student_age, student_email, guardian_name, guardian_email, guardian_phone)
  values (rid, left(p->>'parent_name',120), left(p->>'email',200), left(p->>'student_first_name',60), left(p->>'call_with',60),
    nullif(left(btrim(coalesce(p->>'phone','')), 40), ''),
    nullif(left(btrim(coalesce(p->>'booker_role','')), 40), ''), nullif(left(btrim(coalesce(p->>'student_age','')), 20), ''),
    nullif(left(btrim(coalesce(p->>'student_email','')), 200), ''), nullif(left(btrim(coalesce(p->>'guardian_name','')), 120), ''),
    nullif(left(btrim(coalesce(p->>'guardian_email','')), 200), ''), nullif(left(btrim(coalesce(p->>'guardian_phone','')), 40), ''));
  return tok;
end $function$;
