-- Session recordings (Dec 6, 2026, Cami: "Yes, add both"):
--  1. Tutors can't mark a session complete or get paid for it until they upload the Google Meet
--     recording or transcript in the portal (or paste its Google Drive link). Payments made before this
--     rule (record_required = false) keep the old behavior.
--  2. Under-18 students who book themselves can't agree to recording; their parent or guardian does,
--     on a link we email them. Until then the family page shows no pay buttons and no Meet link.
-- Files go in the private session-records bucket. Only the tutor on that session and Thinkr admins can
-- open them, through 5-minute links from the session-record function.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('session-records', 'session-records', false, 52428800,
  array['application/pdf', 'text/plain', 'text/vtt',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'video/mp4', 'video/webm', 'video/quicktime', 'audio/mp4', 'audio/mpeg', 'audio/x-m4a'])
on conflict (id) do nothing;

alter table public.session_payments
  add column if not exists record_required boolean not null default true,
  add column if not exists record_path text,
  add column if not exists record_link text,
  add column if not exists record_name text,
  add column if not exists completed_at timestamptz,
  add column if not exists completed_by uuid;

-- Payments already made before the rule keep paying out as before.
update public.session_payments set record_required = false where paid_at < now() and record_required;

alter table public.session_request_contacts
  add column if not exists guardian_token text,
  add column if not exists guardian_consent_at timestamptz,
  add column if not exists guardian_consent_name text,
  add column if not exists guardian_consent_required boolean not null default true;

-- Bookings made before this rule keep working as before (their families may already have paid).
update public.session_request_contacts set guardian_consent_required = false
  where guardian_consent_required and guardian_consent_at is null;

-- Under-18 bookings get a link for the parent or guardian.
update public.session_request_contacts set guardian_token = encode(extensions.gen_random_bytes(24), 'hex')
  where guardian_token is null and coalesce(student_age, '') = 'Under 18' and coalesce(guardian_email, '') <> '';

create or replace function public.portal_guardian_token_trigger() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.guardian_token is null and coalesce(new.student_age, '') = 'Under 18' and coalesce(new.guardian_email, '') <> '' then
    new.guardian_token := encode(extensions.gen_random_bytes(24), 'hex');
  end if;
  return new;
end $$;

drop trigger if exists zz_guardian_token on public.session_request_contacts;
create trigger zz_guardian_token before insert or update of student_age, guardian_email on public.session_request_contacts
  for each row execute function public.portal_guardian_token_trigger();

-- True when nobody under 18 is waiting on a parent's recording OK for this request.
create or replace function public.portal_recording_ok(p_request uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select not (c.guardian_consent_required and coalesce(c.student_age, '') = 'Under 18' and coalesce(c.guardian_email, '') <> '' and c.guardian_consent_at is null)
    from public.session_request_contacts c where c.request_id = p_request), true);
$$;
revoke all on function public.portal_recording_ok(uuid) from public, anon, authenticated;

