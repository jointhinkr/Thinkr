-- Thinkr pay plan, Dec 2, 2026 (replaces 62/38). Source: "Thinkr Pricing and Pay Plan" doc and "Thinkr Finances" sheet.
-- One-on-one: now the Loyalty Ladder (Dec 3, 2026, live via portal_ladder_pct): Thinkr keeps 30% of a tutor's
--   first 3 paid sessions, 20% of sessions 4 to 9, 10% from session 10 on. The 75/25 math below is outdated. The $5 Thinkr fee (per one-on-one session, or once per package) is Thinkr's and is not part of tutor pay.
-- Packages (Dec 3, 2026): 5, 10 or 20 sessions at the regular price plus one $5 Thinkr fee per package; each session follows the Loyalty Ladder.
--   Older packages (3/5/10/20 at 2/4/6/8% off) are still recognized for past payments.
-- Classes and small groups (3 to 30 students, $30 each per hour): the tutor gets $50 for 3 students plus $8 per extra student,
--   so each student's payment carries (5000 + 800*(n-3)) / n cents of tutor pay per hour.
-- Ambassador tutor bonus: 15% of Thinkr's share (fee not counted) of a recruited tutor's first paid session.

-- Students in the class a request belongs to: same tutor, same start time, group or class price. Never under 3.
create or replace function public.portal_class_size(p_req uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select greatest(3, count(*))::int from public.session_requests r
  join public.session_requests q on q.claimed_by = r.claimed_by and q.session_start = r.session_start
    and q.price_key in ('group', 'class')
    and (q.status <> 'closed' or exists (select 1 from public.session_payments p where p.request_id = q.id))
  where r.id = p_req and r.claimed_by is not null and r.price_key in ('group', 'class');
$$;

-- Tutor pay for one session of one request (one student in a class), in cents.
create or replace function public.portal_tutor_cents(p_key text, p_mins integer, p_class_n integer default 3)
returns integer language sql immutable set search_path = '' as $$
  select case
    when p_key in ('group', 'class') then
      round((5000 + 800 * (greatest(coalesce(p_class_n, 3), 3) - 3))::numeric / greatest(coalesce(p_class_n, 3), 3) * coalesce(p_mins, 60) / 60.0)::int
    when public.portal_price_cents(p_key) > 0 then round(public.portal_price_cents(p_key) * coalesce(p_mins, 60) / 60.0 * 0.75)::int
  end;
$$;

-- How many sessions one payment covers: a package (5, 10 or 20 sessions plus one $5 fee), an older discounted
-- package (with or without the fee per session), or a whole number of sessions with or without the $5 fee each.
create or replace function public.portal_sessions_in_payment(p_key text, p_mins integer, p_amount integer)
returns integer language plpgsql immutable set search_path = '' as $$
declare s numeric := public.portal_price_cents(p_key) * coalesce(p_mins, 60) / 60.0; n int; d numeric; k int;
begin
  if s is null or s <= 0 or coalesce(p_amount, 0) <= 0 then return 1; end if;
  if p_key not in ('group', 'class') then
    foreach n in array array[5, 10, 20] loop
      if abs(p_amount - (s * n + 500)) <= 1 then return n; end if;
    end loop;
    foreach n in array array[3, 5, 10, 20] loop
      d := case n when 3 then 0.02 when 5 then 0.04 when 10 then 0.06 else 0.08 end;
      if abs(p_amount - round(s * n * (1 - d))) <= 1 or abs(p_amount - round(s * n * (1 - d)) - 500 * n) <= 1 then return n; end if;
    end loop;
    k := round(p_amount / (s + 500));
    if k >= 1 and abs(p_amount - k * (s + 500)) <= 1 then return k; end if;
  end if;
  return greatest(1, round(p_amount / s))::int;
end $$;

-- Ambassador bonus for a recruited tutor: 15% of Thinkr's share of that tutor's first paid session.
create or replace function public.portal_amb_tutor_bonus(p_tutor uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select round((x.price - coalesce(public.portal_tutor_cents(x.price_key, x.mins, x.n), round(x.price * 0.75))) * 0.15)::int
  from (select q.price_key, coalesce(q.session_minutes, 60) as mins, public.portal_class_size(q.id) as n,
          coalesce(case when public.portal_price_cents(q.price_key) > 0
            then round(public.portal_price_cents(q.price_key) * coalesce(q.session_minutes, 60) / 60.0) end, p.amount_cents) as price
        from public.session_payments p left join public.session_requests q on q.id = p.request_id
        where p.tutor_id = p_tutor order by p.paid_at, p.id limit 1) x;
$$;

revoke all on function public.portal_class_size(uuid), public.portal_tutor_cents(text, integer, integer),
  public.portal_sessions_in_payment(text, integer, integer), public.portal_amb_tutor_bonus(uuid) from public, anon;
grant execute on function public.portal_tutor_cents(text, integer, integer), public.portal_sessions_in_payment(text, integer, integer) to authenticated;

-- Stripe payments: tutor share = tutor pay per session times the sessions the payment covers.
create or replace function public.portal_record_stripe_payment(p_token text, p_ref text, p_amount integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare r record; share int;
begin
  select id, claimed_by, price_key, coalesce(session_minutes, 60) as mins into r from public.session_requests where family_token = p_token;
  if r.id is null then return false; end if;
  share := public.portal_tutor_cents(r.price_key, r.mins, public.portal_class_size(r.id))
           * public.portal_sessions_in_payment(r.price_key, r.mins, greatest(p_amount, 0));
  insert into public.session_payments (request_id, tutor_id, amount_cents, tutor_share_cents, source, stripe_ref)
  values (r.id, r.claimed_by, greatest(p_amount, 0), coalesce(share, round(greatest(p_amount, 0) * 0.75)::integer), 'stripe', left(p_ref, 200))
  on conflict (stripe_ref) do nothing;
  return true;
end $$;

-- amb_summary (ambassador portal): use portal_amb_tutor_bonus for the tutor bonus (15% of Thinkr's share).
-- Applied in place on the live definition so nothing else in the function changes.
do $$
declare d text := pg_get_functiondef('public.amb_summary(uuid)'::regprocedure);
  old text := 'case when u.first_amount is not null then round(coalesce(case when public.portal_price_cents(u.first_key) > 0
      then public.portal_price_cents(u.first_key) * u.first_mins / 60.0 end, u.first_amount) * 0.38 * 0.10)::int end as bonus';
begin
  if position(old in d) > 0 then
    execute replace(d, old, 'case when u.first_amount is not null then public.portal_amb_tutor_bonus(u.tid) end as bonus');
  elsif position('portal_amb_tutor_bonus' in d) = 0 then
    raise exception 'amb_summary bonus expression not found';
  end if;
end $$;
