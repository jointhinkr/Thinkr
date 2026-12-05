-- Dec 5, 2026 (Cami): a "Made by Thinkr" label for Thinkr-made study materials, shown instead of the uploader's
-- first name. Only admins can set it, on upload or later. Tutor uploads keep "Shared by [first name]".
-- Admins add Thinkr materials by a direct route: straight into a folder, approved, with no rights box.
alter table public.study_items add column if not exists made_by_thinkr boolean not null default false;

-- New name so the older portal_study_add (8 arguments) stays as it was and nothing is dropped.
create or replace function public.portal_study_add_v2(p_path text, p_school text, p_class text, p_title text, p_kind text, p_name text, p_size integer,
  p_folder uuid default null, p_thinkr boolean default false)
 returns uuid language plpgsql security definer set search_path to ''
as $function$
declare why text; nid uuid; fname text;
  s text := btrim(coalesce(p_school, '')); c text := btrim(coalesce(p_class, '')); t text := btrim(coalesce(p_title, ''));
begin
  if not (public.is_active_tutor() or public.is_portal_admin()) then raise exception 'Only Thinkr tutors can share files.'; end if;
  if coalesce(p_thinkr, false) and not public.is_portal_admin() then raise exception 'Only admins can mark a file as made by Thinkr.'; end if;
  if split_part(coalesce(p_path, ''), '/', 1) <> auth.uid()::text then raise exception 'Upload the file first.'; end if;
  if p_folder is not null then
    select f.name into fname from public.study_folders f where f.id = p_folder;
    if fname is null then raise exception 'That folder was removed. Pick another one.'; end if;
    s := 'Thinkr materials'; c := fname;
  end if;
  if char_length(s) < 2 or char_length(c) < 2 or char_length(t) < 2 then raise exception 'Fill in the school, class and title.'; end if;
  why := public.portal_chat_flag(s || ' ' || c || ' ' || t);
  if why is not null then raise exception 'The title can''t include %.', why; end if;
  -- Direct route (Cami, Dec 5): a Thinkr-made file from an admin goes straight in, already approved.
  insert into public.study_items (uploader, school, class_name, title, kind, file_path, file_name, size_bytes, folder_id, made_by_thinkr, status, reviewed_at)
  values (auth.uid(), left(s, 120), left(c, 120), left(t, 140), coalesce(nullif(p_kind, ''), 'Notes'), p_path, left(p_name, 200), p_size, p_folder, coalesce(p_thinkr, false),
          case when coalesce(p_thinkr, false) then 'approved' else 'pending' end, case when coalesce(p_thinkr, false) then now() end)
  returning id into nid;
  return nid;
end $function$;

create or replace function public.portal_study_set_thinkr(p_id uuid, p_on boolean)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  update public.study_items set made_by_thinkr = coalesce(p_on, false) where id = p_id;
  if not found then raise exception 'File not found.'; end if;
  return true;
end $function$;

create or replace function public.portal_study_bank()
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select jsonb_build_object('access', public.portal_study_access(), 'can_share', public.is_active_tutor() or public.is_portal_admin(),
    'folders', case when public.portal_study_access() then coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name)
        order by f.sort, f.name) from public.study_folders f), '[]'::jsonb) else '[]'::jsonb end,
    'items', case when public.portal_study_access() then coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'school', i.school, 'class_name', i.class_name, 'title', i.title, 'kind', i.kind, 'path', i.file_path,
        'file_name', i.file_name, 'size', i.size_bytes, 'status', i.status, 'created_at', i.created_at, 'folder_id', i.folder_id,
        'thinkr', i.made_by_thinkr,
        'by', case when i.made_by_thinkr then 'Thinkr' else coalesce(t.first_name, 'A Thinkr tutor') end,
        'mine', i.uploader = auth.uid()) order by i.school, i.class_name, i.created_at desc)
      from public.study_items i left join public.portal_tutors t on t.user_id = i.uploader
      where i.status = 'approved' or (i.status = 'pending' and (i.uploader = auth.uid() or public.is_portal_admin()))), '[]'::jsonb) else '[]'::jsonb end);
$function$;

revoke all on function public.portal_study_add_v2(text, text, text, text, text, text, integer, uuid, boolean) from public, anon;
revoke all on function public.portal_study_set_thinkr(uuid, boolean) from public, anon;
grant execute on function public.portal_study_add_v2(text, text, text, text, text, text, integer, uuid, boolean) to authenticated;
grant execute on function public.portal_study_set_thinkr(uuid, boolean) to authenticated;
