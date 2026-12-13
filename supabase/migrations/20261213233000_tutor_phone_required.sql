-- Tutor phone numbers (Dec 13, 2026).
-- Approving a tutor saved the application phone only inside the profile draft, not on
-- portal_tutors.phone, and "Add an approved tutor" had no phone field. The login check
-- also treated any error, and every admin, as "phone already on file".
--
-- Run this by hand in the Supabase SQL editor after the new portal and the portal-admin
-- function are live. It does not update or delete existing tutor rows, so tutors who
-- already have a blank phone stay blank until they sign in.
-- Do not run it before that deploy. The current live site creates a tutor login without
-- sending a phone, and the trigger below would reject that insert.
-- Do not VALIDATE a phone check onto existing rows. A normal CHECK would also reject
-- later edits (publishing a card, a new password) on the tutors who are still blank.

create or replace function public.portal_phone_ok(p text) returns text
language sql immutable set search_path = '' as $$
  select case when length(regexp_replace(coalesce(p, ''), '\D', '', 'g')) between 10 and 15
    then left(btrim(p), 40) end
$$;

-- A tutor is "on file" only when their own row has a usable number. Admins who are not
-- tutors are still let through. If the number is sitting on the application, the draft,
-- or account_phones, copy it onto the tutor row the next time they sign in.
create or replace function public.portal_phone_on_file() returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  em text;
  ph text;
  is_tutor boolean;
begin
  if uid is null then return false; end if;
  select exists (select 1 from public.portal_tutors t where t.user_id = uid and t.active) into is_tutor;
  if is_tutor then
    if exists (select 1 from public.portal_tutors t where t.user_id = uid and public.portal_phone_ok(t.phone) is not null) then
      return true;
    end if;
    select public.portal_phone_ok(a.phone) into ph from public.account_phones a where a.user_id = uid;
    if ph is null then
      select public.portal_phone_ok(t.draft->>'phone') into ph from public.portal_tutors t where t.user_id = uid;
    end if;
    if ph is null then
      em := lower(btrim(coalesce((select t.email from public.portal_tutors t where t.user_id = uid), auth.jwt() ->> 'email', '')));
      if em <> '' then
        select coalesce(public.portal_phone_ok(a.phone), public.portal_phone_ok(a.ambassador_phone)) into ph
          from public.tutor_applications a
         where lower(btrim(a.email)) = em
           and coalesce(public.portal_phone_ok(a.phone), public.portal_phone_ok(a.ambassador_phone)) is not null
         order by a.created_at desc
         limit 1;
      end if;
    end if;
    if ph is null then return false; end if;
    update public.portal_tutors set phone = ph, updated_at = now()
      where user_id = uid and public.portal_phone_ok(phone) is null;
    if not exists (select 1 from public.account_phones a where a.user_id = uid and public.portal_phone_ok(a.phone) is not null) then
      insert into public.account_phones (user_id, phone) values (uid, ph)
        on conflict (user_id) do update set phone = excluded.phone, updated_at = now();
    end if;
    return true;
  end if;
  if public.is_portal_admin() then return true; end if;
  return exists (select 1 from public.account_phones a where a.user_id = uid and public.portal_phone_ok(a.phone) is not null)
    or exists (select 1 from public.portal_ambassadors m where m.user_id = uid and public.portal_phone_ok(m.phone) is not null)
    or exists (select 1 from public.session_request_contacts c
               where public.portal_phone_ok(c.phone) is not null and coalesce(auth.jwt() ->> 'email', '') <> ''
                 and lower(btrim(c.email)) = lower(btrim(auth.jwt() ->> 'email')));
end $$;
revoke all on function public.portal_phone_on_file() from public, anon;
grant execute on function public.portal_phone_on_file() to authenticated;

-- New tutor rows need a real phone. Existing blank rows can still be edited.
-- Once a phone is saved, it cannot be wiped. A phone typed only on the draft is copied onto the row.
create or replace function public.portal_tutors_phone_guard() returns trigger
language plpgsql set search_path = '' as $$
declare ph text;
begin
  ph := public.portal_phone_ok(NEW.phone);
  if ph is null then ph := public.portal_phone_ok(NEW.draft->>'phone'); end if;
  if tg_op = 'INSERT' then
    if ph is null then raise exception 'Every tutor needs a phone number with an area code.'; end if;
    NEW.phone := ph;
    return NEW;
  end if;
  if public.portal_phone_ok(OLD.phone) is not null and ph is null then
    raise exception 'A tutor phone number cannot be removed.';
  end if;
  if ph is not null then NEW.phone := ph; end if;
  return NEW;
end $$;

drop trigger if exists portal_tutors_phone_guard on public.portal_tutors;
create trigger portal_tutors_phone_guard
  before insert or update on public.portal_tutors
  for each row execute function public.portal_tutors_phone_guard();

-- New applications need a usable phone. Rows already stored are left as they are,
-- including any that were saved with a blank phone. Updates (marking an application used)
-- are not checked, so approving someone does not fail on an old row.
create or replace function public.tutor_applications_phone_guard() returns trigger
language plpgsql set search_path = '' as $$
declare ph text := public.portal_phone_ok(NEW.phone);
begin
  if ph is null then raise exception 'Please enter your phone number with the area code.'; end if;
  NEW.phone := ph;
  return NEW;
end $$;

drop trigger if exists tutor_applications_phone_guard on public.tutor_applications;
create trigger tutor_applications_phone_guard
  before insert on public.tutor_applications
  for each row execute function public.tutor_applications_phone_guard();
