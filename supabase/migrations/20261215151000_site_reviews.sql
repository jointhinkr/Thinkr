-- Dec 15 (Cami): "Like Thinkr?" ratings, saved on Thinkr's own site. A smiley rating (1 to 5) and an
-- optional note, from the website pop-up (visitors) and the "Review Thinkr" tab in the tutor and
-- ambassador portals. Only admins read them.
create table if not exists public.site_reviews (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  user_id uuid,
  role text not null check (role in ('visitor', 'family', 'tutor', 'ambassador')),
  rating int not null check (rating between 1 and 5),
  note text check (note is null or char_length(note) <= 600),
  page text check (page is null or char_length(page) <= 120)
);
alter table public.site_reviews enable row level security;
revoke all on public.site_reviews from anon, authenticated;

create or replace function public.site_review_add(p_rating int, p_note text default null, p_role text default null, p_page text default null)
returns boolean language plpgsql security definer set search_path to ''
as $$
declare uid uuid := auth.uid(); r text := 'visitor'; n text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'Pick a face first.'; end if;
  if n is not null and char_length(n) > 600 then n := left(n, 600); end if;
  if uid is not null then
    if p_role = 'tutor' and exists (select 1 from public.portal_tutors t where t.user_id = uid) then r := 'tutor';
    elsif p_role = 'ambassador' and exists (select 1 from public.portal_ambassadors a where a.user_id = uid) then r := 'ambassador';
    else r := 'family'; end if;
    -- One rating a week per login.
    if exists (select 1 from public.site_reviews v where v.user_id = uid and v.created_at > now() - interval '7 days') then return false; end if;
  else
    -- Visitors: a light cap so the form can't be flooded.
    if (select count(*) from public.site_reviews v where v.user_id is null and v.created_at > now() - interval '1 hour') >= 40 then return false; end if;
  end if;
  insert into public.site_reviews (user_id, role, rating, note, page)
  values (uid, r, p_rating, n, left(nullif(btrim(coalesce(p_page, '')), ''), 120));
  return true;
end $$;
revoke all on function public.site_review_add(int, text, text, text) from public;
grant execute on function public.site_review_add(int, text, text, text) to anon, authenticated, service_role;

create or replace function public.site_review_mine()
returns boolean language sql stable security definer set search_path to ''
as $$ select auth.uid() is not null and exists (select 1 from public.site_reviews v where v.user_id = auth.uid()); $$;
revoke all on function public.site_review_mine() from public;
grant execute on function public.site_review_mine() to authenticated, service_role;

create or replace function public.admin_site_reviews()
returns jsonb language plpgsql stable security definer set search_path to ''
as $$
begin
  if not public.is_portal_admin() then raise exception 'Not allowed.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('at', v.created_at, 'role', v.role, 'rating', v.rating, 'note', v.note, 'page', v.page) order by v.created_at desc), '[]'::jsonb)
    from (select * from public.site_reviews order by created_at desc limit 200) v);
end $$;
revoke all on function public.admin_site_reviews() from public;
grant execute on function public.admin_site_reviews() to authenticated, service_role;
