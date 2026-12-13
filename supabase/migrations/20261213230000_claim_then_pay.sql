-- Book, then claim, then pay (Dec 13, 2026).
-- Families pick exact Eastern times. A tutor claims the request. The family is charged
-- that tutor's rate only after the claim. Nothing here runs against the live database
-- until you apply this file yourself.
--
-- 1. requested_slots: the exact start times the family chose (UTC timestamps).
-- 2. unpaid_reminder_at / slot_released_at: one pay reminder, then the time goes back
--    on the board 12 hours before the session if it is still unpaid.
-- 3. Homework help keeps a 30-minute length, and the price key becomes the claiming
--    tutor's level (hs / college / grad) so the family is not charged the high school
--    price when a college or graduate tutor takes it.
-- 4. portal_save_slots: the site saves the times right after the booking is created.
--    The public key can only fill them in once, on a booking from the last 15 minutes.

alter table public.session_requests add column if not exists requested_slots jsonb;
alter table public.session_requests add column if not exists unpaid_reminder_at timestamptz;
alter table public.session_requests add column if not exists slot_released_at timestamptz;

alter table public.session_requests alter column preferred_time type text;

-- What the family owes, in cents. Tutor pay stays on the pre-fee session price
-- ($50 / $65 / $75 an hour). This number is what the family is asked to pay.
create or replace function public.portal_owed_cents(p_key text, p_mins integer, p_fee_waived boolean)
returns integer
language sql immutable set search_path to ''
as $$
  select case
    when p_key in ('group', 'class') then round(3000 * coalesce(p_mins, 60) / 60.0)::int
    when p_key = 'hs' and coalesce(p_mins, 60) = 30 then 2750
    when p_key = 'college' and coalesce(p_mins, 60) = 30 then 3500
    when p_key = 'grad' and coalesce(p_mins, 60) = 30 then 4000
    when p_key = 'hw' then 2750
    when p_key = 'hs' then round((case when p_fee_waived then 5000 else 5500 end) * coalesce(p_mins, 60) / 60.0)::int
    when p_key = 'college' then round((case when p_fee_waived then 6500 else 7000 end) * coalesce(p_mins, 60) / 60.0)::int
    when p_key = 'grad' then round((case when p_fee_waived then 7500 else 8000 end) * coalesce(p_mins, 60) / 60.0)::int
  end;
$$;

-- 30-minute sessions pay the tutor 70% of that level's half-hour price, every time.
-- The $2.50 fee is not part of tutor pay.
create or replace function public.portal_tutor_cents_at(p_key text, p_mins integer, p_class_n integer, p_ordinal integer)
returns integer
language sql stable set search_path to ''
as $$
  select case
    when p_key in ('group', 'class') then
      round((5000 + 800 * (greatest(coalesce(p_class_n, 3), 3) - 3))::numeric / greatest(coalesce(p_class_n, 3), 3) * coalesce(p_mins, 60) / 60.0)::int
    when coalesce(p_mins, 60) <= 30 and p_key in ('hs', 'college', 'grad', 'hw') then
      round((case p_key when 'college' then 3250 when 'grad' then 3750 else 2500 end) * 0.70)::int
    when public.portal_price_cents(p_key) > 0 then
      round(public.portal_price_cents(p_key) * coalesce(p_mins, 60) / 60.0 * public.portal_ladder_pct(p_ordinal) / 100.0)::int
  end;
$$;

-- Save the family's exact times. Safe for the public site key: the token has to match,
-- the booking has to be brand new, and the times can be written only once.
create or replace function public.portal_save_slots(p_token text, p_slots jsonb)
returns void
language plpgsql security definer set search_path to ''
as $function$
declare n int;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{48}$' then return; end if;
  if jsonb_typeof(p_slots) is distinct from 'array' or jsonb_array_length(p_slots) < 1 or jsonb_array_length(p_slots) > 8 then return; end if;
  n := (select count(*) from jsonb_array_elements_text(p_slots) e where e !~ '^\d{4}-\d\d-\d\dT');
  if n > 0 then return; end if;
  update public.session_requests
     set requested_slots = p_slots,
         preferred_time = left(coalesce(nullif(preferred_time, ''), ''), 500)
   where family_token = p_token
     and requested_slots is null
     and created_at > now() - interval '15 minutes';
end $function$;
revoke all on function public.portal_save_slots(text, jsonb) from public;
grant execute on function public.portal_save_slots(text, jsonb) to anon, authenticated;

-- Also keep the times inside the original booking save, on top of whatever the
-- function looks like in this database today.
create or replace function pg_temp.must_replace(d text, a text, b text) returns text
language plpgsql as $$
begin
  if position(a in d) = 0 then raise exception 'claim-then-pay patch did not match: %', left(a, 120); end if;
  return replace(d, a, b);
end $$;

