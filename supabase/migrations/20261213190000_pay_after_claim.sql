-- Dec 13 (Cami: "Build both"): families pay only after a tutor claims, at that tutor's rate.
-- 1. portal_family_pay_extra(token): the family page's pay-by time and any amount still owed.
-- 2. pay_due(): unpaid first sessions that need a reminder or are past their pay-by time.
-- 3. pay_release(request, round): gives an unpaid session back (round 1 reopens it for other tutors,
--    round 2 closes the booking). Nothing is released once any payment exists.
-- 4. admin_pay_issues(): open bookings nobody has claimed for a day, and paid sessions that came in short.
-- Request-level emails use session_reminder_sent with session_no as the claim round (0 for team alerts).

alter table public.session_reminder_sent drop constraint if exists session_reminder_sent_side_check;
alter table public.session_reminder_sent add constraint session_reminder_sent_side_check
  check (side = any (array['tutor', 'family', 'tutor_day', 'family_day', 'admin_day', 'admin_hour',
    'pay_remind', 'pay_release', 'admin_unclaimed', 'admin_short']));

-- Pay-by time for a first session: 12 hours before it when it was claimed more than a day ahead;
-- otherwise 2 hours after the claim, but never later than 1 hour before the session, and at least 20 minutes after the claim.
create or replace function public.thinkr_pay_by(p_claimed timestamptz, p_start timestamptz)
returns timestamptz language sql immutable set search_path = '' as $$
  select case when p_claimed is null or p_start is null then null
    when p_start - p_claimed >= interval '26 hours' then p_start - interval '12 hours'
    else least(p_claimed + interval '2 hours', greatest(p_start - interval '1 hour', p_claimed + interval '20 minutes')) end
$$;

-- The pay-by rule covers sessions claimed from Tuesday Dec 15, 2026, 3 PM Eastern, when it ships. Older bookings stay as they were.
create or replace function public.thinkr_pay_rule_start()
returns timestamptz language sql stable set search_path = '' as $$ select timestamptz '2026-12-15 15:00:00 America/New_York' $$;

-- What the booking's payments still owe: each session at the tutor's rate plus one Thinkr fee, minus what was paid.
-- Counts one fee only, so a package is never shown as short. Skips homework help and anything Thinkr recorded by hand.
create or replace function public.thinkr_short_cents(p_request uuid)
returns integer language sql stable security definer set search_path = '' as $$
  -- Priced at the level of the tutor who claimed it, since an early payment can leave price_key at a lower level.
  with r as (
    select r.id, coalesce(case t.level when 'High school' then 'hs' when 'College' then 'college' when 'Graduate' then 'grad' end, r.price_key) as price_key,
      coalesce(r.session_minutes, 60) as mins, c.email
    from public.session_requests r left join public.session_request_contacts c on c.request_id = r.id
    left join public.portal_tutors t on t.user_id = r.claimed_by
    where r.id = p_request and r.status = 'matched' and coalesce(r.price_key, 'hw') in ('hs', 'college', 'grad')
  ), p as (
    select count(*)::int as n, coalesce(sum(amount_cents), 0)::int as total, bool_or(source <> 'stripe') as by_hand
    from public.session_payments where request_id = p_request
  )
  select case when r.id is null or p.n = 0 or p.by_hand then 0 else greatest(0,
      (public.portal_price_cents(r.price_key) * r.mins / 60.0 *
        greatest(p.n, floor(p.total::numeric / nullif(public.portal_price_cents(r.price_key) * r.mins / 60.0, 0))::int)
       + case when public.portal_family_paid_hours(r.email) >= 10 then 0 else public.portal_fee_cents(r.price_key, r.mins) end
      )::int - p.total) end
  from p left join r on true
$$;
revoke all on function public.thinkr_short_cents(uuid) from public, anon, authenticated;

create or replace function public.portal_family_pay_extra(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object(
      'pay_by', case when r.status = 'matched' and coalesce(r.price_key, '') <> 'hw' and r.source = 'site'
        and r.claimed_at >= public.thinkr_pay_rule_start()
        and not exists (select 1 from public.session_payments p where p.request_id = r.id)
        then public.thinkr_pay_by(r.claimed_at, r.session_start) end,
      'short_cents', public.thinkr_short_cents(r.id))
    from public.session_requests r
    where r.family_token = p_token and char_length(p_token) = 48 and r.status <> 'closed'), '{}'::jsonb)
$$;
revoke all on function public.portal_family_pay_extra(text) from public;
grant execute on function public.portal_family_pay_extra(text) to anon, authenticated, service_role;

