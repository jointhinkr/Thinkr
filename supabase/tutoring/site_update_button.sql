-- Dec 3, 2026: ambassadors on thinkr.social load live from portal_ambassadors, and Admin's
-- "Update website" button puts every approved tutor and every active ambassador on the site
-- at once, from the database (no Netlify deploy).

alter table public.portal_ambassadors
  add column if not exists on_site boolean not null default false,
  add column if not exists site_photo text,
  add column if not exists display_name text;

-- Cards for the About us and Ambassadors pages. Only active ambassadors that were put on the site.
create or replace function public.public_ambassador_cards()
 returns table(id uuid, name text, school text, bio text, photo text)
 language sql stable security definer set search_path to ''
as $function$
  select a.id, coalesce(nullif(trim(a.display_name), ''), a.full_name), a.school, a.bio, a.site_photo
  from public.portal_ambassadors a
  where a.active and a.on_site
  order by a.approved_at nulls last, a.created_at;
$function$;
revoke all on function public.public_ambassador_cards() from public;
grant execute on function public.public_ambassador_cards() to anon, authenticated;

-- One ambassador on or off the site (Admin). p_photo: a photo the page just copied into tutor-photos.
create or replace function public.portal_set_ambassador_on_site(p_id uuid, p_on boolean, p_photo text default null)
 returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  update public.portal_ambassadors set on_site = p_on,
    site_photo = case when p_photo ~ '^ambassadors/[0-9a-f-]{36}/photo-[0-9]+\.jpg$' then p_photo else site_photo end,
    updated_at = now() where id = p_id;
end $function$;
revoke all on function public.portal_set_ambassador_on_site(uuid, boolean, text) from public;
grant execute on function public.portal_set_ambassador_on_site(uuid, boolean, text) to authenticated;

-- "Update website" in Admin. p_photos: {"<ambassador id>": "ambassadors/<id>/photo-....jpg"} for photos
-- the page just copied into the public tutor-photos bucket. Tutors go live only if Admin already
-- approved a profile for them (one_line or bio set), so the review step stays.
create or replace function public.portal_update_website(p_photos jsonb default '{}'::jsonb)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare k text; v text; nt int; na int;
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  for k, v in select key, value from jsonb_each_text(coalesce(p_photos, '{}'::jsonb)) loop
    if v ~ '^ambassadors/[0-9a-f-]{36}/photo-[0-9]+\.jpg$' then
      update public.portal_ambassadors set site_photo = v where id::text = k;
    end if;
  end loop;
  update public.portal_ambassadors set on_site = true, updated_at = now() where active and not on_site;
  update public.portal_tutors set published = true, published_at = coalesce(published_at, now()), updated_at = now()
    where active and not published and (coalesce(one_line, '') <> '' or coalesce(bio, '') <> '');
  select count(*) into nt from public.portal_tutors where active and published;
  select count(*) into na from public.portal_ambassadors where active and on_site;
  return jsonb_build_object('tutors', nt, 'ambassadors', na);
end $function$;
revoke all on function public.portal_update_website(jsonb) from public;
grant execute on function public.portal_update_website(jsonb) to authenticated;

-- Admin's ambassador list also says whether each one is on the site.
-- (portal_admin_ambassadors is patched in place to add on_site and site_photo.)
create or replace function public.portal_admin_ambassadors()
 returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
begin
  if not public.is_portal_admin() then raise exception 'Only Thinkr admins can do this.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', a.id, 'user_id', a.user_id, 'email', a.email, 'full_name', a.full_name, 'school', a.school, 'grade', a.grade,
      'bio', a.bio, 'why', a.why, 'phone', a.phone, 'photo_path', a.photo_path, 'quota_ack_at', a.quota_ack_at,
      'names', a.names, 'active', a.active, 'approved_at', a.approved_at, 'on_site', a.on_site, 'site_photo', a.site_photo,
      'tutor', exists (select 1 from public.portal_tutors t where t.active and (t.user_id = a.user_id or lower(t.email) = lower(a.email))),
      'has_login', a.user_id is not null or exists (select 1 from auth.users u where lower(u.email) = lower(a.email)),
      'summary', public.amb_summary(a.id)) order by a.active desc, a.full_name)
    from public.portal_ambassadors a), '[]'::jsonb);
end $function$;

-- The two ambassadors already on the site keep their cards and photos.
update public.portal_ambassadors set on_site = true, display_name = 'Lal Yolbulan', site_photo = '/img/lal-yolbulan.jpg' where email = 'lalyolbulan@gmail.com';
update public.portal_ambassadors set on_site = true, site_photo = '/img/cristian-veloso.jpg' where email = 'cristianveloso1023@gmail.com';