do $mig$
declare d text;
begin
  d := pg_get_functiondef('public.portal_submit_request(jsonb)'::regprocedure);
  if position('left(p->>''preferred_time'',160)' in d) > 0 then
    d := pg_temp.must_replace(d, 'left(p->>''preferred_time'',160)', 'left(p->>''preferred_time'',500)');
  end if;
  if position('requested_slots' in d) = 0 and position('wanted_at, test_date)' in d) > 0 then
    d := pg_temp.must_replace(d, 'wanted_at, test_date)', 'wanted_at, test_date, requested_slots)');
    d := pg_temp.must_replace(d, 'wa, td)',
      'wa, td, case when coalesce(p->>''session_slots'', '''') ~ ''^\['' then (p->>''session_slots'')::jsonb else null end)');
  end if;
  execute d;

  -- A 30-minute homework request takes the claiming tutor's level as its price,
  -- and stays 30 minutes (hours_requested is 1 for those rows).
  d := pg_get_functiondef('public.portal_claim_and_match(uuid, timestamptz, boolean, text, text)'::regprocedure);
  if position('when r.price_key = ''hw'' then ''hw''' in d) > 0 then
    d := pg_temp.must_replace(d,
      'when r.price_key = ''hw'' then ''hw''',
      'when r.price_key = ''hw'' then case tl when ''High school'' then ''hs'' when ''College'' then ''college'' when ''Graduate'' then ''grad'' else ''hw'' end');
  end if;
  if position('when pk = ''hw'' then 30' in d) > 0 then
    d := pg_temp.must_replace(d,
      'when pk = ''hw'' then 30',
      'when r.price_key = ''hw'' or coalesce(r.session_minutes, 60) = 30 then 30');
  end if;
  execute d;
end $mig$;

-- Rows the reminder job should email or release. Service role only.
create or replace function public.unpaid_holds_due()
returns table(id uuid, action text, session_start timestamptz, course text, family_email text, parent_name text,
  tutor_email text, tutor_first_name text, family_token text, price_text text)
language sql security definer set search_path to ''
as $function$
  with rows as (
    select r.id, r.session_start, r.course, r.family_token, r.price_key, r.session_minutes, r.claimed_at,
      r.unpaid_reminder_at, r.slot_released_at, r.status,
      c.email as family_email, c.parent_name,
      t.email as tutor_email, t.first_name as tutor_first_name,
      coalesce((select sum(p.amount_cents - coalesce(p.discount_cents, 0)) from public.session_payments p where p.request_id = r.id), 0)::int as paid_cents,
      public.portal_family_paid_hours(c.email) as family_hours
    from public.session_requests r
    left join public.session_request_contacts c on c.request_id = r.id
    left join public.portal_tutors t on t.user_id = r.claimed_by
    where r.status = 'matched' and r.session_start is not null and r.session_start > now()
  )
  select x.id,
    case
      when x.paid_cents = 0 and x.slot_released_at is null
       and x.session_start <= now() + interval '12 hours'
       and x.claimed_at < x.session_start - interval '12 hours'
      then 'release'
      when x.paid_cents < coalesce(public.portal_owed_cents(x.price_key, x.session_minutes, x.family_hours >= 10 and coalesce(x.session_minutes, 60) > 30), x.paid_cents)
       and x.unpaid_reminder_at is null
       and x.session_start <= now() + interval '36 hours'
       and x.session_start > now() + interval '12 hours'
      then 'remind'
    end,
    x.session_start, x.course, x.family_email, x.parent_name, x.tutor_email, x.tutor_first_name, x.family_token,
    null::text
  from rows x
  where (
    x.paid_cents = 0 and x.slot_released_at is null
    and x.session_start <= now() + interval '12 hours'
    and x.claimed_at < x.session_start - interval '12 hours'
  ) or (
    x.paid_cents < coalesce(public.portal_owed_cents(x.price_key, x.session_minutes, x.family_hours >= 10 and coalesce(x.session_minutes, 60) > 30), x.paid_cents + 1)
    and x.unpaid_reminder_at is null
    and x.session_start <= now() + interval '36 hours'
    and x.session_start > now() + interval '12 hours'
  );
$function$;
revoke all on function public.unpaid_holds_due() from public, anon, authenticated;

create or replace function public.mark_unpaid_reminder(p_id uuid)
returns boolean
language plpgsql security definer set search_path to ''
as $function$
begin
  update public.session_requests set unpaid_reminder_at = now()
   where id = p_id and unpaid_reminder_at is null and status = 'matched';
  return found;
end $function$;
revoke all on function public.mark_unpaid_reminder(uuid) from public, anon, authenticated;

create or replace function public.release_unpaid_slot(p_id uuid)
returns boolean
language plpgsql security definer set search_path to ''
as $function$
declare r record; paid int;
begin
  select * into r from public.session_requests where id = p_id for update;
  if r.id is null or r.status <> 'matched' or r.session_start is null then return false; end if;
  if r.slot_released_at is not null then return false; end if;
  if r.session_start > now() + interval '12 hours' or r.session_start <= now() then return false; end if;
  if r.claimed_at is null or r.claimed_at >= r.session_start - interval '12 hours' then return false; end if;
  select coalesce(sum(amount_cents - coalesce(discount_cents, 0)), 0)::int into paid from public.session_payments where request_id = r.id;
  if paid > 0 then return false; end if;
  update public.session_requests
     set status = 'open', claimed_by = null, claimed_at = null, matched_at = null,
         session_start = null, weekly = false, family_emailed_at = null,
         price_key = case when coalesce(r.session_minutes, 60) = 30 or r.price_key = 'hw' then 'hw' else null end,
         slot_released_at = now()
   where id = r.id;
  return true;
end $function$;
revoke all on function public.release_unpaid_slot(uuid) from public, anon, authenticated;
