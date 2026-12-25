-- Claim, then pay (Dec 2026).
--
-- A family picks exact session times. Nothing is charged until a tutor claims the request.
-- The family then pays the claiming tutor's rate, not a rate chosen before anyone accepted.
--
-- DO NOT run this against the live database from the deploy. Apply it in the Supabase SQL editor
-- when you are ready. Until it is applied:
--   * exact times still save in availability / preferred_time / wanted_at
--   * the unpaid reminder and the 12-hour release do nothing (they look for the new columns)
--   * homework tutor pay stays at 70% of $25
--
-- Prices the site charges (also in netlify/lib/pricing.js):
--   displayed $50 / $65 / $75 an hour plus a $5 Thinkr fee per session
--   charged $55 / $70 / $80 for a one-hour session
--   after 10 paid hours the fee comes off, so $50 / $65 / $75
--   packages stay n times the hourly rate, plus one $5 fee (off after 10 paid hours)
--   30-minute homework help $25 plus a $5 fee, so $30
-- Tutor percent stays on the $50 / $65 / $75 base. The $5 fee stays with Thinkr.
-- Homework tutor pay stays 70% of the $25.

alter table public.session_requests
  add column if not exists session_slots jsonb not null default '[]'::jsonb;

alter table public.session_requests
  add column if not exists pay_reminded_at timestamptz;

alter table public.session_requests
  add column if not exists unpaid_released_at timestamptz;

-- Homework base in cents for a 30-minute session, before the $5 fee. The fee is not tutor pay.
create or replace function public.portal_hw_base_cents(p_level text) returns integer
language sql immutable set search_path = '' as $$
  select 2500;
$$;

-- When a homework help payment is recorded, pay the tutor 70% of the $25 homework price.
-- Runs before the ambassador cut so the cut uses this amount. Extra package credits
-- (tutor cleared, share 0) are left alone.
create or replace function public.portal_hw_level_share() returns trigger
language plpgsql security definer set search_path = '' as $$
declare lvl text;
begin
  if new.tutor_id is null or coalesce(new.tutor_share_cents, 0) = 0 then return new; end if;
  if not exists (select 1 from public.session_requests r where r.id = new.request_id and r.price_key = 'hw') then
    return new;
  end if;
  select t.level into lvl from public.portal_tutors t where t.user_id = new.tutor_id;
  new.tutor_share_cents := round(public.portal_hw_base_cents(lvl) * 0.70)::int;
  return new;
end $$;

drop trigger if exists aa_hw_level_share on public.session_payments;
create trigger aa_hw_level_share
  before insert or update of tutor_id, tutor_share_cents, request_id
  on public.session_payments
  for each row execute function public.portal_hw_level_share();

-- If the family already picked exact times, the claim uses the earliest one.
-- A tutor cannot move it to a different time from the board.
do $do$
declare d text;
begin
  select pg_get_functiondef('public.portal_claim_and_match(uuid, timestamp with time zone, boolean, text, text)'::regprocedure) into d;
  if position('session_slots' in d) > 0 then
    return;
  end if;
  if position('if p_start is null or p_start < now()' in d) = 0 then
    raise exception 'portal_claim_and_match: time check not found, so the family time was not locked. The portal still sends the family time.';
  end if;
  d := replace(d,
    'if p_start is null or p_start < now()',
    'if jsonb_typeof(r.session_slots) = ''array'' and jsonb_array_length(r.session_slots) > 0 then
       select min((e->>''start'')::timestamptz) into p_start from jsonb_array_elements(r.session_slots) e where coalesce(e->>''start'', '''') <> '''';
     end if;
     if p_start is null or p_start < now()');
  execute d;
end $do$;
