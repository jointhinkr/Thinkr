-- Founding tutor Ladder (Dec 16, Cami: "ben is our founding tutor, so he gets the old tutor ladder with 90 percenr").
-- Founding tutors keep 70% for hours 1-3, 80% for hours 4-9, 90% from hour 10 (session price only; the $5 fee stays Thinkr's).
-- Everyone else stays on portal_ladder_pct (70 / 75 / 80). Homework help and classes are unchanged.
-- NOT APPLIED until Cami confirms 90% and says deploy.

create table if not exists public.portal_founding_tutors (
  user_id uuid primary key references auth.users(id) on delete cascade,
  top_pct int not null default 90 check (top_pct between 70 and 95),
  note text check (char_length(note) <= 300),
  added_at timestamptz not null default now()
);
alter table public.portal_founding_tutors enable row level security;
revoke all on public.portal_founding_tutors from anon, authenticated;

insert into public.portal_founding_tutors (user_id, note)
values ('77dba267-1672-40c5-a292-dd46700477cc', 'Benjamin Qin, founding tutor (Cami, Dec 16)')
on conflict (user_id) do nothing;

create or replace function public.portal_ladder_pct_for(p_tutor uuid, p_n integer)
returns integer language sql stable security definer set search_path to '' as $$
  select coalesce((select case when coalesce(p_n, 1) <= 3 then 70 when p_n <= 9 then 80 else f.top_pct end
                   from public.portal_founding_tutors f where f.user_id = p_tutor),
                  public.portal_ladder_pct(p_n));
$$;

create or replace function public.portal_tutor_cents_for(p_tutor uuid, p_key text, p_mins integer, p_class_n integer, p_ordinal integer)
returns integer language sql stable security definer set search_path to '' as $$
  select case
    when p_key not in ('group', 'class', 'hw') and public.portal_price_cents(p_key) > 0
         and exists (select 1 from public.portal_founding_tutors f where f.user_id = p_tutor) then
      round(public.portal_price_cents(p_key) * coalesce(p_mins, 60) / 60.0 * public.portal_ladder_pct_for(p_tutor, p_ordinal) / 100.0)::int
    else public.portal_tutor_cents_at(p_key, p_mins, p_class_n, p_ordinal)
  end;
$$;

-- Internal helpers only: founding status stays private.
revoke execute on function public.portal_ladder_pct_for(uuid, integer) from public, anon, authenticated;
revoke execute on function public.portal_tutor_cents_for(uuid, text, integer, integer, integer) from public, anon, authenticated;

-- Point the pay math at the per-tutor ladder. Each replace must hit exactly the expected number of times.
do $$
declare d text; c int;
  procedure_list text[][] := array[
    ['public.portal_insert_payment(uuid,text,integer,text,text)',
     'public.portal_tutor_cents_at(r.price_key, r.mins, cls, base + 1)',
     'public.portal_tutor_cents_for(r.claimed_by, r.price_key, r.mins, cls, base + 1)', '1'],
    ['public.portal_insert_payment(uuid,text,integer,text,text)',
     'public.portal_ladder_pct(base + 1)', 'public.portal_ladder_pct_for(r.claimed_by, base + 1)', '1'],
    ['public.portal_insert_payment(uuid,text,integer,text,text)',
     'public.portal_tutor_cents_at(r.price_key, r.mins, cls, base + floor',
     'public.portal_tutor_cents_for(r.claimed_by, r.price_key, r.mins, cls, base + floor', '1'],
    ['public.portal_insert_payment(uuid,text,integer,text,text)',
     'public.portal_ladder_pct(base + floor', 'public.portal_ladder_pct_for(r.claimed_by, base + floor', '1'],
    ['public.portal_my_earnings()',
     'public.portal_tutor_cents_at(c.price_key, c.mins, c.class_n, v_done + 1)',
     'public.portal_tutor_cents_for(uid, c.price_key, c.mins, c.class_n, v_done + 1)', '1'],
    ['public.portal_my_earnings()',
     'public.portal_ladder_pct(v_done + 1)', 'public.portal_ladder_pct_for(uid, v_done + 1)', '2'],
    ['public.portal_my_earnings()',
     '''ladder'', jsonb_build_object(''done'', v_done,',
     '''ladder'', jsonb_build_object(''founding'', exists (select 1 from public.portal_founding_tutors f where f.user_id = uid), ''done'', v_done,', '1'],
    ['public.portal_backup_set_pay(uuid,integer,uuid)',
     'public.portal_tutor_cents_at(r.price_key, r.mins, public.portal_class_size(r.id),',
     'public.portal_tutor_cents_for(p_tutor, r.price_key, r.mins, public.portal_class_size(r.id),', '1'],
    ['public.portal_admin_no_show(uuid,boolean,integer)',
     'public.portal_tutor_cents_at(coalesce(r.price_key, ''hs''),',
     'public.portal_tutor_cents_for(r.claimed_by, coalesce(r.price_key, ''hs''),', '1']
  ];
  fn text; cur text := ''; i int;
begin
  for i in 1..array_length(procedure_list, 1) loop
    fn := procedure_list[i][1];
    if fn is distinct from cur then
      if cur <> '' then execute d; end if;
      cur := fn; d := pg_get_functiondef(fn::regprocedure);
    end if;
    c := (length(d) - length(replace(d, procedure_list[i][2], ''))) / length(procedure_list[i][2]);
    if c <> procedure_list[i][4]::int then raise exception 'founding ladder: % expected % of [%], found %', fn, procedure_list[i][4], procedure_list[i][2], c; end if;
    d := replace(d, procedure_list[i][2], procedure_list[i][3]);
  end loop;
  execute d;
end $$;

-- Notices for one tutor only (Ben's founding note). Null = every tutor, as before.
alter table public.portal_notices add column if not exists only_user uuid references auth.users(id) on delete cascade;
create or replace function public.portal_my_notices()
returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'title', n.title, 'body', n.body, 'posted_at', n.posted_at) order by n.posted_at), '[]'::jsonb)
  from public.portal_notices n
  join public.portal_tutors t on t.user_id = auth.uid() and t.active
  where n.active and n.audience = 'tutors' and t.created_at <= n.posted_at
    and (n.only_user is null or n.only_user = auth.uid())
    and not exists (select 1 from public.portal_notice_reads r where r.notice_id = n.id and r.user_id = auth.uid());
$$;

-- Admin "who read it": a one-tutor notice lists only that tutor.
do $$
declare d text := pg_get_functiondef('public.portal_admin_notices()'::regprocedure);
  a text := 'where t.active and t.created_at <= n.posted_at)';
begin
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'admin notices patch'; end if;
  execute replace(d, a, 'where t.active and t.created_at <= n.posted_at and (n.only_user is null or t.user_id = n.only_user))');
end $$;

-- Founding tutor status (Dec 16, Cami): "he gets founding tutor and then that combined with it". A badge of its own,
-- shown next to the tutor's Ladder title (Rising, Trusted or Star). Only the ids of active, published founding tutors
-- are public: who they are already shows on Our tutors. Their founding top step and note stay private.
create or replace function public.public_founding_tutor_ids()
returns setof uuid language sql stable security definer set search_path to '' as $$
  select f.user_id from public.portal_founding_tutors f
  join public.portal_tutors t on t.user_id = f.user_id
  where t.active and t.published;
$$;
revoke all on function public.public_founding_tutor_ids() from public;
grant execute on function public.public_founding_tutor_ids() to anon, authenticated;
