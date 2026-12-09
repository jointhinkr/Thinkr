-- Public reviews keep the student anonymous and name the tutor (Dec 8, 2026: Cami said "Yes, switch it" to showing
-- "Geometry Honors student, 10th grade" with the tutor's first name, since students can be minors). The main site and
-- the Our tutors cards now get the class and the grade, never the student's name. Only the tutor's own Kind words in
-- their portal still show the student's first name, since the tutor already knows the student.

create or replace function public.public_tutor_reviews()
returns jsonb language sql stable security definer set search_path to '' as $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.user_id, 'compliments', s.comps)), '[]'::jsonb)
  from public.portal_tutors t
  join lateral (
    select (select jsonb_agg(jsonb_build_object('text', x.compliment, 'emoji', x.emoji, 'course', x.course,
                'stars', x.stars, 'grade', x.grade) order by x.created_at desc)
      from (select v2.compliment, v2.emoji, v2.stars, r2.course, v2.created_at,
                   nullif(left(btrim(coalesce(r2.student_grade, '')), 40), '') as grade
            from public.session_reviews v2
            join public.session_requests r2 on r2.id = v2.request_id
            where v2.tutor_id = t.user_id and v2.status = 'approved' and v2.compliment is not null
            order by v2.created_at desc limit 3) x) as comps
  ) s on s.comps is not null
  where t.active and t.published;
$function$;

create or replace function public.public_site_reviews()
returns jsonb language sql stable security definer set search_path to '' as $function$
  select coalesce(jsonb_agg(jsonb_build_object('text', x.compliment, 'emoji', x.emoji, 'stars', x.stars,
      'course', x.course, 'grade', x.grade, 'tutor', x.tutor) order by x.created_at desc), '[]'::jsonb)
  from (select v.compliment, v.emoji, v.stars, r.course, v.created_at,
               nullif(left(btrim(coalesce(r.student_grade, '')), 40), '') as grade,
               nullif(left(btrim(coalesce(t.first_name, '')), 30), '') as tutor
        from public.session_reviews v
        join public.session_requests r on r.id = v.request_id
        join public.portal_tutors t on t.user_id = v.tutor_id and t.active and t.published
        where v.status = 'approved' and v.compliment is not null
        order by v.created_at desc limit 9) x;
$function$;
