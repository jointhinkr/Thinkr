-- Dec 3, 2026: shared study bank, session notes that follow the student, and backup tutors.
-- Everything goes through security definer functions. The tables have RLS on and no direct policies.

------------------------------------------------------------------------------------------------
-- Session notes that follow the student
------------------------------------------------------------------------------------------------
-- A student is the family email plus the student's first name, so a new or backup tutor sees the same history.
create or replace function public.portal_student_key(p_request uuid)
returns text language sql stable security definer set search_path = '' as $$
  select nullif(lower(btrim(coalesce(c.email, ''))), '') || '|' || lower(btrim(coalesce(c.student_first_name, '')))
  from public.session_request_contacts c where c.request_id = p_request;
$$;

create table if not exists public.session_backups (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.session_requests(id) on delete cascade,
  session_no integer not null check (session_no >= 1),
  session_at timestamptz not null,
  regular_tutor uuid references auth.users(id) on delete set null,
  backup_tutor uuid references auth.users(id) on delete set null,
  status text not null default 'open' check (status in ('open', 'covered', 'cancelled')),
  note text,
  created_at timestamptz not null default now(),
  covered_at timestamptz
);
create unique index if not exists session_backups_one_per_session on public.session_backups (request_id, session_no) where status <> 'cancelled';
alter table public.session_backups enable row level security;

create table if not exists public.student_notes (
  id uuid primary key default gen_random_uuid(),
  request_id uuid references public.session_requests(id) on delete cascade,
  student_key text not null,
  author uuid references auth.users(id) on delete set null,
  session_date date,
  covered text not null check (char_length(covered) between 1 and 1500),
  next_steps text check (char_length(next_steps) <= 1000),
  upcoming text check (char_length(upcoming) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists student_notes_key on public.student_notes (student_key, created_at desc);
alter table public.student_notes enable row level security;

-- Tutors who teach this student now: the confirmed tutor on any of the student's bookings, or a tutor covering one.
create or replace function public.portal_teaches_student(p_key text, p_user uuid default auth.uid())
returns boolean language sql stable security definer set search_path = '' as $$
  select p_key is not null and exists (
    select 1 from public.session_requests q
    where public.portal_student_key(q.id) = p_key and q.status = 'matched'
      and (q.claimed_by = p_user
        or exists (select 1 from public.session_backups b where b.request_id = q.id and b.backup_tutor = p_user and b.status = 'covered'))
  ) and exists (select 1 from public.portal_tutors t where t.user_id = p_user and t.active);
$$;

-- Notes for the student on a booking. Tutors pass the request; families pass their family token.
create or replace function public.portal_student_notes(p_request uuid default null, p_token text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare rid uuid; k text; role text; e text := lower(btrim(coalesce(auth.jwt() ->> 'email', ''))); stu text;
begin
  if coalesce(p_token, '') <> '' then
    if char_length(p_token) <> 48 then return null; end if;
    select id into rid from public.session_requests where family_token = p_token;
    if rid is null then return null; end if;
    k := public.portal_student_key(rid);
    if e = '' or split_part(k, '|', 1) <> e then return null; end if;
    role := 'family';
  else
    rid := p_request; k := public.portal_student_key(rid);
    if public.is_portal_admin() then role := 'admin';
    elsif public.portal_teaches_student(k) then role := 'tutor';
    else return null; end if;
  end if;
  select student_first_name into stu from public.session_request_contacts where request_id = rid;
  return jsonb_build_object('role', role, 'request_id', rid, 'student_name', stu,
    'course', (select course from public.session_requests where id = rid),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'course', q.course, 'session_date', n.session_date,
        'covered', n.covered, 'next_steps', n.next_steps, 'upcoming', n.upcoming, 'created_at', n.created_at,
        'tutor_name', coalesce(t.first_name, 'Thinkr tutor'), 'mine', n.author = auth.uid())
      order by coalesce(n.session_date, n.created_at::date) desc, n.created_at desc)
      from public.student_notes n left join public.portal_tutors t on t.user_id = n.author
      left join public.session_requests q on q.id = n.request_id
      where n.student_key = k), '[]'::jsonb));
