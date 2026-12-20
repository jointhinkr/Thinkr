-- Thinkr usernames (Dec 19, 2026, Cami: "first lets make all tutors and ambassadors create usernames").
-- One username per login, shared across Thinkr (Arena leaderboards, Think Tanks, Study Hall). Students get one later.
-- Rules: 3 to 20 characters, lowercase letters, numbers, dot and underscore, starts and ends with a letter or number.
create table if not exists public.thinkr_usernames (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  created_at timestamptz not null default now(),
  changed_at timestamptz not null default now()
);
create unique index if not exists thinkr_usernames_lower_idx on public.thinkr_usernames (lower(username));
alter table public.thinkr_usernames enable row level security;
revoke all on public.thinkr_usernames from anon, authenticated;

-- Returns the cleaned username, or raises a friendly error.
create or replace function public.thinkr_username_clean(p text)
 returns text language plpgsql immutable set search_path to ''
as $f$
declare u text := lower(trim(coalesce(p, '')));
begin
  u := regexp_replace(u, '^@', '');
  if length(u) < 3 then raise exception 'Usernames need at least 3 characters.'; end if;
  if length(u) > 20 then raise exception 'Usernames can be 20 characters at most.'; end if;
  if u !~ '^[a-z0-9][a-z0-9._]*[a-z0-9]$' then raise exception 'Use only letters, numbers, dots and underscores, and start and end with a letter or number.'; end if;
  if u ~ '[._]{2}' then raise exception 'No two dots or underscores in a row.'; end if;
  if u ~ '^[0-9]+$' then raise exception 'Add at least one letter.'; end if;
  if u in ('admin','admins','administrator','thinkr','thinkrs','thinkrplus','thinkr.plus','thinkr_plus','jointhinkr','support','help','helpdesk',
           'mod','mods','moderator','official','staff','team','root','system','null','undefined','owner','founder','cami',
           'tutor','tutors','ambassador','ambassadors','arena','vault','studyhall','study_hall','thinktank','thinktanks','brainstorm',
           'dailyspark','thinkrillion','everyone','here','me','you','anonymous','deleted','security','billing','payments')
     or u ~ '^thinkr' or u ~ 'thinkr(team|staff|support|official|admin)'
     or u ~ '(fuck|shit|bitch|cunt|pussy|nigg|faggot|slut|whore|porn|nazi|penis|vagina)' or u ~ '(^|[._0-9])(rape|sex|cock|dick|fag|ass)([._0-9]|$)'
  then raise exception 'That username isn''t allowed. Try another one.'; end if;
  return u;
end $f$;

-- Tutors and ambassadors must have a username. Admin-only logins and families aren't asked yet.
create or replace function public.portal_username_needed()
 returns boolean language plpgsql stable security definer set search_path to ''
as $f$
declare uid uuid := auth.uid();
begin
  if uid is null then return false; end if;
  if exists (select 1 from public.thinkr_usernames where user_id = uid) then return false; end if;
  return exists (select 1 from public.portal_tutors where user_id = uid and active)
      or exists (select 1 from public.portal_ambassadors where user_id = uid and active);
end $f$;

create or replace function public.portal_my_username()
 returns text language sql stable security definer set search_path to ''
as $f$ select username from public.thinkr_usernames where user_id = auth.uid() $f$;

-- {ok:true} or {ok:false, reason:"..."} so the form can check as they type.
create or replace function public.portal_username_available(p text)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $f$
declare u text;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'reason', 'Please sign in first.'); end if;
  begin u := public.thinkr_username_clean(p);
  exception when others then return jsonb_build_object('ok', false, 'reason', sqlerrm); end;
  if exists (select 1 from public.thinkr_usernames where lower(username) = u and user_id <> auth.uid())
    then return jsonb_build_object('ok', false, 'reason', 'Someone already has @' || u || '.'); end if;
  return jsonb_build_object('ok', true, 'username', u);
end $f$;

-- Set or change your username. After the first one, you can change it once every 30 days.
create or replace function public.portal_set_my_username(p text)
 returns text language plpgsql security definer set search_path to ''
as $f$
declare uid uuid := auth.uid(); u text; cur public.thinkr_usernames%rowtype;
begin
  if uid is null then raise exception 'Please sign in first.'; end if;
  u := public.thinkr_username_clean(p);
  select * into cur from public.thinkr_usernames where user_id = uid;
  if found then
    if lower(cur.username) = u then return u; end if;
    if cur.changed_at > now() - interval '30 days' and not public.is_portal_admin() then
      raise exception 'You can change your username once every 30 days. You can change it again on %.', to_char(cur.changed_at + interval '30 days', 'FMMonth FMDD');
    end if;
  end if;
  if exists (select 1 from public.thinkr_usernames where lower(username) = u and user_id <> uid)
    then raise exception 'Someone already has @%. Try another one.', u; end if;
  insert into public.thinkr_usernames (user_id, username) values (uid, u)
  on conflict (user_id) do update set username = excluded.username, changed_at = now();
  return u;
exception when unique_violation then raise exception 'Someone already has @%. Try another one.', u;
end $f$;

-- Admin list: every active tutor and ambassador and their username.
create or replace function public.portal_admin_usernames()
 returns jsonb language plpgsql stable security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('role', x.role, 'name', x.name, 'email', x.email, 'username', n.username, 'since', n.created_at)
                  order by n.username nulls first, x.name), '[]'::jsonb)
    from (select distinct on (uid) uid, role, name, email from (
            select t.user_id uid, 'Tutor' role, coalesce(nullif(trim(t.full_name),''), t.email) name, t.email, 1 o from public.portal_tutors t where t.active
            union all
            select a.user_id, 'Ambassador', coalesce(nullif(trim(a.full_name),''), a.email), a.email, 2 from public.portal_ambassadors a where a.active and a.user_id is not null
          ) y order by uid, o) x
    left join public.thinkr_usernames n on n.user_id = x.uid);
end $f$;

revoke all on function public.portal_username_needed(), public.portal_my_username(), public.portal_username_available(text),
  public.portal_set_my_username(text), public.portal_admin_usernames() from public, anon;
grant execute on function public.portal_username_needed(), public.portal_my_username(), public.portal_username_available(text),
  public.portal_set_my_username(text), public.portal_admin_usernames() to authenticated;
