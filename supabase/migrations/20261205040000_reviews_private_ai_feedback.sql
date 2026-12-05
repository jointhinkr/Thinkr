-- Dec 5, 2026 (Cami): "dont make the ratings public i just want to see them".
-- Stars and the longer note are seen only by Thinkr admins. The public and tutors see only
-- approved one-line compliments (with their emoji and the course, never the student's name).
--
-- Also: AI session feedback for tutors. It is opt-in on both sides:
--  - the family (a parent or guardian when the student is under 18) turns it on with the agreement
--    or later on their family page,
--  - the tutor turns it on in their portal.
-- Without both, the tutor's after-session email is a plain template with no AI.

-- ---------- Ratings: private stars ----------
alter table public.portal_tutors add column if not exists ai_feedback boolean not null default false;
alter table public.portal_tutors add column if not exists ai_feedback_at timestamptz;

create or replace function public.public_tutor_reviews()
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.user_id, 'compliments', s.comps)), '[]'::jsonb)
  from public.portal_tutors t
  join lateral (
    select (select jsonb_agg(jsonb_build_object('text', x.compliment, 'emoji', x.emoji, 'course', x.course) order by x.created_at desc)
      from (select v2.compliment, v2.emoji, r2.course, v2.created_at from public.session_reviews v2
            join public.session_requests r2 on r2.id = v2.request_id
            where v2.tutor_id = t.user_id and v2.status = 'approved' and v2.compliment is not null
            order by v2.created_at desc limit 3) x) as comps
  ) s on s.comps is not null
  where t.active and t.published;
$function$;

-- A tutor sees only their approved compliments.
create or replace function public.portal_my_reviews()
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('emoji', v.emoji, 'compliment', v.compliment,
        'course', r.course, 'session_at', v.session_at) order by v.created_at desc)
      from public.session_reviews v join public.session_requests r on r.id = v.request_id
      where v.tutor_id = auth.uid() and v.status = 'approved' and v.compliment is not null), '[]'::jsonb),
    'ai_feedback', coalesce((select t.ai_feedback from public.portal_tutors t where t.user_id = auth.uid()), false));
$function$;

-- ---------- AI consent ----------

create table if not exists public.family_ai_consent (
  email text primary key,
  ai_review boolean not null,
  request_id uuid,
  updated_at timestamptz not null default now()
);
alter table public.family_ai_consent enable row level security;

create or replace function public.portal_family_ai_state(p_token text)
 returns boolean language sql stable security definer set search_path to ''
as $function$
  select coalesce((select a.ai_review from public.family_ai_consent a
    join public.session_request_contacts c on lower(btrim(c.email)) = a.email
    join public.session_requests r on r.id = c.request_id
    where r.family_token = p_token and char_length(p_token) = 48 limit 1), false);
$function$;

create or replace function public.portal_family_set_ai(p_token text, p_on boolean)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
declare e text; rid uuid;
begin
  if p_token is null or char_length(p_token) <> 48 or p_on is null then return false; end if;
  select r.id, lower(btrim(c.email)) into rid, e from public.session_requests r
    join public.session_request_contacts c on c.request_id = r.id
    where r.family_token = p_token and r.status <> 'closed' limit 1;
  if e is null or e = '' then return false; end if;
  insert into public.family_ai_consent (email, ai_review, request_id, updated_at) values (e, p_on, rid, now())
  on conflict (email) do update set ai_review = excluded.ai_review, request_id = excluded.request_id, updated_at = now();
  return true;
end $function$;

create or replace function public.portal_set_my_ai_feedback(p_on boolean)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
  if auth.uid() is null or p_on is null then return false; end if;
  update public.portal_tutors set ai_feedback = p_on, ai_feedback_at = now() where user_id = auth.uid();
  return found;
end $function$;

-- The family agreement now records the optional AI choice too.
create or replace function public.portal_family_agree(p_token text, p jsonb)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
declare e text; rid uuid; k text := p->>'kind'; nm text := btrim(coalesce(p->>'signer_name', '')); st text := nullif(btrim(coalesce(p->>'student_name', '')), '');
  ai boolean := coalesce((p->>'ai_review')::boolean, false);
