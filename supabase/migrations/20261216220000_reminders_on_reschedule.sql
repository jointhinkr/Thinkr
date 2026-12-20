-- Dec 16 (Cami): "emails the morning of at 8am and then 15 min before?", "to tutor and parent/student separatelt".
-- 1. The near reminder moves from about 30 minutes before to about 15 minutes before.
--    Then (her words): "if the session is before 12 pm noon then send it 8pm the night before",
--    "change the 8 ton 6pm and 6am".
-- 2. New first email (sides tutor_morn, family_morn): a session at noon Eastern or later gets it at 6 AM
--    Eastern that day; a session before noon gets it at 6 PM Eastern the night before.
--    Skipped if the 15-minute email is already due. The day-before email is no longer sent.
-- 3. When a session's start time changes, the reminders for the new time go out again.
-- The rows in session_reminder_sent that say a reminder already went out are cleared
-- for every session that is still ahead at the new time. Payment and claim notices
-- (pay_remind, pay_release, admin_unclaimed, admin_short) are left alone.
alter table public.session_reminder_sent drop constraint if exists session_reminder_sent_side_check,
  add constraint session_reminder_sent_side_check check (side = any (array['tutor', 'family', 'tutor_day', 'family_day',
    'admin_day', 'admin_hour', 'pay_remind', 'pay_release', 'admin_unclaimed', 'admin_short', 'rec_ask', 'tutor_morn', 'family_morn']));

create or replace function public.reminders_due()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed.'; end if;
  return (
    with s as (
      select r.id, r.course, r.second_course, r.session_start, coalesce(r.session_minutes, 60) as mins, coalesce(r.weekly, false) as weekly,
        r.claimed_by, r.meet_link, r.family_token,
        c.parent_name, c.student_first_name, c.email as fam_email, c.student_email
      from public.session_requests r left join public.session_request_contacts c on c.request_id = r.id
      where r.status = 'matched' and r.session_start is not null and r.claimed_by is not null and r.family_token is not null
        and r.session_start < now() + interval '20 minutes'
    ), k as (
      select s.*, case when s.weekly
          then greatest(1, floor(extract(epoch from (now() + interval '20 minutes') - s.session_start) / 604800)::int + 1) else 1 end as k
      from s
    ), kk as (
      select k.*, k.session_start + make_interval(days => 7 * (k.k - 1)) as s_at from k
    ), d as (
      select kk.*,
        coalesce((select b.backup_tutor from public.session_backups b where b.request_id = kk.id and b.session_no = kk.k
          and b.status = 'covered' and b.backup_tutor is not null order by b.covered_at desc nulls last limit 1), kk.claimed_by) as tid,
        case when kk.k = 1 then kk.meet_link
          else (select m.meet_link from public.session_meets m where m.request_id = kk.id and m.session_no = kk.k) end as link
      from kk
      where kk.s_at between now() + interval '5 minutes' and now() + interval '20 minutes'
        and kk.k <= coalesce((public.portal_family_view(kk.family_token)->>'sessions_paid')::int, 0)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'request_id', d.id, 'session_no', d.k, 'session_at', d.s_at, 'minutes', d.mins,
      'course', concat_ws(' and ', d.course, d.second_course), 'meet_link', d.link,
      'family_link', 'https://thinkr.social/family/#' || d.family_token,
      'tutor_first_name', t.first_name, 'tutor_email', t.email,
      'parent_name', d.parent_name, 'parent_title', (select x.parent_title from public.session_request_contacts x where x.request_id = d.id), 'booker_role', (select x.booker_role from public.session_request_contacts x where x.request_id = d.id), 'student_first_name', d.student_first_name,
      'family_email', d.fam_email, 'student_email', d.student_email,
      'tutor_sent', exists (select 1 from public.session_reminder_sent x where x.request_id = d.id and x.session_no = d.k and x.side = 'tutor'),
      'family_sent', exists (select 1 from public.session_reminder_sent x where x.request_id = d.id and x.session_no = d.k and x.side = 'family')
    )), '[]'::jsonb)
    from d left join public.portal_tutors t on t.user_id = d.tid
  );
