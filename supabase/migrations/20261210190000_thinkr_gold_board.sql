-- Thinkr Gold first pick (Cami, Dec 10: "Do 1"): a request from a Gold family goes to the top of the
-- session board with a Gold tag, and the tutor email says it's a Gold request. No Star-only window.
-- Gold = the request's email (contact, student or parent) had 10+ paid sessions last calendar month (ET),
-- the same count thinkr_family_loyalty uses. portal_board_v4 stays as it is (signature rule): v5 adds gold.

create or replace function public.thinkr_request_gold(p_request uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  with em as (
    select distinct lower(btrim(x)) as e
    from public.session_request_contacts c,
         unnest(array[c.email, c.student_email, c.guardian_email]) x
    where c.request_id = p_request and coalesce(btrim(x), '') <> ''),
  m as (select date_trunc('month', now() at time zone 'America/New_York') as this_start)
  select count(distinct p.id) >= public.thinkr_free_plus_sessions()
  from public.session_payments p
  join public.session_request_contacts c on c.request_id = p.request_id, m
  where (p.paid_at at time zone 'America/New_York') >= m.this_start - interval '1 month'
    and (p.paid_at at time zone 'America/New_York') < m.this_start
    and exists (select 1 from em where em.e in (lower(btrim(coalesce(c.email, ''))),
                lower(btrim(coalesce(c.student_email, ''))), lower(btrim(coalesce(c.guardian_email, '')))));
$$;
revoke all on function public.thinkr_request_gold(uuid) from public, anon;
grant execute on function public.thinkr_request_gold(uuid) to authenticated, service_role;

create or replace function public.portal_board_v5()
returns table(id uuid, created_at timestamptz, request_type text, tutor_type text, student_grade text, course text,
  curriculum text, needs text, language text, availability text, preferred_time text, last_minute boolean, status text,
  mine boolean, claimed_at timestamptz, session_start timestamptz, session_minutes integer, weekly boolean, meet_link text,
  hours_requested integer, second_course text, auto boolean, price_key text, paid boolean, wanted_at timestamptz,
  test_date date, asked_me boolean, gold boolean)
language sql stable security definer set search_path = ''
as $$
  select b.*, public.thinkr_request_gold(b.id) as gold
  from public.portal_board_v4() b
  order by public.thinkr_request_gold(b.id) desc, b.last_minute desc, b.test_date nulls last, b.created_at;
$$;
revoke all on function public.portal_board_v5() from public, anon;
grant execute on function public.portal_board_v5() to authenticated;
