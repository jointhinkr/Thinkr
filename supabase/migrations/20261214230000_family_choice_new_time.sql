-- Family page: when a tutor offers a new time for an exact-time booking, show the time the family booked too.
CREATE OR REPLACE FUNCTION public.family_tutor_choice(p_token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when r.id is null then null else jsonb_build_object(
    'requested', (select t.first_name from public.portal_tutors t where t.user_id = r.requested_tutor),
    'status', r.suggestion_status,
    'offer', case when r.suggestion_status = 'family' and r.status = 'open' then (
      select jsonb_build_object('first_name', t.first_name, 'level', t.level, 'one_line', t.one_line, 'classes', t.classes,
        'start', r.suggested_start,
        'booked_at', case when r.fixed_time then r.wanted_at end,
        'minutes', case when r.price_key = 'hw' then 30 when r.fixed_time and r.session_minutes is not null then r.session_minutes else least(240, greatest(60, coalesce(r.hours_requested, 1) * 60)) end,
        'price_key', case when r.price_key = 'hw' then 'hw' else public.portal_level_key(t.level) end)
        from public.portal_tutors t where t.user_id = r.suggested_tutor) end) end
  from (select 1) x left join public.session_requests r on r.family_token = p_token and p_token ~ '^[0-9a-f]{48}$';
$function$;
