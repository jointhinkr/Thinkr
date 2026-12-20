-- Dec 10, 2026 (Cami): "thats only for the next month after u booked 10 sessions". Thinkr Gold comes from LAST calendar
-- month's paid sessions (Eastern time) and lasts this month only. this_month shows progress toward next month's Gold.
-- The carry-over setting is no longer used.
delete from public.thinkr_settings where key = 'family_status_carry_over';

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
    from paid, m),
  lv as (
    select l ->> 'name' as name, (l ->> 'from')::int as from_n
    from public.thinkr_settings s, jsonb_array_elements(s.value) l
    where s.key = 'family_status_levels')
  select jsonb_build_object('this_month', n.this_month, 'last_month', n.last_month,
    'needed', public.thinkr_free_plus_sessions(),
    'free_plus', n.last_month >= public.thinkr_free_plus_sessions(),
    'status', (select lv.name from lv where n.last_month >= lv.from_n order by lv.from_n desc limit 1),
    'next_month_status', (select lv.name from lv where n.this_month >= lv.from_n order by lv.from_n desc limit 1),
    'next_status', (select lv.name from lv where lv.from_n > n.this_month order by lv.from_n limit 1),
    'next_from', (select lv.from_n from lv where lv.from_n > n.this_month order by lv.from_n limit 1),
    'levels', coalesce((select jsonb_agg(jsonb_build_object('name', lv.name, 'from', lv.from_n) order by lv.from_n) from lv), '[]'::jsonb))
  from n;
$$;
