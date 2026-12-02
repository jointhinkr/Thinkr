-- Ambassador portal (Dec 2, 2026). Record-keeping and display only: nothing here moves money.
-- Ambassadors are either tutors Cami approves as ambassadors (they get an Ambassador tab in the
-- tutor portal) or ambassadors only (their own small portal). A row links to a login by user_id,
-- or by email until the login exists.
-- Bonus terms (Cami, Dec 2): $15 for every 10 families that book; 10% of Thinkr's 38% share of
-- each referred tutor's first paid session.

create table if not exists public.portal_ambassadors (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  email text,
  full_name text not null,
  school text,
  grade text,
  bio text,
  names text[] not null default '{}',          -- other spellings people may type in the ambassador box
  active boolean not null default true,
  must_change_password boolean not null default false,
  application_id uuid,
  approved_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists portal_ambassadors_email_key on public.portal_ambassadors (lower(email)) where email is not null;
alter table public.portal_ambassadors enable row level security;
drop policy if exists "admin all ambassadors" on public.portal_ambassadors;
create policy "admin all ambassadors" on public.portal_ambassadors for all to authenticated
  using ((select public.is_portal_admin())) with check ((select public.is_portal_admin()));
drop policy if exists "ambassador reads own row" on public.portal_ambassadors;
create policy "ambassador reads own row" on public.portal_ambassadors for select to authenticated
  using (user_id = (select auth.uid()));

alter table public.tutor_applications add column if not exists wants_ambassador boolean not null default false;
alter table public.tutor_applications add column if not exists ambassador_bio text;
alter table public.tutor_applications add column if not exists ambassador_decided_at timestamptz;
alter table public.tutor_applications add column if not exists ambassador_approved boolean;

-- Same loose matching the Admin list uses: case, accents, punctuation and extra spaces don't matter.
create or replace function public.amb_norm(p text)
returns text language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(lower(translate(coalesce(p, ''),
    'ÁÀÂÄÃÅáàâäãåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÖÕóòôöõÚÙÛÜúùûüÑñÇç', 'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuNnCc')), '[^a-z0-9]+', ' ', 'g'));
$$;

-- Everything an ambassador sees: who named them, where each person is, and bonuses earned.
-- Internal: only the two wrappers below call it.
create or replace function public.amb_summary(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  a record; keys text[]; fam jsonb; tut jsonb; n_fam int; fam_cents int; tut_cents int;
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

  fam_cents := (n_fam / 10) * 1500;
  return jsonb_build_object(
    'families', fam, 'family_count', n_fam, 'family_bonus_cents', fam_cents, 'to_next', 10 - (n_fam % 10),
    'tutors', tut, 'tutor_bonus_cents', tut_cents, 'total_cents', fam_cents + tut_cents,
    'names', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select distinct x from unnest(array_prepend(a.full_name, a.names)) x where btrim(x) <> '') s));
end $$;
revoke all on function public.amb_summary(uuid) from public, anon, authenticated;

-- The signed-in person's ambassador record and summary. Links the login by email the first time.
create or replace function public.portal_my_ambassador()
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); em text := lower(coalesce(auth.jwt()->>'email', '')); a record;
begin
  if uid is null then return null; end if;
  select * into a from public.portal_ambassadors where user_id = uid;
  if a.id is null and em <> '' then
    update public.portal_ambassadors set user_id = uid, updated_at = now()
      where user_id is null and lower(email) = em returning * into a;
  end if;
  if a.id is null or not a.active then return null; end if;
  return jsonb_build_object('me', jsonb_build_object('full_name', a.full_name, 'first_name', split_part(btrim(a.full_name), ' ', 1),
      'school', a.school, 'bio', a.bio, 'must_change_password', a.must_change_password, 'approved_at', a.approved_at,
      'is_tutor', exists (select 1 from public.portal_tutors t where t.user_id = uid and t.active)),
    'summary', public.amb_summary(a.id));
end $$;
revoke all on function public.portal_my_ambassador() from public, anon;
grant execute on function public.portal_my_ambassador() to authenticated;

-- Admin: every ambassador with their summary.
create or replace function public.portal_admin_ambassadors()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', a.id, 'user_id', a.user_id, 'email', a.email, 'full_name', a.full_name, 'school', a.school, 'grade', a.grade,
      'bio', a.bio, 'names', a.names, 'active', a.active, 'approved_at', a.approved_at,
      'tutor', exists (select 1 from public.portal_tutors t where t.active and (t.user_id = a.user_id or lower(t.email) = lower(a.email))),
      'has_login', a.user_id is not null or exists (select 1 from auth.users u where lower(u.email) = lower(a.email)),
      'summary', public.amb_summary(a.id)) order by a.active desc, a.full_name)
    from public.portal_ambassadors a), '[]'::jsonb);
end $$;
revoke all on function public.portal_admin_ambassadors() from public, anon;
grant execute on function public.portal_admin_ambassadors() to authenticated;

