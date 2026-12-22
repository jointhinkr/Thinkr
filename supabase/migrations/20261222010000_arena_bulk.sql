-- Admin: approve every draft in a class that has no flag, in one tap (flagged items still need a look one by one).
create or replace function public.arena_admin_approve_unflagged(p_class text, p_kind text) returns int
 language plpgsql security definer set search_path to ''
as $f$
declare n int;
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_kind = 'question' then update public.arena_questions set status = 'live', reviewed_by = auth.uid(), reviewed_at = now() where class_slug = p_class and status = 'draft' and flag is null;
  elsif p_kind = 'word' then update public.arena_words set status = 'live', reviewed_by = auth.uid(), reviewed_at = now() where class_slug = p_class and status = 'draft' and flag is null;
  elsif p_kind = 'links' then update public.arena_links set status = 'live', reviewed_by = auth.uid(), reviewed_at = now() where class_slug = p_class and status = 'draft' and flag is null;
  else raise exception 'Unknown item.'; end if;
  get diagnostics n = row_count;
  return n;
end $f$;
revoke all on function public.arena_admin_approve_unflagged(text, text) from public, anon;
grant execute on function public.arena_admin_approve_unflagged(text, text) to authenticated;
