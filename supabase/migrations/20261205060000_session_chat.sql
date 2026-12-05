-- Dec 5, 2026 (Cami): student-tutor chat for paid sessions.
--  - Files (notes, practice tests, homework) private to the session, in the private bucket session-files.
--  - The person who booked writes (student or parent). A student who signs in with their own email writes too.
--    A parent of an under-18 student who signs in with the guardian email can read the chat.
--  - The session's Google Meet link is pinned at the top, only after payment.
--  - The phone, email, link and handle block stays. An AI check (netlify/functions/chat-moderate*.js) holds
--    anything it flags until an admin looks. Admin can hide or show messages, confirm or dismiss AI flags,
--    and pause or close a chat.
-- New function names so the older chat functions stay as they were and nothing is dropped.

alter table public.thinkr_chat
  add column if not exists sender_role text,       -- 'student' or 'parent' for family-side messages; null on older rows
  add column if not exists file_path text,
  add column if not exists file_name text,
  add column if not exists file_size integer,
  add column if not exists file_kind text,
  add column if not exists hidden boolean not null default false,
  add column if not exists hidden_at timestamptz,
  add column if not exists hidden_by uuid,
  add column if not exists ai_flag text,
  add column if not exists flag_status text,       -- 'open' (held), 'approved' (confirmed, stays hidden), 'dismissed'
  add column if not exists ai_checked_at timestamptz;

create index if not exists thinkr_chat_unchecked on public.thinkr_chat (created_at) where ai_checked_at is null;
create index if not exists thinkr_chat_request on public.thinkr_chat (request_id, created_at);

create table if not exists public.thinkr_chat_state (
  request_id uuid primary key references public.session_requests(id) on delete cascade,
  state text not null default 'open' check (state in ('open', 'paused', 'closed')),
  updated_at timestamptz not null default now(),
  updated_by uuid);
alter table public.thinkr_chat_state enable row level security;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('session-files', 'session-files', false, 4194304, array['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'])
on conflict (id) do nothing;

-- Who is asking, for one session's chat.
create or replace function public.portal_chat_ctx2(p_request uuid, p_token text)
 returns table(rid uuid, role text, side text, can_write boolean, paid boolean, booker text, chat_state text)
 language plpgsql stable security definer set search_path to ''
as $function$
declare r record; x record; e text := lower(btrim(coalesce(auth.jwt() ->> 'email', ''))); who text; tok boolean := coalesce(p_token, '') <> '';
begin
  if tok then
    if p_token !~ '^[0-9a-f]{48}$' then return; end if;
    select q.id, q.status, q.claimed_by into r from public.session_requests q where q.family_token = p_token;
  else
    select q.id, q.status, q.claimed_by into r from public.session_requests q where q.id = p_request;
  end if;
  if r.id is null then return; end if;
  select c.booker_role, c.email, c.student_email, c.guardian_email into x from public.session_request_contacts c where c.request_id = r.id;
  rid := r.id;
  paid := exists (select 1 from public.session_payments p where p.request_id = r.id);
  booker := case when x.booker_role = 'student' then 'student' else 'parent' end;
  chat_state := coalesce((select s.state from public.thinkr_chat_state s where s.request_id = r.id), 'open');
  if not tok and public.is_portal_admin() then
    role := 'admin'; side := 'admin'; can_write := true; return next; return;
  end if;
  if r.status = 'closed' or r.claimed_by is null then return; end if;
  if not tok and r.claimed_by = auth.uid() and public.is_active_tutor() then
    role := 'tutor'; side := 'tutor'; can_write := paid and chat_state = 'open'; return next; return;
  end if;
  -- Family side. The family page link goes to the person who booked.
  if tok then who := booker; end if;
  if e <> '' then
    if e = lower(btrim(coalesce(x.student_email, ''))) then who := 'student';
    elsif e = lower(btrim(coalesce(x.guardian_email, ''))) then who := 'parent';
    elsif e = lower(btrim(coalesce(x.email, ''))) then who := booker;
    end if;
  end if;
  if who is null or not paid then return; end if;
  role := who; side := 'family';
  can_write := chat_state = 'open' and (who = 'student' or who = booker);
  return next;
end $function$;

-- One gate for sending a message or a file. Returns the chat and an error, if any.
create or replace function public.portal_chat_gate(p_request uuid, p_token text)
 returns table(rid uuid, role text, side text, booker text, err text)
 language plpgsql stable security definer set search_path to ''
