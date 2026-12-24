-- Paid Thinkr+ and cram packs (Dec 24, 2026, Cami: "we need to launch thinkr + and all the festures").
--   Thinkr+: $14.99 a month or $149.99 a year. Cram pack: $29.99, everything in one class until 3 days after the test.
--   No founding price anymore, so being on the early list no longer opens the Vault by itself.
--   Free without paying: admins, active tutors, active ambassadors, and Thinkr Gold families (10 paid sessions last month).
-- Stripe is the record of who paid. Only the server (service role) writes these tables, from plus-webhook.js.
-- Test payments (livemode = false) open Thinkr+ only for people on the testers list, so a test card never unlocks anything.
-- Sales stay closed until an admin opens them in Admin (thinkr_settings 'plus_sales_open').

create table if not exists public.thinkr_memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  email text,
  stripe_customer_id text not null,
  stripe_subscription_id text not null unique,
  plan text not null check (plan in ('monthly','yearly')),
  status text not null,
  period_start timestamptz, period_end timestamptz,
  cancel_at_end boolean not null default false,
  livemode boolean not null,
  welcomed_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists thinkr_memberships_user on public.thinkr_memberships (user_id);

create table if not exists public.thinkr_cram_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  email text,
  folder_id uuid not null references public.study_folders(id),
  test_date date not null,
  expires_at timestamptz not null,
  amount_cents int not null default 0,
  stripe_customer_id text,
  stripe_session_id text not null unique,
  stripe_payment_intent text,
  livemode boolean not null,
  refunded_at timestamptz, welcomed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists thinkr_cram_user on public.thinkr_cram_purchases (user_id);
create index if not exists thinkr_cram_intent on public.thinkr_cram_purchases (stripe_payment_intent);

create table if not exists public.thinkr_plus_testers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);

alter table public.thinkr_memberships enable row level security;
alter table public.thinkr_cram_purchases enable row level security;
alter table public.thinkr_plus_testers enable row level security;
revoke all on public.thinkr_memberships, public.thinkr_cram_purchases, public.thinkr_plus_testers from anon, authenticated;
grant select, insert, update, delete on public.thinkr_memberships, public.thinkr_cram_purchases, public.thinkr_plus_testers to service_role;

insert into public.thinkr_settings (key, value) values ('plus_sales_open', 'false'::jsonb), ('cram_min_guides', '4'::jsonb)
on conflict (key) do nothing;

-- Each Arena class belongs to one Vault folder, so a cram pack opens the guides and the games for the same class.
alter table public.arena_classes add column if not exists folder_id uuid references public.study_folders(id);
update public.arena_classes c set folder_id = f.id from public.study_folders f
 where c.folder_id is null and f.name = case c.slug when 'sat-math' then 'SAT prep' when 'ap-calculus-bc' then 'AP Calculus BC'
   when 'apush' then 'AP US History' when 'ap-biology' then 'AP Biology' end;

-- ---------- who has what ----------
create or replace function public.thinkr_plus_sales_open() returns boolean
 language sql stable security definer set search_path to ''
as $f$ select coalesce((select value = 'true'::jsonb from public.thinkr_settings where key = 'plus_sales_open'), false) $f$;

create or replace function public.thinkr_plus_is_tester() returns boolean
 language sql stable security definer set search_path to ''
as $f$ select public.is_portal_admin() or exists (select 1 from public.thinkr_plus_testers where user_id = auth.uid()) $f$;

-- The signed-in person's running membership, or null. A failed renewal keeps access for 7 days while Stripe retries the card.
create or replace function public.thinkr_my_membership() returns public.thinkr_memberships
 language sql stable security definer set search_path to ''
as $f$
  select m.* from public.thinkr_memberships m
  where m.user_id = auth.uid() and (m.livemode or public.thinkr_plus_is_tester())
    and ((m.status in ('active', 'trialing') and m.period_end + interval '1 day' > now())
      or (m.status = 'past_due' and m.period_start + interval '7 days' > now()))
  order by m.period_end desc limit 1
$f$;

-- Why this person has Thinkr+: 'admin', 'tutor', 'ambassador', 'membership', 'gold', or null if they don't.
create or replace function public.thinkr_plus_reason() returns text
 language sql stable security definer set search_path to ''
