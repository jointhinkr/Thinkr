-- Sessions taught line on the home page (Dec 7, 2026).
-- Cami: show it once Thinkr has taught 25 paid sessions. Until then this returns null,
-- so the site shows nothing and the real count stays private.
-- A session counts once it has ended and the family has paid for it. Weekly bookings count
-- each week that has passed, up to the number of sessions paid.
-- Shown rounded down: by 5 under 100, by 10 under 1,000, by 100 after that ("40+ sessions taught").
create or replace function public.public_sessions_taught()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  with s as (
    select r.session_start, coalesce(r.session_minutes, 60) as mins, coalesce(r.weekly, false) as weekly,
      coalesce((public.portal_family_view(r.family_token)->>'sessions_paid')::int, 0) as paid
    from public.session_requests r
    where r.status = 'matched' and r.session_start is not null and r.claimed_by is not null and r.family_token is not null
  ), n as (
    select coalesce(sum(least(s.paid,
      case when now() < s.session_start + make_interval(mins => s.mins) then 0
           when s.weekly then floor(extract(epoch from now() - (s.session_start + make_interval(mins => s.mins))) / 604800)::int + 1
           else 1 end)), 0)::int as taught
    from s
  )
  select case when taught < 25 then null
              when taught < 100 then (taught / 5) * 5
              when taught < 1000 then (taught / 10) * 10
              else (taught / 100) * 100 end
  from n;
$$;

revoke all on function public.public_sessions_taught() from public;
grant execute on function public.public_sessions_taught() to anon, authenticated;
