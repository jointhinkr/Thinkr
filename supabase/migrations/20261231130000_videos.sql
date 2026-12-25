-- Study videos (Dec 25, 2026, Cami: "it will be in youtube and we can connect it there"). An admin pastes a YouTube link with a title, class and unit.
-- They show in the Vault under their class and in Study Hall. Members and that class's cram pack open all of them; one marked free opens for everyone.
-- Someone who can't open a video sees its title, never its link.
alter table public.hall_videos add column if not exists unit text, add column if not exists free boolean not null default false;

create or replace function public.thinkr_video_list() returns jsonb
 language sql stable security definer set search_path to ''
as $f$
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'title', v.title, 'class', v.class_name, 'unit', v.unit, 'free', v.free,
      'yt', case when v.free or x.all_ or f.id = any (x.packs) then v.youtube end) order by v.class_name nulls first, v.unit nulls first, v.sort, v.id), '[]'::jsonb)
  from public.hall_videos v left join public.study_folders f on f.name = v.class_name
  cross join (select public.thinkr_has_plus() all_, public.thinkr_my_packs() packs) x where v.active
$f$;

-- For Admin: every video that's up, and the units already used, so names stay the same.
create or replace function public.thinkr_video_admin() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  return jsonb_build_object('videos', (select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'title', v.title, 'class', v.class_name, 'unit', v.unit, 'free', v.free, 'yt', v.youtube) order by v.class_name nulls first, v.unit nulls first, v.sort, v.id), '[]'::jsonb) from public.hall_videos v where v.active),
    'classes', (select coalesce(jsonb_agg(f.name order by f.name), '[]'::jsonb) from public.study_folders f), 'units', (select coalesce(jsonb_agg(distinct v.unit), '[]'::jsonb) from public.hall_videos v where v.unit is not null));
end $f$;

create or replace function public.thinkr_video_save(p_id bigint, p_title text, p_class text, p_unit text, p_link text, p_free boolean) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare y text; c text;
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  y := (regexp_match(trim(coalesce(p_link, '')), '^(?:https?://)?(?:(?:www\.|m\.|music\.)?youtube(?:-nocookie)?\.com/(?:watch\?(?:[^#\s]*&)?v=|shorts/|embed/|live/)|youtu\.be/)([A-Za-z0-9_-]{11})(?:[?&#/][^\s]*)?$', 'i'))[1];
  if y is null then raise exception 'Paste a link to one YouTube video.'; end if;
  if length(trim(coalesce(p_title, ''))) < 3 then raise exception 'Give the video a title.'; end if;
  if nullif(trim(p_class), '') is not null then select name into c from public.study_folders where name = trim(p_class); if c is null then raise exception 'Pick a class from the list.'; end if; end if;
  if exists (select 1 from public.hall_videos where youtube = y and active and class_name is not distinct from c and id is distinct from p_id) then raise exception 'That video is already up for this class.'; end if;
  if p_id is null then insert into public.hall_videos (title, class_name, unit, youtube, free) values (left(trim(p_title), 100), c, left(nullif(trim(p_unit), ''), 60), y, coalesce(p_free, false));
  else update public.hall_videos set title = left(trim(p_title), 100), class_name = c, unit = left(nullif(trim(p_unit), ''), 60), youtube = y, free = coalesce(p_free, false) where id = p_id and active; if not found then raise exception 'That video isn''t there anymore.'; end if; end if;
end $f$;

create or replace function public.thinkr_video_drop(p_id bigint) returns void
 language plpgsql security definer set search_path to ''
as $f$ begin if not public.is_portal_admin() then raise exception 'Admins only.'; end if; update public.hall_videos set active = false where id = p_id; end $f$;

-- the older Study Hall form, for a portal tab that's still open
create or replace function public.hall_admin_video(p_title text, p_class text, p_link text, p_remove bigint) returns void
 language plpgsql security definer set search_path to ''
as $f$ begin if p_remove is not null then perform public.thinkr_video_drop(p_remove); else perform public.thinkr_video_save(null, p_title, p_class, null, p_link, false); end if; end $f$;

create or replace function pg_temp.swap(fn text, old_ text, new_ text, times int) returns void language plpgsql as $s$
declare d text := pg_get_functiondef(fn::regprocedure); n int;
begin
  n := (length(d) - length(replace(d, old_, ''))) / length(old_);
  if n <> times then raise exception 'swap: % has % of "%", expected %', fn, n, old_, times; end if;
  execute replace(d, old_, new_);
end $s$;
do $g$ declare f text; begin
  perform pg_temp.swap('public.thinkr_vault()', '''items'', coalesce((select', '''videos'', public.thinkr_video_list(),' || E'\n' || '    ''items'', coalesce((select', 1);
  perform pg_temp.swap('public.hall_me()', '(select coalesce(jsonb_agg(jsonb_build_object(''title'', v.title, ''class'', v.class_name, ''yt'', v.youtube) order by v.sort, v.id desc), ''[]''::jsonb) from public.hall_videos v where v.active)', 'public.thinkr_video_list()', 1);
  foreach f in array array['thinkr_video_admin()', 'thinkr_video_save(bigint, text, text, text, text, boolean)', 'thinkr_video_drop(bigint)', 'hall_admin_video(text, text, text, bigint)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon'; execute 'grant execute on function public.' || f || ' to authenticated, service_role'; end loop;
  -- read through thinkr_vault and hall_me only
  execute 'revoke all on function public.thinkr_video_list() from public, anon, authenticated'; execute 'grant execute on function public.thinkr_video_list() to service_role';
end $g$;
