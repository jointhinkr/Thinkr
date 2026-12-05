-- Dec 5, 2026 (Cami): "can u set it up so i get emails for new apPLCIATIONS TUTORS CUSTOMER ES ETC", then "Switch to jointhinkr".
-- An email to the Thinkr team for each new tutor application, ambassador application, family or student account,
-- booking request and Stripe payment. netlify/functions/admin-alerts.js runs every 5 minutes, takes what came in
-- since its last run from admin_alert_claim(), and emails it. The address is a site setting (alert_email) that
-- an admin can change in Admin. Nothing here changes how sign-ups, bookings or payments work: it only reads them.

insert into public.site_settings (key, value, updated_at) values ('alert_email', 'jointhinkr@gmail.com', now())
on conflict (key) do nothing;

create table if not exists public.admin_alert_state (id int primary key default 1 check (id = 1), cursor_at timestamptz not null);
alter table public.admin_alert_state enable row level security;
-- Start from now, so the first run doesn't email everything that came in before tonight.
insert into public.admin_alert_state (id, cursor_at) values (1, now()) on conflict (id) do nothing;

-- Returns {to, items} for everything that came in since the last run, and moves the cursor. Rows from the last
-- minute wait for the next run, so a tutor or ambassador account made a moment after its user is known by then.
create or replace function public.admin_alert_claim()
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare c0 timestamptz; c1 timestamptz := now() - interval '1 minute'; items jsonb;
begin
  select cursor_at into c0 from public.admin_alert_state where id = 1 for update;
  if c0 is null then insert into public.admin_alert_state values (1, c1); return jsonb_build_object('items', '[]'::jsonb); end if;
  if c1 <= c0 then return jsonb_build_object('items', '[]'::jsonb); end if;
  select coalesce(jsonb_agg(x order by x->>'at'), '[]'::jsonb) into items from (
    select jsonb_build_object('kind', 'tutor_app', 'at', a.created_at, 'name', a.name, 'level', a.level, 'school', a.school, 'grade', a.grade_year,
      'courses', left(a.courses, 160), 'ambassador', coalesce(a.wants_ambassador, false)) x
      from public.tutor_applications a where a.created_at > c0 and a.created_at <= c1
    union all
    select jsonb_build_object('kind', 'amb_app', 'at', a.created_at, 'name', a.name, 'school', a.school, 'grade', a.grade)
      from public.ambassador_applications a where a.created_at > c0 and a.created_at <= c1
    union all
    select jsonb_build_object('kind', 'account', 'at', u.created_at, 'email', u.email)
      from auth.users u where u.created_at > c0 and u.created_at <= c1
        and not exists (select 1 from public.portal_tutors t where t.user_id = u.id or lower(t.email) = lower(u.email))
        and not exists (select 1 from public.portal_ambassadors m where m.user_id = u.id or lower(m.email) = lower(u.email))
        and not exists (select 1 from public.portal_admins d where d.user_id = u.id)
    union all
    select jsonb_build_object('kind', 'request', 'at', r.created_at, 'request_type', r.request_type, 'tutor_type', r.tutor_type, 'course', r.course,
      'second_course', r.second_course, 'grade', r.student_grade, 'booker_role', k.booker_role,
      'asked_for', (select t.first_name from public.portal_tutors t where t.user_id = r.requested_tutor))
      from public.session_requests r left join public.session_request_contacts k on k.request_id = r.id where r.created_at > c0 and r.created_at <= c1
    union all
    select jsonb_build_object('kind', 'payment', 'at', p.paid_at, 'amount_cents', p.amount_cents, 'package_size', p.package_size, 'course', r.course)
      from public.session_payments p left join public.session_requests r on r.id = p.request_id
      where p.paid_at > c0 and p.paid_at <= c1 and coalesce(p.amount_cents, 0) > 0 and p.source ilike 'stripe%'
    union all
    select jsonb_build_object('kind', 'unmatched', 'at', s.created_at, 'amount_cents', s.amount_cents)
      from public.stripe_unmatched_payments s where s.created_at > c0 and s.created_at <= c1
    union all
    select jsonb_build_object('kind', 'tip', 'at', t.paid_at, 'amount_cents', t.amount_cents, 'tutor_name', t.tutor_name)
      from public.session_tips t where t.paid_at > c0 and t.paid_at <= c1 and t.source ilike 'stripe%'
  ) s;
  update public.admin_alert_state set cursor_at = c1 where id = 1;
  return jsonb_build_object('to', (select value from public.site_settings where key = 'alert_email'), 'items', items);
end $function$;

revoke all on function public.admin_alert_claim() from public, anon, authenticated;
