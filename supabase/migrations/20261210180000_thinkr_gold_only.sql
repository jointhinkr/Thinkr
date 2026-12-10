-- Dec 10, 2026: Cami chose one status, Thinkr Gold (10+ paid sessions a month: first pick of tutors' open times and free Thinkr+),
-- in place of Bronze, Silver and Gold. Also: a free account's weekly download starts when founding access opens (Dec 30),
-- as the Thinkr+ page says. Members (tutors, ambassadors, families with a paid open booking, Gold) can download now.
update public.thinkr_settings set value = '[{"name":"Thinkr Gold","from":10}]'::jsonb, updated_at = now()
  where key = 'family_status_levels';

create or replace function public.thinkr_vault_take(p_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare lvl text := public.thinkr_vault_level(); it public.study_items; last timestamptz; use_free boolean := false;
begin
  if lvl = 'guest' then return jsonb_build_object('ok', false, 'error', 'Log in to download guides.'); end if;
  select * into it from public.study_items where id = p_id and made_by_thinkr and status = 'approved';
  if not found then return jsonb_build_object('ok', false, 'error', 'That guide isn''t in the Vault anymore.'); end if;
  if lvl = 'free' then
    if not public.thinkr_vault_founding_open() then return jsonb_build_object('ok', false, 'error', 'not_open'); end if;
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
