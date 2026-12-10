-- Family loyalty (Dec 10, 2026, Cami: "like10 sesions a month"): families who book enough paid sessions in a
-- calendar month (Eastern time) get Thinkr+ free. Status names and the monthly reset are in 20261210173000.
-- The number lives in thinkr_settings so it can change without new code. Each paid session is one row in
-- session_payments (packages too). A family is matched by the email on the booking, the student email or the
-- guardian email.

create table if not exists public.thinkr_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.thinkr_settings enable row level security;
revoke all on public.thinkr_settings from anon, authenticated;
grant select, update on public.thinkr_settings to authenticated;
drop policy if exists "settings admin read" on public.thinkr_settings;
create policy "settings admin read" on public.thinkr_settings for select to authenticated using (public.is_portal_admin());
drop policy if exists "settings admin update" on public.thinkr_settings;
create policy "settings admin update" on public.thinkr_settings for update to authenticated
  using (public.is_portal_admin()) with check (public.is_portal_admin());
insert into public.thinkr_settings (key, value) values ('free_plus_sessions_per_month', '10'::jsonb)
  on conflict (key) do nothing;

create or replace function public.thinkr_free_plus_sessions()
returns integer language sql stable security definer set search_path to '' as $$
  select greatest(1, coalesce((select (value #>> '{}')::int from public.thinkr_settings where key = 'free_plus_sessions_per_month'), 10));
$$;

-- Paid sessions for the signed-in account's email: this month and last month (Eastern time).
create or replace function public.thinkr_family_loyalty()
returns jsonb language sql stable security definer set search_path to '' as $$
  with me as (select lower(btrim(coalesce(auth.jwt() ->> 'email', ''))) as e),
  m as (select date_trunc('month', now() at time zone 'America/New_York') as this_start),
  paid as (
    select distinct p.id, (p.paid_at at time zone 'America/New_York') as at
    from public.session_payments p
    join public.session_request_contacts c on c.request_id = p.request_id, me
    where me.e <> '' and me.e in (lower(btrim(coalesce(c.email, ''))), lower(btrim(coalesce(c.student_email, ''))),
                                 lower(btrim(coalesce(c.guardian_email, ''))))),
  n as (
    select count(*) filter (where paid.at >= m.this_start) as this_month,
           count(*) filter (where paid.at >= m.this_start - interval '1 month' and paid.at < m.this_start) as last_month
    from paid, m)
  select jsonb_build_object('this_month', n.this_month, 'last_month', n.last_month,
    'needed', public.thinkr_free_plus_sessions(),
    'free_plus', greatest(n.this_month, n.last_month) >= public.thinkr_free_plus_sessions())
  from n;
$$;

create or replace function public.thinkr_family_free_plus()
returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce((public.thinkr_family_loyalty() ->> 'free_plus')::boolean, false);
$$;

create or replace function public.thinkr_vault_level()
returns text language sql stable security definer set search_path to '' as $$
  select case
    when auth.uid() is null then 'guest'
    when public.portal_study_access() then 'member'
    when public.thinkr_family_free_plus() then 'member'
    when public.thinkr_vault_founder() and public.thinkr_vault_founding_open() then 'member'
    else 'free' end;
$$;

revoke all on function public.thinkr_free_plus_sessions() from public;
revoke all on function public.thinkr_family_loyalty() from public;
revoke all on function public.thinkr_family_free_plus() from public;
grant execute on function public.thinkr_free_plus_sessions() to authenticated;
grant execute on function public.thinkr_family_loyalty() to authenticated;
grant execute on function public.thinkr_family_free_plus() to authenticated;
