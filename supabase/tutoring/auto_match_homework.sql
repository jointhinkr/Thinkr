-- Automatic matching, homework help at $30 + $3, and family pages locked until paid (Dec 4, 2026).
--
-- Cami: "once we start getting multiple session bookings per day how can i allow that to be automated".
--  - A direct booking goes on the board for the tutors who fit it (its tutor level, or everyone for
--    "Any available tutor", "Not sure" and homework help). The first tutor to claim it, with a time and
--    a Google Meet link, is matched with no Admin step. The family then pays on their family page.
--  - Free-call requests and classes still go through Cami ("Send to Thinkr").
--  - The price is the claiming tutor's level rate (plus the fee) for "Any available tutor".
-- Homework help: one 30-minute session with any available tutor, $30 plus a $3 Thinkr fee, or
-- packages of 5, 10 or 20 sessions with one $3 fee. Extra package sessions wait as credits and move
-- to the family's next homework help booking when a tutor claims it.
-- Families see chat, study files, notes and backups only once a session is paid.

-- 1. Homework help price key.
create or replace function public.portal_price_cents(p_key text) returns integer
language sql immutable set search_path = '' as $$
  select case p_key when 'hs' then 5000 when 'college' then 6500 when 'grad' then 7500
    when 'group' then 3000 when 'class' then 3000 when 'hw' then 6000 end;
$$;

create or replace function public.portal_fee_cents(p_key text, p_mins integer) returns integer
language sql immutable set search_path = '' as $$
  select case when coalesce(p_key, '') in ('group', 'class') then 0 when p_key = 'hw' then 300
    when coalesce(p_mins, 60) <= 30 then 250 else 500 end;
$$;

do $$ declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.session_requests'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) like '%price_key%' loop
    execute format('alter table public.session_requests drop constraint %I', c);
  end loop;
end $$;
alter table public.session_requests add constraint session_requests_price_key_check
  check (price_key = any (array['hs','college','grad','group','class','hw']));

-- Packages carry one fee: 5, 10 or 20 sessions plus that key's fee ($5, or $3 for homework help).
create or replace function public.portal_sessions_in_payment(p_key text, p_mins integer, p_amount integer) returns integer
language plpgsql immutable set search_path = '' as $function$
declare s numeric := public.portal_price_cents(p_key) * coalesce(p_mins, 60) / 60.0; f int := public.portal_fee_cents(p_key, p_mins); n int; d numeric; k int;
begin
  if s is null or s <= 0 or coalesce(p_amount, 0) <= 0 then return 1; end if;
  if p_key not in ('group', 'class') then
    foreach n in array array[5, 10, 20] loop
      if abs(p_amount - (s * n + f)) <= 1 then return n; end if;
    end loop;
    if p_key <> 'hw' then
      foreach n in array array[3, 5, 10, 20] loop
        d := case n when 3 then 0.02 when 5 then 0.04 when 10 then 0.06 else 0.08 end;
        if abs(p_amount - round(s * n * (1 - d))) <= 1 or abs(p_amount - round(s * n * (1 - d)) - 500 * n) <= 1 then return n; end if;
      end loop;
    end if;
    k := round(p_amount / (s + f));
    if k >= 1 and abs(p_amount - k * (s + f)) <= 1 then return k; end if;
  end if;
  return greatest(1, round(p_amount / s))::int;
end $function$;

-- 2. Site bookings: homework help is its own booking type.
create or replace function public.portal_submit_request(p jsonb) returns text
language plpgsql security definer set search_path = '' as $function$
declare rid uuid; tok text; c text := left(trim(coalesce(p->>'course','')), 120);
  hw boolean := coalesce(p->>'hours','') = '0.5';
  h int := case when coalesce(p->>'hours','') ~ '^[1-4]$' then (p->>'hours')::int else 1 end;
  c2 text := nullif(left(trim(coalesce(p->>'second_course','')), 120), '');
