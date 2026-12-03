-- Dec 3, 2026: the "Pending" list at the top of Admin. One call returns what needs Cami,
-- each with a count and a few names. Admins only.
create or replace function public.portal_admin_pending()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare r jsonb;
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  with
  tutor_apps as (
    select a.name, a.created_at from public.tutor_applications a
    where a.used_at is null
      and not exists (select 1 from public.portal_tutors t where lower(t.email) = lower(a.email))
  ),
  amb_apps as (
    select name, created_at from public.ambassador_applications where decided_at is null
    union all
    select name, created_at from public.tutor_applications where wants_ambassador and ambassador_decided_at is null
  ),
  amb_no_login as (
    select a.full_name n from public.portal_ambassadors a
    where a.active and a.user_id is null
      and not exists (select 1 from public.portal_tutors t where t.active and lower(t.email) = lower(a.email))
  ),
  tutor_no_signin as (
    select t.first_name || ' ' || coalesce(t.last_initial, '') || '.' n from public.portal_tutors t
      join auth.users u on u.id = t.user_id where t.active and u.last_sign_in_at is null
  ),
  amb_no_signin as (
    select a.full_name n from public.portal_ambassadors a
      join auth.users u on u.id = a.user_id where a.active and u.last_sign_in_at is null
      and not exists (select 1 from public.portal_tutors t where t.user_id = a.user_id)
  ),
  reviews as (select first_name n from public.portal_tutors where active and draft_status = 'submitted'),
  claimed as (select id from public.session_requests where status = 'claimed'),
  open_reqs as (select id from public.session_requests where status = 'open'),
  fam_email as (select id from public.session_requests where status = 'matched' and family_emailed_at is null),
  unmatched as (select id from public.stripe_unmatched_payments where resolved_at is null),
  pays as (
    select p.*, r.session_start, r.weekly, r.session_minutes,
      row_number() over (partition by p.request_id order by p.paid_at, p.id) k
    from public.session_payments p left join public.session_requests r on r.id = p.request_id
  ),
  owed as (
    select tutor_share_cents c from pays
    where payout_sent_at is null and tutor_id is not null
      and (coalesce(package_size, 1) <= 1
        or (session_start is not null and (k = 1 or weekly)
            and session_start + (k - 1) * interval '7 days' + coalesce(session_minutes, 60) * interval '1 minute' <= now()))
    union all
    select tutor_share_cents from public.session_tips where payout_sent_at is null and tutor_id is not null
  ),
  tips_no_tutor as (select id from public.session_tips where tutor_id is null),
  off_site as (
    select first_name || ' ' || coalesce(last_initial, '') || '.' n from public.portal_tutors
      where active and not published and (coalesce(one_line, '') <> '' or coalesce(bio, '') <> '')
    union all
    select full_name from public.portal_ambassadors where active and not on_site
  )
  select jsonb_build_object(
    'tutor_apps', (select count(*) from tutor_apps),
    'tutor_app_names', (select coalesce(jsonb_agg(name order by created_at), '[]') from (select * from tutor_apps order by created_at limit 6) x),
    'amb_apps', (select count(*) from amb_apps),
    'amb_app_names', (select coalesce(jsonb_agg(name order by created_at), '[]') from (select * from amb_apps order by created_at limit 6) x),
    'amb_no_login', (select count(*) from amb_no_login),
    'amb_no_login_names', (select coalesce(jsonb_agg(n), '[]') from (select n from amb_no_login limit 6) x),
    'tutor_no_signin', (select count(*) from tutor_no_signin),
    'tutor_no_signin_names', (select coalesce(jsonb_agg(n), '[]') from (select n from tutor_no_signin limit 6) x),
    'amb_no_signin', (select count(*) from amb_no_signin),
    'amb_no_signin_names', (select coalesce(jsonb_agg(n), '[]') from (select n from amb_no_signin limit 6) x),
    'reviews', (select count(*) from reviews),
    'review_names', (select coalesce(jsonb_agg(n), '[]') from (select n from reviews limit 6) x),
    'claimed', (select count(*) from claimed),
    'open', (select count(*) from open_reqs),
    'family_emails', (select count(*) from fam_email),
    'unmatched', (select count(*) from unmatched),
    'owed_cents', (select coalesce(sum(c), 0) from owed),
    'tips_no_tutor', (select count(*) from tips_no_tutor),
    'off_site', (select count(*) from off_site),
    'off_site_names', (select coalesce(jsonb_agg(n), '[]') from (select n from off_site limit 6) x)
  ) into r;
  return r;
end $function$;
revoke all on function public.portal_admin_pending() from public, anon;
grant execute on function public.portal_admin_pending() to authenticated;
