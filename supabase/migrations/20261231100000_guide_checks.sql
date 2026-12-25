-- Checking Made by Thinkr guides (Dec 25, 2026).
-- An admin picks which tutors check a class folder. A checker who aced the class opens each guide and marks it checked, or says what needs fixing.
-- "Checked by a student who aced this class" only shows on guides somebody checked, and the check goes away if the file or its class changes.
alter table public.study_items add column if not exists checked_at timestamptz;
alter table public.study_items add column if not exists checked_by uuid references auth.users(id) on delete set null;
alter table public.study_items add column if not exists check_note text;
alter table public.study_items add column if not exists noted_by uuid references auth.users(id) on delete set null;

create table if not exists public.study_checkers (
  folder_id uuid not null references public.study_folders(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  added_by uuid, created_at timestamptz not null default now(), primary key (folder_id, user_id)
);
alter table public.study_checkers enable row level security;
revoke all on public.study_checkers from anon, authenticated;
grant select, insert, update, delete on public.study_checkers to service_role;

create or replace function public.study_check_reset() returns trigger
 language plpgsql security definer set search_path to ''
as $f$
begin
  if new.file_path is distinct from old.file_path or new.folder_id is distinct from old.folder_id or new.made_by_thinkr is distinct from old.made_by_thinkr then
    new.checked_at := null; new.checked_by := null;
  end if;
  return new;
end $f$;
create or replace trigger study_check_reset before update on public.study_items for each row execute function public.study_check_reset();

create or replace function public.study_can_check(p_folder uuid) returns boolean
 language sql stable security definer set search_path to ''
as $f$
  select public.is_portal_admin() or (public.is_active_tutor()
    and exists (select 1 from public.study_checkers c where c.folder_id = p_folder and c.user_id = auth.uid()))
$f$;

create or replace function public.study_check_counts(p_folder uuid) returns jsonb
 language sql stable security definer set search_path to ''
as $f$
  select jsonb_build_object('total', count(*), 'checked', count(*) filter (where i.checked_at is not null),
    'noted', count(*) filter (where i.check_note is not null))
  from public.study_items i where i.folder_id = p_folder and i.made_by_thinkr and i.status = 'approved'
$f$;

-- True once every guide in the Vault has been checked. The Thinkr+ headline goes by this.
create or replace function public.study_all_checked() returns boolean
 language sql stable security definer set search_path to ''
as $f$
  select count(*) > 0 and bool_and(i.checked_at is not null) from public.study_items i where i.made_by_thinkr and i.status = 'approved'
$f$;

create or replace function public.study_check_admin() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  return jsonb_build_object('all_checked', public.study_all_checked(),
    'tutors', (select coalesce(jsonb_agg(jsonb_build_object('id', t.user_id, 'name', coalesce(nullif(trim(t.full_name), ''), trim(t.first_name || ' ' || coalesce(t.last_initial, '')))) order by t.first_name), '[]'::jsonb)
                 from public.portal_tutors t where t.active),
    'folders', (select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name,
        'checkers', (select coalesce(jsonb_agg(jsonb_build_object('id', c.user_id, 'name', public.arena_person(c.user_id)) order by c.created_at), '[]'::jsonb) from public.study_checkers c where c.folder_id = f.id))
        || public.study_check_counts(f.id) order by f.sort, f.name), '[]'::jsonb)
      from public.study_folders f where exists (select 1 from public.study_items i where i.folder_id = f.id and i.made_by_thinkr and i.status = 'approved')));
end $f$;

create or replace function public.study_check_person(p_folder uuid, p_user uuid, p_on boolean) returns void
 language plpgsql security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_on then
    if not exists (select 1 from public.portal_tutors t where t.user_id = p_user and t.active) then raise exception 'Pick a tutor who''s active on Thinkr.'; end if;
    insert into public.study_checkers (folder_id, user_id, added_by) values (p_folder, p_user, auth.uid()) on conflict do nothing;
  else delete from public.study_checkers where folder_id = p_folder and user_id = p_user; end if;
end $f$;

create or replace function public.study_check_items(p_folder uuid) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
begin
  if not public.study_can_check(p_folder) then raise exception 'You''re not checking this class.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'kind', i.kind, 'path', i.file_path, 'size', i.size_bytes,
      'checked_at', i.checked_at, 'checked_by', case when i.checked_at is not null then public.arena_person(i.checked_by) end,
      'note', i.check_note, 'noted_by', case when i.check_note is not null then public.arena_person(i.noted_by) end)
      order by (i.checked_at is not null), (i.check_note is not null), i.title), '[]'::jsonb)
    from public.study_items i where i.folder_id = p_folder and i.made_by_thinkr and i.status = 'approved');
end $f$;