end $$;

create or replace function public.portal_add_student_note(p_request uuid, p_date date, p_covered text, p_next text default null, p_upcoming text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare k text := public.portal_student_key(p_request); why text; nid uuid;
  c text := btrim(coalesce(p_covered, '')); nx text := nullif(btrim(coalesce(p_next, '')), ''); up text := nullif(btrim(coalesce(p_upcoming, '')), '');
begin
  if not (public.portal_teaches_student(k) or public.is_portal_admin()) then raise exception 'Only the tutor teaching this student can add notes.'; end if;
  if c = '' then raise exception 'Write what you covered first.'; end if;
  if char_length(c) > 1500 or char_length(coalesce(nx, '')) > 1000 or char_length(coalesce(up, '')) > 300 then raise exception 'That note is too long. Keep it short.'; end if;
  why := public.portal_chat_flag(c || ' ' || coalesce(nx, '') || ' ' || coalesce(up, ''));
  if why is not null then raise exception 'Notes can''t include %. Take it out and save again.', why; end if;
  insert into public.student_notes (request_id, student_key, author, session_date, covered, next_steps, upcoming)
  values (p_request, k, auth.uid(), coalesce(p_date, current_date), c, nx, up) returning id into nid;
  return nid;
end $$;

create or replace function public.portal_delete_student_note(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.student_notes where id = p_id and (author = auth.uid() or public.is_portal_admin());
  if not found then raise exception 'You can only delete your own notes.'; end if;
end $$;

------------------------------------------------------------------------------------------------
-- Backup tutors
------------------------------------------------------------------------------------------------
-- Points the payment for one session of a booking at the tutor who teaches it, at that tutor's Loyalty Ladder step.
-- Only payments that have not been paid out move.
create or replace function public.portal_backup_set_pay(p_request uuid, p_session_no integer, p_tutor uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r record; pid uuid;
begin
  if p_tutor is null then return; end if;
  select id, price_key, coalesce(session_minutes, 60) as mins into r from public.session_requests where id = p_request;
  if r.id is null then return; end if;
  select x.id into pid from (select p.id, p.payout_sent_at, p.tutor_id, row_number() over (order by p.paid_at, p.id) as n
    from public.session_payments p where p.request_id = p_request) x
  where x.n = p_session_no and x.payout_sent_at is null and x.tutor_id is distinct from p_tutor;
  if pid is null then return; end if;
  update public.session_payments
     set tutor_id = p_tutor,
         tutor_share_cents = coalesce(public.portal_tutor_cents_at(r.price_key, r.mins, public.portal_class_size(r.id),
           public.portal_tutor_sessions_done(p_tutor) + 1), tutor_share_cents)
   where id = pid;
end $$;

-- A payment that arrives after a backup took the session goes to the backup.
create or replace function public.portal_backup_pay_trigger()
returns trigger language plpgsql security definer set search_path = '' as $$
declare n int; b record;
begin
  select count(*) into n from public.session_payments p where p.request_id = new.request_id and (p.paid_at, p.id) <= (new.paid_at, new.id);
  select * into b from public.session_backups where request_id = new.request_id and session_no = n and status = 'covered';
  if b.id is not null then perform public.portal_backup_set_pay(new.request_id, n, b.backup_tutor); end if;
  return null;
end $$;
drop trigger if exists session_payments_backup on public.session_payments;
create trigger session_payments_backup after insert on public.session_payments for each row execute function public.portal_backup_pay_trigger();

create or replace function public.portal_backup_post(p_request uuid, p_body text)
returns void language sql security definer set search_path = '' as $$
  insert into public.thinkr_chat (request_id, sender, sender_user, body) values (p_request, 'admin', null, left(p_body, 2000));
$$;

create or replace function public.portal_fmt_day(p_at timestamptz)
returns text language sql stable set search_path = '' as $$
  select trim(to_char(p_at at time zone 'America/New_York', 'FMDay, FMMonth FMDD')) || ' at ' ||
    trim(to_char(p_at at time zone 'America/New_York', 'FMHH12:MI AM'));
$$;

-- The regular tutor asks for a backup for one session.
create or replace function public.portal_request_backup(p_request uuid, p_session_no integer, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r record; at timestamptz; bid uuid; nt text := nullif(btrim(coalesce(p_note, '')), ''); why text;
begin
  select * into r from public.session_requests where id = p_request;
  if r.id is null or r.claimed_by is distinct from auth.uid() or r.status <> 'matched' or r.session_start is null then
    raise exception 'You can only ask for a backup on your own confirmed sessions.'; end if;
  if coalesce(p_session_no, 0) < 1 or (p_session_no > 1 and not coalesce(r.weekly, false)) then raise exception 'Pick a session.'; end if;
  at := r.session_start + make_interval(days => 7 * (p_session_no - 1));
  if at <= now() then raise exception 'That session has already started.'; end if;
  if nt is not null then
    if char_length(nt) > 400 then raise exception 'Keep the note under 400 characters.'; end if;
    why := public.portal_chat_flag(nt);
    if why is not null then raise exception 'The note can''t include %.', why; end if;
  end if;
  if exists (select 1 from public.session_backups where request_id = p_request and session_no = p_session_no and status <> 'cancelled') then
    raise exception 'You already asked for a backup for that session.'; end if;
  insert into public.session_backups (request_id, session_no, session_at, regular_tutor, note)
  values (p_request, p_session_no, at, auth.uid(), nt) returning id into bid;
  perform public.portal_backup_post(p_request, 'Your tutor can''t make the session on ' || public.portal_fmt_day(at)
    || ' (Eastern time). We''re finding another Thinkr tutor to cover it, and they''ll see the notes from your past sessions so nothing gets lost. Nothing changes on your end: same time, same Google Meet link.');
  return bid;
end $$;

-- The regular tutor takes the request back (they can make it after all), or the Thinkr team cancels it.
create or replace function public.portal_cancel_backup(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare b record; r record;
begin
  select * into b from public.session_backups where id = p_id and status <> 'cancelled';
  if b.id is null then raise exception 'That backup request was already closed.'; end if;
  if not public.is_portal_admin() and not (b.regular_tutor = auth.uid() and b.status = 'open') then
    raise exception 'Only the Thinkr team can change a session someone already covered.'; end if;
  update public.session_backups set status = 'cancelled' where id = p_id;
  select claimed_by into r from public.session_requests where id = b.request_id;
  if b.status = 'covered' then perform public.portal_backup_set_pay(b.request_id, b.session_no, r.claimed_by); end if;
  if b.session_at > now() then
    perform public.portal_backup_post(b.request_id, 'Good news: your regular tutor can make the session on ' || public.portal_fmt_day(b.session_at) || ' (Eastern time) after all.');
  end if;
end $$;

-- Another ready tutor covers the session. Pay for it goes to them.
create or replace function public.portal_cover_backup(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare b record; nm text;
begin
  if not public.portal_board_ready() then raise exception 'Finish your checklist before covering sessions.'; end if;
  select * into b from public.session_backups where id = p_id;
  if b.id is null or b.status <> 'open' then raise exception 'Another tutor just covered this session, or it was cancelled.'; end if;
  if b.regular_tutor = auth.uid() then raise exception 'This is your own session.'; end if;
  if b.session_at <= now() then raise exception 'That session has already started.'; end if;
  update public.session_backups set status = 'covered', backup_tutor = auth.uid(), covered_at = now() where id = p_id and status = 'open';
  if not found then raise exception 'Another tutor just covered this session.'; end if;
  perform public.portal_backup_set_pay(b.request_id, b.session_no, auth.uid());
  select first_name into nm from public.portal_tutors where user_id = auth.uid();
  perform public.portal_backup_post(b.request_id, coalesce(nm, 'Another Thinkr tutor') || ' is covering your session on '
    || public.portal_fmt_day(b.session_at) || ' (Eastern time). They''ve read the notes from your past sessions. Same time, same Google Meet link.');
end $$;

-- The backup tutor gives the session back before it starts.
create or replace function public.portal_release_backup(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare b record; r record;
begin
  select * into b from public.session_backups where id = p_id and status = 'covered' and backup_tutor = auth.uid();
  if b.id is null then raise exception 'You''re not covering that session.'; end if;
  if b.session_at <= now() then raise exception 'That session has already started.'; end if;
  update public.session_backups set status = 'open', backup_tutor = null, covered_at = null where id = p_id;
  select claimed_by into r from public.session_requests where id = b.request_id;
  perform public.portal_backup_set_pay(b.request_id, b.session_no, r.claimed_by);
end $$;

-- What a tutor sees: sessions that need a backup, sessions they're covering, and backups they asked for.
create or replace function public.portal_backup_board()
returns jsonb language sql stable security definer set search_path = '' as $$
  with b as (
    select b.*, r.course, r.second_course, r.student_grade, r.curriculum, r.language, r.price_key,
      coalesce(r.session_minutes, 60) as mins, r.needs, r.meet_link, c.student_first_name,
      (select m.meet_link from public.session_meets m where m.request_id = r.id and m.session_no = b.session_no limit 1) as week_link,
      bt.first_name as backup_name
    from public.session_backups b join public.session_requests r on r.id = b.request_id
    left join public.session_request_contacts c on c.request_id = r.id
    left join public.portal_tutors bt on bt.user_id = b.backup_tutor
    where b.status <> 'cancelled' and b.session_at > now() - interval '12 hours'
  )
  select jsonb_build_object(
    'open', case when public.portal_board_ready() or public.is_portal_admin() then coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'course', course, 'second_course', second_course, 'student_grade', student_grade, 'curriculum', curriculum,
        'language', language, 'session_at', session_at, 'minutes', mins, 'note', note, 'price_key', price_key) order by session_at)
      from b where status = 'open' and session_at > now() and regular_tutor is distinct from auth.uid()), '[]'::jsonb) else '[]'::jsonb end,
    'covering', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'request_id', request_id, 'course', course, 'second_course', second_course, 'student_grade', student_grade,
        'student_name', student_first_name, 'session_at', session_at, 'minutes', mins, 'note', note, 'needs', needs,
        'meet_link', coalesce(week_link, meet_link)) order by session_at)
      from b where status = 'covered' and backup_tutor = auth.uid()), '[]'::jsonb),
    'asked', coalesce((select jsonb_agg(jsonb_build_object(
        'id', id, 'request_id', request_id, 'session_no', session_no, 'session_at', session_at, 'status', status, 'backup_name', backup_name)
        order by session_at)
      from b where regular_tutor = auth.uid()), '[]'::jsonb));