as $function$
declare c record; em text;
begin
  select * into c from public.portal_chat_ctx2(p_request, p_token);
  if c.rid is null then err := 'This chat is not open.'; return next; return; end if;
  rid := c.rid; role := c.role; side := c.side; booker := c.booker;
  if c.role <> 'admin' then
    if c.chat_state = 'closed' then err := 'The Thinkr team closed this chat.';
    elsif c.chat_state = 'paused' then err := 'The Thinkr team paused this chat for now.';
    elsif not c.paid then err := 'Chat opens once the session is paid.';
    elsif not c.can_write then err := 'You can read this chat. The student and tutor send the messages.';
    elsif c.role = 'tutor' and not exists (select 1 from public.portal_tutors where user_id = auth.uid() and chat_rules_at is not null) then
      err := 'Agree to the chat rules first.';
    elsif c.side = 'family' then
      select x.email into em from public.session_request_contacts x where x.request_id = c.rid;
      if not public.portal_family_agreed_email(em) then err := 'Sign the family agreement first.'; end if;
    end if;
  end if;
  return next;
end $function$;

create or replace function public.portal_chat_can_send(p_request uuid, p_token text)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare g record;
begin
  select * into g from public.portal_chat_gate(p_request, p_token);
  if g.err is not null then return jsonb_build_object('ok', false, 'error', g.err); end if;
  if (select count(*) from public.thinkr_chat m where m.request_id = g.rid and m.file_path is not null and m.created_at > now() - interval '1 day') >= 30 then
    return jsonb_build_object('ok', false, 'error', 'That is a lot of files for one day. Try again tomorrow.'); end if;
  return jsonb_build_object('ok', true, 'request_id', g.rid);
end $function$;

create or replace function public.portal_chat_messages2(p_request uuid default null, p_token text default null)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare c record; q record; t record; needs text; adm boolean;
begin
  select * into c from public.portal_chat_ctx2(p_request, p_token);
  if c.rid is null then return null; end if;
  adm := c.role = 'admin';
  select r.id, r.course, r.second_course, r.claimed_by, r.meet_link, r.session_start, x.student_first_name, x.email into q
  from public.session_requests r left join public.session_request_contacts x on x.request_id = r.id where r.id = c.rid;
  select first_name, chat_rules_at into t from public.portal_tutors where user_id = q.claimed_by;
  needs := case
    when c.role = 'tutor' and t.chat_rules_at is null then 'rules'
    when c.role = 'tutor' and not c.paid then 'payment'
    when c.side = 'family' and not public.portal_family_agreed_email(q.email) then 'agreement' end;
  return jsonb_build_object('role', c.role, 'side', c.side, 'request_id', c.rid, 'needs', needs, 'state', c.chat_state,
    'can_write', c.can_write and needs is null, 'paid', c.paid,
    'course', q.course, 'second_course', q.second_course, 'tutor_name', t.first_name, 'student_name', q.student_first_name,
    'meet_link', case when c.paid or adm then nullif(btrim(coalesce(q.meet_link, '')), '') end,
    'session_start', q.session_start,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'sender', m.sender,
        'who', case when m.sender = 'family' then coalesce(m.sender_role, c.booker) else m.sender end,
        'body', m.body, 'blocked', m.blocked, 'reason', m.reason, 'mine', m.mine, 'at', m.created_at,
        'file', case when m.file_path is not null then jsonb_build_object('name', m.file_name, 'size', m.file_size, 'kind', m.file_kind) end,
        'held', m.flag_status = 'open', 'hidden', m.hidden,
        'ai_flag', case when adm then m.ai_flag end, 'flag_status', case when adm then m.flag_status end) order by m.created_at, m.id)
      from (select mm.*, (case when adm then mm.sender = 'admin' when c.side = 'tutor' then mm.sender = 'tutor'
                 else mm.sender = 'family' and coalesce(mm.sender_role, c.booker) = c.role end) as mine
            from public.thinkr_chat mm where mm.request_id = c.rid
            order by mm.created_at desc, mm.id desc limit 300) m
      where adm or m.mine or (not m.blocked and not m.hidden and m.flag_status is distinct from 'open')), '[]'::jsonb));
end $function$;

