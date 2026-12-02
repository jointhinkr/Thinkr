-- Ambassador applications (Dec 2, 2026, Cami): a photo, a two-sentence bio, why they should be one
-- of the 1 to 2 ambassadors from their school, a phone number only Admin sees, and a ticked
-- acknowledgement of the monthly quota (at least 3 tutors and 3 families a month).
-- Applications from the public Ambassadors page land here. Tutor applicants who also want to be
-- ambassadors keep using tutor_applications, with the same extra fields.

create table if not exists public.ambassador_applications (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  email text not null,
  name text not null,
  phone text,
  school text,
  grade text,
  bio text,
  why text,
  photo_path text,
  quota_ack boolean not null default false,
  decided_at timestamptz,
  approved boolean
);
alter table public.ambassador_applications enable row level security;
drop policy if exists "admin all ambassador applications" on public.ambassador_applications;
create policy "admin all ambassador applications" on public.ambassador_applications for all to authenticated
  using ((select public.is_portal_admin())) with check ((select public.is_portal_admin()));

alter table public.tutor_applications add column if not exists ambassador_why text;
alter table public.tutor_applications add column if not exists ambassador_phone text;
alter table public.tutor_applications add column if not exists ambassador_quota_ack boolean;

alter table public.portal_ambassadors add column if not exists phone text;         -- Admin only, never shown on the site
alter table public.portal_ambassadors add column if not exists why text;
alter table public.portal_ambassadors add column if not exists photo_path text;    -- tutor-applications bucket, private
alter table public.portal_ambassadors add column if not exists quota_ack_at timestamptz;
alter table public.portal_ambassadors add column if not exists signup_id uuid;

