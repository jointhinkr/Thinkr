-- Dec 14 (Cami, "Build the fix"): sending a chat message and the tutor's "Also email it" choice now go
-- through as one step, so the email can't be lost between two calls from the page.
-- Same as portal_chat_send2, plus p_email: when true and a tutor's message is sent (not blocked),
-- it is marked to email in the same transaction. Returns send2's answer plus 'email' (true if marked).
create or replace function public.portal_chat_send3(p_request uuid default null, p_token text default null,
  p_body text default null, p_file jsonb default null, p_email boolean default false)
returns jsonb
language plpgsql security definer set search_path to ''
as $function$
declare s jsonb; marked boolean := false;
begin
  s := public.portal_chat_send2(p_request, p_token, p_body, p_file);
  if coalesce(p_email, false) and (s ->> 'id') is not null and coalesce((s ->> 'blocked')::boolean, false) = false then
    update public.thinkr_chat m set email_wanted = true
    where m.id = (s ->> 'id')::bigint and m.sender = 'tutor' and m.sender_user = auth.uid() and auth.uid() is not null and not m.blocked;
    marked := found;
  end if;
  return s || jsonb_build_object('email', marked);
end $function$;
revoke all on function public.portal_chat_send3(uuid, text, text, jsonb, boolean) from public;
grant execute on function public.portal_chat_send3(uuid, text, text, jsonb, boolean) to anon, authenticated, service_role;
