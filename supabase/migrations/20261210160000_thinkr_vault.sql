-- The Vault (Dec 10, 2026, Cami's plan): Made by Thinkr guides only.
--   member: admins, tutors, ambassadors, families with a paid open booking (the study bank perk they already had),
--           and founding members from Dec 30 (matched by the email they joined the Thinkr+ list with).
--   free:   any other signed-in account. One new guide a week: the week runs 7 days from the download that used it,
--           and that guide can be opened again during that week without using another.
--   guest:  not signed in. Sees the list of guides only.
-- Downloads go through thinkr_vault_take, which logs each one. Storage lets a free account read a file
-- only for 15 minutes after taking it. Nothing here touches tutor-shared files.

create table if not exists public.thinkr_vault_downloads (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  item_id uuid not null,
  file_path text not null,
  counted boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists thinkr_vault_downloads_user on public.thinkr_vault_downloads (user_id, created_at desc);
alter table public.thinkr_vault_downloads enable row level security;
revoke all on public.thinkr_vault_downloads from anon, authenticated;
grant select on public.thinkr_vault_downloads to authenticated;
drop policy if exists "vault downloads admin read" on public.thinkr_vault_downloads;
create policy "vault downloads admin read" on public.thinkr_vault_downloads for select to authenticated using (public.is_portal_admin());

-- Founding access opens Dec 30, 2026 at midnight Eastern.
create or replace function public.thinkr_vault_founding_open()
returns boolean language sql stable set search_path to '' as $$
  select now() >= timestamptz '2026-12-30 00:00 America/New_York';
$$;

create or replace function public.thinkr_vault_founder()
returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce(auth.jwt() ->> 'email', '') <> '' and exists (
    select 1 from public.thinkr_plus_list l
    where lower(l.email) = lower(btrim(auth.jwt() ->> 'email')) and l.founding and l.left_at is null);
$$;

create or replace function public.thinkr_vault_level()
returns text language sql stable security definer set search_path to '' as $$
  select case
    when auth.uid() is null then 'guest'
    when public.portal_study_access() then 'member'
    when public.thinkr_vault_founder() and public.thinkr_vault_founding_open() then 'member'
    else 'free' end;
$$;

-- The free download this account used in the past 7 days, if any.
create or replace function public.thinkr_vault_last_take()
returns timestamptz language sql stable security definer set search_path to '' as $$
  select max(d.created_at) from public.thinkr_vault_downloads d
  where d.user_id = auth.uid() and d.counted and d.created_at > now() - interval '7 days';
$$;

create or replace function public.thinkr_vault()
returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'level', public.thinkr_vault_level(),
    'founder', public.thinkr_vault_founder(),
    'founding_open', public.thinkr_vault_founding_open(),
    'next_free_at', case when public.thinkr_vault_level() = 'free' then public.thinkr_vault_last_take() + interval '7 days' end,
    'taken', case when auth.uid() is null then '[]'::jsonb else coalesce((select jsonb_agg(distinct d.item_id) from public.thinkr_vault_downloads d
        where d.user_id = auth.uid() and d.counted and d.created_at > now() - interval '7 days'), '[]'::jsonb) end,
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'kind', i.kind,
        'class_name', coalesce(f.name, i.class_name), 'size', i.size_bytes, 'file_name', i.file_name, 'created_at', i.created_at)
        order by coalesce(f.name, i.class_name), i.created_at desc)
      from public.study_items i left join public.study_folders f on f.id = i.folder_id
      where i.made_by_thinkr and i.status = 'approved'), '[]'::jsonb));
$$;

create or replace function public.thinkr_vault_take(p_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare lvl text := public.thinkr_vault_level(); it public.study_items; last timestamptz; use_free boolean := false;
begin
  if lvl = 'guest' then return jsonb_build_object('ok', false, 'error', 'Log in to download guides.'); end if;
  select * into it from public.study_items where id = p_id and made_by_thinkr and status = 'approved';
  if not found then return jsonb_build_object('ok', false, 'error', 'That guide isn''t in the Vault anymore.'); end if;
  if lvl = 'free' then
    perform pg_advisory_xact_lock(hashtext('thinkr_vault:' || auth.uid()::text));
    if not exists (select 1 from public.thinkr_vault_downloads d where d.user_id = auth.uid() and d.item_id = p_id
                   and d.counted and d.created_at > now() - interval '7 days') then
      last := public.thinkr_vault_last_take();
      if last is not null then
        return jsonb_build_object('ok', false, 'error', 'free_used', 'next_free_at', last + interval '7 days');
      end if;
      use_free := true;
    end if;
  end if;
  insert into public.thinkr_vault_downloads (user_id, item_id, file_path, counted) values (auth.uid(), it.id, it.file_path, use_free);
  return jsonb_build_object('ok', true, 'path', it.file_path, 'file_name', it.file_name, 'level', lvl);
end $$;

-- Storage reads (same arguments as before): the study bank as it was, plus a Vault guide that this account
-- took in the last 15 minutes, plus any Vault guide for a member.
create or replace function public.portal_study_file_open(p_name text)
returns boolean language sql stable security definer set search_path to '' as $$
  select (public.portal_study_access()
      and exists (select 1 from public.study_items i where i.file_path = p_name and i.status = 'approved'))
    or (exists (select 1 from public.study_items i where i.file_path = p_name and i.status = 'approved' and i.made_by_thinkr)
      and (public.thinkr_vault_level() = 'member'
        or exists (select 1 from public.thinkr_vault_downloads d where d.user_id = auth.uid() and d.file_path = p_name
                   and d.created_at > now() - interval '15 minutes')));
$$;

revoke all on function public.thinkr_vault_founder() from public;
revoke all on function public.thinkr_vault_level() from public;
revoke all on function public.thinkr_vault_last_take() from public;
revoke all on function public.thinkr_vault() from public;
revoke all on function public.thinkr_vault_take(uuid) from public;
grant execute on function public.thinkr_vault_founding_open() to anon, authenticated;
grant execute on function public.thinkr_vault_founder() to authenticated;
grant execute on function public.thinkr_vault_level() to anon, authenticated;
grant execute on function public.thinkr_vault_last_take() to authenticated;
grant execute on function public.thinkr_vault() to anon, authenticated;
grant execute on function public.thinkr_vault_take(uuid) to authenticated;