-- What the parent's consent page shows. Only the student's first name and the course.
create or replace function public.portal_guardian_view(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when c.request_id is null then null else jsonb_build_object(
    'student_first_name', c.student_first_name, 'course', r.course, 'guardian_name', c.guardian_name,
    'consented', c.guardian_consent_at is not null, 'consented_at', c.guardian_consent_at) end
  from (select 1) one
  left join public.session_request_contacts c on c.guardian_token = p_token and char_length(p_token) = 48
  left join public.session_requests r on r.id = c.request_id;
$$;
grant execute on function public.portal_guardian_view(text) to anon, authenticated;

create or replace function public.portal_guardian_consent(p_token text, p_name text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n text := left(btrim(coalesce(p_name, '')), 120);
begin
  if char_length(coalesce(p_token, '')) <> 48 or char_length(n) < 3 then return false; end if;
  update public.session_request_contacts
    set guardian_consent_at = coalesce(guardian_consent_at, now()), guardian_consent_name = coalesce(guardian_consent_name, n)
    where guardian_token = p_token;
  return found;
end $$;
grant execute on function public.portal_guardian_consent(text, text) to anon, authenticated;

-- May the caller add the recording for this payment? The tutor on it, or an admin, once the session has started.
create or replace function public.portal_record_can_upload(p_payment uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p record; st timestamptz;
begin
  select sp.*, r.session_start into p from public.session_payments sp left join public.session_requests r on r.id = sp.request_id where sp.id = p_payment;
  if p.id is null then return jsonb_build_object('ok', false, 'error', 'That session was not found.'); end if;
  if not (public.is_portal_admin() or (auth.uid() is not null and p.tutor_id = auth.uid())) then
    return jsonb_build_object('ok', false, 'error', 'Only the tutor who taught this session can add its recording.');
  end if;
  if p.completed_at is not null then return jsonb_build_object('ok', false, 'error', 'This session is already marked complete.'); end if;
  if p.session_start is null or p.session_start > now() then
    return jsonb_build_object('ok', false, 'error', 'You can add the recording once the session has started.');
  end if;
  return jsonb_build_object('ok', true, 'payment_id', p.id);
end $$;
grant execute on function public.portal_record_can_upload(uuid) to authenticated;

-- Marks the session complete with the uploaded file or a Google Drive link.
create or replace function public.portal_complete_session(p_payment uuid, p_path text default null, p_link text default null, p_name text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare can jsonb := public.portal_record_can_upload(p_payment);
  l text := btrim(coalesce(p_link, ''));
begin
  if not coalesce((can ->> 'ok')::boolean, false) then return can; end if;
  if coalesce(p_path, '') <> '' then
    if left(p_path, 37) <> p_payment::text || '/' or not exists (select 1 from storage.objects o where o.bucket_id = 'session-records' and o.name = p_path) then
      return jsonb_build_object('ok', false, 'error', 'That file didn''t upload. Try again.');
    end if;
    update public.session_payments set record_path = p_path, record_link = null, record_name = left(btrim(coalesce(p_name, '')), 200),
      completed_at = now(), completed_by = auth.uid() where id = p_payment;
  elsif l ~* '^https://(drive|docs)\.google\.com/[^\s<>"]+$' and char_length(l) <= 500 then
    update public.session_payments set record_link = l, record_path = null, record_name = null,
      completed_at = now(), completed_by = auth.uid() where id = p_payment;
  else
    return jsonb_build_object('ok', false, 'error', 'Upload the recording or transcript, or paste its Google Drive link.');
  end if;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.portal_complete_session(uuid, text, text, text) to authenticated;

-- Where the file is, for a 5-minute link. The tutor on the session or an admin.
create or replace function public.portal_record_path(p_payment uuid) returns text
language sql stable security definer set search_path = '' as $$
  select p.record_path from public.session_payments p
  where p.id = p_payment and (public.is_portal_admin() or (auth.uid() is not null and p.tutor_id = auth.uid()));
$$;
grant execute on function public.portal_record_path(uuid) to authenticated;

create or replace function pg_temp.must_replace(d text, a text, b text) returns text language plpgsql as $$
begin
  if position(a in d) = 0 then raise exception 'migration patch did not match: %', left(a, 80); end if;
  return replace(d, a, b);
end $$;

do $mig$
declare d text;
begin
  -- Tutor Earnings: each paid session says whether its recording is in.
  d := pg_get_functiondef('public.portal_my_earnings()'::regprocedure);
  d := pg_temp.must_replace(d, '      s.n <= c.n_paid as paid,',
    '      s.n <= c.n_paid as paid,
      (select jsonb_build_object(''id'', p.id, ''required'', p.record_required, ''done'', p.completed_at is not null,
        ''file'', p.record_path is not null, ''link'', p.record_link, ''name'', p.record_name)
        from pays p where p.request_id = c.id and p.n = s.n and s.n <= c.n_paid) as rec,');
  d := pg_temp.must_replace(d, '''paid'', x.paid, ''amb_cut_cents''', '''paid'', x.paid, ''record'', x.rec, ''amb_cut_cents''');
  execute d;

  -- Family page: an under-18 student's parent must OK recording before pay buttons and the Meet link show.
  d := pg_get_functiondef('public.portal_family_view(text)'::regprocedure);
  d := pg_temp.must_replace(d, 'select b.*,
      case when b.price_key',
    'select b.*, public.portal_recording_ok(b.id) as rec_ok,
      case when b.price_key');
  d := pg_temp.must_replace(d, '''agreed'', public.portal_family_agreed_email(x.c_email),',
    '''agreed'', public.portal_family_agreed_email(x.c_email), ''recording_ok'', x.rec_ok,');
  d := pg_temp.must_replace(d, '''meet_link'', case when x.status = ''matched'' and x.n_paid >= x.cur then',
    '''meet_link'', case when x.status = ''matched'' and x.n_paid >= x.cur and x.rec_ok then');
  execute d;

  -- Admin home: "Tutor pay to send" counts only sessions whose recording is in, after any ambassador cut.
  d := pg_get_functiondef('public.portal_admin_pending()'::regprocedure);
  d := pg_temp.must_replace(d, 'select tutor_share_cents c from pays
    where payout_sent_at is null and tutor_id is not null',
    'select tutor_share_cents - coalesce(amb_cut_cents, 0) c from pays
    where payout_sent_at is null and tutor_id is not null and (not record_required or completed_at is not null)');
  execute d;
end $mig$;