end $function$;

create or replace function public.reminders_due_morning()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed.'; end if;
  return (
    with s as (
      select r.id, r.course, r.second_course, r.session_start, coalesce(r.session_minutes, 60) as mins, coalesce(r.weekly, false) as weekly,
        r.claimed_by, r.meet_link, r.family_token,
        c.parent_name, c.student_first_name, c.email as fam_email, c.student_email
      from public.session_requests r left join public.session_request_contacts c on c.request_id = r.id
      where r.status = 'matched' and r.session_start is not null and r.claimed_by is not null and r.family_token is not null
        and r.session_start < now() + interval '19 hours'
    ), k as (
      select s.*, case when s.weekly
          then greatest(1, floor(extract(epoch from (now() + interval '19 hours') - s.session_start) / 604800)::int + 1) else 1 end as k
      from s
    ), kk as (
      select k.*, k.session_start + make_interval(days => 7 * (k.k - 1)) as s_at from k
    ), km as (
      select kk.*, (kk.s_at at time zone 'America/New_York')::time < time '12:00' as evening,
        case when (kk.s_at at time zone 'America/New_York')::time < time '12:00'
          then (((kk.s_at at time zone 'America/New_York')::date - 1) + time '18:00') at time zone 'America/New_York'
          else ((kk.s_at at time zone 'America/New_York')::date + time '06:00') at time zone 'America/New_York' end as send_at
      from kk
    ), d as (
      select kk.*,
        coalesce((select b.backup_tutor from public.session_backups b where b.request_id = kk.id and b.session_no = kk.k
          and b.status = 'covered' and b.backup_tutor is not null order by b.covered_at desc nulls last limit 1), kk.claimed_by) as tid,
        case when kk.k = 1 then kk.meet_link
          else (select m.meet_link from public.session_meets m where m.request_id = kk.id and m.session_no = kk.k) end as link
      from km kk
      where now() >= kk.send_at and kk.s_at > now() + interval '20 minutes'
        and kk.k <= coalesce((public.portal_family_view(kk.family_token)->>'sessions_paid')::int, 0)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'request_id', d.id, 'session_no', d.k, 'session_at', d.s_at, 'minutes', d.mins,
      'course', concat_ws(' and ', d.course, d.second_course), 'meet_link', d.link,
      'family_link', 'https://thinkr.social/family/#' || d.family_token,
      'tutor_first_name', t.first_name, 'tutor_email', t.email,
      'parent_name', d.parent_name, 'parent_title', (select x.parent_title from public.session_request_contacts x where x.request_id = d.id), 'booker_role', (select x.booker_role from public.session_request_contacts x where x.request_id = d.id), 'student_first_name', d.student_first_name,
      'family_email', d.fam_email, 'student_email', d.student_email,
      'evening', d.evening,
      'tutor_sent', exists (select 1 from public.session_reminder_sent x where x.request_id = d.id and x.session_no = d.k and x.side = 'tutor_morn'),
      'family_sent', exists (select 1 from public.session_reminder_sent x where x.request_id = d.id and x.session_no = d.k and x.side = 'family_morn')
    )), '[]'::jsonb)
    from d left join public.portal_tutors t on t.user_id = d.tid
  );
end $function$;

revoke all on function public.reminders_due_morning() from public, anon, authenticated;
grant execute on function public.reminders_due_morning() to service_role;

create or replace function public.session_reminders_reset_on_move()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if new.session_start is distinct from old.session_start and new.session_start is not null then
    delete from public.session_reminder_sent s
     where s.request_id = new.id
       and s.side in ('tutor', 'family', 'tutor_day', 'family_day', 'tutor_morn', 'family_morn', 'admin_day', 'admin_hour', 'rec_ask')
       and new.session_start + make_interval(days => 7 * (s.session_no - 1)) > now();
  end if;
  return new;
end
$function$;
revoke all on function public.session_reminders_reset_on_move() from public, anon, authenticated;

create or replace trigger session_requests_reminders_reset
  after update of session_start on public.session_requests
  for each row execute function public.session_reminders_reset_on_move();
