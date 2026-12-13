-- Dec 13, 2026: after each paid session, the tutor who taught it gets one email with a button
-- that opens that session's Add recording form in the portal (Recordings tab).
alter table public.session_reminder_sent drop constraint if exists session_reminder_sent_side_check;
alter table public.session_reminder_sent add constraint session_reminder_sent_side_check
  check (side = any (array['tutor', 'family', 'tutor_day', 'family_day', 'admin_day', 'admin_hour',
    'pay_remind', 'pay_release', 'admin_unclaimed', 'admin_short', 'rec_ask']));

-- Paid sessions still missing their recording that ended 10 minutes to 3 hours ago.
-- session_no is the payment's place among the booking's payments, which is the week it paid for.
create or replace function public.rec_ask_due() returns table (
  request_id uuid, session_no int, side text, payment_id uuid, session_at timestamptz,
  course text, student_first_name text, tutor_first_name text, tutor_email text)
language sql stable security definer set search_path = '' as $$
  with pays as (
    select p.*, row_number() over (partition by p.request_id order by p.paid_at, p.id)::int as n
    from public.session_payments p
    where p.request_id in (select r.id from public.session_requests r where r.session_start between now() - interval '120 days' and now())
  )
  select r.id, p.n, 'rec_ask'::text, p.id,
    r.session_start + make_interval(days => 7 * (p.n - 1)),
    r.course, c.student_first_name, t.first_name, t.email
  from pays p
  join public.session_requests r on r.id = p.request_id
  join public.portal_tutors t on t.user_id = p.tutor_id
  left join public.session_request_contacts c on c.request_id = r.id
  where p.record_required and p.completed_at is null and p.tutor_id is not null
    and coalesce(t.email, '') <> ''
    and (p.n = 1 or coalesce(r.weekly, false))
    and r.session_start + make_interval(days => 7 * (p.n - 1), mins => coalesce(r.session_minutes, 60))
        between now() - interval '3 hours' and now() - interval '10 minutes'
    and not exists (select 1 from public.session_reminder_sent s where s.request_id = r.id and s.session_no = p.n and s.side = 'rec_ask');
$$;
revoke execute on function public.rec_ask_due() from public, anon, authenticated;
grant execute on function public.rec_ask_due() to service_role;
