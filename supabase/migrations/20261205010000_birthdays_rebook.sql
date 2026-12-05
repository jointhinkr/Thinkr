-- Dec 4, 2026 (Cami): tutors must give their birthday. It's asked on the tutor application and, for tutors
-- who already have a login, at their next login (like the phone number). Only admins can read it:
-- portal_tutors is readable by admins and by the tutor's own row only, tutor_applications by admins only,
-- and no public card or family RPC returns it.
-- Also: portal_my_family returns the first name and id of the tutor who took each booking (both already
-- shown in Our tutors), so a family can book their next session with the same tutor from the portal.

alter table public.tutor_applications add column if not exists birthday date;
alter table public.portal_tutors add column if not exists birthday date;

-- A birthday counts if the person is between 13 and 100 years old.
create or replace function public.portal_birthday_ok(d date)
 returns date language sql immutable set search_path to ''
as $function$
  select case when d is not null and d <= (current_date - interval '13 years')::date
                   and d >= (current_date - interval '100 years')::date then d end;
$function$;

create or replace function public.submit_tutor_application(p jsonb)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare e text := lower(trim(coalesce(p->>'email','')));
        ph text := trim(coalesce(p->>'photo_path',''));
        t text := left(trim(coalesce(p->>'age_group','')), 20);
        wa boolean := lower(trim(coalesce(p->>'wants_ambassador',''))) in ('yes','true','on');
        minor boolean := case when t = '' then null else t <> '18 or older' end;
        ge text := lower(trim(coalesce(p->>'guardian_email','')));
        bd date;
begin
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(e) > 200 then return; end if;
  if ph !~ '^applications/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|heic|heif)$' then ph := null; end if;
  if ge !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(ge) > 200 then ge := null; end if;
  begin
    if coalesce(p->>'birthday','') ~ '^\d{4}-\d\d-\d\d$' then bd := public.portal_birthday_ok((p->>'birthday')::date); end if;
  exception when others then bd := null; end;
  insert into public.tutor_applications (email, name, phone, level, school, grade_year, under_18, guardian_name, guardian_email,
    courses, languages, teach_classes,
    availability, profile_name, profile_headline, profile_bio, profile_experience, photo_path, wants_ambassador, ambassador_bio,
    ambassador_why, ambassador_phone, ambassador_quota_ack, no_contact_ack, birthday)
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
    lower(trim(coalesce(p->>'no_contact',''))) in ('yes','true','on'), bd);
end $function$;

-- True unless the caller is an active tutor with no birthday on file. If their application has one, it's copied over.
create or replace function public.portal_birthday_on_file()
 returns boolean language plpgsql security definer set search_path to ''
as $function$
declare uid uuid := auth.uid(); tr public.portal_tutors%rowtype; bd date;
begin
  if uid is null then return false; end if;
  if public.is_portal_admin() then return true; end if;
  select * into tr from public.portal_tutors where user_id = uid and active;
  if not found or tr.birthday is not null then return true; end if;
  select a.birthday into bd from public.tutor_applications a
   where a.birthday is not null and lower(trim(a.email)) = lower(trim(coalesce(tr.email, auth.jwt() ->> 'email', '')))
   order by a.created_at desc limit 1;
  if bd is not null then
    update public.portal_tutors set birthday = bd, updated_at = now() where user_id = uid;
    return true;
  end if;
  return false;
end $function$;

create or replace function public.portal_set_my_birthday(p_birthday date)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
declare uid uuid := auth.uid(); bd date := public.portal_birthday_ok(p_birthday);
begin
  if uid is null then raise exception 'Please sign in first.'; end if;
  if bd is null then raise exception 'Please enter your real birthday.'; end if;
  update public.portal_tutors set birthday = bd, updated_at = now() where user_id = uid;
  if not found then raise exception 'Only tutors are asked for a birthday.'; end if;
  return true;
end $function$;

-- Admin list: every active tutor and their birthday (from their login, or their application if not copied yet).
create or replace function public.portal_admin_birthdays()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'email', x.email, 'birthday', x.bd) order by x.bd nulls first, x.name), '[]'::jsonb)
    from (select coalesce(nullif(trim(t.full_name), ''), nullif(trim(t.first_name), ''), t.email) as name, t.email,
            coalesce(t.birthday, (select a.birthday from public.tutor_applications a where a.birthday is not null
              and lower(trim(a.email)) = lower(trim(t.email)) order by a.created_at desc limit 1)) as bd
          from public.portal_tutors t where t.active) x);
end $function$;

create or replace function public.portal_my_family()
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
      'token', r.family_token, 'course', r.course, 'second_course', r.second_course, 'status', r.status,
      'student_first_name', c.student_first_name, 'created_at', r.created_at, 'session_start', r.session_start,
      'tutor_first_name', t.first_name, 'tutor_id', t.user_id, 'tutor_level', t.level)
    order by r.created_at desc), '[]'::jsonb)
  from public.session_requests r join public.session_request_contacts c on c.request_id = r.id
  left join public.portal_tutors t on t.user_id = r.claimed_by and t.active and t.published
  where r.status <> 'closed' and r.family_token is not null
    and nullif(lower(trim(auth.jwt() ->> 'email')), '') is not null
    and lower(trim(c.email)) = lower(trim(auth.jwt() ->> 'email'));
$function$;

revoke all on function public.portal_birthday_on_file() from public, anon;
revoke all on function public.portal_set_my_birthday(date) from public, anon;
revoke all on function public.portal_admin_birthdays() from public, anon;
grant execute on function public.portal_birthday_on_file() to authenticated;
grant execute on function public.portal_set_my_birthday(date) to authenticated;
grant execute on function public.portal_admin_birthdays() to authenticated;
