-- Dec 9, 2026 (Cami): AI session feedback is part of every session, like recording.
-- Tutors: always on, no opt-out (the portal_tutors.ai_feedback flag is no longer read).
-- Families: always on. New families agree to it in the booking terms and family agreement.
-- Families who signed before today and said no keep it off until Dec 16, 2026 (midnight ET),
-- a week after the notice email, then it's on for everyone.
create or replace function public.feedback_due()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed.'; end if;
  return (
    with s as (
      select r.id, r.course, r.second_course, r.session_start, coalesce(r.session_minutes, 60) as mins, coalesce(r.weekly, false) as weekly,
        r.claimed_by, r.meet_link, r.family_token, lower(btrim(c.email)) as fam_email
      from public.session_requests r left join public.session_request_contacts c on c.request_id = r.id
      where r.status = 'matched' and r.session_start is not null and r.claimed_by is not null and r.family_token is not null
        and now() > r.session_start + make_interval(mins => coalesce(r.session_minutes, 60)) + interval '2 hours'
    ), k as (
      select s.*, least(case when s.weekly
          then floor(extract(epoch from now() - (s.session_start + make_interval(mins => s.mins))) / 604800)::int + 1 else 1 end,
          coalesce((public.portal_family_view(s.family_token)->>'sessions_paid')::int, 0)) as k
      from s
    ), kk as (
      select k.*, k.session_start + make_interval(days => 7 * (k.k - 1)) as s_at from k where k.k >= 1
    ), d as (
      select kk.*,
        coalesce((select b.backup_tutor from public.session_backups b where b.request_id = kk.id and b.session_no = kk.k
          and b.status = 'covered' and b.backup_tutor is not null order by b.covered_at desc nulls last limit 1), kk.claimed_by) as tid,
        case when kk.k = 1 then kk.meet_link
          else (select m.meet_link from public.session_meets m where m.request_id = kk.id and m.session_no = kk.k) end as link
      from kk
      where kk.s_at + make_interval(mins => kk.mins) between now() - interval '7 days' and now() - interval '2 hours'
        and not exists (select 1 from public.session_feedback_sent f where f.request_id = kk.id and f.session_no = kk.k)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'request_id', d.id, 'session_no', d.k, 'session_at', d.s_at, 'minutes', d.mins,
      'course', concat_ws(' and ', d.course, d.second_course),
      'hours_since', round((extract(epoch from now() - (d.s_at + make_interval(mins => d.mins))) / 3600)::numeric, 1),
      'meet_link', d.link,
      'tutor_id', d.tid, 'tutor_first_name', t.first_name, 'tutor_email', t.email, 'tutor_ai', true,
      'ai_ok', now() >= timestamptz '2026-12-16 05:00:00+00'
        or coalesce((select a.ai_review from public.family_ai_consent a where a.email = d.fam_email), false),
      'review', (select jsonb_build_object('stars', v.stars, 'emoji', v.emoji, 'compliment', v.compliment, 'note', v.note)
        from public.session_reviews v where v.request_id = d.id and v.session_no = d.k and v.status <> 'hidden'),
      'tutor_note', (select jsonb_build_object('covered', n.covered, 'next_steps', n.next_steps, 'upcoming', n.upcoming)
        from public.student_notes n where n.request_id = d.id and n.author = d.tid
          and (n.session_date = (d.s_at at time zone 'America/New_York')::date
               or n.created_at between d.s_at and d.s_at + interval '3 days')
        order by n.created_at desc limit 1)
    )), '[]'::jsonb)
    from d join public.portal_tutors t on t.user_id = d.tid
    where t.email is not null
  );
end $function$;
