-- Loyalty Ladder (Dec 7, 2026, Cami): Thinkr keeps 15% from hour 10 on (was 10%), so Star tutors keep 85%.
-- Hours 1 to 3 stay 70% and hours 4 to 9 stay 80%. Tutor shares already saved on past payments do not change.
-- Apply this together with the site deploy that changes the wording.
create or replace function public.portal_ladder_pct(p_n integer)
returns integer language sql immutable set search_path to ''
as $function$
  select case when coalesce(p_n, 1) <= 3 then 70 when p_n <= 9 then 80 else 85 end;
$function$;