$$;

create or replace function public.portal_admin_backups()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when public.is_portal_admin() then coalesce(jsonb_agg(jsonb_build_object(
      'id', b.id, 'request_id', b.request_id, 'session_no', b.session_no, 'session_at', b.session_at, 'status', b.status,
      'note', b.note, 'created_at', b.created_at, 'course', r.course, 'student_name', c.student_first_name,
      'regular_name', rt.first_name, 'backup_name', bt.first_name) order by b.session_at desc), '[]'::jsonb) end
  from public.session_backups b join public.session_requests r on r.id = b.request_id
  left join public.session_request_contacts c on c.request_id = r.id
  left join public.portal_tutors rt on rt.user_id = b.regular_tutor
  left join public.portal_tutors bt on bt.user_id = b.backup_tutor
  where b.status <> 'cancelled' and b.session_at > now() - interval '14 days';
$$;

-- Families see a backup on their booking.
create or replace function public.portal_family_backups(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('session_at', b.session_at, 'status', b.status, 'backup_name', bt.first_name) order by b.session_at), '[]'::jsonb)
  from public.session_requests r join public.session_request_contacts c on c.request_id = r.id
  join public.session_backups b on b.request_id = r.id and b.status <> 'cancelled' and b.session_at > now() - interval '3 hours'
  left join public.portal_tutors bt on bt.user_id = b.backup_tutor
  where char_length(coalesce(p_token, '')) = 48 and r.family_token = p_token
    and lower(btrim(c.email)) = lower(btrim(coalesce(auth.jwt() ->> 'email', ''))) and coalesce(auth.jwt() ->> 'email', '') <> '';
