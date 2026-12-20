-- Dec 16 (Cami: "Add them now"): more titles on the booking form, used in the family greeting.
alter table public.session_request_contacts
  drop constraint if exists session_request_contacts_parent_title_check,
  drop constraint if exists session_request_contacts_guardian_title_check,
  add constraint session_request_contacts_parent_title_check check (parent_title in ('Mr.', 'Mrs.', 'Ms.', 'Miss', 'Mx.', 'Dr.', 'Prof.')),
  add constraint session_request_contacts_guardian_title_check check (guardian_title in ('Mr.', 'Mrs.', 'Ms.', 'Miss', 'Mx.', 'Dr.', 'Prof.'));

create or replace function public.portal_clean_title(p text)
returns text language sql immutable set search_path to '' as $$
  select case lower(regexp_replace(btrim(coalesce(p, '')), '\.$', ''))
    when 'mr' then 'Mr.' when 'mrs' then 'Mrs.' when 'ms' then 'Ms.' when 'miss' then 'Miss'
    when 'mx' then 'Mx.' when 'dr' then 'Dr.' when 'prof' then 'Prof.' end;
$$;
