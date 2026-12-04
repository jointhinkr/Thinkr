-- "Needs you" fallback (Dec 4, 2026, Cami's flow): when the tutor a family asked for doesn't take a
-- booking, or nobody claims one in time, Cami picks a tutor and a first-session time in Admin.
-- 1. The tutor accepts (with their Meet link) or says they can't, on their session board.
-- 2. Cami sends it to the family, who approve or say no on their family page.
-- 3. On approve, the match is confirmed and the pay link email goes out right away.
-- suggestion_status: tutor (waiting on tutor), tutor_no, tutor_ok (ready to send), family (waiting on
-- family), family_no, approved.
alter table public.session_requests add column if not exists suggested_start timestamptz;
alter table public.session_requests add column if not exists suggested_meet text;
alter table public.session_requests add column if not exists requested_passed_at timestamptz;
alter table public.session_requests drop constraint if exists session_requests_suggestion_status_chk;
alter table public.session_requests add constraint session_requests_suggestion_status_chk
  check (suggestion_status is null or suggestion_status in ('tutor','tutor_no','tutor_ok','family','family_no','approved'));
drop function if exists public.admin_suggest_tutor(uuid, uuid);

create or replace function public.portal_level_key(p_level text)
 returns text language sql immutable set search_path to ''
as $$ select case p_level when 'High school' then 'hs' when 'College' then 'college' when 'Graduate' then 'grad' end $$;

create or replace function public.admin_offer_tutor(p_id uuid, p_tutor uuid, p_start timestamptz)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare r record; t record;
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  select * into r from public.session_requests where id = p_id for update;
  if r.id is null or r.status <> 'open' then raise exception 'This booking is not open anymore.'; end if;
  if r.suggestion_status in ('tutor','family') then raise exception 'This booking is already waiting on an answer.'; end if;
  select user_id, first_name, level into t from public.portal_tutors where user_id = p_tutor and active;
  if t.user_id is null then raise exception 'Pick an active tutor.'; end if;
  if r.price_key is distinct from 'hw' and public.portal_level_key(t.level) is null then
    raise exception 'That tutor has no level on their profile yet.'; end if;
  if p_start is null or p_start < now() or p_start > now() + interval '120 days' then
    raise exception 'Pick a first session time in the future.'; end if;
  update public.session_requests
     set suggested_tutor = t.user_id, suggested_start = p_start, suggested_meet = null,
         suggestion_status = 'tutor', suggestion_at = now()
   where id = r.id;
  return jsonb_build_object('tutor', t.first_name);
end $function$;
revoke all on function public.admin_offer_tutor(uuid, uuid, timestamptz) from public, anon;
grant execute on function public.admin_offer_tutor(uuid, uuid, timestamptz) to authenticated;

-- Admin: cancel a suggestion that's waiting, so the booking is back in Needs you.
create or replace function public.admin_cancel_offer(p_id uuid)
 returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  update public.session_requests set suggestion_status = null, suggested_tutor = null, suggested_start = null, suggested_meet = null
   where id = p_id and status = 'open' and suggestion_status is distinct from 'approved';
end $function$;
revoke all on function public.admin_cancel_offer(uuid) from public, anon;
grant execute on function public.admin_cancel_offer(uuid) to authenticated;

-- Tutor: sessions Thinkr asked them to take. No family contact details, ever.
create or replace function public.portal_my_offers()
 returns table(id uuid, course text, second_course text, student_grade text, curriculum text, language text,
   session_minutes integer, hours_requested integer, suggested_start timestamptz, weekly_hint text, price_key text)
 language sql stable security definer set search_path to ''
as $function$
  select r.id, r.course, r.second_course, r.student_grade, r.curriculum, r.language,
    case when r.price_key = 'hw' then 30 else least(240, greatest(60, coalesce(r.hours_requested, 1) * 60)) end,
    r.hours_requested, r.suggested_start, r.preferred_time,
    case when r.price_key = 'hw' then 'hw' else public.portal_level_key(t.level) end
  from public.session_requests r
  left join public.portal_tutors t on t.user_id = r.suggested_tutor
  where r.status = 'open' and r.suggestion_status = 'tutor' and r.suggested_tutor = auth.uid()
  order by r.suggested_start;
$function$;
grant execute on function public.portal_my_offers() to authenticated;

create or replace function public.portal_answer_offer(p_id uuid, p_yes boolean, p_meet text default null)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare m text := btrim(coalesce(p_meet, ''));
begin
  if p_yes and (m !~ '^https://meet\.google\.com/[A-Za-z0-9-]+(\?[^\s]*)?$' or char_length(m) > 200) then
    raise exception 'Paste your Google Meet link. It starts with https://meet.google.com/'; end if;
  update public.session_requests
     set suggestion_status = case when p_yes then 'tutor_ok' else 'tutor_no' end,
         suggested_meet = case when p_yes then m end, suggestion_at = now()
   where id = p_id and status = 'open' and suggestion_status = 'tutor' and suggested_tutor = auth.uid();
  if not found then raise exception 'This request changed. Reload the board.'; end if;
end $function$;
revoke all on function public.portal_answer_offer(uuid, boolean, text) from public, anon;
grant execute on function public.portal_answer_offer(uuid, boolean, text) to authenticated;

create or replace function public.admin_send_offer(p_id uuid)
 returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  update public.session_requests set suggestion_status = 'family', suggestion_at = now()
   where id = p_id and status = 'open' and suggestion_status = 'tutor_ok';
  if not found then raise exception 'The tutor has to accept first.'; end if;
end $function$;
revoke all on function public.admin_send_offer(uuid) from public, anon;
grant execute on function public.admin_send_offer(uuid) to authenticated;

-- Family page: the tutor they asked for, and the offer waiting on them. First names only.
create or replace function public.family_tutor_choice(p_token text)
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select case when r.id is null then null else jsonb_build_object(
    'requested', (select t.first_name from public.portal_tutors t where t.user_id = r.requested_tutor),
    'status', r.suggestion_status,
    'offer', case when r.suggestion_status = 'family' and r.status = 'open' then (
      select jsonb_build_object('first_name', t.first_name, 'level', t.level, 'one_line', t.one_line, 'classes', t.classes,
        'start', r.suggested_start,
        'minutes', case when r.price_key = 'hw' then 30 else least(240, greatest(60, coalesce(r.hours_requested, 1) * 60)) end,
        'price_key', case when r.price_key = 'hw' then 'hw' else public.portal_level_key(t.level) end)
        from public.portal_tutors t where t.user_id = r.suggested_tutor) end) end
  from (select 1) x left join public.session_requests r on r.family_token = p_token and p_token ~ '^[0-9a-f]{48}$';
$function$;
grant execute on function public.family_tutor_choice(text) to anon, authenticated;

-- The family's answer. Yes confirms the match (the suggestion-answer function then emails the pay
-- link). No sends the booking back to Cami's Needs you list.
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
  if t.user_id is null or pk is null or r.suggested_meet is null or r.suggested_start is null then
    return jsonb_build_object('ok', false); end if;
  update public.session_requests
     set status = 'matched', claimed_by = t.user_id, claimed_at = now(), matched_at = now(),
         session_start = r.suggested_start, meet_link = r.suggested_meet, price_key = pk,
         session_minutes = case when pk = 'hw' then 30 else least(240, greatest(60, coalesce(r.hours_requested, 1) * 60)) end,
         weekly = false, requested_tutor = t.user_id, suggestion_status = 'approved', suggestion_at = now()
   where id = r.id;
  return jsonb_build_object('ok', true, 'yes', true, 'id', r.id, 'tutor', t.first_name);