as $f$
  select case
    when auth.uid() is null then null
    when public.is_portal_admin() then 'admin'
    when public.is_active_tutor() then 'tutor'
    when exists (select 1 from public.portal_ambassadors a where a.user_id = auth.uid() and a.active) then 'ambassador'
    when (public.thinkr_my_membership()).id is not null then 'membership'
    when public.thinkr_family_free_plus() then 'gold'
  end
$f$;

create or replace function public.thinkr_has_plus() returns boolean
 language sql stable security definer set search_path to ''
as $f$ select public.thinkr_plus_reason() is not null $f$;

-- Classes this person has an open cram pack for.
create or replace function public.thinkr_my_packs() returns uuid[]
 language sql stable security definer set search_path to ''
as $f$
  select coalesce(array_agg(distinct p.folder_id), '{}') from public.thinkr_cram_purchases p
  where p.user_id = auth.uid() and p.refunded_at is null and p.expires_at > now() and (p.livemode or public.thinkr_plus_is_tester())
$f$;

-- Classes sold as a cram pack: at least cram_min_guides Made by Thinkr guides.
create or replace function public.thinkr_cram_classes() returns table (id uuid, name text, guides int, arena boolean)
 language sql stable security definer set search_path to ''
as $f$
  select f.id, f.name, count(i.id)::int, exists (select 1 from public.arena_classes a where a.folder_id = f.id and a.live)
  from public.study_folders f join public.study_items i on i.folder_id = f.id and i.made_by_thinkr and i.status = 'approved'
  group by f.id, f.name, f.sort
  having count(i.id) >= coalesce((select (value #>> '{}')::int from public.thinkr_settings where key = 'cram_min_guides'), 4)
  order by f.sort, f.name
$f$;

-- What the Thinkr+ page needs to know. Nothing private.
create or replace function public.thinkr_plus_shop() returns jsonb
 language sql stable security definer set search_path to ''
as $f$
  select jsonb_build_object('open', public.thinkr_plus_sales_open(),
    'tester', auth.uid() is not null and public.thinkr_plus_is_tester(),
    -- which parts are open right now, so the page never says "open" about something that isn't
    'features', jsonb_build_object('arena', exists (select 1 from public.arena_classes a where a.live),
      'tanks', exists (select 1 from public.tank_hubs h where h.live),
      'thinky', coalesce((select value = 'true'::jsonb from public.thinkr_settings where key = 'thinky_open'), false),
      'hall', coalesce((select value = 'true'::jsonb from public.thinkr_settings where key = 'hall_open'), false)),
    'cram', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'guides', c.guides, 'arena', c.arena)) from public.thinkr_cram_classes() c), '[]'::jsonb))
$f$;

create or replace function public.thinkr_plus_me() returns jsonb
 language sql stable security definer set search_path to ''
as $f$
  select case when auth.uid() is null then jsonb_build_object('plus', false) else (
    select jsonb_build_object('plus', r.why is not null, 'why', r.why,
      'plan', m.plan, 'status', m.status, 'period_end', m.period_end, 'cancel_at_end', coalesce(m.cancel_at_end, false),
      'packs', coalesce((select jsonb_agg(jsonb_build_object('id', p.folder_id, 'name', f.name, 'test_date', p.test_date, 'expires_at', p.expires_at) order by p.expires_at)
          from public.thinkr_cram_purchases p join public.study_folders f on f.id = p.folder_id
          where p.user_id = auth.uid() and p.refunded_at is null and p.expires_at > now() and (p.livemode or public.thinkr_plus_is_tester())), '[]'::jsonb))
    from (select public.thinkr_plus_reason() why) r left join lateral (select (public.thinkr_my_membership()).*) m on true)
  end
$f$;

