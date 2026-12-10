-- Thinkr+ founding list: leaving the list (Dec 10, 2026).
-- The list itself (thinkr_plus_list, thinkr_plus_spots, thinkr_plus_join) was set up earlier on Dec 10.
-- Leaving never deletes a row: it sets left_at, so the person drops out of the counts and of Admin's copy list.
-- A founding member who leaves frees their spot. Someone who left can join again.

alter table public.thinkr_plus_list add column if not exists left_at timestamptz;
alter table public.thinkr_plus_list add column if not exists leave_token uuid not null default gen_random_uuid();
create unique index if not exists thinkr_plus_list_leave_token_key on public.thinkr_plus_list (leave_token);

create or replace function public.thinkr_plus_spots()
returns integer language sql stable security definer set search_path to 'public' as $$
  select case when now() >= timestamptz '2027-02-01 00:00 America/New_York' then 0
    else greatest(0, 100 - (select count(*) from public.thinkr_plus_list where founding and left_at is null)::int) end
$$;

-- Same arguments and return type as before. A new or returning signup also gets leave_token,
-- which the welcome email puts in its leave link. Someone already on the list gets no token.
create or replace function public.thinkr_plus_join(p_email text, p_who text default 'student', p_plan text default 'monthly')
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare e text := lower(trim(coalesce(p_email,''))); left_ int; f boolean; r public.thinkr_plus_list; tok uuid;
begin
  if length(e) > 254 or e !~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then
    return jsonb_build_object('ok', false, 'error', 'Enter a real email address.');
  end if;
  if p_who not in ('student','parent') then p_who := 'student'; end if;
  if p_plan not in ('monthly','yearly') then p_plan := 'monthly'; end if;
  perform pg_advisory_xact_lock(hashtext('thinkr_plus_list'));
  select * into r from public.thinkr_plus_list where lower(email) = e limit 1;
  if found and r.left_at is null then
    return jsonb_build_object('ok', true, 'status', 'already', 'founding', r.founding, 'left', public.thinkr_plus_spots());
  end if;
  left_ := public.thinkr_plus_spots();
  f := left_ > 0;
  if found then
    update public.thinkr_plus_list set left_at = null, who = p_who, plan = p_plan, founding = f, leave_token = gen_random_uuid()
      where id = r.id returning leave_token into tok;
  else
    insert into public.thinkr_plus_list (email, who, plan, founding) values (e, p_who, p_plan, f) returning leave_token into tok;
  end if;
  return jsonb_build_object('ok', true, 'status', case when f then 'founding' else 'list' end, 'founding', f,
    'left', public.thinkr_plus_spots(), 'leave_token', tok);
end $$;

-- The leave link in the welcome email. True when the token belongs to someone on the list (now off it).
create or replace function public.thinkr_plus_leave(p_token uuid)
returns boolean language plpgsql security definer set search_path to 'public' as $$
begin
  if p_token is null then return false; end if;
  update public.thinkr_plus_list set left_at = coalesce(left_at, now()) where leave_token = p_token;
  return found;
end $$;

-- Admin's "Mark as left", for people who reply STOP.
create or replace function public.thinkr_plus_admin_leave(p_email text)
returns boolean language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.is_portal_admin() then raise exception 'Admins only'; end if;
  update public.thinkr_plus_list set left_at = now() where lower(email) = lower(trim(p_email)) and left_at is null;
  return found;
end $$;

revoke all on function public.thinkr_plus_leave(uuid) from public;
revoke all on function public.thinkr_plus_admin_leave(text) from public;
grant execute on function public.thinkr_plus_leave(uuid) to anon, authenticated;
grant execute on function public.thinkr_plus_admin_leave(text) to authenticated;
