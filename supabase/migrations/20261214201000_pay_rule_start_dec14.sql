-- Dec 14, 2026: the bundle shipped a day early (Cami: "Can you deploy it today"), so the pay-after-accept
-- deadline applies to claims from Dec 14, 3:15 PM ET.
create or replace function public.thinkr_pay_rule_start() returns timestamptz
language sql stable set search_path = '' as $$ select timestamptz '2026-12-14 15:15:00 America/New_York' $$;