create or replace function public.portal_chat_send2(p_request uuid, p_token text, p_body text, p_file jsonb default null)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare g record; b text := btrim(coalesce(p_body, '')); why text; fp text; fname text; fsize integer; fkind text; nid bigint;
begin
  select * into g from public.portal_chat_gate(p_request, p_token);
  if g.err is not null then return jsonb_build_object('ok', false, 'error', g.err); end if;
  if p_file is not null then
    fp := p_file ->> 'path';
    fname := left(btrim(regexp_replace(coalesce(p_file ->> 'name', ''), '[\r\n/\\]+', ' ', 'g')), 200);
    fsize := nullif(p_file ->> 'size', '')::integer;
    fkind := left(coalesce(p_file ->> 'kind', ''), 120);
    if fp is null or split_part(fp, '/', 1) <> g.rid::text or position('..' in fp) > 0 then
      return jsonb_build_object('ok', false, 'error', 'Upload the file again.'); end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'session-files' and o.name = fp) then
      return jsonb_build_object('ok', false, 'error', 'Upload the file again.'); end if;
    if exists (select 1 from public.thinkr_chat m where m.file_path = fp) then
      return jsonb_build_object('ok', false, 'error', 'That file was already sent.'); end if;
    if fname = '' then fname := 'File'; end if;
    if b = '' then b := fname; end if;
  end if;
  if char_length(b) < 1 then return jsonb_build_object('ok', false, 'error', 'Write a message first.'); end if;
  if char_length(b) > 2000 then return jsonb_build_object('ok', false, 'error', 'Keep messages under 2,000 characters.'); end if;
  if g.role <> 'admin' and (select count(*) from public.thinkr_chat where request_id = g.rid and sender = g.side and created_at > now() - interval '1 minute') >= 15 then
    return jsonb_build_object('ok', false, 'error', 'That is a lot of messages at once. Wait a minute and try again.'); end if;
  why := case when g.role = 'admin' then null
    else public.portal_chat_flag(b || ' ' || coalesce(regexp_replace(fname, '\.[A-Za-z0-9]{1,5}$', ''), '')) end;
  insert into public.thinkr_chat (request_id, sender, sender_role, sender_user, body, blocked, reason, file_path, file_name, file_size, file_kind, ai_checked_at)
  values (g.rid, g.side, case when g.side = 'family' then g.role end, auth.uid(), b, why is not null, why, fp, fname, fsize, fkind,
          case when g.role = 'admin' or why is not null then now() end)
  returning id into nid;
  return jsonb_build_object('ok', why is null, 'blocked', why is not null, 'reason', why, 'id', nid);
end $function$;

-- The storage path of a file the caller can see, for a short download link.
create or replace function public.portal_chat_file(p_request uuid, p_token text, p_id bigint)
 returns text language plpgsql stable security definer set search_path to ''
as $function$
declare c record; m record; mine boolean;
begin
  select * into c from public.portal_chat_ctx2(p_request, p_token);
  if c.rid is null then return null; end if;
  select * into m from public.thinkr_chat where id = p_id and request_id = c.rid and file_path is not null;
  if m.id is null then return null; end if;
  if c.role = 'admin' then return m.file_path; end if;
  mine := case when c.side = 'tutor' then m.sender = 'tutor' else m.sender = 'family' and coalesce(m.sender_role, c.booker) = c.role end;
  if mine or (not m.blocked and not m.hidden and m.flag_status is distinct from 'open') then return m.file_path; end if;
  return null;
end $function$;

-- Chat list for tutors (their own) and admins (every chat, flagged first).
create or replace function public.portal_my_chats2()
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select coalesce(jsonb_agg(z.j order by z.flags desc, z.last_at desc nulls last, z.created_at desc), '[]'::jsonb) from (
    select r.created_at,
      (select max(m.created_at) from public.thinkr_chat m where m.request_id = r.id) as last_at,
      case when public.is_portal_admin() then (select count(*) from public.thinkr_chat m where m.request_id = r.id and (m.flag_status = 'open' or m.blocked) and m.created_at > now() - interval '14 days') else 0 end as flags,
      jsonb_build_object('request_id', r.id, 'course', r.course, 'status', r.status,
        'student_name', x.student_first_name, 'tutor_name', t.first_name,
        'paid', exists (select 1 from public.session_payments p where p.request_id = r.id),
        'state', coalesce((select s.state from public.thinkr_chat_state s where s.request_id = r.id), 'open'),
        'last_at', (select max(m.created_at) from public.thinkr_chat m where m.request_id = r.id and (public.is_portal_admin() or not m.blocked or m.sender = 'tutor')),
        'count', (select count(*) from public.thinkr_chat m where m.request_id = r.id and (public.is_portal_admin() or ((not m.blocked and not m.hidden and m.flag_status is distinct from 'open') or m.sender = 'tutor'))),
        'blocked', case when public.is_portal_admin() then (select count(*) from public.thinkr_chat m where m.request_id = r.id and m.blocked) end,
        'held', case when public.is_portal_admin() then (select count(*) from public.thinkr_chat m where m.request_id = r.id and m.flag_status = 'open') end) as j
    from public.session_requests r
    left join public.session_request_contacts x on x.request_id = r.id
    left join public.portal_tutors t on t.user_id = r.claimed_by
    where r.claimed_by is not null and (
      (public.is_portal_admin() and (r.status <> 'closed' or exists (select 1 from public.thinkr_chat m where m.request_id = r.id)))
      or (r.claimed_by = auth.uid() and r.status <> 'closed' and public.is_active_tutor()))) z;
