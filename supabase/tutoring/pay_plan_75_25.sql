-- OUTDATED: replaced later on Dec 3, 2026 by the Loyalty Ladder (portal_ladder_pct).
-- Dec 3, 2026 (Cami): one-on-one split changes from 70/30 to 75/25 (tutor 75%, Thinkr 25%).
-- Applied as migration pay_plan_75_25. pay_plan.sql and portal_my_earnings.sql already show 0.75.
do $$
declare f text; d text;
begin
  foreach f in array array['public.portal_tutor_cents(text,integer,integer)', 'public.portal_amb_tutor_bonus(uuid)',
                           'public.portal_record_stripe_payment(text,text,integer)', 'public.portal_my_earnings()'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position('* 0.70)' in d) = 0 then raise exception 'no 0.70 found in %', f; end if;
    execute replace(d, '* 0.70)', '* 0.75)');
  end loop;
end $$;
