-- Public preview pages for Made by Thinkr study guides (Dec 5, 2026): title, kind and class only.
-- No file path, file name, uploader or school; the file itself stays behind the portal login.
create or replace function public.public_thinkr_guides()
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'kind', i.kind, 'class_name', i.class_name,
      'created_at', i.created_at, 'updated_at', coalesce(i.reviewed_at, i.created_at)) order by i.class_name, i.title), '[]'::jsonb)
  from public.study_items i
  where i.made_by_thinkr and i.status = 'approved';
$function$;
revoke all on function public.public_thinkr_guides() from public;
grant execute on function public.public_thinkr_guides() to anon, authenticated, service_role;
