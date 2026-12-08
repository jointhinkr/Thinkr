-- Families can watch their session recordings (Dec 7, 2026, Cami: "families can watch yes").
-- The family page (thinkr.social/family/#<family token>) lists each session whose recording or transcript
-- the tutor has added. Uploaded files open through a 5-minute link from the session-record function;
-- Google Drive links open in Drive.

-- The sessions on this booking that have a recording, newest first.
create or replace function public.portal_family_records(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', x.id, 'n', x.n, 'at', x.completed_at,
      'file', x.record_path is not null,
      'video', x.record_path ~* '\.(mp4|webm|mov|m4a|mp3)$',
      'link', x.record_link) order by x.n desc), '[]'::jsonb)
  from (
    select p.*, row_number() over (order by p.paid_at, p.id) as n
    from public.session_payments p
    join public.session_requests r on r.id = p.request_id
    where r.family_token = p_token and char_length(p_token) = 48 and r.status <> 'closed'
  ) x
  where x.completed_at is not null and (x.record_path is not null or x.record_link is not null);
$$;
grant execute on function public.portal_family_records(text) to anon, authenticated;

-- Where one of this booking's uploaded recordings is, for a 5-minute link.
create or replace function public.portal_family_record_path(p_token text, p_payment uuid) returns text
language sql stable security definer set search_path = '' as $$
  select p.record_path from public.session_payments p
  join public.session_requests r on r.id = p.request_id
  where p.id = p_payment and r.family_token = p_token and char_length(p_token) = 48 and r.status <> 'closed'
    and p.completed_at is not null;
$$;
grant execute on function public.portal_family_record_path(text, uuid) to anon, authenticated;
