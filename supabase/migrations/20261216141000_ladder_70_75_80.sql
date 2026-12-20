-- Loyalty Ladder (Dec 16, 2026, Cami: "Yes, 70/75/80", "Go"): tutors keep 70% of paid hours 1 to 3,
-- 75% of hours 4 to 9 (was 80%) and 80% from hour 10 on (was 85%). Steps and hour counting unchanged.
-- Going forward only: tutor shares already saved on session_payments do not change.
-- 30-minute homework help stays a flat 70% and is not on the Ladder.
create or replace function public.portal_ladder_pct(p_n integer)
returns integer
language sql
immutable
set search_path to ''
as $$
  select case when coalesce(p_n, 1) <= 3 then 70 when p_n <= 9 then 75 else 80 end;
$$;