$$;

-- Earnings: a covered session counts for the tutor who taught it, not the regular tutor.
do $$
declare d text := pg_get_functiondef('public.portal_my_earnings()'::regprocedure);
  a1 text := 'where r.claimed_by = uid and r.session_start is not null';
  a2 text := 'select c.id, s.n, c.session_start';
  a3 text := '''paid'', x.paid,';
  a4 text := 'into sessions from rws x;';
begin
  if position('session_backups' in d) > 0 then return; end if;
  if position(a1 in d) = 0 or position(a2 in d) = 0 or position(a3 in d) = 0 or position(a4 in d) = 0 then
    raise exception 'portal_my_earnings changed; patch by hand'; end if;
  d := replace(d, a1, 'where (r.claimed_by = uid or exists (select 1 from public.session_backups b where b.request_id = r.id and b.backup_tutor = uid and b.status = ''covered'')) and r.session_start is not null');
  d := replace(d, a2, 'select c.id, c.claimed_by, s.n, c.session_start');
  d := replace(d, a3, '''paid'', x.paid, ''backup'', x.claimed_by is distinct from uid,');
  d := replace(d, a4, 'into sessions from rws x where (x.claimed_by = uid and not exists (select 1 from public.session_backups b where b.request_id = x.id and b.session_no = x.n and b.status = ''covered'' and b.backup_tutor is distinct from uid)) or exists (select 1 from public.session_backups b where b.request_id = x.id and b.session_no = x.n and b.status = ''covered'' and b.backup_tutor = uid);');
  execute d;
