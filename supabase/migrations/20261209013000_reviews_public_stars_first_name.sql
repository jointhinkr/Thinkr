-- Approved reviews on the tutor's portal pages and the main site (Dec 8, 2026, Cami: "awesome ok can it show
-- up on tutor portal and main site too"). Cami still approves each review in Admin first; nothing pending or hidden shows.
-- Each approved review now carries its stars and the student's first name only (first word of the name, never the
-- last name, school or email). The main site gets public_site_reviews(), which names no tutor.

create or replace function public.portal_review_first_name(v text)
returns text language sql immutable set search_path to '' as $$
  select nullif(left(initcap(split_part(regexp_replace(trim(coalesce(v, '')), '\s+', ' ', 'g'), ' ', 1)), 30), '');
$$;

-- Our tutors cards (families and ambassadors): up to 3 approved reviews per tutor.
create or replace function public.public_tutor_reviews()
returns jsonb language sql stable security definer set search_path to '' as $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.user_id, 'compliments', s.comps)), '[]'::jsonb)
  from public.portal_tutors t
  join lateral (
    select (select jsonb_agg(jsonb_build_object('text', x.compliment, 'emoji', x.emoji, 'course', x.course,
                'stars', x.stars, 'student', x.student) order by x.created_at desc)
      from (select v2.compliment, v2.emoji, v2.stars, r2.course, v2.created_at,
                   public.portal_review_first_name(c2.student_first_name) as student
            from public.session_reviews v2
            join public.session_requests r2 on r2.id = v2.request_id
            left join public.session_request_contacts c2 on c2.request_id = v2.request_id
            where v2.tutor_id = t.user_id and v2.status = 'approved' and v2.compliment is not null
            order by v2.created_at desc limit 3) x) as comps
  ) s on s.comps is not null
  where t.active and t.published;
$function$;

-- The tutor's own Kind words on their portal home.
create or replace function public.portal_my_reviews()
returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('emoji', v.emoji, 'compliment', v.compliment,
        'course', r.course, 'session_at', v.session_at, 'stars', v.stars,
        'student', public.portal_review_first_name(c.student_first_name)) order by v.created_at desc)
      from public.session_reviews v join public.session_requests r on r.id = v.request_id
      left join public.session_request_contacts c on c.request_id = v.request_id
      where v.tutor_id = auth.uid() and v.status = 'approved' and v.compliment is not null), '[]'::jsonb),
    'ai_feedback', coalesce((select t.ai_feedback from public.portal_tutors t where t.user_id = auth.uid()), false));
$function$;

-- Main site (thinkr.social): the newest approved reviews of tutors who are live. No tutor name, ids or dates.
create or replace function public.public_site_reviews()
returns jsonb language sql stable security definer set search_path to '' as $function$
  select coalesce(jsonb_agg(jsonb_build_object('text', x.compliment, 'emoji', x.emoji, 'stars', x.stars,
      'course', x.course, 'student', x.student) order by x.created_at desc), '[]'::jsonb)
  from (select v.compliment, v.emoji, v.stars, r.course, v.created_at,
               public.portal_review_first_name(c.student_first_name) as student
        from public.session_reviews v
        join public.session_requests r on r.id = v.request_id
        join public.portal_tutors t on t.user_id = v.tutor_id and t.active and t.published
        left join public.session_request_contacts c on c.request_id = v.request_id
        where v.status = 'approved' and v.compliment is not null
        order by v.created_at desc limit 9) x;
$function$;

revoke all on function public.public_site_reviews() from public;
grant execute on function public.public_site_reviews() to anon, authenticated;
revoke all on function public.portal_review_first_name(text) from public, anon, authenticated;
