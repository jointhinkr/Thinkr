-- Dec 14 (Cami, "Both"): when a tutor's chat message is emailed, Thinkr also sends a short "sent" notice
-- to the tutor and to the Thinkr team. Same list as chat_email_due, plus the tutor's own email for that notice.
-- Server only (service role). The tutor's notice never shows the family's address.
create or replace function public.chat_email_due2()
returns table(id bigint, request_id uuid, body text, file_name text, tutor_first_name text, student_first_name text,
              family_email text, student_email text, family_link text, tutor_email text)
language sql stable security definer set search_path to ''
as $function$
  select m.id, m.request_id, m.body, m.file_name, t.first_name, c.student_first_name, c.email, c.student_email,
    'https://thinkr.social/family/#' || r.family_token, coalesce(nullif(btrim(t.email), ''), u.email)::text
  from public.thinkr_chat m
  join public.session_requests r on r.id = m.request_id
  left join public.session_request_contacts c on c.request_id = m.request_id
  left join public.portal_tutors t on t.user_id = m.sender_user
  left join auth.users u on u.id = m.sender_user
  where m.email_wanted and m.email_sent_at is null and m.sender = 'tutor'
    and not m.blocked and not m.hidden and coalesce(m.flag_status, 'dismissed') = 'dismissed'
    and (m.ai_checked_at is not null or m.created_at < now() - interval '30 minutes')
    and m.created_at > now() - interval '2 days' and r.family_token is not null
  order by m.id limit 20;
$function$;
revoke all on function public.chat_email_due2() from public, anon, authenticated;
grant execute on function public.chat_email_due2() to service_role;
