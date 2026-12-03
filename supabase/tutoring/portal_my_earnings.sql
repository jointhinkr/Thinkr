-- Tutor portal Earnings tab. Read-only: returns the signed-in tutor's own finished
-- sessions, tips and ambassador referrals. Changes no payment data.
-- Pay terms: one-on-one follows the Loyalty Ladder (Dec 3, 2026, live via portal_ladder_pct):
-- the tutor keeps 70% of the first 3 paid sessions, 80% of sessions 4 to 9, 90% from session 10; classes $50 for 3 students plus $8 per extra student. Needs pay_plan.sql.
-- Tips: the tutor share already stored on session_tips (100% after the card fee).
-- Ambassador bonuses: 15% of Thinkr's share of each referred tutor's first paid session;
-- $15 for every 10 families that book.
create or replace function public.portal_my_earnings()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  me record;
  sessions jsonb;
  tips jsonb;
  amb jsonb;
  k_full text; k_short text;
begin
  if uid is null then return null; end if;
  select * into me from public.portal_tutors where user_id = uid;
  if me.user_id is null then return null; end if;

  with req as (
    select r.*, c.student_first_name,
      coalesce(r.session_minutes, 60) as mins,
      public.portal_price_cents(r.price_key) as hourly
    from public.session_requests r
    left join public.session_request_contacts c on c.request_id = r.id
    where r.claimed_by = uid and r.session_start is not null
      and (r.status = 'matched' or exists (select 1 from public.session_payments p where p.request_id = r.id))
  ), pays as (
    select p.*, row_number() over (partition by p.request_id order by p.paid_at, p.id) as n
    from public.session_payments p where p.request_id in (select id from req)
  ), counted as (
    select q.*,
      (select count(*) from pays p where p.request_id = q.id)::int as n_rows,
      (select coalesce(sum(public.portal_sessions_in_payment(q.price_key, q.mins, p.amount_cents)), 0) from pays p where p.request_id = q.id)::int as covered,
      case when q.price_key in ('group', 'class') then public.portal_class_size(q.id) end as class_n,
      case when now() < q.session_start + make_interval(mins => q.mins) then 0
           when not coalesce(q.weekly, false) then 1
           else least(520, floor(extract(epoch from now() - (q.session_start + make_interval(mins => q.mins))) / 604800)::int + 1) end as n_done
    from req q
  ), calc as (
    select c.*, greatest(c.n_rows, c.covered) as n_paid
    from counted c
  ), rws as (
    select c.id, s.n, c.session_start + make_interval(days => 7 * (s.n - 1)) as starts_at, c.mins,
      c.course, c.second_course, c.student_grade, c.request_type, c.price_key, c.student_first_name, c.class_n,
      public.portal_tutor_cents(c.price_key, c.mins, c.class_n) as tutor_cents,
      case when c.hourly > 0 then round(c.hourly * c.mins / 60.0)::int end as price_cents,
      s.n <= c.n_paid as paid,
      (select p.amount_cents from pays p where p.request_id = c.id and p.n = s.n) as pay_cents,
      (select p.payout_sent_at from pays p where p.request_id = c.id and p.n = least(s.n, greatest(c.n_rows, 1))) as payout_sent_at
    from calc c cross join lateral generate_series(1, c.n_done) as s(n)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'request_id', x.id, 'session_no', x.n, 'starts_at', x.starts_at, 'minutes', x.mins,
      'course', x.course, 'second_course', x.second_course, 'student_grade', x.student_grade,
      'student_first_name', x.student_first_name, 'request_type', x.request_type, 'price_key', x.price_key,
      'price_cents', coalesce(x.price_cents, x.pay_cents),
      'tutor_cents', coalesce(x.tutor_cents, round(x.pay_cents * 0.75)::int), 'class_size', x.class_n,
      'paid', x.paid, 'payout_sent_at', case when x.paid then x.payout_sent_at end)
    order by x.starts_at desc), '[]'::jsonb)
  into sessions from rws x;

  select coalesce(jsonb_agg(jsonb_build_object(
      'request_id', t.request_id, 'paid_at', t.paid_at, 'amount_cents', t.amount_cents,
      'fee_cents', t.fee_cents, 'tutor_cents', t.tutor_share_cents, 'payout_sent_at', t.payout_sent_at)
    order by t.paid_at desc), '[]'::jsonb)
  into tips from public.session_tips t where t.tutor_id = uid;

  -- Ambassador referrals: the name typed on the site's forms, matched loosely to this tutor's
  -- full name or first name plus last initial (case, accents and punctuation ignored).
  k_full := btrim(regexp_replace(lower(translate(coalesce(me.full_name, ''),
    'ÁÀÂÄÃÅáàâäãåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÖÕóòôöõÚÙÛÜúùûüÑñÇç', 'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuNnCc')), '[^a-z0-9]+', ' ', 'g'));
  k_short := btrim(regexp_replace(lower(translate(coalesce(me.first_name, '') || ' ' || coalesce(me.last_initial, ''),
    'ÁÀÂÄÃÅáàâäãåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÖÕóòôöõÚÙÛÜúùûüÑñÇç', 'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuNnCc')), '[^a-z0-9]+', ' ', 'g'));
  with refs as (
    select a.* from public.ambassador_referrals a
    where (btrim(regexp_replace(lower(translate(a.ambassador,
        'ÁÀÂÄÃÅáàâäãåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÖÕóòôöõÚÙÛÜúùûüÑñÇç', 'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuNnCc')), '[^a-z0-9]+', ' ', 'g'))
      in (k_full, k_short)) and k_full <> '' and position(' ' in k_full) > 0
  ), tut as (
    select r.person, r.created_at, t.user_id as tutor_uid,
      exists (select 1 from public.session_payments p where p.tutor_id = t.user_id) as first_paid,
      case when t.user_id is not null then public.portal_amb_tutor_bonus(t.user_id) end as bonus
    from refs r left join public.portal_tutors t on lower(t.email) = lower(r.person_email) and r.person_email is not null
    where r.kind = 'tutor'
  )
  select jsonb_build_object(
    'families', (select count(*) from refs where kind = 'family'),
    'tutors', coalesce((select jsonb_agg(jsonb_build_object(
        'name', coalesce(nullif(split_part(btrim(u.person), ' ', 1), ''), 'A tutor'),
        'named_at', u.created_at,
        'first_session_paid', coalesce(u.first_paid, false),
        'bonus_cents', case when u.first_paid then u.bonus end)
      order by u.created_at) from tut u), '[]'::jsonb))
  into amb;

  return jsonb_build_object('sessions', sessions, 'tips', tips, 'ambassador', amb);
end
$$;

revoke all on function public.portal_my_earnings() from public, anon;
grant execute on function public.portal_my_earnings() to authenticated;

-- portal_record_stripe_payment lives in pay_plan.sql (75/25 plan since Dec 3, 2026).