end $$;

------------------------------------------------------------------------------------------------
-- Shared study bank
------------------------------------------------------------------------------------------------
create table if not exists public.study_items (
  id uuid primary key default gen_random_uuid(),
  uploader uuid references auth.users(id) on delete set null,
  school text not null check (char_length(school) between 2 and 120),
  class_name text not null check (char_length(class_name) between 2 and 120),
  title text not null check (char_length(title) between 2 and 140),
  kind text not null check (kind in ('Notes', 'Practice problems', 'Slides', 'Study guide', 'Other')),
  file_path text not null unique,
  file_name text,
  size_bytes integer,
  status text not null default 'pending' check (status in ('pending', 'approved', 'removed')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
alter table public.study_items enable row level security;

-- Who can open the study bank: Thinkr tutors and admins, ambassadors, and students or families who have booked.
create or replace function public.portal_study_access()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_portal_admin() or public.is_active_tutor()
    or exists (select 1 from public.portal_ambassadors a where a.user_id = auth.uid())
    or (coalesce(auth.jwt() ->> 'email', '') <> '' and exists (select 1 from public.session_request_contacts c
          join public.session_requests r on r.id = c.request_id
          where lower(btrim(c.email)) = lower(btrim(auth.jwt() ->> 'email')) and r.status <> 'closed'));
$$;

create or replace function public.portal_study_bank()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('access', public.portal_study_access(), 'can_share', public.is_active_tutor() or public.is_portal_admin(),
    'items', case when public.portal_study_access() then coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'school', i.school, 'class_name', i.class_name, 'title', i.title, 'kind', i.kind, 'path', i.file_path,
        'file_name', i.file_name, 'size', i.size_bytes, 'status', i.status, 'created_at', i.created_at,
        'by', coalesce(t.first_name, 'A Thinkr tutor'), 'mine', i.uploader = auth.uid()) order by i.school, i.class_name, i.created_at desc)
      from public.study_items i left join public.portal_tutors t on t.user_id = i.uploader
      where i.status = 'approved' or (i.status = 'pending' and (i.uploader = auth.uid() or public.is_portal_admin()))), '[]'::jsonb) else '[]'::jsonb end);
$$;

