-- Automatic Meet links (Dec 14, 2026). Off until Netlify has GOOGLE_SERVICE_ACCOUNT_JSON and GOOGLE_MEET_USER.
-- auto_meet_due: paid sessions in the next 7 days that have no Meet link yet, with the tutor's portal email
-- (backup tutor if one is covering). auto_meet_save: saves a link only if the session still has none.
create or replace function public.auto_meet_due()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $function$
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed.'; end if;
  return (
    with s as (
      select r.id, r.session_start, coalesce(r.weekly, false) as weekly, r.claimed_by, r.meet_link, r.family_token
      from public.session_requests r
      where r.status = 'matched' and r.session_start is not null and r.claimed_by is not null and r.family_token is not null
        and r.session_start < now() + interval '7 days'
    ), k as (
      select s.*, n, s.session_start + make_interval(days => 7 * (n - 1)) as s_at
      from s, generate_series(1, case when s.weekly then 60 else 1 end) n
    ), d as (
      select k.id, k.n, k.s_at,
        coalesce((select b.backup_tutor from public.session_backups b where b.request_id = k.id and b.session_no = k.n
          and b.status = 'covered' and b.backup_tutor is not null order by b.covered_at desc nulls last limit 1), k.claimed_by) as tid,
        case when k.n = 1 then k.meet_link
          else (select m.meet_link from public.session_meets m where m.request_id = k.id and m.session_no = k.n) end as link
      from k
      where k.s_at > now() + interval '10 minutes' and k.s_at < now() + interval '7 days'
        and k.n <= coalesce((public.portal_family_view(k.family_token)->>'sessions_paid')::int, 0)
    )
    select coalesce(jsonb_agg(jsonb_build_object('request_id', d.id, 'session_no', d.n, 'session_at', d.s_at,
      'tutor_email', t.email) order by d.s_at), '[]'::jsonb)
    from d left join public.portal_tutors t on t.user_id = d.tid
    where coalesce(btrim(d.link), '') = ''
  );
end;
$function$;

create or replace function public.auto_meet_save(p_request_id uuid, p_session_no int, p_link text)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare n int;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'Not allowed.'; end if;
  if p_link !~ '^https://meet\.google\.com/[a-z]{3}-[a-z]{4}-[a-z]{3}$' then raise exception 'Bad link.'; end if;
  if p_session_no = 1 then
    update public.session_requests set meet_link = p_link
      where id = p_request_id and coalesce(btrim(meet_link), '') = '';
    get diagnostics n = row_count;
  else
    insert into public.session_meets (request_id, session_no, meet_link) values (p_request_id, p_session_no, p_link)
      on conflict (request_id, session_no) do update set meet_link = excluded.meet_link
      where coalesce(btrim(public.session_meets.meet_link), '') = '';
    get diagnostics n = row_count;
  end if;
  return n > 0;
end;
$function$;

revoke all on function public.auto_meet_due() from public, anon, authenticated;
revoke all on function public.auto_meet_save(uuid, int, text) from public, anon, authenticated;
grant execute on function public.auto_meet_due() to service_role;
grant execute on function public.auto_meet_save(uuid, int, text) to service_role;
