-- Exact-time bookings: a "no" to a tutor's new time puts the booking back on the board at the family's time,
-- and a "yes" keeps the length the family booked.
CREATE OR REPLACE FUNCTION public.family_answer_suggestion(p_token text, p_yes boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record; t record; pk text;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{48}$' then raise exception 'Bad link.'; end if;
  select * into r from public.session_requests where family_token = p_token for update;
  if r.id is null or r.status <> 'open' or r.suggestion_status is distinct from 'family' then
    return jsonb_build_object('ok', false); end if;
  select user_id, first_name, level into t from public.portal_tutors where user_id = r.suggested_tutor;
  if not p_yes then
    if r.fixed_time then
      update public.session_requests set suggestion_status = null, suggested_tutor = null, suggested_start = null,
             suggested_meet = null, suggestion_at = now() where id = r.id;
    else
      update public.session_requests set suggestion_status = 'family_no', suggestion_at = now() where id = r.id;
    end if;
    return jsonb_build_object('ok', true, 'yes', false);
  end if;
  pk := case when r.price_key = 'hw' then 'hw' else public.portal_level_key(t.level) end;
  if t.user_id is null or pk is null or r.suggested_start is null then
    return jsonb_build_object('ok', false); end if;
  update public.session_requests
     set status = 'matched', claimed_by = t.user_id, claimed_at = now(), matched_at = now(),
         session_start = r.suggested_start, meet_link = coalesce(r.suggested_meet, r.meet_link), price_key = pk,
         session_minutes = case when pk = 'hw' then 30
           when r.fixed_time and r.session_minutes is not null then r.session_minutes
           else least(240, greatest(60, coalesce(r.hours_requested, 1) * 60)) end,
         weekly = false, requested_tutor = t.user_id, suggestion_status = 'approved', suggestion_at = now()
   where id = r.id;
  return jsonb_build_object('ok', true, 'yes', true, 'id', r.id, 'tutor', t.first_name);
end $function$;
