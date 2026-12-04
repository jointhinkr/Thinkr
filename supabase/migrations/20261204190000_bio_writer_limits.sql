-- Daily limits for the AI "Write it for me" button on the tutor application.
-- Only the bio-writer Netlify function (service role) can call bio_writer_take.
create table if not exists public.bio_writer_uses (
  day date not null default (now() at time zone 'America/New_York')::date,
  kind text not null check (kind in ('email','ip','all')),
  key text not null,
  n int not null default 0,
  primary key (day, kind, key)
);
alter table public.bio_writer_uses enable row level security;
revoke all on public.bio_writer_uses from anon, authenticated;

create or replace function public.bio_writer_take(p_email text, p_ip text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  d date := (now() at time zone 'America/New_York')::date;
  e text := lower(left(coalesce(p_email,''),120));
  i text := left(coalesce(nullif(p_ip,''),'unknown'),60);
  ne int; ni int; na int;
begin
  delete from bio_writer_uses where day < d - 7;
  select coalesce((select n from bio_writer_uses where day=d and kind='email' and key=e),0),
         coalesce((select n from bio_writer_uses where day=d and kind='ip' and key=i),0),
         coalesce((select n from bio_writer_uses where day=d and kind='all' and key='all'),0)
    into ne, ni, na;
  if ne >= 5 or ni >= 15 or na >= 400 then return false; end if;
  insert into bio_writer_uses(day,kind,key,n) values (d,'email',e,1),(d,'ip',i,1),(d,'all','all',1)
  on conflict (day,kind,key) do update set n = bio_writer_uses.n + 1;
  return true;
end $$;
revoke all on function public.bio_writer_take(text,text) from public, anon, authenticated;
grant execute on function public.bio_writer_take(text,text) to service_role;
