-- Phone numbers and tutor alerts (Dec 4, 2026).
-- Cami: phone numbers are required on applications, bookings and every login, and phone numbers
-- and emails are seen only by her and admin. Phones live in admin-only tables; the only ways in
-- for anyone else are "save my own phone" and "do I have one on file" (yes or no).

alter table public.session_request_contacts add column if not exists phone text;
alter table public.tutor_applications add column if not exists phone text;
alter table public.session_requests add column if not exists tutors_alerted_at timestamptz;

-- A phone counts when it has 10 to 15 digits (US numbers with area code, or international).
create or replace function public.portal_phone_ok(p text) returns text
language sql immutable set search_path = '' as $$
  select case when length(regexp_replace(coalesce(p, ''), '\D', '', 'g')) between 10 and 15 then left(btrim(p), 40) end
$$;

-- Phones for logins that aren't a tutor or ambassador row (students and families), and a copy for everyone.
create table if not exists public.account_phones (
  user_id uuid primary key references auth.users(id) on delete cascade,
  phone text not null,
  updated_at timestamptz not null default now()
);
alter table public.account_phones enable row level security;
revoke all on public.account_phones from anon, authenticated;
grant select, insert, update, delete on public.account_phones to authenticated;
drop policy if exists "admin all account phones" on public.account_phones;
create policy "admin all account phones" on public.account_phones for all to authenticated
  using ((select public.is_portal_admin())) with check ((select public.is_portal_admin()));

-- Yes or no: does the signed-in person have a phone on file? Admin always counts as yes.
create or replace function public.portal_phone_on_file() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    public.is_portal_admin()
    or exists (select 1 from public.account_phones a where a.user_id = auth.uid())
    or exists (select 1 from public.portal_tutors t where t.user_id = auth.uid() and public.portal_phone_ok(t.phone) is not null)
    or exists (select 1 from public.portal_ambassadors m where m.user_id = auth.uid() and public.portal_phone_ok(m.phone) is not null)
    or exists (select 1 from public.session_request_contacts c
               where public.portal_phone_ok(c.phone) is not null and coalesce(auth.jwt() ->> 'email', '') <> ''
                 and lower(btrim(c.email)) = lower(btrim(auth.jwt() ->> 'email'))));
$$;
revoke all on function public.portal_phone_on_file() from public, anon;
grant execute on function public.portal_phone_on_file() to authenticated;

