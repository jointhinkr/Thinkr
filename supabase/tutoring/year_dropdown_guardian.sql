-- Dec 3, 2026: tutor applications keep the parent or guardian's name and email (applicants
-- under 18 only), so Admin can copy them onto the tutor's login, and the grade or year
-- field is now a dropdown (Freshman, Sophomore, Junior, Senior for high school, and so on).

alter table public.tutor_applications
  add column if not exists guardian_name text,
  add column if not exists guardian_email text;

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
begin
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(e) > 200 then return; end if;
  if ph !~ '^applications/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|heic|heif)$' then ph := null; end if;
  if ge !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(ge) > 200 then ge := null; end if;
  insert into public.tutor_applications (email, name, level, school, grade_year, under_18, guardian_name, guardian_email,
    courses, languages, teach_classes,
    availability, profile_name, profile_headline, profile_bio, profile_experience, photo_path, wants_ambassador, ambassador_bio,
    ambassador_why, ambassador_phone, ambassador_quota_ack)
  values (e, left(trim(coalesce(p->>'name','')),80), left(trim(coalesce(p->>'level','')),40), left(trim(coalesce(p->>'school','')),120),
    left(trim(coalesce(p->>'grade_year','')),60), minor,
    case when minor then nullif(left(trim(coalesce(p->>'guardian_name','')),80), '') end,
    case when minor then ge end,
    left(trim(coalesce(p->>'courses','')),2000), left(trim(coalesce(p->>'languages','')),200), left(trim(coalesce(p->>'classes','')),60),
    left(trim(coalesce(p->>'availability','')),1000), left(trim(coalesce(p->>'profile_name','')),40), left(trim(coalesce(p->>'profile_headline','')),90),
    left(trim(coalesce(p->>'profile_bio','')),600), left(trim(coalesce(p->>'profile_experience','')),400), ph,
    wa, case when wa then nullif(left(trim(coalesce(p->>'ambassador_bio','')),500), '') end,
    case when wa then nullif(left(trim(coalesce(p->>'ambassador_why','')),1500), '') end,
    case when wa then nullif(left(trim(coalesce(p->>'ambassador_phone','')),40), '') end,
    case when wa then lower(trim(coalesce(p->>'ambassador_quota_ack',''))) in ('yes','true','on') end);
end $function$;