-- The site's form posts here through the Netlify function with the public key. Insert only.
create or replace function public.submit_ambassador_application(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare e text := lower(trim(coalesce(p->>'email','')));
        ph text := trim(coalesce(p->>'photo_path',''));
        nm text := left(trim(coalesce(p->>'name','')), 80);
begin
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(e) > 200 or nm = '' then return; end if;
  if ph !~ '^applications/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|heic|heif)$' then ph := null; end if;
  insert into public.ambassador_applications (email, name, phone, school, grade, bio, why, photo_path, quota_ack)
  values (e, nm, nullif(left(trim(coalesce(p->>'phone','')), 40), ''), nullif(left(trim(coalesce(p->>'school','')), 120), ''),
    nullif(left(trim(coalesce(p->>'grade','')), 60), ''), nullif(left(trim(coalesce(p->>'bio','')), 500), ''),
    nullif(left(trim(coalesce(p->>'why','')), 1500), ''), ph,
    lower(trim(coalesce(p->>'quota_ack',''))) in ('yes','true','on'));
end $$;
revoke all on function public.submit_ambassador_application(jsonb) from public;
grant execute on function public.submit_ambassador_application(jsonb) to anon, authenticated;

-- Tutor applications: the ambassador part now has the same fields as the public form.
create or replace function public.submit_tutor_application(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare e text := lower(trim(coalesce(p->>'email','')));
        ph text := trim(coalesce(p->>'photo_path',''));
        t text := left(trim(coalesce(p->>'age_group','')), 20);
        wa boolean := lower(trim(coalesce(p->>'wants_ambassador',''))) in ('yes','true','on');
begin
  if e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(e) > 200 then return; end if;
  if ph !~ '^applications/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|heic|heif)$' then ph := null; end if;
  insert into public.tutor_applications (email, name, level, school, grade_year, under_18, courses, languages, teach_classes,
    availability, profile_name, profile_headline, profile_bio, profile_experience, photo_path, wants_ambassador, ambassador_bio,
    ambassador_why, ambassador_phone, ambassador_quota_ack)
  values (e, left(trim(coalesce(p->>'name','')),80), left(trim(coalesce(p->>'level','')),40), left(trim(coalesce(p->>'school','')),120),
    left(trim(coalesce(p->>'grade_year','')),60), case when t = '' then null else t <> '18 or older' end,
    left(trim(coalesce(p->>'courses','')),2000), left(trim(coalesce(p->>'languages','')),200), left(trim(coalesce(p->>'classes','')),60),
    left(trim(coalesce(p->>'availability','')),1000), left(trim(coalesce(p->>'profile_name','')),40), left(trim(coalesce(p->>'profile_headline','')),90),
    left(trim(coalesce(p->>'profile_bio','')),600), left(trim(coalesce(p->>'profile_experience','')),400), ph,
    wa, case when wa then nullif(left(trim(coalesce(p->>'ambassador_bio','')),500), '') end,
    case when wa then nullif(left(trim(coalesce(p->>'ambassador_why','')),1500), '') end,
    case when wa then nullif(left(trim(coalesce(p->>'ambassador_phone','')),40), '') end,
    case when wa then lower(trim(coalesce(p->>'ambassador_quota_ack',''))) in ('yes','true','on') end);
end $$;

create or replace function public.amb_summary(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  a record; keys text[]; fam jsonb; tut jsonb; n_fam int; fam_cents int; tut_cents int; months jsonb;
  tz constant text := 'America/New_York';
begin
  select * into a from public.portal_ambassadors where id = p_id;
  if a.id is null then return null; end if;
  select coalesce(array_agg(distinct k), '{}') into keys from (
    select public.amb_norm(x) k from unnest(array_append(a.names, a.full_name)) x) s
  where k <> '' and position(' ' in k) > 0;

  with refs as (
    select r.* from public.ambassador_referrals r where public.amb_norm(r.ambassador) = any(keys) and r.kind = 'family'
  ), st as (
    select r.created_at, nullif(split_part(btrim(r.person), ' ', 1), '') as first,
      (select q.id from public.session_request_contacts c join public.session_requests q on q.id = c.request_id
        where r.person_email <> '' and lower(c.email) = lower(r.person_email) order by q.created_at limit 1) as req
    from refs r
  )
  select count(*)::int, coalesce(jsonb_agg(jsonb_build_object(
      'name', coalesce(st.first, 'A family'), 'named_at', st.created_at,
      'status', case when st.req is not null and exists (select 1 from public.session_payments p where p.request_id = st.req) then 'first_session'
                     when st.req is not null and exists (select 1 from public.session_requests q where q.id = st.req and q.status = 'matched') then 'matched'
                     else 'booked' end)
    order by st.created_at desc), '[]'::jsonb)
  into n_fam, fam from st;

  with refs as (
    select r.* from public.ambassador_referrals r where public.amb_norm(r.ambassador) = any(keys) and r.kind = 'tutor'
  ), u as (
    select r.person, r.created_at, t.user_id as tid, t.active as t_active,
      (select p.amount_cents from public.session_payments p where p.tutor_id = t.user_id order by p.paid_at limit 1) as first_amount,
      (select q.price_key from public.session_payments p join public.session_requests q on q.id = p.request_id
        where p.tutor_id = t.user_id order by p.paid_at limit 1) as first_key,
      (select coalesce(q.session_minutes, 60) from public.session_payments p join public.session_requests q on q.id = p.request_id
        where p.tutor_id = t.user_id order by p.paid_at limit 1) as first_mins
    from refs r left join public.portal_tutors t on r.person_email <> '' and lower(t.email) = lower(r.person_email)
  ), b as (
    select u.*, case when u.first_amount is not null then round(coalesce(case when public.portal_price_cents(u.first_key) > 0
      then public.portal_price_cents(u.first_key) * u.first_mins / 60.0 end, u.first_amount) * 0.38 * 0.10)::int end as bonus
    from u
  )
  select coalesce(sum(coalesce(b.bonus, 0)), 0)::int, coalesce(jsonb_agg(jsonb_build_object(
      'name', coalesce(nullif(split_part(btrim(b.person), ' ', 1), ''), 'A tutor'), 'named_at', b.created_at,
      'status', case when b.first_amount is not null then 'first_session' when b.tid is not null and b.t_active then 'approved' else 'applied' end,
      'bonus_cents', b.bonus) order by b.created_at desc), '[]'::jsonb)
  into tut_cents, tut from b;

  -- Monthly quota (Cami, Dec 2): at least 3 families and 3 tutors a month name the ambassador.
  -- This month and the two before it, in Miami time.
  select coalesce(jsonb_agg(jsonb_build_object('month', to_char(m.s, 'YYYY-MM'), 'label', to_char(m.s, 'FMMonth YYYY'),
      'families', (select count(*) from public.ambassador_referrals r where r.kind = 'family' and public.amb_norm(r.ambassador) = any(keys)
        and r.created_at >= m.s at time zone tz and r.created_at < (m.s + interval '1 month') at time zone tz),
      'tutors', (select count(*) from public.ambassador_referrals r where r.kind = 'tutor' and public.amb_norm(r.ambassador) = any(keys)
        and r.created_at >= m.s at time zone tz and r.created_at < (m.s + interval '1 month') at time zone tz))
    order by m.s desc), '[]'::jsonb)
  into months
  from (select date_trunc('month', now() at time zone tz) - make_interval(months => g) as s from generate_series(0, 2) g) m;

  fam_cents := (n_fam / 10) * 1500;
  return jsonb_build_object(
    'families', fam, 'family_count', n_fam, 'family_bonus_cents', fam_cents, 'to_next', 10 - (n_fam % 10),
    'tutors', tut, 'tutor_bonus_cents', tut_cents, 'total_cents', fam_cents + tut_cents,
    'quota', jsonb_build_object('families', 3, 'tutors', 3, 'months', months, 'since', a.approved_at),
    'names', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select distinct x from unnest(array_prepend(a.full_name, a.names)) x where btrim(x) <> '') s));
end $$;
revoke all on function public.amb_summary(uuid) from public, anon, authenticated;

-- Admin list now includes the private application details.
create or replace function public.portal_admin_ambassadors()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', a.id, 'user_id', a.user_id, 'email', a.email, 'full_name', a.full_name, 'school', a.school, 'grade', a.grade,
      'bio', a.bio, 'why', a.why, 'phone', a.phone, 'photo_path', a.photo_path, 'quota_ack_at', a.quota_ack_at,
      'names', a.names, 'active', a.active, 'approved_at', a.approved_at,
      'tutor', exists (select 1 from public.portal_tutors t where t.active and (t.user_id = a.user_id or lower(t.email) = lower(a.email))),
      'has_login', a.user_id is not null or exists (select 1 from auth.users u where lower(u.email) = lower(a.email)),
      'summary', public.amb_summary(a.id)) order by a.active desc, a.full_name)
    from public.portal_ambassadors a), '[]'::jsonb);