-- ---------- checkout ----------
-- plus-checkout.js asks this with the buyer's own sign-in before it opens a Stripe page.
-- p_live says whether the server holds a live Stripe key. Test checkouts are for testers only.
create or replace function public.thinkr_plus_can_buy(p_kind text, p_class uuid, p_test_date date, p_live boolean) returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
declare why text; nm text; today date := (now() at time zone 'America/New_York')::date; ends timestamptz;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'Log in first.'); end if;
  if not coalesce(p_live, false) and not public.thinkr_plus_is_tester() then return jsonb_build_object('ok', false, 'error', 'Thinkr+ isn''t open yet.'); end if;
  if not public.thinkr_plus_sales_open() and not public.thinkr_plus_is_tester() then return jsonb_build_object('ok', false, 'error', 'Thinkr+ isn''t open yet.'); end if;
  why := public.thinkr_plus_reason();
  -- an admin on a test key can go through the whole purchase
  if why = 'admin' and not coalesce(p_live, false) then why := case when (public.thinkr_my_membership()).id is not null then 'membership' end; end if;
  if why = 'membership' then return jsonb_build_object('ok', false, 'error', 'You already have Thinkr+, and it includes every cram pack.'); end if;
  if why = 'gold' then return jsonb_build_object('ok', false, 'error', 'You''re Thinkr Gold this month, so Thinkr+ is already free for you.'); end if;
  if why is not null then return jsonb_build_object('ok', false, 'error', 'You already have Thinkr+ through Thinkr, so there''s nothing to pay.'); end if;
  if p_kind = 'plus' then return jsonb_build_object('ok', true); end if;
  if p_kind is distinct from 'cram' then return jsonb_build_object('ok', false, 'error', 'Pick Thinkr+ or a cram pack.'); end if;
  select c.name into nm from public.thinkr_cram_classes() c where c.id = p_class;
  if nm is null then return jsonb_build_object('ok', false, 'error', 'Pick a class from the list.'); end if;
  if p_test_date is null or p_test_date < today then return jsonb_build_object('ok', false, 'error', 'Pick your test date.'); end if;
  if p_test_date > today + 180 then return jsonb_build_object('ok', false, 'error', 'Cram packs cover tests in the next 6 months.'); end if;
  if p_class = any (public.thinkr_my_packs()) then return jsonb_build_object('ok', false, 'error', 'You already have the ' || nm || ' cram pack.'); end if;
  ends := ((p_test_date + 4)::timestamp at time zone 'America/New_York');  -- open through the end of the 3rd day after the test
  return jsonb_build_object('ok', true, 'class_name', nm, 'expires_at', ends);
end $f$;

-- ---------- written by the server only ----------
-- Always called with the subscription as Stripe has it right now, so events can arrive late or twice.
create or replace function public.thinkr_plus_sync(p jsonb) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare m public.thinkr_memberships; uid uuid; first_ boolean := false;
begin
  if coalesce(p->>'user_id', '') ~ '^[0-9a-f-]{36}$' then select id into uid from auth.users where id = (p->>'user_id')::uuid; end if;
  insert into public.thinkr_memberships (user_id, email, stripe_customer_id, stripe_subscription_id, plan, status, period_start, period_end, cancel_at_end, livemode)
  values (uid, lower(nullif(p->>'email', '')), p->>'customer', p->>'subscription', p->>'plan', p->>'status',
    to_timestamp((p->>'period_start')::bigint), to_timestamp((p->>'period_end')::bigint), coalesce((p->>'cancel_at_end')::boolean, false), (p->>'livemode')::boolean)
  on conflict (stripe_subscription_id) do update set user_id = coalesce(public.thinkr_memberships.user_id, excluded.user_id),
    email = coalesce(excluded.email, public.thinkr_memberships.email), plan = excluded.plan, status = excluded.status,
    period_start = excluded.period_start, period_end = excluded.period_end, cancel_at_end = excluded.cancel_at_end, updated_at = now()
  returning * into m;
  -- the welcome email goes out once, the first time the membership is active
  if m.status in ('active', 'trialing') and m.welcomed_at is null then
    update public.thinkr_memberships set welcomed_at = now() where id = m.id and welcomed_at is null; first_ := found;
  end if;
  return jsonb_build_object('welcome', first_, 'email', m.email, 'plan', m.plan, 'period_end', m.period_end, 'matched', m.user_id is not null);
end $f$;

