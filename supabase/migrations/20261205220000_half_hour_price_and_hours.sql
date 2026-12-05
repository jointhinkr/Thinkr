-- Half-hour sessions and hour-based counting (Dec 5, 2026, Cami's decisions):
--  * Half-hour (homework help) sessions are $25 plus a $5 Thinkr fee = $30.
--    Tutor gets 70% of the $25 ($17.50) every time; they are not on the Loyalty Ladder pay steps.
--    The $5 fee is never waived on half-hour sessions.
--  * Loyalty Ladder progress counts hours: 1 hour = 1 session, half an hour = 0.5, 2 hours = 2.
--  * The family fee waiver starts once a family has paid for 10 hours of sessions (was 5 sessions).
--    It covers one-hour and longer one-on-one sessions only.

create or replace function public.portal_price_cents(p_key text) returns integer
language sql immutable set search_path = '' as $$
  select case p_key when 'hs' then 5000 when 'college' then 6500 when 'grad' then 7500
    when 'group' then 3000 when 'class' then 3000 when 'hw' then 5000 end;
$$;

create or replace function public.portal_fee_cents(p_key text, p_mins integer) returns integer
language sql immutable set search_path = '' as $$
  select case when coalesce(p_key, '') in ('group', 'class') then 0 when p_key = 'hw' then 500
    when coalesce(p_mins, 60) <= 30 then 250 else 500 end;
$$;

create or replace function public.portal_tutor_cents_at(p_key text, p_mins integer, p_class_n integer, p_ordinal integer) returns integer
language sql stable set search_path = '' as $$
  select case
    when p_key in ('group', 'class') then
      round((5000 + 800 * (greatest(coalesce(p_class_n, 3), 3) - 3))::numeric / greatest(coalesce(p_class_n, 3), 3) * coalesce(p_mins, 60) / 60.0)::int
    when p_key = 'hw' then
      round(public.portal_price_cents('hw') * coalesce(p_mins, 30) / 60.0 * 0.70)::int
    when public.portal_price_cents(p_key) > 0 then
      round(public.portal_price_cents(p_key) * coalesce(p_mins, 60) / 60.0 * public.portal_ladder_pct(p_ordinal) / 100.0)::int
  end;
$$;

create or replace function public.portal_tutor_sessions_done(p_tutor uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select floor(coalesce(sum(coalesce(q.session_minutes, 60) / 60.0), 0))::int
  from public.session_payments p
  left join public.session_requests q on q.id = p.request_id
  where p.tutor_id = p_tutor and coalesce(q.price_key, '') not in ('group', 'class');
$$;

create or replace function public.portal_family_paid_hours(p_email text) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(coalesce(q.session_minutes, 60) / 60.0), 0)
  from public.session_payments p
  join public.session_requests q on q.id = p.request_id
  join public.session_request_contacts c on c.request_id = p.request_id
  where nullif(lower(trim(p_email)), '') is not null and lower(trim(c.email)) = lower(trim(p_email));
$$;
revoke all on function public.portal_family_paid_hours(text) from public, anon, authenticated;

create or replace function public.portal_loyal_requests() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(r.id), '{}')
  from public.session_requests r join public.session_request_contacts c on c.request_id = r.id
  where (r.claimed_by = auth.uid() or public.is_portal_admin()
         or exists (select 1 from public.session_backups b where b.request_id = r.id and b.backup_tutor = auth.uid() and b.status = 'covered'))
    and public.portal_family_paid_hours(c.email) >= 10;
$$;

-- Ambassador tutor bonus (Dec 5, 2026, Cami): 10% of the recruited tutor's share of their first paid session,
-- taken out of that tutor's pay (was 15% of Thinkr's share). Stored per payment so payouts subtract it.
alter table public.session_payments add column if not exists amb_cut_cents integer not null default 0;

create or replace function public.portal_amb_referred(p_tutor uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.ambassador_referrals r
    join public.portal_tutors t on lower(t.email) = lower(r.person_email)
    where t.user_id = p_tutor and r.kind = 'tutor' and coalesce(r.person_email, '') <> ''
      and exists (select 1 from public.portal_ambassadors a
                  where a.active and a.user_id is distinct from p_tutor
                    and public.amb_norm(r.ambassador) in (select public.amb_norm(x) from unnest(array_append(a.names, a.full_name)) x)));
