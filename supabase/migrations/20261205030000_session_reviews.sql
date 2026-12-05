-- Dec 5, 2026 (Cami): after each session the student or family rates the tutor (1 to 5 stars), can pick an
-- emoji and can write a short compliment, like Schoolhouse. Stars and emoji count right away. A compliment
-- shows on the tutor's profile only after an admin approves it. Admins can hide a whole review.
-- Only sessions that were paid for and have ended in the last 30 days can be rated, once each.
-- Families and the public never see who wrote a review; profiles show only the course.

create table if not exists public.session_reviews (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.session_requests(id) on delete cascade,
  session_no integer not null,
  session_at timestamptz,
  tutor_id uuid not null,
  stars integer not null check (stars between 1 and 5),
  emoji text,
  compliment text check (compliment is null or char_length(compliment) <= 160),
  status text not null default 'approved' check (status in ('pending', 'approved', 'hidden')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  unique (request_id, session_no)
);
alter table public.session_reviews enable row level security;
create index if not exists session_reviews_tutor on public.session_reviews (tutor_id, status);

create or replace function public.portal_review_emoji_ok(e text)
 returns text language sql immutable set search_path to ''
as $function$
  select case when e in ('👏','🙌','💡','🧠','🎯','😊','⭐','🔥') then e end;
$function$;

-- The most recent session of this booking that has ended, was paid for, ended in the last 30 days
-- and hasn't been rated yet. Null if there is none.
create or replace function public.portal_family_review_prompt(p_token text)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
declare r public.session_requests%rowtype; fv jsonb; npaid int; mins int; k int; s_at timestamptz; tid uuid; tname text;
begin
  if p_token is null or char_length(p_token) <> 48 then return null; end if;
  select * into r from public.session_requests where family_token = p_token and status = 'matched';
  if not found or r.session_start is null or r.claimed_by is null then return null; end if;
  fv := public.portal_family_view(p_token);
  npaid := coalesce((fv->>'sessions_paid')::int, 0);
  mins := coalesce(r.session_minutes, 60);
  if now() < r.session_start + make_interval(mins => mins) then return null; end if;
  k := case when coalesce(r.weekly, false)
         then floor(extract(epoch from now() - (r.session_start + make_interval(mins => mins))) / 604800)::int + 1 else 1 end;
  k := least(k, npaid);
  if k < 1 then return null; end if;
  s_at := r.session_start + make_interval(days => 7 * (k - 1));
  if s_at < now() - interval '30 days' then return null; end if;
  if exists (select 1 from public.session_reviews v where v.request_id = r.id and v.session_no = k) then return null; end if;
  select coalesce((select b.backup_tutor from public.session_backups b where b.request_id = r.id and b.session_no = k
                    and b.status = 'covered' and b.backup_tutor is not null order by b.covered_at desc nulls last limit 1), r.claimed_by) into tid;
  select t.first_name into tname from public.portal_tutors t where t.user_id = tid;
  return jsonb_build_object('session_no', k, 'session_at', s_at, 'tutor_first_name', coalesce(tname, 'your tutor'), 'course', r.course);
end $function$;

create or replace function public.portal_family_review(p_token text, p_session_no int, p_stars int, p_emoji text, p_compliment text)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
declare pr jsonb := public.portal_family_review_prompt(p_token); rid uuid; tid uuid; c text := nullif(left(btrim(coalesce(p_compliment, '')), 160), '');
begin
  if pr is null or (pr->>'session_no')::int is distinct from p_session_no then
    raise exception 'This session can''t be rated right now.';
  end if;
  if p_stars is null or p_stars < 1 or p_stars > 5 then raise exception 'Please pick 1 to 5 stars.'; end if;
  select r.id into rid from public.session_requests r where r.family_token = p_token;
  select coalesce((select b.backup_tutor from public.session_backups b where b.request_id = rid and b.session_no = p_session_no
                    and b.status = 'covered' and b.backup_tutor is not null order by b.covered_at desc nulls last limit 1),
                  (select r.claimed_by from public.session_requests r where r.id = rid)) into tid;
  insert into public.session_reviews (request_id, session_no, session_at, tutor_id, stars, emoji, compliment, status)
  values (rid, p_session_no, (pr->>'session_at')::timestamptz, tid, p_stars, public.portal_review_emoji_ok(p_emoji), c,
          case when c is null then 'approved' else 'pending' end)
  on conflict (request_id, session_no) do nothing;
  return true;
end $function$;

-- Public: each live tutor's average stars, count, and up to 3 approved compliments (course only, never names).
create or replace function public.public_tutor_reviews()
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.user_id, 'rating', s.avg_stars, 'count', s.n, 'compliments', s.comps)), '[]'::jsonb)
  from public.portal_tutors t
  join lateral (
    select round(avg(v.stars)::numeric, 1) as avg_stars, count(*)::int as n,
      coalesce((select jsonb_agg(jsonb_build_object('text', x.compliment, 'emoji', x.emoji, 'course', x.course) order by x.created_at desc)
        from (select v2.compliment, v2.emoji, r2.course, v2.created_at from public.session_reviews v2
              join public.session_requests r2 on r2.id = v2.request_id
              where v2.tutor_id = t.user_id and v2.status = 'approved' and v2.compliment is not null
              order by v2.created_at desc limit 3) x), '[]'::jsonb) as comps
    from public.session_reviews v where v.tutor_id = t.user_id and v.status <> 'hidden'
  ) s on s.n > 0
  where t.active and t.published;