create or replace function public.thinkr_cram_record(p jsonb) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare c public.thinkr_cram_purchases; uid uuid; first_ boolean := false; nm text; d date := (p->>'test_date')::date;
begin
  if coalesce(p->>'user_id', '') ~ '^[0-9a-f-]{36}$' then select id into uid from auth.users where id = (p->>'user_id')::uuid; end if;
  insert into public.thinkr_cram_purchases (user_id, email, folder_id, test_date, expires_at, amount_cents, stripe_customer_id, stripe_session_id, stripe_payment_intent, livemode)
  values (uid, lower(nullif(p->>'email', '')), (p->>'class')::uuid, d, ((d + 4)::timestamp at time zone 'America/New_York'),
    coalesce((p->>'amount')::int, 0), p->>'customer', p->>'session', p->>'payment_intent', (p->>'livemode')::boolean)
  on conflict (stripe_session_id) do nothing;
  select * into c from public.thinkr_cram_purchases where stripe_session_id = p->>'session';
  update public.thinkr_cram_purchases set welcomed_at = now() where id = c.id and welcomed_at is null; first_ := found;
  select name into nm from public.study_folders where id = c.folder_id;
  return jsonb_build_object('welcome', first_, 'email', c.email, 'class_name', nm, 'expires_at', c.expires_at, 'matched', c.user_id is not null);
end $f$;

create or replace function public.thinkr_cram_refund(p_intent text) returns boolean
 language plpgsql security definer set search_path to ''
as $f$
begin
  update public.thinkr_cram_purchases set refunded_at = coalesce(refunded_at, now()) where stripe_payment_intent = p_intent and p_intent <> '';
  return found;
end $f$;

-- The Stripe customer behind the signed-in person's membership, for the "Manage or cancel" button.
create or replace function public.thinkr_plus_customer(p_uid uuid, p_live boolean) returns text
 language sql stable security definer set search_path to ''
as $f$ select stripe_customer_id from public.thinkr_memberships where user_id = p_uid and livemode = p_live order by created_at desc limit 1 $f$;

-- ---------- the Vault ----------
-- Joining the early list used to open the whole Vault. With no founding price, the list is just a list.
create or replace function public.thinkr_vault_level() returns text
 language sql stable security definer set search_path to ''
as $f$
  select case
    when auth.uid() is null then 'guest'
    when public.portal_study_access() then 'member'
    when public.thinkr_has_plus() then 'member'
    else 'free' end;
$f$;

create or replace function public.thinkr_vault() returns jsonb
 language sql stable security definer set search_path to ''
as $f$
  select jsonb_build_object(
    'level', public.thinkr_vault_level(),
    'founder', false,
    'founding_open', public.thinkr_vault_founding_open(),
    'packs', to_jsonb(public.thinkr_my_packs()),
    'next_free_at', case when public.thinkr_vault_level() = 'free' then public.thinkr_vault_last_take() + interval '7 days' end,
    'taken', case when auth.uid() is null then '[]'::jsonb else coalesce((select jsonb_agg(distinct d.item_id) from public.thinkr_vault_downloads d
        where d.user_id = auth.uid() and d.counted and d.created_at > now() - interval '7 days'), '[]'::jsonb) end,
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'kind', i.kind, 'folder_id', i.folder_id,
        'class_name', coalesce(f.name, i.class_name), 'size', i.size_bytes, 'file_name', i.file_name, 'created_at', i.created_at)
        order by coalesce(f.name, i.class_name), i.created_at desc)
      from public.study_items i left join public.study_folders f on f.id = i.folder_id
      where i.made_by_thinkr and i.status = 'approved'), '[]'::jsonb));
$f$;

create or replace function public.thinkr_vault_take(p_id uuid) returns jsonb
 language plpgsql security definer set search_path to ''
as $f$
declare lvl text := public.thinkr_vault_level(); it public.study_items; last timestamptz; use_free boolean := false;
begin
  if lvl = 'guest' then return jsonb_build_object('ok', false, 'error', 'Log in to download guides.'); end if;
  select * into it from public.study_items where id = p_id and made_by_thinkr and status = 'approved';
  if not found then return jsonb_build_object('ok', false, 'error', 'That guide isn''t in the Vault anymore.'); end if;
  if lvl = 'free' and it.folder_id = any (public.thinkr_my_packs()) then lvl := 'pack'; end if;
  if lvl = 'free' then
    if not public.thinkr_vault_founding_open() then return jsonb_build_object('ok', false, 'error', 'not_open'); end if;
    perform pg_advisory_xact_lock(hashtext('thinkr_vault:' || auth.uid()::text));
    if not exists (select 1 from public.thinkr_vault_downloads d where d.user_id = auth.uid() and d.item_id = p_id
                   and d.counted and d.created_at > now() - interval '7 days') then
      last := public.thinkr_vault_last_take();
      if last is not null then return jsonb_build_object('ok', false, 'error', 'free_used', 'next_free_at', last + interval '7 days'); end if;
      use_free := true;
    end if;
  end if;
  insert into public.thinkr_vault_downloads (user_id, item_id, file_path, counted) values (auth.uid(), it.id, it.file_path, use_free);
  return jsonb_build_object('ok', true, 'path', it.file_path, 'file_name', it.file_name, 'level', lvl);
