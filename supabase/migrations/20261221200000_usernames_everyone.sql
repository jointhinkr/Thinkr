-- Usernames for everyone (Dec 21, 2026, step 1 of the Arena/Think Tanks build).
-- Students and families pick one at their next login (portal or Vault). Tutors pick one on the application,
-- and it's filled in for them at their first login.

alter table public.tutor_applications add column if not exists requested_username text;

-- Anyone (signed in or not) can check a name while typing it on the application.
create or replace function public.public_username_available(p text)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $f$
declare u text;
begin
  begin u := public.thinkr_username_clean(p);
  exception when others then return jsonb_build_object('ok', false, 'reason', sqlerrm); end;
  if exists (select 1 from public.thinkr_usernames where lower(username) = u)
    then return jsonb_build_object('ok', false, 'reason', 'Someone already has @' || u || '.'); end if;
  return jsonb_build_object('ok', true, 'username', u);
end $f$;
revoke all on function public.public_username_available(text) from public;
grant execute on function public.public_username_available(text) to anon, authenticated;

-- Everyone who is signed in needs a username now, except admin-only logins.
create or replace function public.portal_username_needed()
 returns boolean language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid();
begin
  if uid is null then return false; end if;
  if exists (select 1 from public.thinkr_usernames where user_id = uid) then return false; end if;
  if public.is_portal_admin()
     and not exists (select 1 from public.portal_tutors where user_id = uid and active)
     and not exists (select 1 from public.portal_ambassadors where user_id = uid and active) then return false; end if;
  return true;
end $f$;

-- The name a tutor asked for on their application, if nobody has taken it since.
create or replace function public.portal_my_requested_username()
 returns text language plpgsql stable security definer set search_path to ''
as $f$
declare e text; u text;
begin
  select lower(email) into e from auth.users where id = auth.uid();
  if e is null then return null; end if;
  select requested_username into u from public.tutor_applications
   where lower(email) = e and requested_username is not null order by created_at desc limit 1;
  if u is null or exists (select 1 from public.thinkr_usernames where lower(username) = lower(u) and user_id <> auth.uid()) then return null; end if;
  return u;
end $f$;
revoke all on function public.portal_my_requested_username() from public, anon;
grant execute on function public.portal_my_requested_username() to authenticated;

-- Admin list: tutors, ambassadors, and now students and families who have picked one.
create or replace function public.portal_admin_usernames()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('role', x.role, 'name', x.name, 'email', x.email, 'username', n.username, 'since', n.created_at)
                  order by x.o, n.username nulls first, x.name), '[]'::jsonb)
    from (select distinct on (uid) uid, role, name, email, o from (
            select t.user_id uid, 'Tutor' role, coalesce(nullif(trim(t.full_name),''), t.email) name, t.email, 1 o from public.portal_tutors t where t.active
            union all
            select a.user_id, 'Ambassador', coalesce(nullif(trim(a.full_name),''), a.email), a.email, 2 from public.portal_ambassadors a where a.active and a.user_id is not null
            union all
            select u.id, 'Student or family', u.email, u.email, 3 from public.thinkr_usernames n2 join auth.users u on u.id = n2.user_id
          ) y order by uid, o) x
    left join public.thinkr_usernames n on n.user_id = x.uid);
end $f$;

-- The application now asks for a username (saved so it can be filled in at their first login).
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
        un text;
begin
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(e) > 200 then return; end if;
  if ph !~ '^applications/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|heic|heif)$' then ph := null; end if;
  if ge !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(ge) > 200 then ge := null; end if;
  begin
    if coalesce(p->>'birthday','') ~ '^\d{4}-\d\d-\d\d$' then bd := public.portal_birthday_ok((p->>'birthday')::date); end if;
  exception when others then bd := null; end;
  begin un := public.thinkr_username_clean(p->>'username'); exception when others then un := null; end;
  insert into public.tutor_applications (email, name, phone, level, school, grade_year, under_18, guardian_name, guardian_email,
    courses, languages, teach_classes,
    availability, profile_name, profile_headline, profile_bio, profile_experience, photo_path, wants_ambassador, ambassador_bio,
    ambassador_why, ambassador_phone, ambassador_quota_ack, no_contact_ack, birthday, heard_from, heard_other, pronouns, nickname, state, city, requested_username)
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
    hf, case when hf = 'Other' then nullif(left(trim(coalesce(p->>'heard_other','')), 80), '') end,
    public.portal_clean_pronouns(p->>'pronouns'), public.portal_clean_nickname(p->>'nickname'),
    public.portal_clean_state(p->>'state'), public.portal_clean_city(p->>'city'), un);
end $function$;