begin
  if c = '' then raise exception 'course required'; end if;
  if h = 1 then c2 := null; end if;
  insert into public.session_requests (source, request_type, tutor_type, student_grade, course, curriculum, needs, language,
    availability, preferred_time, last_minute, hours_requested, second_course, session_minutes, price_key)
  values ('site', left(p->>'request_type',60),
    case when hw then 'Homework help, any available tutor' else left(p->>'tutor_type',80) end,
    left(p->>'student_grade',40), c,
    left(p->>'curriculum',40), left(p->>'needs',1200), left(p->>'language',40), left(p->>'availability',200),
    left(p->>'preferred_time',160), coalesce(p->>'last_minute','') in ('yes','true','on'), h, c2,
    case when hw then 30 end, case when hw then 'hw' end)
  returning id, family_token into rid, tok;
  insert into public.session_request_contacts (request_id, parent_name, email, student_first_name, call_with, phone)
  values (rid, left(p->>'parent_name',120), left(p->>'email',200), left(p->>'student_first_name',60), left(p->>'call_with',60),
    nullif(left(btrim(coalesce(p->>'phone','')), 40), ''));
  return tok;
end $function$;

-- 3. Which tutors a request is for: a tutor level, 'any', or 'class' (classes stay with Cami).
create or replace function public.portal_request_level(p_tutor_type text, p_key text) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_key = 'hw' then 'any'
    when p_key in ('group', 'class') or lower(coalesce(p_tutor_type, '')) like 'class%' or lower(coalesce(p_tutor_type, '')) like '%group%' then 'class'
    when lower(coalesce(p_tutor_type, '')) like 'high school%' then 'High school'
    when lower(coalesce(p_tutor_type, '')) like 'college%' then 'College'
    when lower(coalesce(p_tutor_type, '')) like 'graduate%' then 'Graduate'
    else 'any' end;
$$;