-- Admin: turn an existing tutor into an ambassador (or back). Their bio comes from their
-- ambassador application if they sent one.
create or replace function public.portal_set_ambassador(p_user uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare t record; ap record;
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  select * into t from public.portal_tutors where user_id = p_user;
  if t.user_id is null then raise exception 'Tutor not found.'; end if;
  if not p_on then
    update public.portal_ambassadors set active = false, updated_at = now() where user_id = p_user or lower(email) = lower(t.email);
    return;
  end if;
  select * into ap from public.tutor_applications where lower(email) = lower(t.email) and wants_ambassador order by created_at desc limit 1;
  if exists (select 1 from public.portal_ambassadors where user_id = p_user or lower(email) = lower(t.email)) then
    update public.portal_ambassadors set active = true, user_id = p_user, updated_at = now(),
      bio = coalesce(bio, ap.ambassador_bio), school = coalesce(school, t.school)
      where user_id = p_user or lower(email) = lower(t.email);
  else
    insert into public.portal_ambassadors (user_id, email, full_name, school, grade, bio, application_id)
    values (p_user, lower(t.email), coalesce(nullif(t.full_name, ''), t.first_name || ' ' || t.last_initial), t.school, t.year, ap.ambassador_bio, ap.id);
  end if;
  if ap.id is not null then update public.tutor_applications set ambassador_decided_at = now(), ambassador_approved = true where id = ap.id; end if;
end $$;
revoke all on function public.portal_set_ambassador(uuid, boolean) from public, anon;
grant execute on function public.portal_set_ambassador(uuid, boolean) to authenticated;

-- Admin: approve or decline the ambassador part of a tutor application. Approving makes the
-- ambassador record now; it links to their login (tutor or not) by email.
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
    update public.portal_ambassadors set active = true, bio = coalesce(nullif(ap.ambassador_bio, ''), bio), user_id = coalesce(user_id, t.user_id), updated_at = now()
      where lower(email) = lower(ap.email) or (t.user_id is not null and user_id = t.user_id);
  else
    insert into public.portal_ambassadors (user_id, email, full_name, school, grade, bio, application_id)
    values (t.user_id, lower(ap.email), coalesce(nullif(ap.name, ''), ap.email), nullif(ap.school, ''), nullif(ap.grade_year, ''), nullif(ap.ambassador_bio, ''), ap.id);
  end if;
end $$;
revoke all on function public.portal_decide_ambassador_application(uuid, boolean) from public, anon;
grant execute on function public.portal_decide_ambassador_application(uuid, boolean) to authenticated;

-- Admin: add or edit an ambassador by hand (for ambassadors who aren't tutors).
create or replace function public.portal_admin_save_ambassador(p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := nullif(p->>'id', '')::uuid; em text := nullif(lower(btrim(coalesce(p->>'email', ''))), '');
        nm text := btrim(coalesce(p->>'full_name', '')); names text[];
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  if em is not null and em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email.'; end if;
  select coalesce(array_agg(btrim(x)), '{}') into names from jsonb_array_elements_text(coalesce(p->'names', '[]'::jsonb)) x where btrim(x) <> '';
  if v_id is null then
    if nm = '' then raise exception 'Full name is required.'; end if;
    insert into public.portal_ambassadors (email, full_name, school, grade, bio, names)
    values (em, left(nm, 80), nullif(left(btrim(coalesce(p->>'school', '')), 120), ''), nullif(left(btrim(coalesce(p->>'grade', '')), 60), ''),
      nullif(left(btrim(coalesce(p->>'bio', '')), 500), ''), names)
    returning id into v_id;
  else
    update public.portal_ambassadors set
      email = case when p ? 'email' then em else email end,
      full_name = case when nm <> '' then left(nm, 80) else full_name end,
      school = case when p ? 'school' then nullif(left(btrim(p->>'school'), 120), '') else school end,
      grade = case when p ? 'grade' then nullif(left(btrim(p->>'grade'), 60), '') else grade end,
      bio = case when p ? 'bio' then nullif(left(btrim(p->>'bio'), 500), '') else bio end,
      names = case when p ? 'names' then names else public.portal_ambassadors.names end,
      active = case when p ? 'active' then (p->>'active')::boolean else active end,
      updated_at = now()
    where id = v_id;
  end if;
  return v_id;
end $$;
revoke all on function public.portal_admin_save_ambassador(jsonb) from public, anon;
grant execute on function public.portal_admin_save_ambassador(jsonb) to authenticated;

-- Password change now clears the flag for ambassadors too.
create or replace function public.portal_mark_password_changed()
returns void language sql security definer set search_path = '' as $$
  update public.portal_tutors set must_change_password = false, updated_at = now() where user_id = auth.uid();
  update public.portal_ambassadors set must_change_password = false, updated_at = now() where user_id = auth.uid();
$$;

-- Tutor applications can now say they'd like to be an ambassador, with a two-sentence bio.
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
    availability, profile_name, profile_headline, profile_bio, profile_experience, photo_path, wants_ambassador, ambassador_bio)
  values (e, left(trim(coalesce(p->>'name','')),80), left(trim(coalesce(p->>'level','')),40), left(trim(coalesce(p->>'school','')),120),
    left(trim(coalesce(p->>'grade_year','')),60), case when t = '' then null else t <> '18 or older' end,
    left(trim(coalesce(p->>'courses','')),2000), left(trim(coalesce(p->>'languages','')),200), left(trim(coalesce(p->>'classes','')),60),
    left(trim(coalesce(p->>'availability','')),1000), left(trim(coalesce(p->>'profile_name','')),40), left(trim(coalesce(p->>'profile_headline','')),90),
    left(trim(coalesce(p->>'profile_bio','')),600), left(trim(coalesce(p->>'profile_experience','')),400), ph,
    wa, case when wa then nullif(left(trim(coalesce(p->>'ambassador_bio','')),500), '') end);
end $$;