end $function$;
revoke all on function public.family_answer_suggestion(text, boolean) from public;
grant execute on function public.family_answer_suggestion(text, boolean) to anon, authenticated;

-- While Thinkr is setting one up, no other tutor can claim it from the board.
create or replace function public.portal_board_v3()
 returns table(id uuid, created_at timestamp with time zone, request_type text, tutor_type text, student_grade text, course text, curriculum text, needs text, language text, availability text, preferred_time text, last_minute boolean, status text, mine boolean, claimed_at timestamp with time zone, session_start timestamp with time zone, session_minutes integer, weekly boolean, meet_link text, hours_requested integer, second_course text, auto boolean, price_key text, paid boolean)
 language sql stable security definer set search_path to ''
as $function$
  select r.id, r.created_at, r.request_type, r.tutor_type, r.student_grade, r.course, r.curriculum,
    case when r.claimed_by = auth.uid() and r.status = 'matched' then r.needs end, r.language,
    r.availability, r.preferred_time, r.last_minute, r.status, coalesce(r.claimed_by = auth.uid(), false), r.claimed_at,
    case when r.claimed_by = auth.uid() then r.session_start end,
    case when r.claimed_by = auth.uid() or r.status = 'open' then r.session_minutes end,
    case when r.claimed_by = auth.uid() then r.weekly else false end,
    case when r.claimed_by = auth.uid() and r.status = 'matched' then r.meet_link end,
    r.hours_requested, r.second_course,
    public.portal_auto_claimable(r.request_type, r.tutor_type, r.price_key),
    case when r.claimed_by = auth.uid() then r.price_key end,
    case when r.claimed_by = auth.uid() then exists (select 1 from public.session_payments p where p.request_id = r.id) end
  from public.session_requests r
  where (public.portal_board_ready() or public.is_portal_admin())
    and ((r.status = 'open' and r.suggestion_status is null or r.suggestion_status in ('tutor_no','family_no') and r.status = 'open')
         and ((r.requested_tutor = auth.uid() and r.requested_passed_at is null)
              or (r.requested_tutor is null and public.portal_fits_me(r.tutor_type, r.price_key)))
         or (r.claimed_by = auth.uid() and r.status in ('claimed','matched')))
  order by r.last_minute desc, r.created_at;
