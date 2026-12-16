-- When a session's start time changes, the reminders for the new time go out again.
-- The rows in session_reminder_sent that say a reminder already went out are cleared
-- for every session that is still ahead at the new time. Payment and claim notices
-- (pay_remind, pay_release, admin_unclaimed, admin_short) are left alone.
create or replace function public.session_reminders_reset_on_move()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if new.session_start is distinct from old.session_start and new.session_start is not null then
    delete from public.session_reminder_sent s
     where s.request_id = new.id
       and s.side in ('tutor', 'family', 'tutor_day', 'family_day', 'admin_day', 'admin_hour', 'rec_ask')
       and new.session_start + make_interval(days => 7 * (s.session_no - 1)) > now();
  end if;
  return new;
end
$function$;
revoke all on function public.session_reminders_reset_on_move() from public, anon, authenticated;

create or replace trigger session_requests_reminders_reset
  after update of session_start on public.session_requests
  for each row execute function public.session_reminders_reset_on_move();