end $f$;

-- ---------- account deletion ----------
-- A running membership has to be cancelled first, so nobody keeps paying for a deleted account.
create or replace function public._account_block(p_uid uuid, p_email text) returns text
 language sql stable security definer set search_path to 'public'
as $f$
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
    when exists (select 1 from thinkr_memberships m where m.user_id = p_uid and m.livemode and not m.cancel_at_end
        and m.status in ('active', 'trialing', 'past_due', 'unpaid')) then 'plus'
  end
$f$;

-- ---------- Admin ----------
create or replace function public.thinkr_plus_admin() returns jsonb
 language plpgsql stable security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  return jsonb_build_object('open', public.thinkr_plus_sales_open(),
    'members', coalesce((select jsonb_agg(jsonb_build_object('email', m.email, 'username', u.username, 'plan', m.plan, 'status', m.status,
        'period_end', m.period_end, 'cancel_at_end', m.cancel_at_end, 'live', m.livemode, 'matched', m.user_id is not null, 'since', m.created_at) order by m.created_at desc)
      from public.thinkr_memberships m left join public.thinkr_usernames u on u.user_id = m.user_id), '[]'::jsonb),
    'packs', coalesce((select jsonb_agg(jsonb_build_object('email', p.email, 'username', u.username, 'class', f.name, 'test_date', p.test_date,
        'expires_at', p.expires_at, 'refunded', p.refunded_at is not null, 'live', p.livemode, 'matched', p.user_id is not null, 'since', p.created_at) order by p.created_at desc)
      from public.thinkr_cram_purchases p join public.study_folders f on f.id = p.folder_id left join public.thinkr_usernames u on u.user_id = p.user_id), '[]'::jsonb),
    'testers', coalesce((select jsonb_agg(jsonb_build_object('id', t.user_id, 'email', a.email) order by t.added_at)
      from public.thinkr_plus_testers t join auth.users a on a.id = t.user_id), '[]'::jsonb));
end $f$;

create or replace function public.thinkr_plus_admin_open(p_open boolean) returns boolean
 language plpgsql security definer set search_path to ''
as $f$
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  update public.thinkr_settings set value = to_jsonb(coalesce(p_open, false)), updated_at = now() where key = 'plus_sales_open';
  return public.thinkr_plus_sales_open();
end $f$;

create or replace function public.thinkr_plus_admin_tester(p_email text, p_on boolean) returns void
 language plpgsql security definer set search_path to ''
as $f$
declare uid uuid;
begin
  if not public.is_portal_admin() then raise exception 'Admins only.'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email));
  if uid is null then raise exception 'No Thinkr account uses that email yet.'; end if;
  if p_on then insert into public.thinkr_plus_testers (user_id) values (uid) on conflict do nothing;
  else delete from public.thinkr_plus_testers where user_id = uid; end if;
end $f$;

do $g$
declare f text;
begin
  foreach f in array array['thinkr_plus_sync(jsonb)', 'thinkr_cram_record(jsonb)', 'thinkr_cram_refund(text)', 'thinkr_plus_customer(uuid, boolean)',
    'thinkr_my_membership()', '_account_block(uuid, text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
  foreach f in array array['thinkr_plus_can_buy(text, uuid, date, boolean)', 'thinkr_plus_admin()', 'thinkr_plus_admin_open(boolean)',
    'thinkr_plus_admin_tester(text, boolean)', 'thinkr_plus_reason()', 'thinkr_my_packs()', 'thinkr_plus_is_tester()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated, service_role';
  end loop;
  foreach f in array array['thinkr_has_plus()', 'thinkr_plus_me()', 'thinkr_plus_shop()', 'thinkr_plus_sales_open()', 'thinkr_cram_classes()'] loop
    execute 'revoke all on function public.' || f || ' from public';
    execute 'grant execute on function public.' || f || ' to anon, authenticated, service_role';
  end loop;
end $g$;
