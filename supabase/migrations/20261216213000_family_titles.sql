-- Formal greetings (Dec 16, Cami: "refer to parents as Mr., Mrs., whatever. So Mr. and then MS for girls, and the last name").
-- The booking form asks the parent (and a student's parent or guardian) for a title: Mr., Ms. or Dr.
-- Emails greet them as title + last name. Thinkr never guesses a title from a name.
alter table public.session_request_contacts add column if not exists parent_title text check (parent_title in ('Mr.', 'Ms.', 'Dr.'));
alter table public.session_request_contacts add column if not exists guardian_title text check (guardian_title in ('Mr.', 'Ms.', 'Dr.'));

create or replace function public.portal_clean_title(p text)
returns text language sql immutable set search_path to '' as $$
  select case lower(regexp_replace(btrim(coalesce(p, '')), '\.$', ''))
    when 'mr' then 'Mr.' when 'ms' then 'Ms.' when 'dr' then 'Dr.' end;
$$;

do $$
declare d text; i int; c int;
  todo text[][] := array[
    ['public.portal_submit_request(jsonb)', 'guardian_phone, pronouns, nickname, state, city)',
     'guardian_phone, pronouns, nickname, state, city, parent_title, guardian_title)'],
    ['public.portal_submit_request(jsonb)', 'public.portal_clean_city(p->>''city''));',
     'public.portal_clean_city(p->>''city''), public.portal_clean_title(p->>''parent_title''), public.portal_clean_title(p->>''guardian_title''));'],
    ['public.reminders_due()', '''parent_name'', d.parent_name,',
     '''parent_name'', d.parent_name, ''parent_title'', (select x.parent_title from public.session_request_contacts x where x.request_id = d.id), ''booker_role'', (select x.booker_role from public.session_request_contacts x where x.request_id = d.id),'],
    ['public.reminders_due_day_before()', '''parent_name'', d.parent_name,',
     '''parent_name'', d.parent_name, ''parent_title'', (select x.parent_title from public.session_request_contacts x where x.request_id = d.id), ''booker_role'', (select x.booker_role from public.session_request_contacts x where x.request_id = d.id),'],
    ['public.pay_due()', '''parent_name'', d.parent_name,',
     '''parent_name'', d.parent_name, ''parent_title'', (select x.parent_title from public.session_request_contacts x where x.request_id = d.id), ''booker_role'', (select x.booker_role from public.session_request_contacts x where x.request_id = d.id),'],
    ['public.review_emails_due()', '''to_student'', (',
     '''parent_title'', (select x.parent_title from public.session_request_contacts x where x.request_id = d.id), ''guardian_title'', (select x.guardian_title from public.session_request_contacts x where x.request_id = d.id), ''booker_role'', d.booker_role, ''to_guardian'', d.to_guardian, ''to_student'', (']
  ];
  cur text := ''; fn text;
begin
  for i in 1..array_length(todo, 1) loop
    fn := todo[i][1];
    if fn is distinct from cur then
      if cur <> '' then execute d; end if;
      cur := fn; d := pg_get_functiondef(fn::regprocedure);
    end if;
    c := (length(d) - length(replace(d, todo[i][2], ''))) / length(todo[i][2]);
    if c <> 1 then raise exception 'family titles: % expected 1 of [%], found %', fn, todo[i][2], c; end if;
    d := replace(d, todo[i][2], todo[i][3]);
  end loop;
  execute d;
end $$;
