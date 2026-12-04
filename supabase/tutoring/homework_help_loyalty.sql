-- Homework help, tutor titles and loyal families (Dec 3, 2026). From Cami's maintenance-channel decisions.
-- 1. 30-minute homework help: same level prices at half (hs $25, college $32.50, grad $37.50) plus a $2.50 Thinkr fee.
--    Same tutor split and Loyalty Ladder, but each one counts as half a ladder step.
-- 2. Tutor titles by ladder step: Rising (sessions 1 to 3), Trusted (4 to 9), Star (10 on). Higher titles show first
--    on the Our tutors page.
-- 3. Loyal families: after 5 paid sessions (across all of a family's bookings, matched by email), the Thinkr fee drops
--    off and tutors see a Loyal family badge on their own students only (never on the open board).
-- Every change here is additive or only matters for 30-minute sessions, fee-free payments or the new site code.

-- Thinkr fee per session: none for classes, $2.50 for 30 minutes or less, $5 otherwise.
create or replace function public.portal_fee_cents(p_key text, p_mins integer)
returns integer language sql immutable set search_path = '' as $$
  select case when coalesce(p_key, '') in ('group', 'class') then 0 when coalesce(p_mins, 60) <= 30 then 250 else 500 end;
$$;

-- Ladder steps a tutor has finished: each paid one-on-one session is a step, a 30-minute session is half a step.
-- Rounded down, so two homework help sessions make one step.
create or replace function public.portal_tutor_sessions_done(p_tutor uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select floor(coalesce(sum(case when coalesce(q.session_minutes, 60) <= 30 then 0.5 else 1 end), 0))::int
  from public.session_payments p
  left join public.session_requests q on q.id = p.request_id
  where p.tutor_id = p_tutor and coalesce(q.price_key, '') not in ('group', 'class');
$$;

-- Title for the step a tutor is on now.
create or replace function public.portal_title_for(p_done integer)
returns text language sql immutable set search_path = '' as $$
  select case when coalesce(p_done, 0) >= 9 then 'Star' when coalesce(p_done, 0) >= 3 then 'Trusted' else 'Rising' end;
$$;
create or replace function public.portal_tutor_title(p_tutor uuid)
returns text language sql stable security definer set search_path = '' as $$
  select public.portal_title_for(public.portal_tutor_sessions_done(p_tutor));
$$;

-- Sessions one payment covers. Same as before, with the fee by session length (fee-free payments still count).
create or replace function public.portal_sessions_in_payment(p_key text, p_mins integer, p_amount integer)
returns integer language plpgsql immutable set search_path = '' as $$
declare s numeric := public.portal_price_cents(p_key) * coalesce(p_mins, 60) / 60.0; f int := public.portal_fee_cents(p_key, p_mins); n int; d numeric; k int;
begin
  if s is null or s <= 0 or coalesce(p_amount, 0) <= 0 then return 1; end if;
  if p_key not in ('group', 'class') then
    foreach n in array array[5, 10, 20] loop
      if abs(p_amount - (s * n + 500)) <= 1 then return n; end if;
    end loop;
    foreach n in array array[3, 5, 10, 20] loop
      d := case n when 3 then 0.02 when 5 then 0.04 when 10 then 0.06 else 0.08 end;
      if abs(p_amount - round(s * n * (1 - d))) <= 1 or abs(p_amount - round(s * n * (1 - d)) - 500 * n) <= 1 then return n; end if;
    end loop;
    k := round(p_amount / (s + f));
    if k >= 1 and abs(p_amount - k * (s + f)) <= 1 then return k; end if;
  end if;
  return greatest(1, round(p_amount / s))::int;
end $$;

-- Paid sessions across every booking made with one email.
create or replace function public.portal_family_paid_count(p_email text)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.session_payments p
  join public.session_request_contacts c on c.request_id = p.request_id
  where nullif(lower(trim(p_email)), '') is not null and lower(trim(c.email)) = lower(trim(p_email));
$$;

-- Our tutors page, highest title first (most ladder steps), then oldest profile.
create or replace function public.public_tutor_cards_ranked()
returns table(id uuid, first_name text, level text, one_line text, classes jsonb, languages text[], availability text, last_minute boolean, title text)
language sql stable security definer set search_path = '' as $$
  select t.user_id, t.first_name, t.level, t.one_line, t.classes, t.languages, t.availability, t.last_minute,
    public.portal_title_for(d.done)
  from public.portal_tutors t
  cross join lateral (select public.portal_tutor_sessions_done(t.user_id) as done) d
  where t.active and t.published
  order by d.done desc, t.published_at nulls last;
$$;

-- Requests the signed-in tutor (or admin) can see whose family has 5 or more paid sessions.
create or replace function public.portal_loyal_requests()
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(r.id), '{}')
  from public.session_requests r join public.session_request_contacts c on c.request_id = r.id
  where (r.claimed_by = auth.uid() or public.is_portal_admin()
         or exists (select 1 from public.session_backups b where b.request_id = r.id and b.backup_tutor = auth.uid() and b.status = 'covered'))
    and public.portal_family_paid_count(c.email) >= 5;
$$;

revoke all on function public.portal_family_paid_count(text), public.portal_tutor_title(uuid) from public, anon;
grant execute on function public.public_tutor_cards_ranked() to anon, authenticated;
revoke all on function public.portal_loyal_requests() from public, anon;
grant execute on function public.portal_loyal_requests() to authenticated;

-- Booking form: "0.5" hours is the 30-minute homework help session, saved as 30 minutes.
create or replace function public.portal_submit_request(p jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare rid uuid; tok text; c text := left(trim(coalesce(p->>'course','')), 120);
  hw boolean := coalesce(p->>'hours','') = '0.5';
  h int := case when coalesce(p->>'hours','') ~ '^[1-4]$' then (p->>'hours')::int else 1 end;
  c2 text := nullif(left(trim(coalesce(p->>'second_course','')), 120), '');
begin
  if c = '' then raise exception 'course required'; end if;
  if h = 1 then c2 := null; end if;
  insert into public.session_requests (source, request_type, tutor_type, student_grade, course, curriculum, needs, language,
    availability, preferred_time, last_minute, hours_requested, second_course, session_minutes)
  values ('site', left(p->>'request_type',60), left(p->>'tutor_type',80), left(p->>'student_grade',40), c,
    left(p->>'curriculum',40), left(p->>'needs',1200), left(p->>'language',40), left(p->>'availability',200),
    left(p->>'preferred_time',160), coalesce(p->>'last_minute','') in ('yes','true','on'), h, c2, case when hw then 30 end)
  returning id, family_token into rid, tok;
  insert into public.session_request_contacts (request_id, parent_name, email, student_first_name, call_with)
  values (rid, left(p->>'parent_name',120), left(p->>'email',200), left(p->>'student_first_name',60), left(p->>'call_with',60));
  return tok;
end $$;

-- Session board: open requests also show the asked-for length, so tutors can see a 30-minute homework help request.
create or replace function public.portal_board_v2()
returns table(id uuid, created_at timestamp with time zone, request_type text, tutor_type text, student_grade text, course text, curriculum text, needs text, language text, availability text, preferred_time text, last_minute boolean, status text, mine boolean, claimed_at timestamp with time zone, session_start timestamp with time zone, session_minutes integer, weekly boolean, meet_link text, hours_requested integer, second_course text)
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
    and (r.status = 'open' or (r.claimed_by = auth.uid() and r.status in ('claimed','matched')))
  order by r.last_minute desc, r.created_at;
$$;

-- Family page: adds the Thinkr fee for this session (fee_cents), the family's paid sessions across all bookings
-- (family_paid), whether the fee is waived (fee_waived, after 5 paid sessions) and the tutor's title.
create or replace function public.portal_family_view(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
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
      -- Sessions paid: one per payment, or more if one payment covered several sessions.
      greatest(b.n_rows, case when public.portal_price_cents(b.price_key) > 0
        then floor(b.total_cents::numeric / (public.portal_price_cents(b.price_key) * coalesce(b.session_minutes, 60) / 60.0))::integer else 0 end) as n_paid,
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
    'availability', x.availability,
    'preferred_time', x.preferred_time,
    'created_at', x.created_at,
    'session_start', case when x.status = 'matched' then x.session_start end,
    'session_minutes', case when x.status = 'matched' then x.session_minutes end,
    'asked_minutes', x.session_minutes,
    'weekly', x.status = 'matched' and x.weekly,
    'price_key', case when x.status = 'matched' then x.price_key end,
    'hourly_cents', case when x.status = 'matched' then public.portal_price_cents(x.price_key) end,
    'fee_cents', case when x.status = 'matched' then
        case when x.fam_paid >= 5 then 0 else public.portal_fee_cents(x.price_key, x.session_minutes) end end,
    'family_paid', x.fam_paid,
    'fee_waived', x.fam_paid >= 5,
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
$$;
