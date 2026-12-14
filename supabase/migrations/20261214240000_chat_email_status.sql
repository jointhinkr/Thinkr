-- Dec 14 (Cami, "Add the tag"): a tutor's own chat messages show whether Thinkr is emailing them.
-- Only a status goes to the page ('pending', 'sent' or 'stopped'), never an email address.
create or replace function pg_temp.must_replace(d text, a text, b text) returns text language plpgsql as $f$
begin
  if position(a in d) = 0 then raise exception 'chat_email_status: text not found: %', left(a, 80); end if;
  return replace(d, a, b);
end $f$;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.portal_chat_messages2(uuid,text)'::regprocedure);
  d := pg_temp.must_replace(d,
    $a$'held', m.flag_status = 'open', 'hidden', m.hidden,$a$,
    $b$'held', m.flag_status = 'open', 'hidden', m.hidden,
      'email', case when m.sender = 'tutor' and m.email_wanted and (m.mine or adm) then
        case when m.email_sent_at is not null then 'sent'
             when m.blocked or m.hidden or coalesce(m.flag_status, 'dismissed') not in ('dismissed', 'open') or m.created_at < now() - interval '2 days' then 'stopped'
             else 'pending' end end,$b$);
  execute d;
end $$;
