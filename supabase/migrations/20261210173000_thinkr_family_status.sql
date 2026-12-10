-- Family status names (Dec 10, 2026, Cami picked Bronze, Silver, Gold). Levels are a setting, so the names and
-- the session counts can change without new code. Gold matches free Thinkr+ (10 paid sessions in a month).
-- Cami's final call (Dec 10, 10:44 AM): one status only, Thinkr Gold: 10+ paid sessions in a month on that account: first pick of
-- tutors' open times and free Thinkr+. It resets each month. Bronze and Silver were dropped (see 20261210180000). family_status_carry_over (off) would let a
-- family keep last month's level through this month instead.
insert into public.thinkr_settings (key, value) values
  ('family_status_levels', '[{"name":"Bronze","from":1},{"name":"Silver","from":5},{"name":"Gold","from":10}]'::jsonb),
  ('family_status_carry_over', 'false'::jsonb)
  on conflict (key) do nothing;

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
    where s.key = 'family_status_levels'),
  co as (select coalesce((select (value #>> '{}')::boolean from public.thinkr_settings where key = 'family_status_carry_over'), false) as on_),
  best as (select case when co.on_ then greatest(n.this_month, n.last_month) else n.this_month end as b from n, co)
  select jsonb_build_object('this_month', n.this_month, 'last_month', n.last_month,
    'needed', public.thinkr_free_plus_sessions(),
    'free_plus', (select best.b from best) >= public.thinkr_free_plus_sessions(),
    'status', (select lv.name from lv, best where best.b >= lv.from_n order by lv.from_n desc limit 1),
    'next_status', (select lv.name from lv where lv.from_n > n.this_month order by lv.from_n limit 1),
    'next_from', (select lv.from_n from lv where lv.from_n > n.this_month order by lv.from_n limit 1),
    'levels', coalesce((select jsonb_agg(jsonb_build_object('name', lv.name, 'from', lv.from_n) order by lv.from_n) from lv), '[]'::jsonb))
  from n;
$$;
