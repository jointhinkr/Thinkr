-- Dec 16, 2026 (Cami): show the Thinkr ratings on the website. Only the average and how many ratings, by who gave them
-- (families and visitors, tutors, ambassadors), never a note or who rated. Notes stay admin-only.
create or replace function public.public_thinkr_rating()
returns jsonb language sql stable security definer set search_path to ''
as $$
  select jsonb_build_object(
    'count', count(*),
    'avg', round(avg(rating)::numeric, 1),
    'families', count(*) filter (where role in ('family', 'visitor')),
    'tutors', count(*) filter (where role = 'tutor'),
    'ambassadors', count(*) filter (where role = 'ambassador'))
  from public.site_reviews;
$$;
revoke all on function public.public_thinkr_rating() from public;
grant execute on function public.public_thinkr_rating() to anon, authenticated, service_role;
