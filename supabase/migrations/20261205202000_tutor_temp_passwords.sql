-- Temporary passwords Admin can copy (Dec 5, Cami's ask): each one stays until that person sets their own password,
-- then it's deleted automatically. Admins only; nobody else can read this table.
create table if not exists public.tutor_temp_passwords (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text,
  email text,
  password text not null,
  created_at timestamptz not null default now()
);
alter table public.tutor_temp_passwords enable row level security;
revoke all on public.tutor_temp_passwords from anon;
grant select, insert, update, delete on public.tutor_temp_passwords to authenticated;
create policy "admin reads temp passwords" on public.tutor_temp_passwords for select to authenticated using ((select public.is_portal_admin()));
create policy "admin adds temp passwords" on public.tutor_temp_passwords for insert to authenticated with check ((select public.is_portal_admin()));
create policy "admin changes temp passwords" on public.tutor_temp_passwords for update to authenticated using ((select public.is_portal_admin())) with check ((select public.is_portal_admin()));
create policy "admin deletes temp passwords" on public.tutor_temp_passwords for delete to authenticated using ((select public.is_portal_admin()));

-- When anyone's password changes (they set their own, or a set-password email link is used), the saved temporary one goes.
-- Admin's New password saves the new temporary one after the change, so it isn't lost.
create or replace function public.clear_temp_password()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  delete from public.tutor_temp_passwords where user_id = new.id;
  return new;
end $$;
revoke all on function public.clear_temp_password() from public, anon, authenticated;
create trigger clear_temp_password_on_change after update of encrypted_password on auth.users
  for each row when (old.encrypted_password is distinct from new.encrypted_password)
  execute function public.clear_temp_password();