-- p_do: ok (it's right), fix (say what's wrong; the guide goes back to unchecked), clear (an admin takes a note or a check off)
create or replace function public.study_check_save(p_id uuid, p_do text, p_note text default null) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare it public.study_items; n text := left(nullif(trim(p_note), ''), 800);
begin
  select * into it from public.study_items where id = p_id and made_by_thinkr and status = 'approved' for update;
  if not found then raise exception 'That guide isn''t in the Vault anymore.'; end if;
  if not public.study_can_check(it.folder_id) then raise exception 'You''re not checking this class.'; end if;
  if p_do = 'ok' then
    update public.study_items set checked_at = now(), checked_by = auth.uid(), check_note = null, noted_by = null where id = p_id;
  elsif p_do = 'fix' then
    if n is null then raise exception 'Say what needs fixing.'; end if;
    update public.study_items set checked_at = null, checked_by = null, check_note = n, noted_by = auth.uid() where id = p_id;
  elsif p_do = 'clear' then
    if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
    update public.study_items set checked_at = null, checked_by = null, check_note = null, noted_by = null where id = p_id;
  else raise exception 'Unknown action.'; end if;
end $f$;

-- For guides somebody already checked outside the site. Leaves out any with a note on what to fix.
create or replace function public.study_check_folder(p_folder uuid) returns int
 language plpgsql security definer set search_path to ''
as $f$
declare n int;
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  update public.study_items set checked_at = now(), checked_by = auth.uid()
    where folder_id = p_folder and made_by_thinkr and status = 'approved' and checked_at is null and check_note is null;
  get diagnostics n = row_count; return n;
end $f$;

-- The Check guides tab in the tutor portal shows only for tutors who were picked.
create or replace function public.study_check_home() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare out_ jsonb;
begin
  if auth.uid() is null or not public.is_active_tutor() then return jsonb_build_object('show', false); end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name) || public.study_check_counts(f.id) order by f.sort, f.name), '[]'::jsonb) into out_
    from public.study_checkers c join public.study_folders f on f.id = c.folder_id where c.user_id = auth.uid();
  return jsonb_build_object('show', jsonb_array_length(out_) > 0, 'folders', out_);
end $f$;

-- The Vault list, now with which guides were checked.
create or replace function public.thinkr_vault() returns jsonb
 language sql stable security definer set search_path to ''
as $f$
  select jsonb_build_object(
    'level', public.thinkr_vault_level(),
    'founder', false,
    'founding_open', public.thinkr_vault_founding_open(),
    'all_checked', public.study_all_checked(),
    'packs', to_jsonb(public.thinkr_my_packs()),
    'next_free_at', case when public.thinkr_vault_level() = 'free' then public.thinkr_vault_last_take() + interval '7 days' end,
    'taken', case when auth.uid() is null then '[]'::jsonb else coalesce((select jsonb_agg(distinct d.item_id) from public.thinkr_vault_downloads d
        where d.user_id = auth.uid() and d.counted and d.created_at > now() - interval '7 days'), '[]'::jsonb) end,
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'kind', i.kind, 'folder_id', i.folder_id,
        'class_name', coalesce(f.name, i.class_name), 'size', i.size_bytes, 'file_name', i.file_name, 'created_at', i.created_at, 'checked', i.checked_at is not null)
        order by coalesce(f.name, i.class_name), i.created_at desc)
      from public.study_items i left join public.study_folders f on f.id = i.folder_id
      where i.made_by_thinkr and i.status = 'approved'), '[]'::jsonb));
$f$;

create or replace function public.portal_study_bank()
 returns jsonb language sql stable security definer set search_path to ''
as $function$
  select jsonb_build_object('access', public.portal_study_access(), 'can_share', public.is_active_tutor() or public.is_portal_admin(),
    'folders', case when public.portal_study_access() then coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name)
        order by f.sort, f.name) from public.study_folders f), '[]'::jsonb) else '[]'::jsonb end,
    'items', case when public.portal_study_access() then coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'school', i.school, 'class_name', i.class_name, 'title', i.title, 'kind', i.kind, 'path', i.file_path,
        'file_name', i.file_name, 'size', i.size_bytes, 'status', i.status, 'created_at', i.created_at, 'folder_id', i.folder_id,
        'thinkr', i.made_by_thinkr, 'checked', i.made_by_thinkr and i.checked_at is not null,
        'by', case when i.made_by_thinkr then 'Thinkr' else coalesce(t.first_name, 'A Thinkr tutor') end,
        'mine', i.uploader = auth.uid()) order by i.school, i.class_name, i.created_at desc)
      from public.study_items i left join public.portal_tutors t on t.user_id = i.uploader
      where i.status = 'approved' or (i.status = 'pending' and (i.uploader = auth.uid() or public.is_portal_admin()))), '[]'::jsonb) else '[]'::jsonb end);
$function$;

do $g$
declare f text;
begin
  foreach f in array array['study_check_reset()', 'study_can_check(uuid)', 'study_check_counts(uuid)', 'study_all_checked()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
  foreach f in array array['study_check_admin()', 'study_check_person(uuid, uuid, boolean)', 'study_check_items(uuid)', 'study_check_save(uuid, text, text)', 'study_check_folder(uuid)', 'study_check_home()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated, service_role';
  end loop;
end $g$;
