-- State and city (Dec 8, 2026). Cami: "the tutor application should make it mansdatory to ask what state are you from
-- and what city", "families booking too just so we know what time", and "make state and city mandatory in all
-- appkliacitons for poral famili student tutor ambassador etc". Required on the booking form, the tutor application
-- and the ambassador application; every portal login without one is asked once. Only admins see them.

alter table public.tutor_applications add column if not exists state text, add column if not exists city text;
alter table public.portal_tutors add column if not exists state text, add column if not exists city text;
alter table public.session_request_contacts add column if not exists state text, add column if not exists city text;
alter table public.ambassador_applications add column if not exists state text, add column if not exists city text;

-- One row per login (tutor, ambassador, student or family), like account_phones. No policies: only the
-- security definer functions below read or write it.
create table if not exists public.account_locations (
  user_id uuid primary key references auth.users(id) on delete cascade,
  state text not null,
  city text not null,
  updated_at timestamptz not null default now()
);
alter table public.account_locations enable row level security;
revoke all on public.account_locations from anon, authenticated;

create or replace function public.portal_clean_state(v text)
returns text language sql immutable set search_path to '' as $$
  select case when btrim(coalesce(v, '')) = any (array['Alabama','Alaska','Arizona','Arkansas','California','Colorado',
    'Connecticut','Delaware','District of Columbia','Florida','Georgia','Hawaii','Idaho','Illinois','Indiana','Iowa','Kansas',
    'Kentucky','Louisiana','Maine','Maryland','Massachusetts','Michigan','Minnesota','Mississippi','Missouri','Montana',
    'Nebraska','Nevada','New Hampshire','New Jersey','New Mexico','New York','North Carolina','North Dakota','Ohio','Oklahoma',
    'Oregon','Pennsylvania','Puerto Rico','Rhode Island','South Carolina','South Dakota','Tennessee','Texas','Utah','Vermont',
    'Virginia','Washington','West Virginia','Wisconsin','Wyoming','Outside the US'])
    then btrim(v) end;
$$;
create or replace function public.portal_clean_city(v text)
returns text language sql immutable set search_path to '' as $$
  select nullif(left(btrim(regexp_replace(regexp_replace(coalesce(v, ''), '[<>{}\[\]\\"[:cntrl:]]', '', 'g'), '\s+', ' ', 'g')), 60), '');
$$;

-- Anyone signed in sets their own. Tutors' rows get it too, so My profile shows it.
create or replace function public.portal_set_my_location(p_state text, p_city text)
returns boolean language plpgsql security definer set search_path to '' as $$
declare uid uuid := auth.uid(); st text := public.portal_clean_state(p_state); ci text := public.portal_clean_city(p_city);
begin
  if uid is null then raise exception 'Please sign in first.'; end if;
  if st is null then raise exception 'Please pick your state.'; end if;
  if ci is null then raise exception 'Please type your city.'; end if;
  insert into public.account_locations (user_id, state, city) values (uid, st, ci)
    on conflict (user_id) do update set state = excluded.state, city = excluded.city, updated_at = now();
  update public.portal_tutors set state = st, city = ci, updated_at = now() where user_id = uid;
  return true;
end $$;
revoke all on function public.portal_set_my_location(text, text) from public, anon;
grant execute on function public.portal_set_my_location(text, text) to authenticated;

-- True when this login has a state and city on file. Fills it in from their newest tutor application,
-- ambassador application or booking (matched by email) when the account itself has none yet.
create or replace function public.portal_location_on_file()
returns boolean language plpgsql security definer set search_path to '' as $$
declare uid uuid := auth.uid(); em text; st text; ci text;
begin
  if uid is null then return false; end if;
  if public.is_portal_admin() then return true; end if;
  if exists (select 1 from public.account_locations where user_id = uid) then return true; end if;
  select t.state, t.city into st, ci from public.portal_tutors t
   where t.user_id = uid and t.state is not null and t.city is not null limit 1;
  em := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
  if st is null and em <> '' then
    select x.state, x.city into st, ci from (
      select a.state, a.city, a.created_at from public.tutor_applications a
       where lower(btrim(a.email)) = em and a.state is not null and a.city is not null
      union all
      select b.state, b.city, b.created_at from public.ambassador_applications b
       where lower(btrim(b.email)) = em and b.state is not null and b.city is not null
      union all
      select c.state, c.city, c.created_at from public.session_request_contacts c
       where lower(btrim(c.email)) = em and c.state is not null and c.city is not null
    ) x order by x.created_at desc limit 1;
  end if;
  if st is null then return false; end if;
  insert into public.account_locations (user_id, state, city) values (uid, st, ci) on conflict (user_id) do nothing;
  update public.portal_tutors set state = st, city = ci, updated_at = now() where user_id = uid and state is null;
  return true;