-- Can the signed-in tutor see this open request? Admin sees everything.
create or replace function public.portal_fits_me(p_tutor_type text, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_portal_admin() or public.portal_request_level(p_tutor_type, p_key) in ('any', 'class')
    or public.portal_request_level(p_tutor_type, p_key) = (select t.level from public.portal_tutors t where t.user_id = auth.uid());
$$;

-- Claimed automatically (no Admin step) when it's a direct booking and not a class.
create or replace function public.portal_auto_claimable(p_request_type text, p_tutor_type text, p_key text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_request_type, '') = 'Book a tutor directly' and public.portal_request_level(p_tutor_type, p_key) <> 'class';
$$;

-- The board, now only showing open requests that fit the tutor's level, and whether one is claimed in one step.
create or replace function public.portal_board_v2()
returns table(id uuid, created_at timestamptz, request_type text, tutor_type text, student_grade text, course text, curriculum text,
  needs text, language text, availability text, preferred_time text, last_minute boolean, status text, mine boolean,
  claimed_at timestamptz, session_start timestamptz, session_minutes integer, weekly boolean, meet_link text,
  hours_requested integer, second_course text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.created_at, r.request_type, r.tutor_type, r.student_grade, r.course, r.curriculum,
    case when r.claimed_by = auth.uid() and r.status = 'matched' then r.needs end, r.language,
    r.availability, r.preferred_time, r.last_minute, r.status, coalesce(r.claimed_by = auth.uid(), false), r.claimed_at,
    case when r.claimed_by = auth.uid() then r.session_start end,
    case when r.claimed_by = auth.uid() or r.status = 'open' then r.session_minutes end,
    case when r.claimed_by = auth.uid() then r.weekly else false end,
    case when r.claimed_by = auth.uid() and r.status = 'matched' then r.meet_link end,
    r.hours_requested, r.second_course
  from public.session_requests r
  where (public.portal_board_ready() or public.is_portal_admin())
    and ((r.status = 'open' and public.portal_fits_me(r.tutor_type, r.price_key))
         or (r.claimed_by = auth.uid() and r.status in ('claimed','matched')))
  order by r.last_minute desc, r.created_at;
$$;

create or replace function public.portal_board_v3()
returns table(id uuid, created_at timestamptz, request_type text, tutor_type text, student_grade text, course text, curriculum text,
  needs text, language text, availability text, preferred_time text, last_minute boolean, status text, mine boolean,
  claimed_at timestamptz, session_start timestamptz, session_minutes integer, weekly boolean, meet_link text,
  hours_requested integer, second_course text, auto boolean, price_key text, paid boolean)
language sql stable security definer set search_path = '' as $$
  select r.id, r.created_at, r.request_type, r.tutor_type, r.student_grade, r.course, r.curriculum,
    case when r.claimed_by = auth.uid() and r.status = 'matched' then r.needs end, r.language,
    r.availability, r.preferred_time, r.last_minute, r.status, coalesce(r.claimed_by = auth.uid(), false), r.claimed_at,
    case when r.claimed_by = auth.uid() then r.session_start end,
    case when r.claimed_by = auth.uid() or r.status = 'open' then r.session_minutes end,
    case when r.claimed_by = auth.uid() then r.weekly else false end,
    case when r.claimed_by = auth.uid() and r.status = 'matched' then r.meet_link end,
    r.hours_requested, r.second_course,
    public.portal_auto_claimable(r.request_type, r.tutor_type, r.price_key),
    case when r.claimed_by = auth.uid() then r.price_key end,
    case when r.claimed_by = auth.uid() then exists (select 1 from public.session_payments p where p.request_id = r.id) end
  from public.session_requests r
  where (public.portal_board_ready() or public.is_portal_admin())
    and ((r.status = 'open' and public.portal_fits_me(r.tutor_type, r.price_key))
         or (r.claimed_by = auth.uid() and r.status in ('claimed','matched')))
  order by r.last_minute desc, r.created_at;
$$;
revoke all on function public.portal_board_v3() from public, anon;
grant execute on function public.portal_board_v3() to authenticated;

-- 4. Claim and match in one step. First claim wins.
create or replace function public.portal_claim_and_match(p_id uuid, p_start timestamptz, p_weekly boolean default false,
  p_meet text default null, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $function$
declare r record; lvl text; tl text; pk text; mins int; wk boolean; m text := btrim(coalesce(p_meet, ''));
begin
  if not public.portal_board_ready() then raise exception 'Finish your checklist before taking students.'; end if;
  select * into r from public.session_requests where id = p_id for update;
  if r.id is null or r.status <> 'open' then raise exception 'Another tutor just took this session, or it was closed.'; end if;
  if not public.portal_auto_claimable(r.request_type, r.tutor_type, r.price_key) then
    raise exception 'Thinkr sets this one up. Use Send to Thinkr instead.'; end if;
  lvl := public.portal_request_level(r.tutor_type, r.price_key);
  select t.level into tl from public.portal_tutors t where t.user_id = auth.uid();
  if lvl <> 'any' and tl is distinct from lvl then raise exception 'This booking is for a % tutor.', lower(lvl); end if;
  if p_start is null or p_start < now() - interval '30 minutes' or p_start > now() + interval '120 days' then
    raise exception 'Pick the date and time of the first session.'; end if;
  if m !~ '^https://meet\.google\.com/[A-Za-z0-9-]+(\?[^\s]*)?$' or char_length(m) > 200 then
    raise exception 'Paste your Google Meet link. It starts with https://meet.google.com/'; end if;
  pk := case when r.price_key = 'hw' then 'hw'
    when lvl = 'High school' then 'hs' when lvl = 'College' then 'college' when lvl = 'Graduate' then 'grad'
    else case tl when 'High school' then 'hs' when 'College' then 'college' when 'Graduate' then 'grad' end end;
  if pk is null then raise exception 'Your tutor level is missing from your profile. Ask Thinkr to add it.'; end if;
  mins := case when pk = 'hw' then 30 else least(240, greatest(60, coalesce(r.hours_requested, 1) * 60)) end;
  wk := pk <> 'hw' and coalesce(p_weekly, false);
  update public.session_requests
     set status = 'matched', claimed_by = auth.uid(), claimed_at = now(), claim_note = left(nullif(btrim(p_note), ''), 400),
         matched_at = now(), session_start = p_start, session_minutes = mins, weekly = wk, meet_link = m, price_key = pk
   where id = r.id;
  return jsonb_build_object('price_key', pk, 'minutes', mins, 'weekly', wk,
    'paid', exists (select 1 from public.session_payments p where p.request_id = r.id));
end $function$;
revoke all on function public.portal_claim_and_match(uuid, timestamptz, boolean, text, text) from public, anon;
grant execute on function public.portal_claim_and_match(uuid, timestamptz, boolean, text, text) to authenticated;

-- A tutor can give back a session they took if nobody has paid for it yet and it hasn't started.
create or replace function public.portal_release_request(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $function$
begin
  update public.session_requests
     set status = 'open', claimed_by = null, claimed_at = null, claim_note = null,
         session_start = case when status = 'matched' then null else session_start end,
         session_minutes = case when status = 'matched' and price_key = 'hw' then 30 when status = 'matched' then null else session_minutes end,
         weekly = false, matched_at = null, meet_link = null, family_emailed_at = null, tutors_alerted_at = null,
         price_key = case when price_key = 'hw' then 'hw' when status = 'matched' then null else price_key end
   where id = p_id and claimed_by = auth.uid()
     and (status = 'claimed' or (status = 'matched' and coalesce(session_start, now()) > now()
          and not exists (select 1 from public.session_payments p where p.request_id = p_id)));
  if not found then raise exception 'You can only give back a session that nobody has paid for yet.'; end if;
end $function$;

-- Is this the tutor's own just-claimed session that still needs its family email? (No contact details.)
create or replace function public.portal_needs_family_email(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.session_requests r where r.id = p_id and r.status = 'matched'
    and r.family_emailed_at is null and (r.claimed_by = auth.uid() or public.is_portal_admin()));
$$;
revoke all on function public.portal_needs_family_email(uuid) from public, anon;
grant execute on function public.portal_needs_family_email(uuid) to authenticated;

-- 5. Homework help credits. A homework help request uses one session; the rest of a package waits,
-- with no tutor, until the family's next homework help booking is claimed.
create or replace function public.portal_hw_credit_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.session_requests r where r.id = new.request_id and r.price_key = 'hw')
     and exists (select 1 from public.session_payments p where p.request_id = new.request_id) then
    new.tutor_id := null; new.tutor_share_cents := 0;
  end if;
  return new;
end $$;
drop trigger if exists session_payments_hw_credit on public.session_payments;
create trigger session_payments_hw_credit before insert on public.session_payments
  for each row execute function public.portal_hw_credit_trigger();

create or replace function public.portal_hw_use_credit_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare pid uuid; e text;
begin
  if new.price_key = 'hw' and new.status = 'matched' and new.claimed_by is not null
     and (old.status is distinct from 'matched' or old.claimed_by is distinct from new.claimed_by)
     and not exists (select 1 from public.session_payments p where p.request_id = new.id) then
    select lower(btrim(c.email)) into e from public.session_request_contacts c where c.request_id = new.id;
    if coalesce(e, '') = '' then return null; end if;
    select p.id into pid from public.session_payments p
      join public.session_requests q on q.id = p.request_id
      join public.session_request_contacts c on c.request_id = q.id
     where q.price_key = 'hw' and q.id <> new.id and p.tutor_id is null and p.tutor_share_cents = 0
       and p.payout_sent_at is null and lower(btrim(c.email)) = e
     order by p.paid_at limit 1 for update of p skip locked;
    if pid is not null then
      update public.session_payments
         set request_id = new.id, tutor_id = new.claimed_by,
             tutor_share_cents = public.portal_tutor_cents_at('hw', 30, 1, public.portal_tutor_sessions_done(new.claimed_by) + 1)
       where id = pid;
    end if;
  end if;
  return null;
end $$;
drop trigger if exists session_requests_hw_credit on public.session_requests;
create trigger session_requests_hw_credit after update on public.session_requests
  for each row execute function public.portal_hw_use_credit_trigger();

-- Homework help credits left for this family (by the booking's email).
create or replace function public.portal_hw_left(p_email text) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.session_payments p
    join public.session_requests q on q.id = p.request_id
    join public.session_request_contacts c on c.request_id = q.id
   where q.price_key = 'hw' and p.tutor_id is null and p.tutor_share_cents = 0 and p.payout_sent_at is null
     and nullif(lower(btrim(p_email)), '') is not null and lower(btrim(c.email)) = lower(btrim(p_email));
$$;
revoke all on function public.portal_hw_left(text), public.portal_hw_credit_trigger(), public.portal_hw_use_credit_trigger()
  from public, anon, authenticated;

-- 6. Family page: homework help keeps its $3 fee, and shows credits left.
create or replace function public.portal_family_view(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $function$
  with base as (
    select r.*, c.student_first_name as c_student, c.email as c_email,
      public.portal_current_session(r.session_start, r.session_minutes, r.weekly) as cur,
      (select count(*) from public.session_payments p where p.request_id = r.id)::integer as n_rows,
      (select coalesce(sum(p.amount_cents), 0) from public.session_payments p where p.request_id = r.id)::integer as total_cents,
      (select max(p.paid_at) from public.session_payments p where p.request_id = r.id) as last_paid
    from public.session_requests r
    left join public.session_request_contacts c on c.request_id = r.id
    where r.family_token = p_token and char_length(p_token) = 48 and r.status <> 'closed'
  ), calc as (
    select b.*,
      case when b.price_key = 'hw' and not coalesce(b.weekly, false) then least(b.n_rows, 1)
        else greatest(b.n_rows, case when public.portal_price_cents(b.price_key) > 0
          then floor(b.total_cents::numeric / (public.portal_price_cents(b.price_key) * coalesce(b.session_minutes, 60) / 60.0))::integer else 0 end) end as n_paid,
      public.portal_family_paid_count(b.c_email) as fam_paid
    from base b
  )
  select case when x.id is null then null else jsonb_build_object(
    'status', x.status,
    'course', x.course,
    'second_course', x.second_course,
    'hours_requested', x.hours_requested,
    'student_grade', x.student_grade,
    'student_first_name', x.c_student,
    'request_type', x.request_type,
    'tutor_type', x.tutor_type,
    'availability', x.availability,
    'preferred_time', x.preferred_time,
    'created_at', x.created_at,
    'session_start', case when x.status = 'matched' then x.session_start end,
    'session_minutes', case when x.status = 'matched' then x.session_minutes end,
    'asked_minutes', x.session_minutes,
    'weekly', x.status = 'matched' and x.weekly,
    'price_key', case when x.status = 'matched' or x.price_key = 'hw' then x.price_key end,
    'hourly_cents', case when x.status = 'matched' then public.portal_price_cents(x.price_key) end,
    'fee_cents', case when x.status = 'matched' then
        case when x.price_key = 'hw' then 300 when x.fam_paid >= 5 then 0 else public.portal_fee_cents(x.price_key, x.session_minutes) end end,
    'family_paid', x.fam_paid,
    'fee_waived', x.fam_paid >= 5 and coalesce(x.price_key, '') <> 'hw',
    'hw_left', public.portal_hw_left(x.c_email),
    'session_no', case when x.status = 'matched' then x.cur end,
    'this_session_start', case when x.status = 'matched' and x.session_start is not null then x.session_start + make_interval(days => 7 * (x.cur - 1)) end,
    'sessions_paid', x.n_paid,
    'ever_paid', x.n_paid > 0,
    'agreed', public.portal_family_agreed_email(x.c_email),
    'paid', x.n_paid >= x.cur,
    'paid_at', x.last_paid,
    'meet_link', case when x.status = 'matched' and x.n_paid >= x.cur then
        case when x.cur = 1 then x.meet_link
             else (select m.meet_link from public.session_meets m where m.request_id = x.id and m.session_no = x.cur) end end,
    'tutor', case when x.status = 'matched' then (
      select case when x.n_paid > 0 then
        jsonb_build_object('unlocked', true, 'first_name', t.first_name, 'level', t.level, 'year', t.year,
          'one_line', t.one_line, 'bio', t.bio, 'experience', t.experience, 'classes', t.classes, 'languages', t.languages,
          'photo_path', t.photo_path, 'availability', t.availability,
          'college', case when coalesce(t.level, '') in ('College', 'Graduate') then t.college end,
          'major', case when coalesce(t.level, '') in ('College', 'Graduate') then t.major end,
          'formats', t.formats, 'last_minute', t.last_minute, 'title', public.portal_tutor_title(t.user_id))
      else
        jsonb_build_object('unlocked', false, 'first_name', t.first_name, 'level', t.level,
          'one_line', t.one_line, 'classes', t.classes, 'languages', t.languages, 'availability', t.availability,
          'title', public.portal_tutor_title(t.user_id))
      end
      from public.portal_tutors t where t.user_id = x.claimed_by and t.published and t.active) end
  ) end
  from (select 1) one left join calc x on true;
$function$;

-- 7. Family access only after a paid session.
create or replace function public.portal_study_access() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_portal_admin() or public.is_active_tutor()
    or exists (select 1 from public.portal_ambassadors a where a.user_id = auth.uid())
    or (coalesce(auth.jwt() ->> 'email', '') <> '' and exists (select 1 from public.session_request_contacts c
          join public.session_requests r on r.id = c.request_id
          where lower(btrim(c.email)) = lower(btrim(auth.jwt() ->> 'email')) and r.status <> 'closed'
            and exists (select 1 from public.session_payments p where p.request_id = r.id)));
$$;

create or replace function public.portal_chat_ctx(p_request uuid, p_token text)
returns table(rid uuid, role text)
language plpgsql stable security definer set search_path = '' as $function$
declare r record; e text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if coalesce(p_token, '') <> '' then
    if char_length(p_token) <> 48 then return; end if;
    select q.id, q.status, q.claimed_by into r from public.session_requests q where q.family_token = p_token;
    if r.id is null or r.status = 'closed' or r.claimed_by is null then return; end if;
    if not exists (select 1 from public.session_payments p where p.request_id = r.id) then return; end if;
    rid := r.id; role := 'family'; return next; return;
  end if;
  select q.id, q.status, q.claimed_by into r from public.session_requests q where q.id = p_request;
  if r.id is null then return; end if;
  if public.is_portal_admin() then rid := r.id; role := 'admin'; return next; return; end if;
  if r.status = 'closed' or r.claimed_by is null then return; end if;
  if r.claimed_by = auth.uid() and public.is_active_tutor() then rid := r.id; role := 'tutor'; return next; return; end if;
  if e <> '' and exists (select 1 from public.session_request_contacts c where c.request_id = r.id and lower(c.email) = e)
     and exists (select 1 from public.session_payments p where p.request_id = r.id) then
    rid := r.id; role := 'family'; return next; end if;
end $function$;

create or replace function public.portal_student_notes(p_request uuid default null, p_token text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $function$
declare rid uuid; k text; role text; e text := lower(btrim(coalesce(auth.jwt() ->> 'email', ''))); stu text;
begin
  if coalesce(p_token, '') <> '' then
    if char_length(p_token) <> 48 then return null; end if;
    select id into rid from public.session_requests where family_token = p_token;
    if rid is null then return null; end if;
    if not exists (select 1 from public.session_payments p where p.request_id = rid) then return null; end if;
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
end $function$;

create or replace function public.portal_family_backups(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('session_at', b.session_at, 'status', b.status, 'backup_name', bt.first_name) order by b.session_at), '[]'::jsonb)
  from public.session_requests r join public.session_request_contacts c on c.request_id = r.id
  join public.session_backups b on b.request_id = r.id and b.status <> 'cancelled' and b.session_at > now() - interval '3 hours'
  left join public.portal_tutors bt on bt.user_id = b.backup_tutor
  where char_length(coalesce(p_token, '')) = 48 and r.family_token = p_token
    and exists (select 1 from public.session_payments p where p.request_id = r.id)
    and lower(btrim(c.email)) = lower(btrim(coalesce(auth.jwt() ->> 'email', ''))) and coalesce(auth.jwt() ->> 'email', '') <> '';
$$;

revoke all on function public.portal_request_level(text, text), public.portal_auto_claimable(text, text, text) from anon;
revoke all on function public.portal_fits_me(text, text) from public, anon;
grant execute on function public.portal_fits_me(text, text) to authenticated;