create or replace function public.portal_study_add(p_path text, p_school text, p_class text, p_title text, p_kind text, p_name text, p_size integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare why text; nid uuid;
  s text := btrim(coalesce(p_school, '')); c text := btrim(coalesce(p_class, '')); t text := btrim(coalesce(p_title, ''));
begin
  if not (public.is_active_tutor() or public.is_portal_admin()) then raise exception 'Only Thinkr tutors can share files.'; end if;
  if split_part(coalesce(p_path, ''), '/', 1) <> auth.uid()::text then raise exception 'Upload the file first.'; end if;
  if char_length(s) < 2 or char_length(c) < 2 or char_length(t) < 2 then raise exception 'Fill in the school, class and title.'; end if;
  why := public.portal_chat_flag(s || ' ' || c || ' ' || t);
  if why is not null then raise exception 'The title can''t include %.', why; end if;
  insert into public.study_items (uploader, school, class_name, title, kind, file_path, file_name, size_bytes)
  values (auth.uid(), left(s, 120), left(c, 120), left(t, 140), coalesce(nullif(p_kind, ''), 'Notes'), p_path, left(p_name, 200), p_size)
  returning id into nid;
  return nid;
end $$;

create or replace function public.portal_study_review(p_id uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_action = 'remove' and exists (select 1 from public.study_items where id = p_id and uploader = auth.uid()) then
    update public.study_items set status = 'removed', reviewed_at = now() where id = p_id; return; end if;
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  update public.study_items set status = case p_action when 'approve' then 'approved' when 'remove' then 'removed' else status end,
    reviewed_at = now() where id = p_id;
  if not found then raise exception 'That file was not found.'; end if;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('study-bank', 'study-bank', false, 10485760, array['application/pdf', 'image/png', 'image/jpeg', 'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'])
on conflict (id) do nothing;

drop policy if exists "study bank tutor upload" on storage.objects;
create policy "study bank tutor upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'study-bank' and (storage.foldername(name))[1] = auth.uid()::text
    and (public.is_active_tutor() or public.is_portal_admin()));
-- study_items has no policies, so the read check looks it up through a security definer helper.
create or replace function public.portal_study_file_open(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.portal_study_access()
    and exists (select 1 from public.study_items i where i.file_path = p_name and i.status = 'approved');
$$;
revoke all on function public.portal_study_file_open(text) from public, anon;
grant execute on function public.portal_study_file_open(text) to authenticated;
drop policy if exists "study bank read" on storage.objects;
create policy "study bank read" on storage.objects for select to authenticated
  using (bucket_id = 'study-bank' and (public.is_portal_admin() or (storage.foldername(name))[1] = auth.uid()::text
    or public.portal_study_file_open(name)));
drop policy if exists "study bank delete" on storage.objects;
create policy "study bank delete" on storage.objects for delete to authenticated
  using (bucket_id = 'study-bank' and (public.is_portal_admin() or (storage.foldername(name))[1] = auth.uid()::text));

------------------------------------------------------------------------------------------------
-- Grants
------------------------------------------------------------------------------------------------
revoke all on function public.portal_student_key(uuid), public.portal_teaches_student(text, uuid), public.portal_backup_set_pay(uuid, integer, uuid),
  public.portal_backup_pay_trigger(), public.portal_backup_post(uuid, text) from public, anon, authenticated;
revoke all on function public.portal_student_notes(uuid, text), public.portal_add_student_note(uuid, date, text, text, text),
  public.portal_delete_student_note(uuid), public.portal_request_backup(uuid, integer, text), public.portal_cancel_backup(uuid),
  public.portal_cover_backup(uuid), public.portal_release_backup(uuid), public.portal_backup_board(), public.portal_admin_backups(),
  public.portal_family_backups(text), public.portal_study_bank(), public.portal_study_add(text, text, text, text, text, text, integer),
  public.portal_study_review(uuid, text) from public, anon;
grant execute on function public.portal_student_notes(uuid, text), public.portal_add_student_note(uuid, date, text, text, text),
  public.portal_delete_student_note(uuid), public.portal_request_backup(uuid, integer, text), public.portal_cancel_backup(uuid),
  public.portal_cover_backup(uuid), public.portal_release_backup(uuid), public.portal_backup_board(), public.portal_admin_backups(),
  public.portal_family_backups(text), public.portal_study_bank(), public.portal_study_add(text, text, text, text, text, text, integer),
  public.portal_study_review(uuid, text), public.portal_study_access() to authenticated;