$function$;

-- A tutor's own reviews.
create or replace function public.portal_my_reviews()
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select jsonb_build_object(
    'rating', (select round(avg(v.stars)::numeric, 1) from public.session_reviews v where v.tutor_id = auth.uid() and v.status <> 'hidden'),
    'count', (select count(*) from public.session_reviews v where v.tutor_id = auth.uid() and v.status <> 'hidden'),
    'items', coalesce((select jsonb_agg(jsonb_build_object('stars', v.stars, 'emoji', v.emoji, 'compliment', v.compliment,
        'status', v.status, 'course', r.course, 'session_at', v.session_at) order by v.created_at desc)
      from public.session_reviews v join public.session_requests r on r.id = v.request_id
      where v.tutor_id = auth.uid() and v.status <> 'hidden'), '[]'::jsonb));
$function$;

create or replace function public.portal_admin_reviews()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'stars', v.stars, 'emoji', v.emoji, 'compliment', v.compliment,
      'status', v.status, 'created_at', v.created_at, 'session_no', v.session_no, 'course', r.course,
      'tutor', coalesce(nullif(trim(t.full_name), ''), t.first_name), 'student', c.student_first_name)
      order by (v.status = 'pending') desc, v.created_at desc), '[]'::jsonb)
    from public.session_reviews v join public.session_requests r on r.id = v.request_id
    left join public.portal_tutors t on t.user_id = v.tutor_id
    left join public.session_request_contacts c on c.request_id = v.request_id);
end $function$;

create or replace function public.portal_admin_set_review(p_id uuid, p_status text)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_status not in ('approved', 'hidden') then raise exception 'Bad status.'; end if;
  update public.session_reviews set status = p_status, reviewed_at = now() where id = p_id;
  if not found then raise exception 'Review not found.'; end if;
  return true;
end $function$;

revoke all on function public.portal_family_review_prompt(text) from public;
revoke all on function public.portal_family_review(text, int, int, text, text) from public;
revoke all on function public.public_tutor_reviews() from public;
revoke all on function public.portal_my_reviews() from public, anon;
revoke all on function public.portal_admin_reviews() from public, anon;
revoke all on function public.portal_admin_set_review(uuid, text) from public, anon;
grant execute on function public.portal_family_review_prompt(text) to anon, authenticated;
grant execute on function public.portal_family_review(text, int, int, text, text) to anon, authenticated;
grant execute on function public.public_tutor_reviews() to anon, authenticated;
grant execute on function public.portal_my_reviews() to authenticated;
grant execute on function public.portal_admin_reviews() to authenticated;
grant execute on function public.portal_admin_set_review(uuid, text) to authenticated;
