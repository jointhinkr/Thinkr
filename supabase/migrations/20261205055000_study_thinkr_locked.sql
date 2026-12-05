-- Dec 5, 2026 (Cami): "dont allow tutors to remove thinkr guides publosehd to study bank".
-- Only admins can remove, move or change a Made by Thinkr study item, even if a tutor first uploaded the file.
create or replace function public.portal_study_review(p_id uuid, p_action text)
 returns void language plpgsql security definer set search_path to ''
as $function$
begin
  if p_action = 'remove' and not public.is_portal_admin()
     and exists (select 1 from public.study_items where id = p_id and uploader = auth.uid() and made_by_thinkr) then
    raise exception 'Only the Thinkr team can remove Thinkr materials.'; end if;
  if p_action = 'remove' and exists (select 1 from public.study_items where id = p_id and uploader = auth.uid() and not made_by_thinkr) then
    update public.study_items set status = 'removed', reviewed_at = now() where id = p_id; return; end if;
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  update public.study_items set status = case p_action when 'approve' then 'approved' when 'remove' then 'removed' else status end,
    reviewed_at = now() where id = p_id;
  if not found then raise exception 'That file was not found.'; end if;
end $function$;

-- The file itself: an uploader can delete their own file only if it isn't a Thinkr item.
alter policy "study bank delete" on storage.objects using (
  bucket_id = 'study-bank' and (public.is_portal_admin() or (
    (storage.foldername(name))[1] = (auth.uid())::text
    and not exists (select 1 from public.study_items i where i.file_path = objects.name and i.made_by_thinkr))));