end $$;

-- Approving the ambassador part of a tutor application also keeps the phone, why and photo.
create or replace function public.portal_decide_ambassador_application(p_app uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = public as $$
declare ap record; t record;
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  select * into ap from public.tutor_applications where id = p_app;
  if ap.id is null then raise exception 'Application not found.'; end if;
  update public.tutor_applications set ambassador_decided_at = now(), ambassador_approved = p_approve where id = p_app;
  if not p_approve then return; end if;
  select * into t from public.portal_tutors where lower(email) = lower(ap.email);
  if exists (select 1 from public.portal_ambassadors where lower(email) = lower(ap.email) or (t.user_id is not null and user_id = t.user_id)) then
    update public.portal_ambassadors set active = true, bio = coalesce(nullif(ap.ambassador_bio, ''), bio), user_id = coalesce(user_id, t.user_id),
      why = coalesce(nullif(ap.ambassador_why, ''), why), phone = coalesce(nullif(ap.ambassador_phone, ''), phone),
      photo_path = coalesce(ap.photo_path, photo_path), quota_ack_at = case when ap.ambassador_quota_ack then coalesce(quota_ack_at, ap.created_at) else quota_ack_at end,
      updated_at = now()
      where lower(email) = lower(ap.email) or (t.user_id is not null and user_id = t.user_id);
  else
    insert into public.portal_ambassadors (user_id, email, full_name, school, grade, bio, why, phone, photo_path, quota_ack_at, application_id)
    values (t.user_id, lower(ap.email), coalesce(nullif(ap.name, ''), ap.email), nullif(ap.school, ''), nullif(ap.grade_year, ''),
      nullif(ap.ambassador_bio, ''), nullif(ap.ambassador_why, ''), nullif(ap.ambassador_phone, ''), ap.photo_path,
      case when ap.ambassador_quota_ack then ap.created_at end, ap.id);
  end if;
end $$;

-- Approve or decline an application from the public Ambassadors page. Approving makes the
-- ambassador record; their login is created from Admin (or linked if they're already a tutor).
create or replace function public.portal_decide_ambassador_signup(p_app uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = public as $$
declare ap record; t record;
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  select * into ap from public.ambassador_applications where id = p_app;
  if ap.id is null then raise exception 'Application not found.'; end if;
  update public.ambassador_applications set decided_at = now(), approved = p_approve where id = p_app;
  if not p_approve then return; end if;
  select * into t from public.portal_tutors where lower(email) = lower(ap.email);
  if exists (select 1 from public.portal_ambassadors where lower(email) = lower(ap.email) or (t.user_id is not null and user_id = t.user_id)) then
    update public.portal_ambassadors set active = true, user_id = coalesce(user_id, t.user_id),
      bio = coalesce(ap.bio, bio), why = coalesce(ap.why, why), phone = coalesce(ap.phone, phone), photo_path = coalesce(ap.photo_path, photo_path),
      school = coalesce(school, ap.school), grade = coalesce(grade, ap.grade),
      quota_ack_at = case when ap.quota_ack then coalesce(quota_ack_at, ap.created_at) else quota_ack_at end, signup_id = ap.id, updated_at = now()
      where lower(email) = lower(ap.email) or (t.user_id is not null and user_id = t.user_id);
  else
    insert into public.portal_ambassadors (user_id, email, full_name, school, grade, bio, why, phone, photo_path, quota_ack_at, signup_id)
    values (t.user_id, ap.email, ap.name, ap.school, ap.grade, ap.bio, ap.why, ap.phone, ap.photo_path,
      case when ap.quota_ack then ap.created_at end, ap.id);
  end if;
end $$;
revoke all on function public.portal_decide_ambassador_signup(uuid, boolean) from public, anon;
grant execute on function public.portal_decide_ambassador_signup(uuid, boolean) to authenticated;