begin
  if coalesce(p_token, '') <> '' then
    if char_length(p_token) <> 48 then return false; end if;
    select r.id, c.email into rid, e from public.session_requests r join public.session_request_contacts c on c.request_id = r.id
    where r.family_token = p_token and r.status <> 'closed' limit 1;
  else
    e := auth.jwt() ->> 'email';
  end if;
  e := lower(btrim(coalesce(e, '')));
  if e = '' or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return false; end if;
  if k not in ('parent', 'adult_student') or char_length(nm) < 2 or char_length(nm) > 120 then return false; end if;
  if k = 'parent' and (st is null or char_length(st) > 120) then return false; end if;
  if not (coalesce((p->>'liability')::boolean, false) and coalesce((p->>'recording')::boolean, false)
          and coalesce((p->>'no_poaching')::boolean, false) and coalesce((p->>'eligible')::boolean, false)) then return false; end if;
  insert into public.family_agreements (email, user_id, request_id, kind, signer_name, student_name, version, items)
  values (e, auth.uid(), rid, k, left(nm, 120), case when k = 'parent' then left(st, 120) end, 'family-agreement-2026-12-05',
    jsonb_build_object('liability', true, 'recording', true, 'no_poaching', true, 'eligible', true, 'ai_review', ai));
  insert into public.family_ai_consent (email, ai_review, request_id, updated_at) values (e, ai, rid, now())
  on conflict (email) do update set ai_review = excluded.ai_review, request_id = coalesce(excluded.request_id, public.family_ai_consent.request_id), updated_at = now();
  return true;
end $function$;

-- ---------- After-session feedback emails ----------
create table if not exists public.session_feedback_sent (
  request_id uuid not null references public.session_requests(id) on delete cascade,
  session_no integer not null,
  tutor_id uuid not null,
  sent_at timestamptz not null default now(),
  used_ai boolean not null default false,
  used_transcript boolean not null default false,
  skipped boolean not null default false,
  primary key (request_id, session_no)
);
alter table public.session_feedback_sent enable row level security;

-- Sessions whose tutor feedback email is due. For each matched booking, the latest paid session that
-- ended between 2 hours and 7 days ago and has no email yet. Only the Netlify function (service role) calls it.
create or replace function public.feedback_due()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed.'; end if;
  return (
    with s as (
      select r.id, r.course, r.second_course, r.session_start, coalesce(r.session_minutes, 60) as mins, coalesce(r.weekly, false) as weekly,
        r.claimed_by, r.meet_link, r.family_token, lower(btrim(c.email)) as fam_email
      from public.session_requests r left join public.session_request_contacts c on c.request_id = r.id
      where r.status = 'matched' and r.session_start is not null and r.claimed_by is not null and r.family_token is not null
        and now() > r.session_start + make_interval(mins => coalesce(r.session_minutes, 60)) + interval '2 hours'
    ), k as (
      select s.*, least(case when s.weekly
          then floor(extract(epoch from now() - (s.session_start + make_interval(mins => s.mins))) / 604800)::int + 1 else 1 end,
          coalesce((public.portal_family_view(s.family_token)->>'sessions_paid')::int, 0)) as k
      from s
    ), kk as (
      select k.*, k.session_start + make_interval(days => 7 * (k.k - 1)) as s_at from k where k.k >= 1
    ), d as (
      select kk.*,
        coalesce((select b.backup_tutor from public.session_backups b where b.request_id = kk.id and b.session_no = kk.k
          and b.status = 'covered' and b.backup_tutor is not null order by b.covered_at desc nulls last limit 1), kk.claimed_by) as tid,
        case when kk.k = 1 then kk.meet_link
          else (select m.meet_link from public.session_meets m where m.request_id = kk.id and m.session_no = kk.k) end as link
      from kk
      where kk.s_at + make_interval(mins => kk.mins) between now() - interval '7 days' and now() - interval '2 hours'
        and not exists (select 1 from public.session_feedback_sent f where f.request_id = kk.id and f.session_no = kk.k)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'request_id', d.id, 'session_no', d.k, 'session_at', d.s_at, 'minutes', d.mins,
      'course', concat_ws(' and ', d.course, d.second_course),
      'hours_since', round((extract(epoch from now() - (d.s_at + make_interval(mins => d.mins))) / 3600)::numeric, 1),
      'meet_link', d.link,
      'tutor_id', d.tid, 'tutor_first_name', t.first_name, 'tutor_email', t.email, 'tutor_ai', coalesce(t.ai_feedback, false),
      'ai_ok', coalesce(t.ai_feedback, false) and coalesce((select a.ai_review from public.family_ai_consent a where a.email = d.fam_email), false),
      'review', (select jsonb_build_object('stars', v.stars, 'emoji', v.emoji, 'compliment', v.compliment, 'note', v.note)
        from public.session_reviews v where v.request_id = d.id and v.session_no = d.k and v.status <> 'hidden'),
      'tutor_note', (select jsonb_build_object('covered', n.covered, 'next_steps', n.next_steps, 'upcoming', n.upcoming)
        from public.student_notes n where n.request_id = d.id and n.author = d.tid
          and (n.session_date = (d.s_at at time zone 'America/New_York')::date
               or n.created_at between d.s_at and d.s_at + interval '3 days')
        order by n.created_at desc limit 1)
    )), '[]'::jsonb)
    from d join public.portal_tutors t on t.user_id = d.tid
    where t.email is not null
  );
