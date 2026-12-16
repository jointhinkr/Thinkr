-- Delete my account (Dec 15, 2026, Cami: "do both"): the person erases their own account in the portal,
-- and Cami gets an email each time. The login is closed and the name, email, phone, birthday and city are
-- erased. Bookings, payments, tutor pay, chats and signed agreements stay as records, under "Deleted account".
-- Deleting waits while an upcoming paid session or unpaid tutor pay exists.

create or replace function public._account_block(p_uid uuid, p_email text)
returns text language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from portal_admins a where a.user_id = p_uid) then 'admin'
    when exists (
      select 1 from session_requests r
      where r.status = 'matched' and r.session_start > now() - interval '2 hours'
        and exists (select 1 from session_payments p where p.request_id = r.id and p.paid_at is not null)
        and (r.claimed_by = p_uid or exists (
          select 1 from session_request_contacts c where c.request_id = r.id
            and nullif(p_email, '') in (lower(c.email), lower(c.student_email), lower(c.guardian_email))))
    ) then 'upcoming'
    when exists (select 1 from session_payments p where p.tutor_id = p_uid and p.payout_sent_at is null
        and coalesce(p.tutor_share_cents, 0) > 0) then 'pay'
  end
$$;
revoke all on function public._account_block(uuid, text) from public, anon, authenticated;

-- For the Account tab: can this login be deleted now?
create or replace function public.account_delete_check()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); em text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if uid is null then return jsonb_build_object('ok', false, 'reason', 'login'); end if;
  return jsonb_build_object('ok', public._account_block(uid, em) is null, 'reason', public._account_block(uid, em));
end $$;
revoke all on function public.account_delete_check() from public, anon;
grant execute on function public.account_delete_check() to authenticated;

-- Called only by the account-delete function with the service key, after it checked the person's sign-in.
create or replace function public.account_erase(p_uid uuid, p_email text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare em text := lower(trim(coalesce(p_email, ''))); why text; roles text[] := '{}'; nm text;
begin
  why := public._account_block(p_uid, em);
  if why is not null then return jsonb_build_object('ok', false, 'reason', why); end if;

  select full_name into nm from portal_tutors where user_id = p_uid;
  if found then
    roles := array_append(roles, 'tutor');
    update portal_tutors set active = false, published = false, full_name = 'Deleted account', first_name = 'Deleted',
      last_initial = '', nickname = null, email = null, phone = null, parent_name = null, parent_email = null,
      birthday = null, city = null, state = null, school = null, bio = null, one_line = null, photo_path = null,
      draft = null, pronouns = null, availability = null, updated_at = now()
    where user_id = p_uid;
  end if;

  if exists (select 1 from portal_ambassadors where user_id = p_uid) then
    roles := array_append(roles, 'ambassador');
    select coalesce(nm, full_name) into nm from portal_ambassadors where user_id = p_uid limit 1;
    update portal_ambassadors set full_name = 'Deleted account', names = '{}', display_name = null, email = null,
      phone = null, school = null, active = false, on_site = false, updated_at = now()
    where user_id = p_uid;
  end if;

  if em <> '' then
    if exists (select 1 from session_request_contacts where em in (lower(email), lower(student_email), lower(guardian_email))) then
      roles := array_append(roles, 'family');
      select coalesce(nm, parent_name) into nm from session_request_contacts where lower(email) = em limit 1;
    end if;
    update session_request_contacts set parent_name = 'Deleted account', email = null, phone = null, city = null,
      state = null, nickname = null, pronouns = null where lower(email) = em;
    update session_request_contacts set student_email = null where lower(student_email) = em;
    update session_request_contacts set guardian_name = null, guardian_email = null, guardian_phone = null
      where lower(guardian_email) = em;
    update tutor_applications set name = 'Deleted account', profile_name = null, nickname = null, phone = null,
      ambassador_phone = null, guardian_name = null, guardian_email = null, birthday = null, city = null, state = null,
      email = 'deleted-' || gen_random_uuid() || '@deleted.invalid' where lower(email) = em;
    update ambassador_applications set name = 'Deleted account', phone = null, city = null, state = null,
      email = 'deleted-' || gen_random_uuid() || '@deleted.invalid' where lower(email) = em;
    update thinkr_plus_list set left_at = coalesce(left_at, now()),
      email = 'deleted-' || gen_random_uuid() || '@deleted.invalid' where lower(email) = em;
    delete from family_ai_consent where lower(email) = em;
  end if;

  delete from account_phones where user_id = p_uid;
  delete from account_locations where user_id = p_uid;
  delete from tutor_temp_passwords where user_id = p_uid;
  update site_reviews set user_id = null where user_id = p_uid;

  return jsonb_build_object('ok', true, 'roles', to_jsonb(roles), 'name', coalesce(nm, ''));
end $$;
revoke all on function public.account_erase(uuid, text) from public, anon, authenticated;
grant execute on function public.account_erase(uuid, text) to service_role;
