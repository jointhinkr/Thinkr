-- Dec 5, 2026: Thinkr now makes each session's Google Meet link itself and adds it in Admin.
-- Tutors no longer paste one when they claim a booking or approve a session Thinkr asked them to take.
-- A blank link is allowed (stored as null); a link that is given must still be a Google Meet link.
-- The paid lock is unchanged: families only see the link after they pay.

create or replace function public.portal_answer_offer(p_id uuid, p_yes boolean, p_meet text default null)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare m text := btrim(coalesce(p_meet, ''));
begin
  if p_yes and m <> '' and (m !~ '^https://meet\.google\.com/[A-Za-z0-9-]+(\?[^\s]*)?$' or char_length(m) > 200) then
    raise exception 'That does not look like a Google Meet link. Leave it blank and Thinkr adds one.'; end if;
  update public.session_requests
     set suggestion_status = case when p_yes then 'tutor_ok' else 'tutor_no' end,
         suggested_meet = case when p_yes then nullif(m, '') end, suggestion_at = now()
   where id = p_id and status = 'open' and suggestion_status = 'tutor' and suggested_tutor = auth.uid();
  if not found then raise exception 'This request changed. Reload the board.'; end if;
end $function$;

create or replace function public.portal_claim_and_match(p_id uuid, p_start timestamp with time zone, p_weekly boolean default false, p_meet text default null, p_note text default null)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r record; lvl text; tl text; pk text; mins int; wk boolean; m text := btrim(coalesce(p_meet, ''));
begin
  if not public.portal_board_ready() then raise exception 'Finish your checklist before taking students.'; end if;
  select * into r from public.session_requests where id = p_id for update;
  if r.id is null or r.status <> 'open' then raise exception 'Another tutor just took this session, or it was closed.'; end if;
  if r.requested_tutor is not null and r.requested_tutor is distinct from auth.uid() then
    raise exception 'This family asked for a different tutor.'; end if;
  if r.suggestion_status in ('tutor','tutor_ok','family') then
    raise exception 'Thinkr is setting this one up with another tutor.'; end if;
  if not public.portal_auto_claimable(r.request_type, r.tutor_type, r.price_key) then
    raise exception 'Thinkr sets this one up. Use Send to Thinkr instead.'; end if;
  lvl := public.portal_request_level(r.tutor_type, r.price_key);
  select t.level into tl from public.portal_tutors t where t.user_id = auth.uid();
  if r.requested_tutor = auth.uid() then lvl := 'any'; end if;
  if lvl <> 'any' and tl is distinct from lvl then raise exception 'This booking is for a % tutor.', lower(lvl); end if;
  if p_start is null or p_start < now() - interval '30 minutes' or p_start > now() + interval '120 days' then
    raise exception 'Pick the date and time of the first session.'; end if;
  if not public.portal_before_test(p_start, r.test_date) then
    raise exception 'The student has a test on %. Pick a time on or before that day.', to_char(r.test_date, 'Mon FMDD'); end if;
  if m <> '' and (m !~ '^https://meet\.google\.com/[A-Za-z0-9-]+(\?[^\s]*)?$' or char_length(m) > 200) then
    raise exception 'That does not look like a Google Meet link. Leave it blank and Thinkr adds one.'; end if;
  pk := case when r.price_key = 'hw' then 'hw'
    when lvl = 'High school' then 'hs' when lvl = 'College' then 'college' when lvl = 'Graduate' then 'grad'
    else case tl when 'High school' then 'hs' when 'College' then 'college' when 'Graduate' then 'grad' end end;
  if pk is null then raise exception 'Your tutor level is missing from your profile. Ask Thinkr to add it.'; end if;
  mins := case when pk = 'hw' then 30 else least(240, greatest(60, coalesce(r.hours_requested, 1) * 60)) end;
  wk := pk <> 'hw' and coalesce(p_weekly, false);
  update public.session_requests
     set status = 'matched', claimed_by = auth.uid(), claimed_at = now(), claim_note = left(nullif(btrim(p_note), ''), 400),
         matched_at = now(), session_start = p_start, session_minutes = mins, weekly = wk,
         meet_link = coalesce(nullif(m, ''), r.meet_link), price_key = pk
   where id = r.id;
  return jsonb_build_object('price_key', pk, 'minutes', mins, 'weekly', wk,
    'paid', exists (select 1 from public.session_payments p where p.request_id = r.id));
end $function$;

-- The family's yes no longer waits on a tutor's Meet link; Thinkr adds it in Admin.
create or replace function public.family_answer_suggestion(p_token text, p_yes boolean)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r record; t record; pk text;
begin
  if coalesce(p_token, '') !~ '^[0-9a-f]{48}$' then raise exception 'Bad link.'; end if;
  select * into r from public.session_requests where family_token = p_token for update;
  if r.id is null or r.status <> 'open' or r.suggestion_status is distinct from 'family' then
    return jsonb_build_object('ok', false); end if;
  select user_id, first_name, level into t from public.portal_tutors where user_id = r.suggested_tutor;
  if not p_yes then
    update public.session_requests set suggestion_status = 'family_no', suggestion_at = now() where id = r.id;
    return jsonb_build_object('ok', true, 'yes', false);
  end if;
  pk := case when r.price_key = 'hw' then 'hw' else public.portal_level_key(t.level) end;
  if t.user_id is null or pk is null or r.suggested_start is null then
    return jsonb_build_object('ok', false); end if;
  update public.session_requests
     set status = 'matched', claimed_by = t.user_id, claimed_at = now(), matched_at = now(),
         session_start = r.suggested_start, meet_link = coalesce(r.suggested_meet, r.meet_link), price_key = pk,
         session_minutes = case when pk = 'hw' then 30 else least(240, greatest(60, coalesce(r.hours_requested, 1) * 60)) end,
         weekly = false, requested_tutor = t.user_id, suggestion_status = 'approved', suggestion_at = now()
   where id = r.id;
  return jsonb_build_object('ok', true, 'yes', true, 'id', r.id, 'tutor', t.first_name);
end $function$;
