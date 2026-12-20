-- Thinkr rating notes on the homepage (Dec 19, 2026, Cami: show the emojis and what people write, more visible).
-- A note shows on the site only after an admin turns on "Show on website" for it in Admin. Names never show,
-- only the face, the rating and who left it (tutor, ambassador, student or family, website visitor).
alter table public.site_reviews add column if not exists show_on_site boolean not null default false;

create or replace function public.admin_site_reviews()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if not public.is_portal_admin() then raise exception 'Not allowed.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'at', v.created_at, 'role', v.role, 'rating', v.rating,
      'note', v.note, 'page', v.page, 'show_on_site', v.show_on_site) order by v.created_at desc), '[]'::jsonb)
    from (select * from public.site_reviews order by created_at desc limit 200) v);
end $function$;

create or replace function public.admin_set_site_review_public(p_id bigint, p_on boolean)
 returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if not public.is_portal_admin() then raise exception 'Not allowed.'; end if;
  update public.site_reviews set show_on_site = coalesce(p_on, false) where id = p_id;
end $function$;
revoke all on function public.admin_set_site_review_public(bigint, boolean) from public, anon;
grant execute on function public.admin_set_site_review_public(bigint, boolean) to authenticated;

create or replace function public.public_thinkr_notes()
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('rating', v.rating, 'note', v.note, 'role', v.role, 'at', v.created_at) order by v.created_at desc), '[]'::jsonb)
  from (select rating, note, role, created_at from public.site_reviews
        where show_on_site and note is not null and length(trim(note)) > 0
        order by created_at desc limit 12) v;
$function$;
grant execute on function public.public_thinkr_notes() to anon, authenticated;
