-- Thinkr books relaunch: a book-centred social layer.
-- Additive: no existing table or column is dropped.
-- Safe to run while the old app is live: the 13+ check applies only when a
-- sign-up sends a birthdate (the new sign-up form always does).

-- 1. Age: accounts are 13+. Minors (13-17) get safer defaults.
alter table public.profiles add column if not exists is_minor boolean not null default true;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare
  dob date;
  yrs int;
begin
  begin
    dob := nullif(new.raw_user_meta_data->>'birthdate', '')::date;
  exception when others then
    dob := null;
  end;
  if dob is not null then
    yrs := date_part('year', age(current_date, dob))::int;
    if yrs < 13 then
      raise exception 'Thinkr accounts are for ages 13 and up';
    end if;
  end if;
  insert into public.profiles (id, username, display_name, is_minor, age_verified)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'username', 'reader_' || left(new.id::text, 8)),
    new.raw_user_meta_data->>'display_name',
    coalesce(yrs < 18, true),
    dob is not null
  );
  return new;
end; $$;

create or replace function public.guard_profile_privileges()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if auth.uid() is not null and not private.is_admin(auth.uid()) then
    if new.role is distinct from old.role then raise exception 'not allowed to change role'; end if;
    if new.has_video_access is distinct from old.has_video_access then raise exception 'not allowed to change video access'; end if;
    if new.is_minor is distinct from old.is_minor then raise exception 'not allowed to change age status'; end if;
    if new.suspended is distinct from old.suspended then raise exception 'not allowed to change suspension'; end if;
  end if;
  return new;
end; $$;

-- Public reader cards (safe columns only) so signed-out visitors can see who posted.
create or replace function public.reader_cards(ids uuid[])
returns table (id uuid, username text, display_name text, avatar_url text)
language sql stable security definer set search_path to 'public' as $$
  select p.id, p.username, p.display_name, p.avatar_url
  from public.profiles p where p.id = any(ids) and not coalesce(p.suspended, false);
$$;
create or replace function public.reader_by_username(u text)
returns table (id uuid, username text, display_name text, avatar_url text, bio text, created_at timestamptz)
language sql stable security definer set search_path to 'public' as $$
  select p.id, p.username, p.display_name, p.avatar_url, p.bio, p.created_at
  from public.profiles p where lower(p.username) = lower(u) and not coalesce(p.suspended, false) limit 1;
$$;
revoke all on function public.reader_cards(uuid[]) from public;
revoke all on function public.reader_by_username(text) from public;
grant execute on function public.reader_cards(uuid[]) to anon, authenticated;
grant execute on function public.reader_by_username(text) to anon, authenticated;

create or replace function public.can_post()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists(select 1 from public.profiles where id = auth.uid() and not coalesce(suspended, false));
$$;
revoke all on function public.can_post() from public, anon;
grant execute on function public.can_post() to authenticated;

-- 2. Books, cached from Open Library's catalog.
create table if not exists public.books (
  id text primary key check (id ~ '^OL[0-9]+W$'),
  title text not null check (char_length(title) between 1 and 300),
  authors text[] not null default '{}',
  cover_id integer,
  first_year integer,
  subjects text[] not null default '{}',
  created_at timestamptz not null default now()
);
alter table public.books enable row level security;
create policy "books readable" on public.books for select using (true);
create policy "readers add books" on public.books for insert to authenticated with check ((select public.can_post()));

-- 3. Thoughts on books.
create table if not exists public.book_thoughts (
  id uuid primary key default gen_random_uuid(),
  book_id text not null references public.books(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  quote text check (quote is null or char_length(quote) <= 600),
  body text not null check (char_length(body) between 1 and 2000),
  theme text not null check (theme in ('philosophy','fiction','poetry','spiritual','cultural','history','science','memoir','politics','young-readers','other')),
  mature boolean not null default false,
  spoiler boolean not null default false,
  club_id text references public.clubs(id) on delete set null,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists book_thoughts_created on public.book_thoughts (created_at desc);
create index if not exists book_thoughts_book on public.book_thoughts (book_id, created_at desc);
create index if not exists book_thoughts_author on public.book_thoughts (author_id, created_at desc);
create index if not exists book_thoughts_club on public.book_thoughts (club_id, created_at desc);
alter table public.book_thoughts enable row level security;
create policy "thoughts readable" on public.book_thoughts for select
  using (not hidden or author_id = (select auth.uid()) or (select public.is_club_admin()));
create policy "post own thought" on public.book_thoughts for insert to authenticated
  with check (author_id = (select auth.uid()) and hidden = false and (select public.can_post()));
create policy "delete own thought" on public.book_thoughts for delete to authenticated
  using (author_id = (select auth.uid()) or (select public.is_club_admin()));
create policy "admin moderates thoughts" on public.book_thoughts for update to authenticated
  using ((select public.is_club_admin())) with check ((select public.is_club_admin()));

-- 4. Shelves: To Be Read / Reading / Read.
create table if not exists public.book_shelves (
  user_id uuid not null references public.profiles(id) on delete cascade,
  book_id text not null references public.books(id) on delete cascade,
  shelf text not null check (shelf in ('tbr','reading','read')),
  added_at timestamptz not null default now(),
  primary key (user_id, book_id)
);
create index if not exists book_shelves_book on public.book_shelves (book_id);
alter table public.book_shelves enable row level security;
create policy "shelves readable" on public.book_shelves for select using (true);
create policy "shelve own" on public.book_shelves for insert to authenticated with check (user_id = (select auth.uid()));
create policy "move own" on public.book_shelves for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "unshelve own" on public.book_shelves for delete to authenticated using (user_id = (select auth.uid()));

-- 5. Reports. Three different reporters hide a thought until an admin reviews it.
create table if not exists public.book_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  thought_id uuid not null references public.book_thoughts(id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 500),
  status text not null default 'pending' check (status in ('pending','reviewed','actioned','dismissed')),
  created_at timestamptz not null default now(),
  unique (reporter_id, thought_id)
);
alter table public.book_reports enable row level security;
create policy "file own report" on public.book_reports for insert to authenticated with check (reporter_id = (select auth.uid()));
create policy "see own reports" on public.book_reports for select to authenticated using (reporter_id = (select auth.uid()) or (select public.is_club_admin()));
create policy "admin reviews reports" on public.book_reports for update to authenticated using ((select public.is_club_admin())) with check ((select public.is_club_admin()));

create or replace function public.auto_hide_reported()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if (select count(distinct reporter_id) from public.book_reports where thought_id = new.thought_id and status = 'pending') >= 3 then
    update public.book_thoughts set hidden = true where id = new.thought_id;
  end if;
  return new;
end; $$;
revoke all on function public.auto_hide_reported() from public, anon, authenticated;
drop trigger if exists book_reports_auto_hide on public.book_reports;
create trigger book_reports_auto_hide after insert on public.book_reports for each row execute function public.auto_hide_reported();

-- 6. Clubs read a current book, which the club's owner sets.
alter table public.clubs add column if not exists current_book_id text references public.books(id) on delete set null;
create or replace function public.set_club_book(p_club text, p_book text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not exists (select 1 from public.clubs where id = p_club and (owner = auth.uid() or public.is_club_admin())) then
    raise exception 'only the club owner can set its book';
  end if;
  update public.clubs set current_book_id = p_book where id = p_club;
end; $$;
revoke all on function public.set_club_book(text, text) from public, anon;
grant execute on function public.set_club_book(text, text) to authenticated;