$function$;

create or replace function public.portal_claim_request(p_id uuid, p_note text default null::text)
 returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if not public.portal_board_ready() then raise exception 'Finish your checklist before picking students.'; end if;
  update public.session_requests
     set status = 'claimed', claimed_by = auth.uid(), claimed_at = now(), claim_note = left(nullif(trim(p_note),''), 400)
   where id = p_id and status = 'open' and (requested_tutor is null or requested_tutor = auth.uid())
     and (suggestion_status is null or suggestion_status in ('tutor_no','family_no'));
  if not found then raise exception 'Another tutor just picked this student, or the request was closed.'; end if;
end $function$;


create or replace function public.portal_claim_and_match(p_id uuid, p_start timestamp with time zone, p_weekly boolean default false, p_meet text default null::text, p_note text default null::text)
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
  -- The tutor a family asked for can always take it, at their own level's rate.
  if r.requested_tutor = auth.uid() then lvl := 'any'; end if;
  if lvl <> 'any' and tl is distinct from lvl then raise exception 'This booking is for a % tutor.', lower(lvl); end if;
  if p_start is null or p_start < now() - interval '30 minutes' or p_start > now() + interval '120 days' then
    raise exception 'Pick the date and time of the first session.'; end if;
  if m !~ '^https://meet\.google\.com/[A-Za-z0-9-]+(\?[^\s]*)?$' or char_length(m) > 200 then
    raise exception 'Paste your Google Meet link. It starts with https://meet.google.com/'; end if;
  pk := case when r.price_key = 'hw' then 'hw'
    when lvl = 'High school' then 'hs' when lvl = 'College' then 'college' when lvl = 'Graduate' then 'grad'
    else case tl when 'High school' then 'hs' when 'College' then 'college' when 'Graduate' then 'grad' end end;
  if pk is null then raise exception 'Your tutor level is missing from your profile. Ask Thinkr to add it.'; end if;
  mins := case when pk = 'hw' then 30 else least(240, greatest(60, coalesce(r.hours_requested, 1) * 60)) end;
  wk := pk <> 'hw' and coalesce(p_weekly, false);
  update public.session_requests
     set status = 'matched', claimed_by = auth.uid(), claimed_at = now(), claim_note = left(nullif(btrim(p_note), ''), 400),
         matched_at = now(), session_start = p_start, session_minutes = mins, weekly = wk, meet_link = m, price_key = pk
   where id = r.id;
  return jsonb_build_object('price_key', pk, 'minutes', mins, 'weekly', wk,
    'paid', exists (select 1 from public.session_payments p where p.request_id = r.id));
end $function$;

-- The tutor a family asked for can say they can't take it. It then goes straight to Cami's
-- Needs you list and leaves their board.
alter table public.session_requests add column if not exists requested_passed_at timestamptz;
create or replace function public.portal_pass_request(p_id uuid)
 returns void language plpgsql security definer set search_path to ''
as $function$
begin
  update public.session_requests set requested_passed_at = now()
   where id = p_id and status = 'open' and requested_tutor = auth.uid() and requested_passed_at is null;
  if not found then raise exception 'This request changed. Reload the board.'; end if;
end $function$;
revoke all on function public.portal_pass_request(uuid) from public, anon;
grant execute on function public.portal_pass_request(uuid) to authenticated;
