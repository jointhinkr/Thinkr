-- Review request emails (Dec 7, 2026, Cami's ask: "Yes, build it").
-- About an hour after each paid session ends, the Netlify function review-request.js emails the person who
-- booked (the parent or guardian when the student is under 18) a link to /family/?review#<review_token>.
-- That page only shows the rating box: stars (private to Thinkr), an emoji and a short thank-you for the tutor.
-- The review link can't open the family page, the Meet link, chat or payments. It is its own code, so a
-- forwarded email gives away nothing but the chance to rate. One email per session, never repeated.

-- Every booking gets its own review link code. A volatile default fills existing rows once, with no update triggers.
alter table public.session_requests
  add column if not exists review_token text default encode(extensions.gen_random_bytes(24), 'hex');
create unique index if not exists session_requests_review_token_key on public.session_requests (review_token);

-- What the review page shows: the latest paid, ended, unrated session, or null when there is nothing to rate.
-- Returns null for a link that doesn't exist, and {"found": true} with no session when there's nothing to rate now.
create or replace function public.portal_review_view(p_token text)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare ft text; pr jsonb;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then return null; end if;
  select r.family_token into ft from public.session_requests r where r.review_token = p_token;
  if ft is null then return null; end if;
  pr := public.portal_family_review_prompt(ft);
  return jsonb_build_object('found', true) || coalesce(pr, '{}'::jsonb);
end $function$;

create or replace function public.portal_review_submit(p_token text, p_session_no integer, p_stars integer, p_emoji text,
  p_compliment text, p_note text default null)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
declare ft text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then raise exception 'This session can''t be rated right now.'; end if;
  select r.family_token into ft from public.session_requests r where r.review_token = p_token;
  if ft is null then raise exception 'This session can''t be rated right now.'; end if;
  return public.portal_family_review(ft, p_session_no, p_stars, p_emoji, p_compliment, p_note);
end $function$;

revoke all on function public.portal_review_view(text) from public;
revoke all on function public.portal_review_submit(text, integer, integer, text, text, text) from public;
grant execute on function public.portal_review_view(text) to anon, authenticated;
grant execute on function public.portal_review_submit(text, integer, integer, text, text, text) to anon, authenticated;

-- One row per session that got (or was skipped for) a review email.
create table if not exists public.session_review_emails (
  request_id uuid not null references public.session_requests(id) on delete cascade,
  session_no integer not null,
  sent_at timestamptz not null default now(),
  skipped boolean not null default false,
  primary key (request_id, session_no)
);
alter table public.session_review_emails enable row level security;

-- Paid sessions that ended 1 hour to 3 days ago, aren't rated yet and haven't had a review email.
-- Gives the function only what the email needs: who to write to, a first name to greet, the tutor's
-- first name, the class, the day and the review link. Never the tutor's email or phone.
create or replace function public.review_emails_due()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed.'; end if;
  return (
    with s as (
      select r.id, r.course, r.second_course, r.session_start, coalesce(r.session_minutes, 60) as mins,
        coalesce(r.weekly, false) as weekly, r.claimed_by, r.family_token, r.review_token,
        c.email, c.parent_name, c.student_first_name, c.booker_role, c.student_age, c.guardian_name, c.guardian_email
      from public.session_requests r left join public.session_request_contacts c on c.request_id = r.id
      where r.status = 'matched' and r.session_start is not null and r.claimed_by is not null
        and r.family_token is not null and r.review_token is not null
        and r.session_start < now() - interval '1 hour'
    ), k as (
      select s.*, case when s.weekly
          then greatest(1, floor(extract(epoch from (now() - interval '1 hour') - (s.session_start + make_interval(mins => s.mins))) / 604800)::int + 1)
          else 1 end as k
      from s
    ), kk as (
      select k.*, k.session_start + make_interval(days => 7 * (k.k - 1)) as s_at from k
    ), d as (
      select kk.*,
        coalesce((select b.backup_tutor from public.session_backups b where b.request_id = kk.id and b.session_no = kk.k
          and b.status = 'covered' and b.backup_tutor is not null order by b.covered_at desc nulls last limit 1), kk.claimed_by) as tid,
        (coalesce(kk.booker_role, '') = 'student' and coalesce(kk.student_age, '') = 'Under 18'
          and coalesce(kk.guardian_email, '') <> '') as to_guardian
      from kk
      where kk.s_at + make_interval(mins => kk.mins) between now() - interval '3 days' and now() - interval '1 hour'
        and not exists (select 1 from public.session_review_emails e where e.request_id = kk.id and e.session_no = kk.k)
        and not exists (select 1 from public.session_reviews v where v.request_id = kk.id and v.session_no = kk.k)
        and kk.k <= coalesce((public.portal_family_view(kk.family_token)->>'sessions_paid')::int, 0)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'request_id', d.id, 'session_no', d.k, 'session_at', d.s_at,
      'course', concat_ws(' and ', d.course, d.second_course),
      'tutor_first_name', t.first_name,
      'student_first_name', d.student_first_name,
      'to_email', case when d.to_guardian then d.guardian_email else d.email end,
      'greet_name', case when d.to_guardian then d.guardian_name
                         when coalesce(d.booker_role, '') = 'student' then d.student_first_name
                         else d.parent_name end,
      'to_student', (coalesce(d.booker_role, '') = 'student' and not d.to_guardian),
      'review_link', 'https://thinkr.social/family/?review#' || d.review_token
    )), '[]'::jsonb)
    from d left join public.portal_tutors t on t.user_id = d.tid
  );
end $function$;

create or replace function public.review_email_claim(p_request uuid, p_session_no int)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed.'; end if;
  insert into public.session_review_emails (request_id, session_no) values (p_request, p_session_no) on conflict do nothing;
  return found;
end $function$;

create or replace function public.review_email_unclaim(p_request uuid, p_session_no int)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed.'; end if;
  delete from public.session_review_emails where request_id = p_request and session_no = p_session_no and not skipped;
  return found;
end $function$;

revoke all on function public.review_emails_due() from public, anon, authenticated;
revoke all on function public.review_email_claim(uuid, int) from public, anon, authenticated;
revoke all on function public.review_email_unclaim(uuid, int) from public, anon, authenticated;
grant execute on function public.review_emails_due() to service_role;
grant execute on function public.review_email_claim(uuid, int) to service_role;
grant execute on function public.review_email_unclaim(uuid, int) to service_role;

-- Sessions that already ended before this went in don't get an automatic email (Emilia's first session
-- gets a one-off email from Cami instead), so nobody hears about an old session out of the blue.
insert into public.session_review_emails (request_id, session_no, skipped)
select r.id, g.k, true
from public.session_requests r
cross join lateral generate_series(1, case when coalesce(r.weekly, false)
    then greatest(1, floor(extract(epoch from now() - (r.session_start + make_interval(mins => coalesce(r.session_minutes, 60)))) / 604800)::int + 1)
    else 1 end) as g(k)
where r.status = 'matched' and r.session_start is not null
  and r.session_start + make_interval(days => 7 * (g.k - 1), mins => coalesce(r.session_minutes, 60)) < now()
on conflict do nothing;
