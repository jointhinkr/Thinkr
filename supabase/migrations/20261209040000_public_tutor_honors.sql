-- Dec 9 (Cami): "what our tutors have earned" counter under both tutor maps.
-- Totals only, across active published tutors. Never returns a name, a tutor's own grades or any private field.
-- AP 5s: grade 5 on a course whose name starts with AP (AP Calc, APES, APUSH). Florida EOC 5s like Civics don't count.
-- A's: A-, A and A+ all count as A. 4s are left out for now (her words: "dont showcase 4s yet").
create or replace function public.public_tutor_honors()
returns jsonb
language sql
stable
security definer
set search_path to ''
as $$
  with c as (
    select upper(btrim(e->>'grade')) g, btrim(e->>'course') course
    from public.portal_tutors t, jsonb_array_elements(case when jsonb_typeof(t.classes)='array' then t.classes else '[]'::jsonb end) e
    where t.active is not false and t.published is true and jsonb_typeof(e)='object'
  )
  select jsonb_build_object(
    'ap5',    count(*) filter (where g='5' and course ~* '^AP'),
    'a',      count(*) filter (where g in ('A-','A','A+')),
    'sat800', count(*) filter (where g='800' and course ~* '\mSAT\M'),
    'act35',  count(*) filter (where g in ('35','36') and course ~* '\mACT\M'))
  from c;
$$;
revoke all on function public.public_tutor_honors() from public;
grant execute on function public.public_tutor_honors() to anon, authenticated;