end $function$;

-- Claims a session's feedback email before sending, so two runs can't both send. Returns false if already claimed.
create or replace function public.feedback_claim(p_request uuid, p_session_no int, p_tutor uuid, p_ai boolean, p_transcript boolean, p_skipped boolean)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed.'; end if;
  insert into public.session_feedback_sent (request_id, session_no, tutor_id, used_ai, used_transcript, skipped)
  values (p_request, p_session_no, p_tutor, coalesce(p_ai, false), coalesce(p_transcript, false), coalesce(p_skipped, false))
  on conflict do nothing;
  return found;
end $function$;

-- Undoes a claim when the email didn't send, so the next run tries again.
create or replace function public.feedback_unclaim(p_request uuid, p_session_no int)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed.'; end if;
  delete from public.session_feedback_sent where request_id = p_request and session_no = p_session_no;
  return found;
end $function$;

-- Admin's reviews list adds each tutor's average stars.
create or replace function public.portal_admin_review_summary()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('tutor', coalesce(nullif(trim(t.full_name), ''), t.first_name),
      'rating', x.avg_stars, 'count', x.n) order by x.n desc), '[]'::jsonb)
    from (select v.tutor_id, round(avg(v.stars)::numeric, 1) as avg_stars, count(*)::int as n
          from public.session_reviews v where v.status <> 'hidden' group by v.tutor_id) x
    left join public.portal_tutors t on t.user_id = x.tutor_id);
end $function$;

revoke all on function public.portal_family_ai_state(text) from public;
revoke all on function public.portal_family_set_ai(text, boolean) from public;
revoke all on function public.portal_set_my_ai_feedback(boolean) from public, anon;
revoke all on function public.feedback_due() from public, anon, authenticated;
revoke all on function public.feedback_claim(uuid, int, uuid, boolean, boolean, boolean) from public, anon, authenticated;
revoke all on function public.feedback_unclaim(uuid, int) from public, anon, authenticated;
revoke all on function public.portal_admin_review_summary() from public, anon;
grant execute on function public.portal_family_ai_state(text) to anon, authenticated;
grant execute on function public.portal_family_set_ai(text, boolean) to anon, authenticated;
grant execute on function public.portal_set_my_ai_feedback(boolean) to authenticated;
grant execute on function public.feedback_due() to service_role;
grant execute on function public.feedback_claim(uuid, int, uuid, boolean, boolean, boolean) to service_role;
grant execute on function public.feedback_unclaim(uuid, int) to service_role;
grant execute on function public.portal_admin_review_summary() to authenticated;
