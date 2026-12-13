-- Dec 13 (Cami: "Build the alert"): email the Thinkr team when a paid session still has no Google Meet link,
-- once the day before (20 to 26 hours ahead) and once about an hour before (5 to 70 minutes ahead).
-- Same session rules as reminders_due. Claimed once per alert with the sides 'admin_day' and 'admin_hour'.
-- Returns no family or tutor email: the alert goes to the Thinkr team only.

alter table public.session_reminder_sent drop constraint if exists session_reminder_sent_side_check;
alter table public.session_reminder_sent add constraint session_reminder_sent_side_check
  check (side = any (array['tutor', 'family', 'tutor_day', 'family_day', 'admin_day', 'admin_hour']));

create or replace function public.reminders_missing_meet()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed.'; end if;
  return (
    with s as (
      select r.id, r.course, r.second_course, r.session_start, coalesce(r.weekly, false) as weekly, r.claimed_by, r.meet_link, r.family_token,
        c.student_first_name
      from public.session_requests r left join public.session_request_contacts c on c.request_id = r.id
      where r.status = 'matched' and r.session_start is not null and r.claimed_by is not null and r.family_token is not null
        and r.session_start < now() + interval '26 hours'
    ), k as (
      select s.*, case when s.weekly
          then greatest(1, floor(extract(epoch from (now() + interval '26 hours') - s.session_start) / 604800)::int + 1) else 1 end as k
      from s
    ), kk as (
      -- this week's session and, for weekly ones, the one before it (it may be the one starting within the hour)
      select k.id, k.course, k.second_course, k.claimed_by, k.meet_link, k.family_token, k.student_first_name, n as k,
        k.session_start + make_interval(days => 7 * (n - 1)) as s_at
      from k, generate_series(greatest(1, k.k - 1), k.k) n
    ), d as (
      select kk.*,
        coalesce((select b.backup_tutor from public.session_backups b where b.request_id = kk.id and b.session_no = kk.k
          and b.status = 'covered' and b.backup_tutor is not null order by b.covered_at desc nulls last limit 1), kk.claimed_by) as tid,
        case when kk.k = 1 then kk.meet_link
          else (select m.meet_link from public.session_meets m where m.request_id = kk.id and m.session_no = kk.k) end as link,
        case when kk.s_at between now() + interval '20 hours' and now() + interval '26 hours' then 'admin_day'
             when kk.s_at between now() + interval '5 minutes' and now() + interval '70 minutes' then 'admin_hour' end as side
      from kk
      where kk.k <= coalesce((public.portal_family_view(kk.family_token)->>'sessions_paid')::int, 0)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'request_id', d.id, 'session_no', d.k, 'session_at', d.s_at, 'side', d.side,
      'course', concat_ws(' and ', d.course, d.second_course),
      'tutor_first_name', t.first_name, 'student_first_name', d.student_first_name)), '[]'::jsonb)
    from d left join public.portal_tutors t on t.user_id = d.tid
    where d.side is not null and coalesce(btrim(d.link), '') = ''
      and not exists (select 1 from public.session_reminder_sent x where x.request_id = d.id and x.session_no = d.k and x.side = d.side)
  );
end $function$;
revoke all on function public.reminders_missing_meet() from public, anon, authenticated;
grant execute on function public.reminders_missing_meet() to service_role;