end $$;
revoke all on function public.portal_location_on_file() from public, anon;
grant execute on function public.portal_location_on_file() to authenticated;

-- What a signed-in person has on file, for their own My profile.
create or replace function public.portal_my_location()
returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce((select jsonb_build_object('state', l.state, 'city', l.city) from public.account_locations l
                    where l.user_id = auth.uid()), '{}'::jsonb);
$$;
revoke all on function public.portal_my_location() from public, anon;
grant execute on function public.portal_my_location() to authenticated;

-- Admins only: every login's state and city, by user id and email.
create or replace function public.portal_admin_locations()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.is_portal_admin() then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', l.user_id, 'email', lower(u.email), 'state', l.state, 'city', l.city))
                     from public.account_locations l join auth.users u on u.id = l.user_id), '[]'::jsonb);
end $$;
revoke all on function public.portal_admin_locations() from public, anon;
grant execute on function public.portal_admin_locations() to authenticated;

-- Save them from the three site forms. Same bodies as before, with state and city added at the end.
do $do$
declare d text; n int;
begin
  select pg_get_functiondef('public.submit_tutor_application(jsonb)'::regprocedure) into d;
  if position('portal_clean_state' in d) = 0 then
    n := (length(d) - length(replace(d, 'heard_from, heard_other, pronouns, nickname)', ''))) / length('heard_from, heard_other, pronouns, nickname)');
    if n <> 1 then raise exception 'submit_tutor_application: column list matched % times', n; end if;
    n := (length(d) - length(replace(d, 'public.portal_clean_nickname(p->>''nickname''))', ''))) / length('public.portal_clean_nickname(p->>''nickname''))');
    if n <> 1 then raise exception 'submit_tutor_application: values matched % times', n; end if;
    d := replace(d, 'heard_from, heard_other, pronouns, nickname)', 'heard_from, heard_other, pronouns, nickname, state, city)');
    d := replace(d, 'public.portal_clean_nickname(p->>''nickname''))', 'public.portal_clean_nickname(p->>''nickname''),
    public.portal_clean_state(p->>''state''), public.portal_clean_city(p->>''city''))');
    execute d;
  end if;

  select pg_get_functiondef('public.portal_submit_request(jsonb)'::regprocedure) into d;
  if position('portal_clean_state' in d) = 0 then
    n := (length(d) - length(replace(d, 'guardian_phone, pronouns, nickname)', ''))) / length('guardian_phone, pronouns, nickname)');
    if n <> 1 then raise exception 'portal_submit_request: column list matched % times', n; end if;
    n := (length(d) - length(replace(d, 'public.portal_clean_nickname(p->>''nickname''))', ''))) / length('public.portal_clean_nickname(p->>''nickname''))');
    if n <> 1 then raise exception 'portal_submit_request: values matched % times', n; end if;
    d := replace(d, 'guardian_phone, pronouns, nickname)', 'guardian_phone, pronouns, nickname, state, city)');
    d := replace(d, 'public.portal_clean_nickname(p->>''nickname''))', 'public.portal_clean_nickname(p->>''nickname''),
    public.portal_clean_state(p->>''state''), public.portal_clean_city(p->>''city''))');
    execute d;
  end if;

  select pg_get_functiondef('public.submit_ambassador_application(jsonb)'::regprocedure) into d;
  if position('portal_clean_state' in d) = 0 then
    n := (length(d) - length(replace(d, 'photo_path, quota_ack)', ''))) / length('photo_path, quota_ack)');
    if n <> 1 then raise exception 'submit_ambassador_application: column list matched % times', n; end if;
    n := (length(d) - length(replace(d, 'in (''yes'',''true'',''on''));', ''))) / length('in (''yes'',''true'',''on''));');
    if n <> 1 then raise exception 'submit_ambassador_application: values matched % times', n; end if;
    d := replace(d, 'photo_path, quota_ack)', 'photo_path, quota_ack, state, city)');
    d := replace(d, 'in (''yes'',''true'',''on''));', 'in (''yes'',''true'',''on''),
    public.portal_clean_state(p->>''state''), public.portal_clean_city(p->>''city''));');
    execute d;
  end if;
end $do$;