-- Saves the signed-in person's own phone. It never reads anyone's phone back.
create or replace function public.portal_set_my_phone(p_phone text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare ph text := public.portal_phone_ok(p_phone); uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Please sign in first.'; end if;
  if ph is null then raise exception 'Please enter your phone number with the area code.'; end if;
  insert into public.account_phones (user_id, phone) values (uid, ph)
    on conflict (user_id) do update set phone = excluded.phone, updated_at = now();
  update public.portal_tutors set phone = ph, updated_at = now() where user_id = uid;
  update public.portal_ambassadors set phone = ph, updated_at = now() where user_id = uid;
  return true;
end $$;
revoke all on function public.portal_set_my_phone(text) from public, anon;
grant execute on function public.portal_set_my_phone(text) to authenticated;

-- Admin only: everyone's phone, for adding people to the Thinkr WhatsApp groups.
create or replace function public.portal_admin_phones() returns jsonb
language sql stable security definer set search_path = '' as $$
  with rows as (
    select 'Tutor'::text as role, coalesce(nullif(btrim(t.full_name), ''), t.first_name) as name, lower(btrim(t.email)) as email,
      coalesce(public.portal_phone_ok(t.phone), (select a.phone from public.account_phones a where a.user_id = t.user_id)) as phone, t.updated_at as at
    from public.portal_tutors t where t.active
    union all
    select 'Ambassador', m.full_name, lower(btrim(m.email)),
      coalesce(public.portal_phone_ok(m.phone), (select a.phone from public.account_phones a where a.user_id = m.user_id)), m.updated_at
    from public.portal_ambassadors m where m.active
    union all
    select * from (select distinct on (lower(btrim(c.email))) 'Family'::text, c.parent_name, lower(btrim(c.email)), c.phone, r.created_at
      from public.session_request_contacts c join public.session_requests r on r.id = c.request_id
      where coalesce(btrim(c.email), '') <> '' and public.portal_phone_ok(c.phone) is not null
      order by lower(btrim(c.email)), r.created_at desc) f
    union all
    select 'Family', null, lower(u.email), a.phone, a.updated_at
    from public.account_phones a join auth.users u on u.id = a.user_id
    where not exists (select 1 from public.portal_tutors t where t.user_id = a.user_id)
      and not exists (select 1 from public.portal_ambassadors m where m.user_id = a.user_id)
      and not exists (select 1 from public.portal_admins d where d.user_id = a.user_id)
  ), one as (
    select distinct on (role, email) * from rows order by role, email, (phone is null), at desc
  )
  select case when public.is_portal_admin() then coalesce(jsonb_agg(jsonb_build_object(
    'role', role, 'name', name, 'email', email, 'phone', phone) order by role, (phone is null), name), '[]'::jsonb) end
  from one;
$$;
revoke all on function public.portal_admin_phones() from public, anon;
grant execute on function public.portal_admin_phones() to authenticated;

-- Site bookings: the family's phone goes with their contact details (admin only).
create or replace function public.portal_submit_request(p jsonb) returns text
language plpgsql security definer set search_path = '' as $function$
declare rid uuid; tok text; c text := left(trim(coalesce(p->>'course','')), 120);
  hw boolean := coalesce(p->>'hours','') = '0.5';
  h int := case when coalesce(p->>'hours','') ~ '^[1-4]$' then (p->>'hours')::int else 1 end;
  c2 text := nullif(left(trim(coalesce(p->>'second_course','')), 120), '');
begin
  if c = '' then raise exception 'course required'; end if;
  if h = 1 then c2 := null; end if;
  insert into public.session_requests (source, request_type, tutor_type, student_grade, course, curriculum, needs, language,
    availability, preferred_time, last_minute, hours_requested, second_course, session_minutes)
  values ('site', left(p->>'request_type',60), left(p->>'tutor_type',80), left(p->>'student_grade',40), c,
    left(p->>'curriculum',40), left(p->>'needs',1200), left(p->>'language',40), left(p->>'availability',200),
    left(p->>'preferred_time',160), coalesce(p->>'last_minute','') in ('yes','true','on'), h, c2, case when hw then 30 end)
  returning id, family_token into rid, tok;
  insert into public.session_request_contacts (request_id, parent_name, email, student_first_name, call_with, phone)
  values (rid, left(p->>'parent_name',120), left(p->>'email',200), left(p->>'student_first_name',60), left(p->>'call_with',60),
    nullif(left(btrim(coalesce(p->>'phone','')), 40), ''));
  return tok;
end $function$;

-- Tutor applications: the applicant's phone (required on the form).
create or replace function public.submit_tutor_application(p jsonb) returns void
language plpgsql security definer set search_path = '' as $function$
declare e text := lower(trim(coalesce(p->>'email','')));
        ph text := trim(coalesce(p->>'photo_path',''));
        t text := left(trim(coalesce(p->>'age_group','')), 20);
        wa boolean := lower(trim(coalesce(p->>'wants_ambassador',''))) in ('yes','true','on');
        minor boolean := case when t = '' then null else t <> '18 or older' end;
        ge text := lower(trim(coalesce(p->>'guardian_email','')));
begin
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(e) > 200 then return; end if;
  if ph !~ '^applications/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|heic|heif)$' then ph := null; end if;
  if ge !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(ge) > 200 then ge := null; end if;
  insert into public.tutor_applications (email, name, phone, level, school, grade_year, under_18, guardian_name, guardian_email,
    courses, languages, teach_classes,
    availability, profile_name, profile_headline, profile_bio, profile_experience, photo_path, wants_ambassador, ambassador_bio,
    ambassador_why, ambassador_phone, ambassador_quota_ack, no_contact_ack)
  values (e, left(trim(coalesce(p->>'name','')),80), nullif(left(trim(coalesce(p->>'phone','')),40), ''),
    left(trim(coalesce(p->>'level','')),40), left(trim(coalesce(p->>'school','')),120),
    left(trim(coalesce(p->>'grade_year','')),60), minor,
    case when minor then nullif(left(trim(coalesce(p->>'guardian_name','')),80), '') end,
    case when minor then ge end,
    left(trim(coalesce(p->>'courses','')),2000), left(trim(coalesce(p->>'languages','')),200), left(trim(coalesce(p->>'classes','')),60),
    left(trim(coalesce(p->>'availability','')),1000), left(trim(coalesce(p->>'profile_name','')),40), left(trim(coalesce(p->>'profile_headline','')),90),
    left(trim(coalesce(p->>'profile_bio','')),600), left(trim(coalesce(p->>'profile_experience','')),400), ph,
    wa, case when wa then nullif(left(trim(coalesce(p->>'ambassador_bio','')),500), '') end,
    case when wa then nullif(left(trim(coalesce(p->>'ambassador_why','')),1500), '') end,
    case when wa then coalesce(nullif(left(trim(coalesce(p->>'ambassador_phone','')),40), ''), nullif(left(trim(coalesce(p->>'phone','')),40), '')) end,
    case when wa then lower(trim(coalesce(p->>'ambassador_quota_ack',''))) in ('yes','true','on') end,
    lower(trim(coalesce(p->>'no_contact',''))) in ('yes','true','on'));
end $function$;

-- Our tutors is only in the portal (Dec 3), so the ranked list is for signed-in people only, like the old one.
revoke execute on function public.public_tutor_cards_ranked() from anon, public;
grant execute on function public.public_tutor_cards_ranked() to authenticated;
