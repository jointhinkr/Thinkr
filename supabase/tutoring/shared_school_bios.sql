-- Dec 3, 2026: when two or more active ambassadors share a school, their bios say
-- "one of Thinkr's ambassadors for". When it drops back to one, it goes back to
-- "Thinkr's ambassador for". Schools match ignoring case and spaces.
create or replace function public.sync_shared_school_bios(p_school text)
 returns void language plpgsql security definer set search_path to ''
as $function$
declare k text := lower(btrim(coalesce(p_school, ''))); n int;
begin
  if k = '' then return; end if;
  select count(*) into n from public.portal_ambassadors where active and lower(btrim(school)) = k;
  if n >= 2 then
    update public.portal_ambassadors
      set bio = regexp_replace(bio, 'Thinkr([''’])s ambassador (for|from|at)\M', 'one of Thinkr\1s ambassadors \2', 'gi')
      where active and lower(btrim(school)) = k and bio ~* 'Thinkr[''’]s ambassador (for|from|at)\M';
  else
    update public.portal_ambassadors
      set bio = regexp_replace(bio, 'one of Thinkr([''’])s ambassadors (for|from|at)\M', 'Thinkr\1s ambassador \2', 'gi')
      where lower(btrim(school)) = k and bio ~* 'one of Thinkr[''’]s ambassadors (for|from|at)\M';
  end if;
end $function$;
revoke all on function public.sync_shared_school_bios(text) from public, anon, authenticated;

create or replace function public.trg_shared_school_bios()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if pg_trigger_depth() > 1 then return null; end if;
  if tg_op in ('UPDATE', 'DELETE') then perform public.sync_shared_school_bios(old.school); end if;
  if tg_op in ('INSERT', 'UPDATE') then perform public.sync_shared_school_bios(new.school); end if;
  return null;
end $function$;
revoke all on function public.trg_shared_school_bios() from public, anon, authenticated;

drop trigger if exists shared_school_bios on public.portal_ambassadors;
create trigger shared_school_bios after insert or delete or update of school, active, bio
  on public.portal_ambassadors for each row execute function public.trg_shared_school_bios();

-- Schools for the school dropdown on the tutor and ambassador applications: schools of active
-- ambassadors (already public on the site). One spelling per school.
create or replace function public.school_options()
 returns table(school text) language sql stable security definer set search_path to ''
as $function$
  select s from (
    select distinct on (lower(btrim(a.school))) btrim(a.school) s
    from public.portal_ambassadors a
    where a.active and btrim(coalesce(a.school, '')) <> ''
    order by lower(btrim(a.school)), a.approved_at nulls last, a.created_at
  ) x order by lower(s);
$function$;
revoke all on function public.school_options() from public;
grant execute on function public.school_options() to anon, authenticated;
