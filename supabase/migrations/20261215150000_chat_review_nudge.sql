-- Dec 15 (Cami): after a session, Thinkr posts a review nudge in the family's chat. kind marks that
-- message so the family's chat shows its two buttons (rate the session, Google review). Tutors see the text only.
alter table public.thinkr_chat add column if not exists kind text;

create or replace function pg_temp.must_replace(d text, a text, b text) returns text language plpgsql as $f$
begin
  if position(a in d) = 0 then raise exception 'chat_review_nudge: text not found: %', left(a, 80); end if;
  return replace(d, a, b);
end $f$;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.portal_chat_messages2(uuid,text)'::regprocedure);
  d := pg_temp.must_replace(d,
    $a$'held', m.flag_status = 'open', 'hidden', m.hidden,$a$,
    $b$'held', m.flag_status = 'open', 'hidden', m.hidden, 'kind', case when m.sender = 'admin' then m.kind end,$b$);
  execute d;
  -- The review email goes to the parent when a student under 18 booked. The form stores "Student" and
  -- "Under 18", so the old lower-case check never matched and the email went to the student instead.
  d := pg_get_functiondef('public.review_emails_due()'::regprocedure);
  d := pg_temp.must_replace(d, $a$(coalesce(kk.booker_role, '') = 'student' and coalesce(kk.student_age, '') = 'Under 18'$a$,
    $b$(lower(coalesce(kk.booker_role, '')) = 'student' and lower(coalesce(kk.student_age, '')) = 'under 18'$b$);
  d := pg_temp.must_replace(d, $a$when coalesce(d.booker_role, '') = 'student' then d.student_first_name$a$,
    $b$when lower(coalesce(d.booker_role, '')) = 'student' then d.student_first_name$b$);
  d := pg_temp.must_replace(d, $a$'to_student', (coalesce(d.booker_role, '') = 'student' and not d.to_guardian),$a$,
    $b$'to_student', (lower(coalesce(d.booker_role, '')) = 'student' and not d.to_guardian),$b$);
  execute d;
end $$;
