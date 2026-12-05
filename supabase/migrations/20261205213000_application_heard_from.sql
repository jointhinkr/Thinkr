-- Dec 5, 2026 (Cami's ask): optional "How did you hear about Thinkr?" on the tutor application.
alter table public.tutor_applications add column if not exists heard_from text;
alter table public.tutor_applications add column if not exists heard_other text;

CREATE OR REPLACE FUNCTION public.submit_tutor_application(p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e text := lower(trim(coalesce(p->>'email','')));
        ph text := trim(coalesce(p->>'photo_path',''));
        t text := left(trim(coalesce(p->>'age_group','')), 20);
        wa boolean := lower(trim(coalesce(p->>'wants_ambassador',''))) in ('yes','true','on');
        minor boolean := case when t = '' then null else t <> '18 or older' end;
        ge text := lower(trim(coalesce(p->>'guardian_email','')));
        hf text := nullif(left(trim(coalesce(p->>'heard_from','')), 60), '');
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
    ambassador_why, ambassador_phone, ambassador_quota_ack, no_contact_ack, birthday, heard_from, heard_other)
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
    lower(trim(coalesce(p->>'no_contact',''))) in ('yes','true','on'), bd,
    hf, case when hf = 'Other' then nullif(left(trim(coalesce(p->>'heard_other','')), 80), '') end);
end $function$;
