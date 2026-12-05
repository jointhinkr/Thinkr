-- 30 minute session reminder emails (Dec 5, 2026, Cami's ask). The Netlify function session-reminders.js
-- runs every 5 minutes, asks reminders_due() for paid sessions that start in the next 5 to 35 minutes,
-- claims each one per side (tutor, family) so it sends only once, and emails each side separately.
-- A tutor never gets the family's email or phone, and a family never gets the tutor's.
create table if not exists public.session_reminder_sent (
  request_id uuid not null references public.session_requests(id) on delete cascade,
  session_no integer not null,
  side text not null check (side in ('tutor', 'family')),
  sent_at timestamptz not null default now(),
  primary key (request_id, session_no, side)
);
alter table public.session_reminder_sent enable row level security;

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
        and r.session_start < now() + interval '35 minutes'
    ), k as (
      select s.*, case when s.weekly
          then greatest(1, floor(extract(epoch from (now() + interval '35 minutes') - s.session_start) / 604800)::int + 1) else 1 end as k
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
      where kk.s_at between now() + interval '5 minutes' and now() + interval '35 minutes'
        and kk.k <= coalesce((public.portal_family_view(kk.family_token)->>'sessions_paid')::int, 0)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'request_id', d.id, 'session_no', d.k, 'session_at', d.s_at, 'minutes', d.mins,
      'course', concat_ws(' and ', d.course, d.second_course), 'meet_link', d.link,
      'family_link', 'https://thinkr.social/family/#' || d.family_token,
      'tutor_first_name', t.first_name, 'tutor_email', t.email,
      'parent_name', d.parent_name, 'student_first_name', d.student_first_name,
      'family_email', d.fam_email, 'student_email', d.student_email,
      'tutor_sent', exists (select 1 from public.session_reminder_sent x where x.request_id = d.id and x.session_no = d.k and x.side = 'tutor'),
      'family_sent', exists (select 1 from public.session_reminder_sent x where x.request_id = d.id and x.session_no = d.k and x.side = 'family')
    )), '[]'::jsonb)
    from d left join public.portal_tutors t on t.user_id = d.tid
  );
end $function$;

create or replace function public.reminder_claim(p_request uuid, p_session_no int, p_side text)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed.'; end if;
  insert into public.session_reminder_sent (request_id, session_no, side) values (p_request, p_session_no, p_side)
  on conflict do nothing;
  return found;
end $function$;

create or replace function public.reminder_unclaim(p_request uuid, p_session_no int, p_side text)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed.'; end if;
  delete from public.session_reminder_sent where request_id = p_request and session_no = p_session_no and side = p_side;
  return found;
end $function$;

revoke all on function public.reminders_due() from public, anon, authenticated;
revoke all on function public.reminder_claim(uuid, int, text) from public, anon, authenticated;
revoke all on function public.reminder_unclaim(uuid, int, text) from public, anon, authenticated;
grant execute on function public.reminders_due() to service_role;
grant execute on function public.reminder_claim(uuid, int, text) to service_role;
grant execute on function public.reminder_unclaim(uuid, int, text) to service_role;
