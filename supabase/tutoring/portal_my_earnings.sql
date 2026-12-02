-- Tutor portal Earnings tab. Read-only: returns the signed-in tutor's own finished
-- sessions, tips and ambassador referrals. Changes no payment data.
-- Pay terms shown (Dec 2, 2026): tutor keeps 62% of the session price, Thinkr 38%.
-- Tips: the tutor share already stored on session_tips (100% after the card fee).
-- Ambassador bonuses: 10% of Thinkr's 38% on each referred tutor's first paid session;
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
      (select coalesce(sum(p.amount_cents), 0) from pays p where p.request_id = q.id)::int as total_cents,
      case when now() < q.session_start + make_interval(mins => q.mins) then 0
           when not coalesce(q.weekly, false) then 1
           else least(520, floor(extract(epoch from now() - (q.session_start + make_interval(mins => q.mins))) / 604800)::int + 1) end as n_done
    from req q
  ), calc as (
    select c.*, greatest(c.n_rows, case when c.hourly > 0
      then floor(c.total_cents::numeric / (c.hourly * c.mins / 60.0))::int else 0 end) as n_paid
    from counted c
  ), rows as (
    select c.id, s.n, c.session_start + make_interval(days => 7 * (s.n - 1)) as starts_at, c.mins,
      c.course, c.second_course, c.student_grade, c.request_type, c.price_key, c.student_first_name,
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
      'tutor_cents', case when coalesce(x.price_cents, x.pay_cents) is not null then round(coalesce(x.price_cents, x.pay_cents) * 0.62)::int end,
      'paid', x.paid, 'payout_sent_at', case when x.paid then x.payout_sent_at end)
    order by x.starts_at desc), '[]'::jsonb)
  into sessions from rows x;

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
      (select q.price_key from public.session_payments p join public.session_requests q on q.id = p.request_id
        where p.tutor_id = t.user_id order by p.paid_at limit 1) as first_key,
      (select coalesce(q.session_minutes, 60) from public.session_payments p join public.session_requests q on q.id = p.request_id
        where p.tutor_id = t.user_id order by p.paid_at limit 1) as first_mins,
      (select p.amount_cents from public.session_payments p where p.tutor_id = t.user_id order by p.paid_at limit 1) as first_amount
    from refs r left join public.portal_tutors t on lower(t.email) = lower(r.person_email) and r.person_email is not null
    where r.kind = 'tutor'
  )
  select jsonb_build_object(
    'families', (select count(*) from refs where kind = 'family'),
    'tutors', coalesce((select jsonb_agg(jsonb_build_object(
        'name', coalesce(nullif(split_part(btrim(u.person), ' ', 1), ''), 'A tutor'),
        'named_at', u.created_at,
        'first_session_paid', u.first_amount is not null,
        'bonus_cents', case when u.first_amount is not null then round(
          coalesce(case when public.portal_price_cents(u.first_key) > 0
            then public.portal_price_cents(u.first_key) * u.first_mins / 60.0 end, u.first_amount) * 0.38 * 0.10)::int end)
      order by u.created_at) from tut u), '[]'::jsonb))
  into amb;

  return jsonb_build_object('sessions', sessions, 'tips', tips, 'ambassador', amb);
end
$$;

revoke all on function public.portal_my_earnings() from public, anon;
grant execute on function public.portal_my_earnings() to authenticated;

-- Dec 2, 2026: Stripe payments now record the tutor's share at 62% (was 50%).
create or replace function public.portal_record_stripe_payment(p_token text, p_ref text, p_amount integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare r record;
begin
  select id, claimed_by into r from public.session_requests where family_token = p_token;
  if r.id is null then return false; end if;
  insert into public.session_payments (request_id, tutor_id, amount_cents, tutor_share_cents, source, stripe_ref)
  values (r.id, r.claimed_by, greatest(p_amount, 0), round(greatest(p_amount, 0) * 0.62)::integer, 'stripe', left(p_ref, 200))
  on conflict (stripe_ref) do nothing;
  return true;
end $$;
