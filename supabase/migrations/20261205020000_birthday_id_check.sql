-- Dec 5, 2026 (Cami): one of the vetting checks is that the birthday a tutor gave matches their legal
-- government ID. Admins mark that in the Admin birthday list. If the tutor changes their birthday later,
-- the mark is cleared so it gets checked again.

alter table public.portal_tutors add column if not exists birthday_id_checked_at timestamptz;

create or replace function public.portal_set_my_birthday(p_birthday date)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
declare uid uuid := auth.uid(); bd date := public.portal_birthday_ok(p_birthday);
begin
  if uid is null then raise exception 'Please sign in first.'; end if;
  if bd is null then raise exception 'Please enter your real birthday.'; end if;
  update public.portal_tutors set birthday_id_checked_at = case when birthday is distinct from bd then null else birthday_id_checked_at end,
    birthday = bd, updated_at = now() where user_id = uid;
  if not found then raise exception 'Only tutors are asked for a birthday.'; end if;
  return true;
end $function$;

create or replace function public.portal_admin_set_birthday_checked(p_user uuid, p_on boolean)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  update public.portal_tutors set birthday_id_checked_at = case when p_on then now() end, updated_at = now() where user_id = p_user;
  if not found then raise exception 'Tutor not found.'; end if;
  return true;
end $function$;

create or replace function public.portal_admin_birthdays()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', x.name, 'email', x.email, 'birthday', x.bd,
      'id_checked', x.checked is not null) order by x.bd nulls first, x.name), '[]'::jsonb)
    from (select t.user_id, coalesce(nullif(trim(t.full_name), ''), nullif(trim(t.first_name), ''), t.email) as name, t.email,
            t.birthday_id_checked_at as checked,
            coalesce(t.birthday, (select a.birthday from public.tutor_applications a where a.birthday is not null
              and lower(trim(a.email)) = lower(trim(t.email)) order by a.created_at desc limit 1)) as bd
          from public.portal_tutors t where t.active) x);
end $function$;

revoke all on function public.portal_admin_set_birthday_checked(uuid, boolean) from public, anon;
grant execute on function public.portal_admin_set_birthday_checked(uuid, boolean) to authenticated;