$$;
revoke all on function public.portal_amb_referred(uuid) from public, anon, authenticated;

create or replace function public.portal_amb_cut_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.payout_sent_at is not null then return new; end if;
  new.amb_cut_cents := case
    when new.tutor_id is not null and coalesce(new.tutor_share_cents, 0) > 0
     and public.portal_amb_referred(new.tutor_id)
     and not exists (select 1 from public.session_payments p
                     where p.tutor_id = new.tutor_id and p.id <> new.id and (p.paid_at, p.id) < (new.paid_at, new.id))
    then round(new.tutor_share_cents * 0.10)::int else 0 end;
  return new;
end $$;

drop trigger if exists zz_amb_cut on public.session_payments;
create trigger zz_amb_cut before insert or update of tutor_id, tutor_share_cents on public.session_payments
  for each row execute function public.portal_amb_cut_trigger();

-- Refresh the cut on payments not yet paid out.
update public.session_payments set tutor_share_cents = tutor_share_cents where payout_sent_at is null and tutor_id is not null;

create or replace function public.portal_amb_tutor_bonus(p_tutor uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select round(coalesce(p.tutor_share_cents, 0) * 0.10)::int
  from public.session_payments p where p.tutor_id = p_tutor order by p.paid_at, p.id limit 1;
$$;

-- Patch the long functions in place (each replace must change something).
create or replace function pg_temp.must_replace(d text, a text, b text) returns text language plpgsql as $$
begin
  if position(a in d) = 0 then raise exception 'migration patch did not match: %', left(a, 80); end if;
  return replace(d, a, b);
end $$;

do $mig$
declare d text;
begin
  -- Family page: waiver after 10 paid hours, never on half-hour sessions; half-hour fee $5.
  d := pg_get_functiondef('public.portal_family_view(text)'::regprocedure);
  d := pg_temp.must_replace(d, 'public.portal_family_paid_count(b.c_email) as fam_paid',
    'public.portal_family_paid_count(b.c_email) as fam_paid, public.portal_family_paid_hours(b.c_email) as fam_hours');
  d := pg_temp.must_replace(d, 'case when x.price_key = ''hw'' then 300 when x.fam_paid >= 5 then 0',
    'case when x.price_key = ''hw'' then 500 when x.fam_hours >= 10 then 0');
  d := pg_temp.must_replace(d, '''fee_waived'', x.fam_paid >= 5 and',
    '''family_hours'', x.fam_hours, ''fee_waived'', x.fam_hours >= 10 and');
  execute d;

  -- Packages of longer sessions: each session's Ladder step counts its hours.
  d := pg_get_functiondef('public.portal_insert_payment(uuid,text,integer,text,text)'::regprocedure);
  d := pg_temp.must_replace(d, 'public.portal_tutor_cents_at(r.price_key, r.mins, cls, base + i)',
    'public.portal_tutor_cents_at(r.price_key, r.mins, cls, base + floor((i - 1) * r.mins / 60.0)::int + 1)');
  d := pg_temp.must_replace(d, 'public.portal_ladder_pct(base + i)',
    'public.portal_ladder_pct(base + floor((i - 1) * r.mins / 60.0)::int + 1)');
  execute d;

  -- Tutor Earnings: paid sessions show pay after the ambassador cut.
  d := pg_get_functiondef('public.portal_my_earnings()'::regprocedure);
  d := pg_temp.must_replace(d, '(select p.tutor_share_cents from pays p where p.request_id = c.id and p.n = s.n)',
    '(select p.tutor_share_cents - p.amb_cut_cents from pays p where p.request_id = c.id and p.n = s.n)');
  d := pg_temp.must_replace(d, '      s.n <= c.n_paid as paid,',
    '      s.n <= c.n_paid as paid,
      coalesce((select p.amb_cut_cents from pays p where p.request_id = c.id and p.n = s.n and s.n <= c.n_paid), 0) as amb_cut,');
  d := pg_temp.must_replace(d, '''paid'', x.paid, ''backup''', '''paid'', x.paid, ''amb_cut_cents'', x.amb_cut, ''backup''');
  execute d;
end $mig$;
