-- Promo codes at Stripe checkout (Dec 9, 2026). Cami: "ok so how do we set up a 20 percent code on stripe?"
-- Thinkr absorbs every discount. A session paid with a code still counts at its full list price everywhere
-- the site counts sessions or works out pay: amount_cents stays the list price (Stripe's amount_subtotal,
-- before the discount), so the Loyalty Ladder, tutor pay, package splits and session counts don't change.
-- discount_cents records what the code took off. What the family actually paid is amount_cents - discount_cents,
-- and Admin's "What Thinkr makes" takes the discount out of Thinkr's share only.

alter table public.session_payments add column if not exists discount_cents integer not null default 0;
alter table public.stripe_unmatched_payments add column if not exists discount_cents integer not null default 0;

-- Called by the Stripe webhook right after it records a payment. Spreads the discount over the payment's rows
-- (a package is one row per session: the first row's ref is the Checkout Session id, the others ref#2, ref#3, ...),
-- the remainder on the first row, the same way the amount itself is split. Sets the value, so a Stripe retry
-- of the same event changes nothing. Also marks a payment still waiting in "Payments to match".
create or replace function public.portal_apply_stripe_discount(p_ref text, p_discount integer)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare d int := greatest(coalesce(p_discount, 0), 0); r0 text := left(p_ref, 200); r1 text := left(p_ref, 190) || '#';
  n int; per int; extra int;
begin
  if nullif(p_ref, '') is null then return 0; end if;
  update public.stripe_unmatched_payments set discount_cents = least(d, amount_cents) where stripe_ref = r0;
  select count(*) into n from public.session_payments
   where stripe_ref = r0 or left(stripe_ref, char_length(r1)) = r1;
  if n = 0 then return 0; end if;
  per := d / n; extra := d - per * n;
  update public.session_payments
     set discount_cents = least(amount_cents, per + case when stripe_ref = r0 then extra else 0 end)
   where stripe_ref = r0 or left(stripe_ref, char_length(r1)) = r1;
  return n;
end $function$;

revoke all on function public.portal_apply_stripe_discount(text, integer) from public, anon, authenticated;
grant execute on function public.portal_apply_stripe_discount(text, integer) to service_role;

-- Matching a waiting payment in Admin carries its discount onto the new session rows.
-- Same signature and defaults as before.
create or replace function public.portal_admin_record_payment(p_request uuid, p_amount integer, p_note text default null::text, p_unmatched uuid default null::uuid)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare u record; n int;
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_unmatched is not null then
    select * into u from public.stripe_unmatched_payments where id = p_unmatched and resolved_at is null;
    if u.id is null then raise exception 'That payment was already added.'; end if;
    n := public.portal_insert_payment(p_request, u.stripe_ref, u.amount_cents, 'stripe', p_note);
    if coalesce(u.discount_cents, 0) > 0 then perform public.portal_apply_stripe_discount(u.stripe_ref, u.discount_cents); end if;
    update public.stripe_unmatched_payments set resolved_at = now(), request_id = p_request where id = u.id;
  else
    if coalesce(p_amount, 0) <= 0 then raise exception 'Enter an amount like 65.'; end if;
    n := public.portal_insert_payment(p_request, null, p_amount, 'admin', p_note);
  end if;
  if n = 0 then raise exception 'That request was not found.'; end if;
  return n;
end $function$;

-- Payment alert emails show what the family actually paid. Same body as before apart from the two amounts.
create or replace function public.admin_alert_claim()
returns jsonb
language plpgsql
security definer
set search_path to ''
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
    select jsonb_build_object('kind', 'payment', 'at', p.paid_at, 'amount_cents', p.amount_cents - coalesce(p.discount_cents, 0), 'package_size', p.package_size, 'course', r.course)
      from public.session_payments p left join public.session_requests r on r.id = p.request_id
      where p.paid_at > c0 and p.paid_at <= c1 and coalesce(p.amount_cents, 0) > 0 and p.source ilike 'stripe%'
    union all
    select jsonb_build_object('kind', 'unmatched', 'at', s.created_at, 'amount_cents', s.amount_cents - coalesce(s.discount_cents, 0))
      from public.stripe_unmatched_payments s where s.created_at > c0 and s.created_at <= c1
    union all
    select jsonb_build_object('kind', 'tip', 'at', t.paid_at, 'amount_cents', t.amount_cents, 'tutor_name', t.tutor_name)
      from public.session_tips t where t.paid_at > c0 and t.paid_at <= c1 and t.source ilike 'stripe%'
  ) s;
  update public.admin_alert_state set cursor_at = c1 where id = 1;
  return jsonb_build_object('to', (select value from public.site_settings where key = 'alert_email'), 'items', items);
end $function$;
