-- Tutor Updates notices (Dec 16, 2026, Cami: "anytime i make changes that affect tutors i want the updagtes notifiction").
-- Each notice shows once to every active tutor whose account existed when it was posted, until they close it
-- with "OK, I read this" (how = 'ok') or the X (how = 'x'). Who closed it, how and when is kept for Admin.
-- Body format: blank line = new paragraph, lines starting "- " = a list. Plain text only (escaped in the portal).
create table if not exists public.portal_notices (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  body text not null,
  audience text not null default 'tutors' check (audience in ('tutors')),
  posted_at timestamptz not null default now(),
  active boolean not null default true
);
create table if not exists public.portal_notice_reads (
  notice_id uuid not null references public.portal_notices(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  how text not null check (how in ('ok', 'x')),
  read_at timestamptz not null default now(),
  primary key (notice_id, user_id)
);
alter table public.portal_notices enable row level security;
alter table public.portal_notice_reads enable row level security;
revoke all on public.portal_notices, public.portal_notice_reads from anon, authenticated;

-- The signed-in tutor's notices that they have not closed yet, oldest first.
create or replace function public.portal_my_notices()
returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'title', n.title, 'body', n.body, 'posted_at', n.posted_at) order by n.posted_at), '[]'::jsonb)
  from public.portal_notices n
  join public.portal_tutors t on t.user_id = auth.uid() and t.active
  where n.active and n.audience = 'tutors' and t.created_at <= n.posted_at
    and not exists (select 1 from public.portal_notice_reads r where r.notice_id = n.id and r.user_id = auth.uid());
$$;

create or replace function public.portal_notice_read(p_notice uuid, p_how text)
returns boolean language plpgsql security definer set search_path to '' as $$
begin
  if auth.uid() is null or p_how not in ('ok', 'x') then return false; end if;
  if not exists (select 1 from public.portal_notices where id = p_notice and active) then return false; end if;
  insert into public.portal_notice_reads (notice_id, user_id, how) values (p_notice, auth.uid(), p_how)
  on conflict (notice_id, user_id) do nothing;
  return true;
end $$;

-- Admin: each notice with every tutor it went to, and whether, how and when they closed it.
create or replace function public.portal_admin_notices()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.is_portal_admin() then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'title', n.title, 'posted_at', n.posted_at,
    'tutors', coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(nullif(t.full_name, ''), 'Tutor'), 'how', r.how, 'read_at', r.read_at)
        order by r.read_at nulls first, t.full_name)
      from public.portal_tutors t left join public.portal_notice_reads r on r.notice_id = n.id and r.user_id = t.user_id
      where t.active and t.created_at <= n.posted_at), '[]'::jsonb)) order by n.posted_at desc)
    from public.portal_notices n where n.audience = 'tutors'), '[]'::jsonb);
end $$;

revoke all on function public.portal_my_notices(), public.portal_notice_read(uuid, text), public.portal_admin_notices() from public, anon;
grant execute on function public.portal_my_notices(), public.portal_notice_read(uuid, text), public.portal_admin_notices() to authenticated;
