-- Dec 5, 2026 (Cami): the student's part stays short by default (stars, emoji, a one-line compliment of
-- at most 120 characters), plus an optional longer note, private to the tutor and admins.
alter table public.session_reviews add column if not exists note text check (note is null or char_length(note) <= 1000);

drop function if exists public.portal_family_review(text, int, int, text, text);
create or replace function public.portal_family_review(p_token text, p_session_no int, p_stars int, p_emoji text, p_compliment text, p_note text default null)
 returns boolean language plpgsql security definer set search_path to ''
as $function$
declare pr jsonb := public.portal_family_review_prompt(p_token); rid uuid; tid uuid;
  c text := nullif(left(btrim(regexp_replace(coalesce(p_compliment, ''), '\s+', ' ', 'g')), 120), '');
  n text := nullif(left(btrim(coalesce(p_note, '')), 1000), '');
begin
  if pr is null or (pr->>'session_no')::int is distinct from p_session_no then
    raise exception 'This session can''t be rated right now.';
  end if;
  if p_stars is null or p_stars < 1 or p_stars > 5 then raise exception 'Please pick 1 to 5 stars.'; end if;
  select r.id into rid from public.session_requests r where r.family_token = p_token;
  select coalesce((select b.backup_tutor from public.session_backups b where b.request_id = rid and b.session_no = p_session_no
                    and b.status = 'covered' and b.backup_tutor is not null order by b.covered_at desc nulls last limit 1),
                  (select r.claimed_by from public.session_requests r where r.id = rid)) into tid;
  insert into public.session_reviews (request_id, session_no, session_at, tutor_id, stars, emoji, compliment, note, status)
  values (rid, p_session_no, (pr->>'session_at')::timestamptz, tid, p_stars, public.portal_review_emoji_ok(p_emoji), c, n,
          case when c is null then 'approved' else 'pending' end)
  on conflict (request_id, session_no) do nothing;
  return true;
end $function$;
revoke all on function public.portal_family_review(text, int, int, text, text, text) from public;
grant execute on function public.portal_family_review(text, int, int, text, text, text) to anon, authenticated;
-- portal_my_reviews and portal_admin_reviews were recreated to also return 'note' (same bodies as
-- 20261205030000_session_reviews.sql with 'note', v.note added to the jsonb_build_object).
