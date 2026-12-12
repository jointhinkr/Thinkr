-- Dec 12 (after Anna's Dec 12 session with Ben): never another Meet link mix-up.
-- 1) Day-before email with the Google Meet link to the tutor and the family, on top of the 30-minute one.
--    Same rules as reminders_due: paid sessions only, the two sides get separate emails, nobody sees the
--    other side's email. Claimed once per side with the new sides 'tutor_day' and 'family_day'.
-- 2) The chat pattern check lets Google Meet links through (meet.google.com/abc-defg-hij). Other links stay blocked.
-- NOT APPLIED until the Tue Dec 15 deploy (Cami's hold), unless she okays it sooner.

alter table public.session_reminder_sent drop constraint if exists session_reminder_sent_side_check;
alter table public.session_reminder_sent add constraint session_reminder_sent_side_check
  check (side = any (array['tutor', 'family', 'tutor_day', 'family_day']));

create or replace function public.reminders_due_day_before()
returns jsonb
language plpgsql stable security definer set search_path = ''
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
        and r.session_start < now() + interval '26 hours'
    ), k as (
      select s.*, case when s.weekly
          then greatest(1, floor(extract(epoch from (now() + interval '26 hours') - s.session_start) / 604800)::int + 1) else 1 end as k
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
      where kk.s_at between now() + interval '20 hours' and now() + interval '26 hours'
        and kk.k <= coalesce((public.portal_family_view(kk.family_token)->>'sessions_paid')::int, 0)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'request_id', d.id, 'session_no', d.k, 'session_at', d.s_at, 'minutes', d.mins,
      'course', concat_ws(' and ', d.course, d.second_course), 'meet_link', d.link,
      'family_link', 'https://thinkr.social/family/#' || d.family_token,
      'tutor_first_name', t.first_name, 'tutor_email', t.email,
      'parent_name', d.parent_name, 'student_first_name', d.student_first_name,
      'family_email', d.fam_email, 'student_email', d.student_email,
      'tutor_sent', exists (select 1 from public.session_reminder_sent x where x.request_id = d.id and x.session_no = d.k and x.side = 'tutor_day'),
      'family_sent', exists (select 1 from public.session_reminder_sent x where x.request_id = d.id and x.session_no = d.k and x.side = 'family_day')
    )), '[]'::jsonb)
    from d left join public.portal_tutors t on t.user_id = d.tid
  );
end $function$;
revoke all on function public.reminders_due_day_before() from public, anon, authenticated;
grant execute on function public.reminders_due_day_before() to service_role;

create or replace function public.portal_chat_flag(p_body text)
returns text
language plpgsql immutable set search_path = ''
as $function$
declare b text := lower(coalesce(p_body, ''));
begin
  -- Google Meet links are how Thinkr sessions happen, so they're allowed (Dec 12). Taken out before the link check.
  b := regexp_replace(b, '(https?://)?meet\.google\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}(\?[a-z0-9=&_\-]*)?', ' ', 'g');
  if b ~ '[a-z0-9._%+\-]+\s*(@|＠|\(at\)|\[at\]|\{at\})\s*[a-z0-9\-]+\s*(\.|\(dot\)|\[dot\]| dot )\s*[a-z]{2,}' then return 'an email address'; end if;
  if b ~ '\m(gmail|yahoo|hotmail|outlook|icloud|aol|protonmail|bellsouth)\M' then return 'an email address'; end if;
  if b ~ '[0-9]{7,}' or b ~ '\m[0-9]{3}[\s.\-][0-9]{4}\M' or b ~ '(\+?[0-9][\s.()\-]{0,3}){10,}' then return 'a phone number'; end if;
  if b ~ '((zero|one|two|three|four|five|six|seven|eight|nine|oh)[\s,.\-]*){7,}' then return 'a phone number'; end if;
  if b ~ '(https?://|www\.|\m[a-z0-9\-]+\.(com|net|org|io|me|co|ly|gg|app|us|link|site|xyz)\M)' then return 'a link'; end if;
  if b ~ '(^|[^a-z0-9])@[a-z0-9_.]{2,}' then return 'a social media handle'; end if;
  if b ~ '\m(instagram|insta|ig|snap|snapchat|whatsapp|whats app|telegram|discord|tiktok|facebook|fb|messenger|imessage|facetime|signal|kik|wechat|text me|call me|dm me|my number|my cell|phone number|venmo|zelle|cash ?app|paypal)\M' then
    return 'contact or payment details outside Thinkr'; end if;
  return null;
end $function$;
