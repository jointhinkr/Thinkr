-- Grades counter: SAT Math 750+, SAT Reading and Writing 750+, SAT total 1500+, ACT 35+.
-- Same signature and grants. Keeps sat800 so the live site works until the new page ships.
CREATE OR REPLACE FUNCTION public.public_tutor_honors()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with c as (
    select upper(btrim(e->>'grade')) g, btrim(e->>'course') course
    from public.portal_tutors t, jsonb_array_elements(case when jsonb_typeof(t.classes)='array' then t.classes else '[]'::jsonb end) e
    where t.active is not false and t.published is true and jsonb_typeof(e)='object'
  ), n as (
    select g, course,
      case when g ~ '^[0-9]{1,4}$' then g::int end num,
      course ~* '\mSAT\M' and course !~* '\mPSAT' is_sat,
      course ~* 'math' is_math,
      course ~* '(read|writ|verbal|\mERW\M|\mEBRW\M|english)' is_rw
    from c
  )
  select jsonb_build_object(
    'ap5',      count(*) filter (where g='5' and course ~* '^AP'),
    'a',        count(*) filter (where g in ('A-','A','A+')),
    'sat800',   count(*) filter (where g='800' and is_sat),
    'sat_math', count(*) filter (where is_sat and is_math and num between 750 and 800),
    'sat_rw',   count(*) filter (where is_sat and is_rw and not is_math and num between 750 and 800),
    'sat1500',  count(*) filter (where is_sat and not is_math and not is_rw and num between 1500 and 1600),
    'act35',    count(*) filter (where course ~* '\mACT\M' and num between 35 and 36))
  from n;
$function$;

revoke all on function public.public_tutor_honors() from public;
grant execute on function public.public_tutor_honors() to anon, authenticated;
