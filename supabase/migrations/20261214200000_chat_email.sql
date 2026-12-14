-- Dec 14, 2026 (Cami): a tutor can send a Thinkr chat message to a student they've taught as an email too.
-- The email goes from Thinkr to the family and student; the tutor never sees their addresses.
-- It goes out only after the chat checks pass (not blocked, not hidden or held), so nothing the chat
-- rules stop reaches an inbox.
alter table public.thinkr_chat
  add column if not exists email_wanted boolean not null default false,
  add column if not exists email_sent_at timestamptz;

-- The tutor who just sent a message asks for it to be emailed too.
create or replace function public.portal_chat_email_request(p_id bigint) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.thinkr_chat m set email_wanted = true
  where m.id = p_id and m.sender = 'tutor' and m.sender_user = auth.uid() and auth.uid() is not null
    and not m.blocked and m.created_at > now() - interval '10 minutes';
  return found;
end $$;
revoke execute on function public.portal_chat_email_request(bigint) from public, anon;
grant execute on function public.portal_chat_email_request(bigint) to authenticated;

-- Messages to email: checked by the AI pass (or 30 minutes old if it hasn't run), not held, not hidden.
create or replace function public.chat_email_due() returns table (
  id bigint, request_id uuid, body text, file_name text, tutor_first_name text,
  student_first_name text, family_email text, student_email text, family_link text)
language sql stable security definer set search_path = '' as $$
  select m.id, m.request_id, m.body, m.file_name, t.first_name, c.student_first_name, c.email, c.student_email,
    'https://thinkr.social/family/#' || r.family_token
  from public.thinkr_chat m
  join public.session_requests r on r.id = m.request_id
  left join public.session_request_contacts c on c.request_id = m.request_id
  left join public.portal_tutors t on t.user_id = m.sender_user
  where m.email_wanted and m.email_sent_at is null and m.sender = 'tutor'
    and not m.blocked and not m.hidden and coalesce(m.flag_status, 'dismissed') = 'dismissed'
    and (m.ai_checked_at is not null or m.created_at < now() - interval '30 minutes')
    and m.created_at > now() - interval '2 days' and r.family_token is not null
  order by m.id limit 20;
$$;
revoke execute on function public.chat_email_due() from public, anon, authenticated;
grant execute on function public.chat_email_due() to service_role;

create or replace function public.chat_email_mark(p_id bigint) returns boolean
language sql security definer set search_path = '' as $$
  update public.thinkr_chat set email_sent_at = now() where id = p_id and email_sent_at is null returning true;
$$;
revoke execute on function public.chat_email_mark(bigint) from public, anon, authenticated;
grant execute on function public.chat_email_mark(bigint) to service_role;