create or replace function public.pay_due()
returns jsonb language plpgsql stable security definer set search_path = '' as $function$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed.'; end if;
  return (
    with s as (
      select r.id, r.course, r.second_course, r.session_start, r.claimed_at, r.claimed_by, r.family_token, r.price_key,
        coalesce(r.session_minutes, 60) as mins,
        public.thinkr_pay_by(r.claimed_at, r.session_start) as pay_by,
        1 + (select count(*) from public.session_reminder_sent x where x.request_id = r.id and x.side = 'pay_release')::int as round,
        c.parent_name, c.student_first_name, c.email as fam_email, c.student_email
      from public.session_requests r left join public.session_request_contacts c on c.request_id = r.id
      where r.status = 'matched' and r.source = 'site' and coalesce(r.price_key, 'hw') <> 'hw'
        and r.claimed_at >= public.thinkr_pay_rule_start() and r.session_start is not null and r.family_token is not null
        and not exists (select 1 from public.session_payments p where p.request_id = r.id)
        and coalesce(public.portal_hw_left(c.email), 0) = 0
    ), d as (
      select s.*, case
          when now() >= s.pay_by then 'pay_release'
          when now() >= s.claimed_at + (s.pay_by - s.claimed_at) / 2 then 'pay_remind' end as stage
      from s
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'request_id', d.id, 'round', d.round, 'stage', d.stage, 'session_at', d.session_start, 'pay_by', d.pay_by,
      'course', concat_ws(' and ', d.course, d.second_course), 'minutes', d.mins,
      'price_cents', (public.portal_price_cents(d.price_key) * d.mins / 60.0)::int
        + case when public.portal_family_paid_hours(d.fam_email) >= 10 then 0 else public.portal_fee_cents(d.price_key, d.mins) end,
      'family_link', 'https://thinkr.social/family/#' || d.family_token,
      'tutor_first_name', t.first_name, 'tutor_email', t.email,
      'parent_name', d.parent_name, 'student_first_name', d.student_first_name,
      'family_email', d.fam_email, 'student_email', d.student_email)), '[]'::jsonb)
    from d left join public.portal_tutors t on t.user_id = d.claimed_by
    where d.stage is not null
      and not exists (select 1 from public.session_reminder_sent x where x.request_id = d.id and x.session_no = d.round and x.side = d.stage)
  );
end $function$;
revoke all on function public.pay_due() from public, anon, authenticated;
grant execute on function public.pay_due() to service_role;

-- Gives an unpaid first session back once its pay-by time has passed. Returns 'open', 'closed' or null (nothing done).
create or replace function public.pay_release(p_request uuid, p_round integer)
returns text language plpgsql security definer set search_path = '' as $function$
declare r record;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed.'; end if;
  select * into r from public.session_requests where id = p_request for update;
  if r.id is null or r.status <> 'matched' or r.source <> 'site' or coalesce(r.price_key, 'hw') = 'hw'
     or r.claimed_at is null or r.claimed_at < public.thinkr_pay_rule_start()
     or now() < public.thinkr_pay_by(r.claimed_at, r.session_start)
     or exists (select 1 from public.session_payments p where p.request_id = r.id) then return null; end if;
  if coalesce(p_round, 1) >= 2 then
    update public.session_requests set status = 'closed',
      admin_note = left(concat_ws(' | ', nullif(admin_note, ''), 'Closed: not paid after two tutors accepted (' || to_char(now() at time zone 'America/New_York', 'Mon DD') || ')'), 800)
     where id = r.id;
    return 'closed';
  end if;
  update public.session_requests
     set status = 'open', claimed_by = null, claimed_at = null, claim_note = null, session_start = null,
         session_minutes = null, weekly = false, matched_at = null, meet_link = null, family_emailed_at = null,
         tutors_alerted_at = null, price_key = null,
         admin_note = left(concat_ws(' | ', nullif(admin_note, ''), 'Released: not paid in time (' || to_char(now() at time zone 'America/New_York', 'Mon DD') || ')'), 800)
   where id = r.id;
  return 'open';
end $function$;
revoke all on function public.pay_release(uuid, integer) from public, anon, authenticated;
grant execute on function public.pay_release(uuid, integer) to service_role;

create or replace function public.admin_pay_issues()
returns jsonb language plpgsql stable security definer set search_path = '' as $function$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed.'; end if;
  return coalesce((
    select jsonb_agg(x) from (
      select jsonb_build_object('request_id', r.id, 'session_no', 0, 'side', 'admin_unclaimed',
          'course', concat_ws(' and ', r.course, r.second_course), 'created_at', r.created_at,
          'student_first_name', c.student_first_name) as x
        from public.session_requests r left join public.session_request_contacts c on c.request_id = r.id
       where r.status = 'open' and r.created_at < now() - interval '24 hours' and r.created_at > now() - interval '72 hours'
         and not exists (select 1 from public.session_reminder_sent s where s.request_id = r.id and s.session_no = 0 and s.side = 'admin_unclaimed')
      union all
      select jsonb_build_object('request_id', r.id, 'session_no', 1, 'side', 'admin_short',
          'course', concat_ws(' and ', r.course, r.second_course), 'short_cents', public.thinkr_short_cents(r.id),
          'student_first_name', c.student_first_name, 'tutor_first_name', t.first_name)
        from public.session_requests r left join public.session_request_contacts c on c.request_id = r.id
        left join public.portal_tutors t on t.user_id = r.claimed_by
       where r.status = 'matched' and public.thinkr_short_cents(r.id) > 0
         and not exists (select 1 from public.session_reminder_sent s where s.request_id = r.id and s.session_no = 1 and s.side = 'admin_short')
    ) q), '[]'::jsonb);
end $function$;
revoke all on function public.admin_pay_issues() from public, anon, authenticated;
grant execute on function public.admin_pay_issues() to service_role;
