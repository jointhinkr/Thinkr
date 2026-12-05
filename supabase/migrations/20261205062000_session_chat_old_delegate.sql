-- Dec 5, 2026: pages opened before tonight's deploy still call the first chat functions. Send them through the
-- new ones, so hidden and held messages stay hidden and the paid, paused and closed rules apply there too.
create or replace function public.portal_chat_messages(p_request uuid default null, p_token text default null)
 returns jsonb language sql stable security definer set search_path to ''
as $function$ select public.portal_chat_messages2(p_request, p_token); $function$;

create or replace function public.portal_chat_send(p_request uuid, p_token text, p_body text)
 returns jsonb language sql security definer set search_path to ''
as $function$ select public.portal_chat_send2(p_request, p_token, p_body, null::jsonb); $function$;
