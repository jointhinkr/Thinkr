-- Dec 4, 2026: Thinkr materials in the study bank, a folder for each common class.
-- Regular and honors share a folder; AP and IB classes each get their own. Admins add, rename and remove folders.
-- Access stays the same as the study bank: tutors, admins, ambassadors and families who have paid.

create table if not exists public.study_folders (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sort integer not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists study_folders_name_key on public.study_folders (lower(name));
alter table public.study_folders enable row level security;

alter table public.study_items add column if not exists folder_id uuid references public.study_folders(id) on delete set null;
create index if not exists study_items_folder_idx on public.study_items (folder_id);

insert into public.study_folders (name, sort)
select v.name, v.sort from (values
  ('Middle School Math (5th to 8th grade)', 1), ('Algebra 1 (regular and honors)', 2), ('Geometry (regular and honors)', 3),
  ('Algebra 2 (regular and honors)', 4), ('Precalculus (regular and honors)', 5), ('Biology (regular and honors)', 6),
  ('Chemistry (regular and honors)', 7), ('Physics (regular and honors)', 8), ('English 9 (regular and honors)', 9),
  ('English 10 (regular and honors)', 10), ('World History (regular and honors)', 11), ('US History (regular and honors)', 12),
  ('Spanish 1 to 4 (regular and honors)', 13), ('AP Precalculus', 14), ('AP Calculus AB', 15), ('AP Calculus BC', 16),
  ('AP Statistics', 17), ('AP Biology', 18), ('AP Chemistry', 19), ('AP Physics 1', 20), ('AP Human Geography', 21),
  ('AP World History: Modern', 22), ('AP US History', 23), ('AP English Language and Composition', 24), ('AP Psychology', 25),
  ('AP Spanish Language and Culture', 26), ('IB Math: Analysis and Approaches (SL and HL)', 27),
  ('IB English A: Literature (SL and HL)', 28), ('SAT and ACT prep', 29), ('College: Calculus I', 30)
) as v(name, sort)
where not exists (select 1 from public.study_folders f where lower(f.name) = lower(v.name));

create or replace function public.portal_study_bank()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('access', public.portal_study_access(), 'can_share', public.is_active_tutor() or public.is_portal_admin(),
    'folders', case when public.portal_study_access() then coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name)
        order by f.sort, f.name) from public.study_folders f), '[]'::jsonb) else '[]'::jsonb end,
    'items', case when public.portal_study_access() then coalesce((select jsonb_agg(jsonb_build_object(
        'id', i.id, 'school', i.school, 'class_name', i.class_name, 'title', i.title, 'kind', i.kind, 'path', i.file_path,
        'file_name', i.file_name, 'size', i.size_bytes, 'status', i.status, 'created_at', i.created_at, 'folder_id', i.folder_id,
        'by', coalesce(t.first_name, 'A Thinkr tutor'), 'mine', i.uploader = auth.uid()) order by i.school, i.class_name, i.created_at desc)
      from public.study_items i left join public.portal_tutors t on t.user_id = i.uploader
      where i.status = 'approved' or (i.status = 'pending' and (i.uploader = auth.uid() or public.is_portal_admin()))), '[]'::jsonb) else '[]'::jsonb end);
$$;

drop function if exists public.portal_study_add(text, text, text, text, text, text, integer);
create or replace function public.portal_study_add(p_path text, p_school text, p_class text, p_title text, p_kind text, p_name text,
  p_size integer, p_folder uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare why text; nid uuid; fname text;
  s text := btrim(coalesce(p_school, '')); c text := btrim(coalesce(p_class, '')); t text := btrim(coalesce(p_title, ''));
begin
  if not (public.is_active_tutor() or public.is_portal_admin()) then raise exception 'Only Thinkr tutors can share files.'; end if;
  if split_part(coalesce(p_path, ''), '/', 1) <> auth.uid()::text then raise exception 'Upload the file first.'; end if;
  if p_folder is not null then
    select f.name into fname from public.study_folders f where f.id = p_folder;
    if fname is null then raise exception 'That folder was removed. Pick another one.'; end if;
    s := 'Thinkr materials'; c := fname;
  end if;
  if char_length(s) < 2 or char_length(c) < 2 or char_length(t) < 2 then raise exception 'Fill in the school, class and title.'; end if;
  why := public.portal_chat_flag(s || ' ' || c || ' ' || t);
  if why is not null then raise exception 'The title can''t include %.', why; end if;
  insert into public.study_items (uploader, school, class_name, title, kind, file_path, file_name, size_bytes, folder_id)
  values (auth.uid(), left(s, 120), left(c, 120), left(t, 140), coalesce(nullif(p_kind, ''), 'Notes'), p_path, left(p_name, 200), p_size, p_folder)
  returning id into nid;
  return nid;
end $$;

-- Admin files a file into a folder (or takes it out) when approving it or any time after.
create or replace function public.portal_study_set_folder(p_id uuid, p_folder uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare fname text;
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if p_folder is not null then
    select f.name into fname from public.study_folders f where f.id = p_folder;
    if fname is null then raise exception 'That folder was removed. Pick another one.'; end if;
  end if;
  update public.study_items set folder_id = p_folder,
    class_name = case when school = 'Thinkr materials' and fname is not null then left(fname, 120) else class_name end
  where id = p_id;
  if not found then raise exception 'That file was not found.'; end if;
end $$;

-- Admin adds a folder (p_id null) or renames one.
create or replace function public.portal_study_folder_save(p_id uuid, p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare n text := btrim(coalesce(p_name, '')); nid uuid;
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  if char_length(n) < 2 or char_length(n) > 120 then raise exception 'Give the folder a name between 2 and 120 characters.'; end if;
  if exists (select 1 from public.study_folders f where lower(f.name) = lower(n) and f.id is distinct from p_id) then
    raise exception 'There is already a folder called %.', n; end if;
  if p_id is null then
    insert into public.study_folders (name, sort) select n, coalesce(max(sort), 0) + 1 from public.study_folders returning id into nid;
    return nid;
  end if;
  update public.study_folders set name = n where id = p_id;
  if not found then raise exception 'That folder was not found.'; end if;
  update public.study_items set class_name = left(n, 120) where folder_id = p_id and school = 'Thinkr materials';
  return p_id;
end $$;

-- Admin removes a folder. Its files stay in the study bank and show in the school list under Thinkr materials.
create or replace function public.portal_study_folder_remove(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  update public.study_items set folder_id = null where folder_id = p_id;
  delete from public.study_folders where id = p_id;
  if not found then raise exception 'That folder was not found.'; end if;
end $$;

revoke all on function public.portal_study_bank(), public.portal_study_add(text, text, text, text, text, text, integer, uuid),
  public.portal_study_set_folder(uuid, uuid), public.portal_study_folder_save(uuid, text), public.portal_study_folder_remove(uuid)
  from public, anon;
grant execute on function public.portal_study_bank(), public.portal_study_add(text, text, text, text, text, text, integer, uuid),
  public.portal_study_set_folder(uuid, uuid), public.portal_study_folder_save(uuid, text), public.portal_study_folder_remove(uuid)
  to authenticated;