$function$;

-- Admin moderation of one message: hide, show, confirm (keep hidden) or dismiss (show) an AI flag.
create or replace function public.portal_chat_moderate(p_id bigint, p_action text)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_action in ('hide', 'confirm') then
    update public.thinkr_chat set hidden = true, hidden_at = now(), hidden_by = auth.uid(),
      flag_status = case when p_action = 'confirm' or flag_status = 'open' then 'approved' else flag_status end where id = p_id;
  elsif p_action in ('show', 'dismiss') then
    update public.thinkr_chat set hidden = false, hidden_at = null, hidden_by = null,
      flag_status = case when flag_status in ('open', 'approved') then 'dismissed' else flag_status end where id = p_id;
  else raise exception 'Unknown action.'; end if;
  if not found then raise exception 'Message not found.'; end if;
  return true;
end $function$;

create or replace function public.portal_chat_set_state(p_request uuid, p_state text)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_state not in ('open', 'paused', 'closed') then raise exception 'Unknown state.'; end if;
  insert into public.thinkr_chat_state (request_id, state, updated_at, updated_by) values (p_request, p_state, now(), auth.uid())
  on conflict (request_id) do update set state = excluded.state, updated_at = now(), updated_by = auth.uid();
  return true;
end $function$;

-- Students and parents of under-18 students see the session when they sign in with the email on the booking.
create or replace function public.portal_my_family()
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
      'token', r.family_token, 'course', r.course, 'second_course', r.second_course, 'status', r.status,
      'student_first_name', c.student_first_name, 'created_at', r.created_at, 'session_start', r.session_start,
      'tutor_first_name', t.first_name, 'tutor_id', t.user_id, 'tutor_level', t.level)
    order by r.created_at desc), '[]'::jsonb)
  from public.session_requests r join public.session_request_contacts c on c.request_id = r.id
  left join public.portal_tutors t on t.user_id = r.claimed_by and t.active and t.published
  where r.status <> 'closed' and r.family_token is not null
    and nullif(lower(trim(auth.jwt() ->> 'email')), '') is not null
    and lower(trim(auth.jwt() ->> 'email')) in (lower(trim(c.email)), lower(trim(coalesce(c.student_email, ''))), lower(trim(coalesce(c.guardian_email, ''))));
$function$;

revoke all on function public.portal_chat_ctx2(uuid, text) from public, anon, authenticated;
revoke all on function public.portal_chat_gate(uuid, text) from public, anon, authenticated;
revoke all on function public.portal_chat_can_send(uuid, text) from public;
revoke all on function public.portal_chat_messages2(uuid, text) from public;
revoke all on function public.portal_chat_send2(uuid, text, text, jsonb) from public;
revoke all on function public.portal_chat_file(uuid, text, bigint) from public;
revoke all on function public.portal_my_chats2() from public, anon;
revoke all on function public.portal_chat_moderate(bigint, text) from public, anon;
revoke all on function public.portal_chat_set_state(uuid, text) from public, anon;
grant execute on function public.portal_chat_can_send(uuid, text) to anon, authenticated;
grant execute on function public.portal_chat_messages2(uuid, text) to anon, authenticated;
grant execute on function public.portal_chat_send2(uuid, text, text, jsonb) to anon, authenticated;
grant execute on function public.portal_chat_file(uuid, text, bigint) to anon, authenticated;
grant execute on function public.portal_my_chats2() to authenticated;
grant execute on function public.portal_chat_moderate(bigint, text) to authenticated;
grant execute on function public.portal_chat_set_state(uuid, text) to authenticated;
