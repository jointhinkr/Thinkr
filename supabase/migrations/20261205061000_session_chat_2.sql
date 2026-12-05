-- Dec 5, 2026: chat shows the paid week's Meet link and the student's first name only. portal_family_paid_count is internal only.
create or replace function public.portal_chat_messages2(p_request uuid default null, p_token text default null)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare c record; q record; t record; needs text; adm boolean; link text;
begin
  select * into c from public.portal_chat_ctx2(p_request, p_token);
  if c.rid is null then return null; end if;
  adm := c.role = 'admin';
  select r.id, r.course, r.second_course, r.claimed_by, r.meet_link, r.session_start, x.student_first_name, x.email into q
  from public.session_requests r left join public.session_request_contacts x on x.request_id = r.id where r.id = c.rid;
  select first_name, chat_rules_at into t from public.portal_tutors where user_id = q.claimed_by;
  -- Weekly sessions: the newest week's link that is paid for, else the first session's link.
  link := coalesce((select nullif(btrim(m.meet_link), '') from public.session_meets m where m.request_id = c.rid
      and m.session_no <= (select count(*) from public.session_payments p where p.request_id = c.rid) order by m.session_no desc limit 1),
    nullif(btrim(coalesce(q.meet_link, '')), ''));
  needs := case
    when c.role = 'tutor' and t.chat_rules_at is null then 'rules'
    when c.role = 'tutor' and not c.paid then 'payment'
    when c.side = 'family' and not public.portal_family_agreed_email(q.email) then 'agreement' end;
  return jsonb_build_object('role', c.role, 'side', c.side, 'request_id', c.rid, 'needs', needs, 'state', c.chat_state,
    'can_write', c.can_write and needs is null, 'paid', c.paid,
    'course', q.course, 'second_course', q.second_course, 'tutor_name', t.first_name, 'student_name', nullif(split_part(btrim(coalesce(q.student_first_name, '')), ' ', 1), ''),
    'meet_link', case when c.paid or adm then link end,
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


revoke all on function public.portal_family_paid_count(text) from public, anon, authenticated;
