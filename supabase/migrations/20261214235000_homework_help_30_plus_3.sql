-- Homework help back to $30 for 30 minutes plus a $3 Thinkr fee = $33 (Dec 14, 2026, Cami: "its 30+3").
-- Tutor still gets a flat 70% ($21). Packages: 5, 10 or 20 sessions with one $3 fee ($153, $303, $603).
-- portal_sessions_in_payment reads these two functions, so $33, $153, $303 and $603 payments count 1, 5, 10 and 20 sessions.

create or replace function public.portal_price_cents(p_key text) returns integer
language sql immutable set search_path = '' as $$
  select case p_key when 'hs' then 5000 when 'college' then 6500 when 'grad' then 7500
    when 'group' then 3000 when 'class' then 3000 when 'hw' then 6000 end;
$$;

create or replace function public.portal_fee_cents(p_key text, p_mins integer) returns integer
language sql immutable set search_path = '' as $$
  select case when coalesce(p_key, '') in ('group', 'class') then 0 when p_key = 'hw' then 300
    when coalesce(p_mins, 60) <= 30 then 250 else 500 end;
$$;

create or replace function pg_temp.must_replace(d text, a text, b text) returns text language plpgsql as $$
begin
  if position(a in d) = 0 then raise exception 'migration patch did not match: %', left(a, 80); end if;
  return replace(d, a, b);
end $$;

do $mig$
declare d text;
begin
  d := pg_get_functiondef('public.portal_family_view(text)'::regprocedure);
  d := pg_temp.must_replace(d, 'case when x.price_key = ''hw'' then 500 when x.fam_hours >= 10 then 0',
    'case when x.price_key = ''hw'' then 300 when x.fam_hours >= 10 then 0');
  execute d;
end $mig$;
