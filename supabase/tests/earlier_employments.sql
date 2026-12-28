-- A return after an exit keeps the earlier employment, and a month counts the
-- people of both (migration 20271222120037_keep_earlier_employments.sql). Each
-- case runs the step function the app calls and reads the person's dates and
-- earlier employments as text: `entry..exit | first..last, first..last`.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('12490000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'earlier-employments@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code) values
('12490000-0000-4000-8000-000000000010', 'Earlier employments', '12490000-0000-4000-8000-000000000001', 'EARLYEMP'),
('12490000-0000-4000-8000-000000000011', 'Earlier employments foreign', '12490000-0000-4000-8000-000000000001', 'EARLYFOR');

create function pg_temp.person(p_name text, p_entry date default null, p_exit date default null,
  p_org uuid default '12490000-0000-4000-8000-000000000010')
returns uuid language sql as $$
  insert into public.employee_records (organization_id, last_name, entry_date, exit_date)
  values (p_org, p_name, p_entry, p_exit) returning id
$$;

create function pg_temp.step(p_record uuid, p_kind public.personnel_employment_transition_kind, p_on date,
  p_org uuid default '12490000-0000-4000-8000-000000000010')
returns uuid language sql as $$
  select public.set_personnel_employment_transition('12490000-0000-4000-8000-000000000001', p_org, p_record,
    coalesce((select version from public.personnel_employment_lifecycles where employee_record_id = p_record), 0),
    p_kind, p_on, 'Nachtrag', '[]', gen_random_uuid(), repeat('f', 64))
$$;

-- The office types an employment's first and last day again and records the comeback of 6 July.
create function pg_temp.repair(p_record uuid, p_first_day date, p_last_day date,
  p_org uuid default '12490000-0000-4000-8000-000000000010')
returns void language plpgsql as $$
begin
  update public.employee_records set entry_date = p_first_day where id = p_record;
  perform pg_temp.step(p_record, 'exit', p_last_day, p_org);
  perform pg_temp.step(p_record, 'reactivate', '2026-07-06', p_org);
end;
$$;

create function pg_temp.assert_employment(p_record uuid, p_expected text, p_case text)
returns void language plpgsql as $$
declare
  found_employment text;
begin
  select concat(coalesce(record.entry_date::text, '-'), '..', coalesce(record.exit_date::text, '-'),
    (select ' | ' || string_agg(concat(coalesce(earlier.first_day::text, '-'), '..', earlier.last_day), ', '
       order by earlier.last_day)
     from public.employee_earlier_employments earlier where earlier.employee_record_id = record.id))
  into found_employment
  from public.employee_records record where record.id = p_record;
  if found_employment is distinct from p_expected then
    raise exception '%: expected %, found %', p_case, p_expected, found_employment;
  end if;
end;
$$;

do $$
declare
  today constant date := (clock_timestamp() at time zone 'Europe/Berlin')::date;
  v_record uuid;
  v_case record;
begin
  -- „Beschäftigung reaktivieren“.
  v_record := pg_temp.person('Back after five weeks', '2020-01-01', '2026-05-31');
  perform pg_temp.step(v_record, 'reactivate', '2026-07-06');
  perform pg_temp.assert_employment(v_record, '2026-07-06..- | 2020-01-01..2026-05-31', 'a return after the exit');
  if (select event_payload - array['reason', 'unresolvedWork', 'lifecycleVersion'] from public.employee_record_events
      where employee_record_id = v_record and event_type = 'employment_transition')
    is distinct from '{"transitionKind":"reactivate","fromState":"exited","toState":"active","effectiveOn":"2026-07-06",
      "replacedEntryDate":"2020-01-01","replacedExitDate":"2026-05-31"}'::jsonb
  then raise exception 'the history of a return does not name the dates before it'; end if;

  v_record := pg_temp.person('Back on the next day', '2020-01-01', '2026-05-31');
  perform pg_temp.step(v_record, 'reactivate', '2026-06-01');
  perform pg_temp.assert_employment(v_record, '2026-06-01..- | 2020-01-01..2026-05-31', 'a return on the day after the exit');

  v_record := pg_temp.person('Back on the exit day', '2020-01-01', '2026-05-31');
  perform pg_temp.step(v_record, 'reactivate', '2026-05-31');
  perform pg_temp.assert_employment(v_record, '2020-01-01..-', 'a return on the exit day');

  v_record := pg_temp.person('Back before the exit day', '2020-01-01', '2026-05-31');
  perform pg_temp.step(v_record, 'reactivate', '2026-05-20');
  perform pg_temp.assert_employment(v_record, '2020-01-01..-', 'a return before the exit day');

  v_record := pg_temp.person('Without an entry date', null, '2026-05-31');
  perform pg_temp.step(v_record, 'reactivate', '2026-07-06');
  perform pg_temp.assert_employment(v_record, '2026-07-06..- | -..2026-05-31', 'a return without an entry date');

  v_record := pg_temp.person('Inactive', '2020-01-01');
  perform pg_temp.step(v_record, 'mark_inactive', '2026-06-01');
  perform pg_temp.step(v_record, 'reactivate', '2026-07-06');
  perform pg_temp.assert_employment(v_record, '2020-01-01..-', 'a return from „Inaktiv“ without an exit date');

  v_record := pg_temp.person('Inactive with an exit', '2020-01-01');
  perform pg_temp.step(v_record, 'mark_inactive', '2026-05-01');
  update public.employee_records set exit_date = '2026-05-31' where id = v_record;
  perform pg_temp.step(v_record, 'reactivate', '2026-07-06');
  perform pg_temp.assert_employment(v_record, '2026-07-06..- | 2020-01-01..2026-05-31',
    'a return from „Inaktiv“ after an exit date the office set');

  v_record := pg_temp.person('Exit recorded by mistake', '2020-01-01', '2026-05-31');
  perform pg_temp.step(v_record, 'reverse', '2026-07-06');
  perform pg_temp.assert_employment(v_record, '2020-01-01..-', 'an exit taken back');

  -- „Beschäftigung starten“.
  v_record := pg_temp.person('Started again', '2020-01-01', '2026-05-31');
  perform pg_temp.step(v_record, 'start', '2026-07-06');
  perform pg_temp.assert_employment(v_record, '2026-07-06..- | 2020-01-01..2026-05-31', 'a start after the exit');

  v_record := pg_temp.person('Started without an exit', '2020-01-01');
  perform pg_temp.step(v_record, 'start', '2026-07-06');
  perform pg_temp.assert_employment(v_record, '2026-07-06..-', 'a start without an exit date');

  -- Two returns, and a third one that is planned and withdrawn.
  v_record := pg_temp.person('Back twice', '2020-01-01', '2026-05-31');
  perform pg_temp.step(v_record, 'reactivate', '2026-06-10');
  perform pg_temp.step(v_record, 'exit', '2026-06-20');
  perform pg_temp.step(v_record, 'reactivate', '2026-07-06');
  perform pg_temp.assert_employment(v_record,
    '2026-07-06..- | 2020-01-01..2026-05-31, 2026-06-10..2026-06-20', 'two returns');
  perform pg_temp.step(v_record, 'exit', '2026-07-31');
  perform pg_temp.step(v_record, 'plan_start', today + 14);
  perform pg_temp.assert_employment(v_record, format(
    '%s..- | 2020-01-01..2026-05-31, 2026-06-10..2026-06-20, 2026-07-06..2026-07-31', today + 14), 'a third return');
  perform pg_temp.step(v_record, 'cancel_scheduled', today);
  perform pg_temp.assert_employment(v_record,
    '2026-07-06..2026-07-31 | 2020-01-01..2026-05-31, 2026-06-10..2026-06-20', 'the third return withdrawn');

  -- A closed employment typed again replaces its row; an older employment stays.
  for v_case in
    select * from (values
      ('an earlier exit', '2020-01-01'::date, '2026-05-15'::date, '2015-01-01..2017-12-31, 2020-01-01..2026-05-15'),
      ('a later exit', '2020-01-01', '2026-06-20', '2015-01-01..2017-12-31, 2020-01-01..2026-06-20'),
      ('an earlier first day', '2019-06-01', '2026-05-31', '2015-01-01..2017-12-31, 2019-06-01..2026-05-31'),
      ('a later first day', '2021-03-01', '2026-05-31', '2015-01-01..2017-12-31, 2021-03-01..2026-05-31'),
      ('a later first day and an earlier exit', '2021-03-01', '2026-05-15',
        '2015-01-01..2017-12-31, 2021-03-01..2026-05-15'),
      -- The kept row only reaches into the typed days, so it stays.
      ('a later first day and a later exit', '2021-03-01', '2026-06-20',
        '2015-01-01..2017-12-31, 2020-01-01..2026-05-31, 2021-03-01..2026-06-20'),
      ('the same days', '2020-01-01', '2026-05-31', '2015-01-01..2017-12-31, 2020-01-01..2026-05-31'),
      ('no first day', null, '2026-05-15', '-..2026-05-15')
    ) item(name, first_day, last_day, expected)
  loop
    v_record := pg_temp.person(v_case.name, '2015-01-01', '2017-12-31');
    perform pg_temp.step(v_record, 'reactivate', '2020-01-01');
    perform pg_temp.step(v_record, 'exit', '2026-05-31');
    perform pg_temp.step(v_record, 'reactivate', '2026-07-06');
    perform pg_temp.repair(v_record, v_case.first_day, v_case.last_day);
    perform pg_temp.assert_employment(v_record, '2026-07-06..- | ' || v_case.expected, 'corrected to ' || v_case.name);
  end loop;

  -- A kept employment without a first day, both dates typed. No older one can stand beside it.
  v_record := pg_temp.person('No first day kept', null, '2026-05-31');
  perform pg_temp.step(v_record, 'reactivate', '2026-07-06');
  perform pg_temp.repair(v_record, '2020-01-01', '2026-05-15');
  perform pg_temp.assert_employment(v_record, '2026-07-06..- | 2020-01-01..2026-05-15',
    'both dates typed for an employment without a first day');

  -- An exit corrected, or a return taken back, without another return: the record alone holds the days.
  for v_case in
    select * from (values
      ('2020-01-01'::date, '2026-05-15'::date), ('2020-01-01', '2026-05-31'), ('2020-01-01', '2026-06-20'),
      ('2021-03-01', '2026-05-15')
    ) item(first_day, last_day)
  loop
    v_record := pg_temp.person('No return follows', '2015-01-01', '2017-12-31');
    perform pg_temp.step(v_record, 'reactivate', '2020-01-01');
    perform pg_temp.step(v_record, 'exit', '2026-05-31');
    perform pg_temp.step(v_record, 'reactivate', today);
    update public.employee_records set entry_date = v_case.first_day where id = v_record;
    perform pg_temp.step(v_record, 'exit', v_case.last_day);
    perform pg_temp.assert_employment(v_record, format('%s..%s | 2015-01-01..2017-12-31', v_case.first_day, v_case.last_day),
      'an exit recorded again without a return');
    perform pg_temp.step(v_record, 'reverse', today);
    perform pg_temp.assert_employment(v_record, format('%s..- | 2015-01-01..2017-12-31', v_case.first_day),
      'an exit recorded again and taken back');
  end loop;

  -- The exit after a real return leaves the first employment alone. Someone who has left again
  -- has it corrected by typing both dates.
  v_record := pg_temp.person('Left again', '2020-01-01', '2026-05-31');
  perform pg_temp.step(v_record, 'reactivate', '2026-07-06');
  perform pg_temp.step(v_record, 'exit', '2026-07-31');
  perform pg_temp.assert_employment(v_record, '2026-07-06..2026-07-31 | 2020-01-01..2026-05-31', 'a second exit');
  perform pg_temp.step(v_record, 'reverse', today);
  perform pg_temp.assert_employment(v_record, '2026-07-06..- | 2020-01-01..2026-05-31', 'a second exit taken back');
  perform pg_temp.step(v_record, 'exit', '2026-07-31');
  update public.employee_records set entry_date = '2020-01-01', exit_date = '2026-05-15' where id = v_record;
  perform pg_temp.step(v_record, 'reactivate', '2026-07-06');
  perform pg_temp.step(v_record, 'exit', '2026-07-31');
  perform pg_temp.assert_employment(v_record, '2026-07-06..2026-07-31 | 2020-01-01..2026-05-15',
    'the first exit corrected after the second');

  -- A planned exit after a return, withdrawn, leaves the earlier employment alone.
  v_record := pg_temp.person('Exit planned after a return', '2020-01-01', '2026-05-31');
  perform pg_temp.step(v_record, 'reactivate', '2026-07-06');
  perform pg_temp.step(v_record, 'plan_exit', today + 30);
  perform pg_temp.step(v_record, 'cancel_scheduled', today);
  perform pg_temp.assert_employment(v_record, '2026-07-06..- | 2020-01-01..2026-05-31', 'a planned exit withdrawn');

  -- A withdrawal takes back only what its own plan kept, also when the office typed an
  -- entry date before an earlier employment's last day.
  v_record := pg_temp.person('Entry typed into the earlier employment', '2020-01-01', '2026-05-31');
  perform pg_temp.step(v_record, 'reactivate', '2026-07-06');
  update public.employee_records set entry_date = '2026-03-01' where id = v_record;
  perform pg_temp.step(v_record, 'plan_exit', today + 30);
  perform pg_temp.step(v_record, 'cancel_scheduled', today);
  perform pg_temp.assert_employment(v_record, '2026-03-01..- | 2020-01-01..2026-05-31',
    'a planned exit withdrawn after the office typed an earlier entry date');
  perform pg_temp.step(v_record, 'exit', '2026-07-31');
  perform pg_temp.step(v_record, 'plan_start', today + 14);
  perform pg_temp.assert_employment(v_record, format('%s..- | 2020-01-01..2026-05-31, 2026-03-01..2026-07-31', today + 14),
    'a planned return after the office typed an earlier entry date');
  perform pg_temp.step(v_record, 'cancel_scheduled', today);
  perform pg_temp.assert_employment(v_record, '2026-03-01..2026-07-31 | 2020-01-01..2026-05-31',
    'a planned return withdrawn after the office typed an earlier entry date');

  -- „Eintritt planen“, planned a second time and withdrawn.
  v_record := pg_temp.person('Planned twice', '2020-01-01', '2026-05-31');
  perform pg_temp.step(v_record, 'plan_start', today + 14);
  perform pg_temp.assert_employment(v_record, format('%s..- | 2020-01-01..2026-05-31', today + 14), 'a planned return');
  perform pg_temp.step(v_record, 'plan_start', today + 30);
  perform pg_temp.assert_employment(v_record, format('%s..- | 2020-01-01..2026-05-31', today + 30), 'a second plan');
  perform pg_temp.step(v_record, 'cancel_scheduled', today);
  perform pg_temp.assert_employment(v_record, '2020-01-01..2026-05-31', 'the second plan withdrawn');

  -- „Eintritt planen“ on or before an exit date the office typed: one employment goes on.
  for v_case in select * from (values (14), (30)) item(plan_in_days) loop
    v_record := pg_temp.person('Planned before the exit', '2020-01-01');
    perform pg_temp.step(v_record, 'exit', today);
    update public.employee_records set exit_date = today + 30 where id = v_record;
    perform pg_temp.step(v_record, 'plan_start', today + v_case.plan_in_days);
    perform pg_temp.assert_employment(v_record, '2020-01-01..-', 'a return planned on or before the exit date');
    perform pg_temp.step(v_record, 'cancel_scheduled', today);
    perform pg_temp.assert_employment(v_record, format('2020-01-01..%s', today + 30),
      'a return planned on or before the exit date, withdrawn');
  end loop;

  -- A second plan goes on from the dates before the first, on either side of the exit date.
  perform pg_temp.step(v_record, 'plan_start', today + 14);
  perform pg_temp.step(v_record, 'plan_start', today + 31);
  perform pg_temp.assert_employment(v_record, format('%s..- | 2020-01-01..%s', today + 31, today + 30),
    'a second plan after the exit date');
  perform pg_temp.step(v_record, 'plan_start', today + 14);
  perform pg_temp.assert_employment(v_record, '2020-01-01..-', 'a third plan before the exit date');
  perform pg_temp.step(v_record, 'plan_start', today + 31);
  perform pg_temp.step(v_record, 'cancel_scheduled', today);
  perform pg_temp.assert_employment(v_record, format('2020-01-01..%s', today + 30), 'the last plan withdrawn');

  for v_case in
    select * from (values
      ('on the exit day', '2026-05-31'::date, '2020-01-01..-'),
      ('before the exit day', '2026-05-20', '2020-01-01..-'),
      ('before the first day', '2019-06-01', '2019-06-01..-')
    ) item(name, start_on, expected)
  loop
    v_record := pg_temp.person('Started ' || v_case.name, '2020-01-01', '2026-05-31');
    perform pg_temp.step(v_record, 'start', v_case.start_on);
    perform pg_temp.assert_employment(v_record, v_case.expected, 'a start ' || v_case.name);
  end loop;

  v_record := pg_temp.person('Started instead of planned', '2020-01-01', '2026-05-31');
  perform pg_temp.step(v_record, 'plan_start', today + 14);
  perform pg_temp.step(v_record, 'start', '2026-07-06');
  perform pg_temp.assert_employment(v_record, '2026-07-06..- | 2020-01-01..2026-05-31', 'a start that replaces a plan');

  -- The office changes a date between the plan and its withdrawal.
  v_record := pg_temp.person('Entry moved later', '2020-01-01', '2026-05-31');
  perform pg_temp.step(v_record, 'plan_start', today + 14);
  update public.employee_records set entry_date = today + 20 where id = v_record;
  perform pg_temp.step(v_record, 'cancel_scheduled', today);
  perform pg_temp.assert_employment(v_record, format('%s..- | 2020-01-01..2026-05-31', today + 20),
    'a withdrawal after the office moved the entry date');

  v_record := pg_temp.person('Entry set back', '2020-01-01', '2026-05-31');
  perform pg_temp.step(v_record, 'plan_start', today + 14);
  update public.employee_records set entry_date = '2020-01-01' where id = v_record;
  perform pg_temp.step(v_record, 'cancel_scheduled', today);
  perform pg_temp.assert_employment(v_record, '2020-01-01..2026-05-31',
    'a withdrawal after the office set the entry date back');

  -- The end of a withdrawn return cannot extend the earlier employment.
  for v_case in select * from (values (60), (14), (null)) item(exit_in_days) loop
    v_record := pg_temp.person('Return withdrawn', '2020-01-01', '2026-05-31');
    perform pg_temp.step(v_record, 'plan_start', today + 14);
    if v_case.exit_in_days is not null then
      update public.employee_records set exit_date = today + v_case.exit_in_days where id = v_record;
    end if;
    perform pg_temp.step(v_record, 'cancel_scheduled', today);
    perform pg_temp.assert_employment(v_record, '2020-01-01..2026-05-31',
      format('a withdrawn return with exit %s', coalesce((today + v_case.exit_in_days)::text, 'unset')));
    if exists (
      select 1 from app_private.employee_records_employed_between(
        '12490000-0000-4000-8000-000000000010', '2026-06-01', today + 60
      ) where employee_record_id = v_record
    ) then raise exception 'a withdrawn return counted days after the May exit'; end if;
    if (select state from public.personnel_employment_lifecycles where employee_record_id = v_record)
       is distinct from 'exited'
    then raise exception 'a withdrawn return left the former employee planned'; end if;
  end loop;

  -- To correct the earlier employment the office also moves the entry back before the exit.
  v_record := pg_temp.person('Exit corrected', '2020-01-01', '2026-05-31');
  perform pg_temp.step(v_record, 'plan_start', today + 14);
  update public.employee_records set entry_date = '2020-01-01', exit_date = '2026-06-01' where id = v_record;
  perform pg_temp.step(v_record, 'cancel_scheduled', today);
  perform pg_temp.assert_employment(v_record, '2020-01-01..2026-06-01',
    'a correction before the planned start survives withdrawal');

  v_record := pg_temp.person('No previous exit', '2020-01-01');
  perform pg_temp.step(v_record, 'plan_start', today + 14);
  update public.employee_records set exit_date = today + 60 where id = v_record;
  perform pg_temp.step(v_record, 'cancel_scheduled', today);
  perform pg_temp.assert_employment(v_record, format('2020-01-01..%s', today + 60),
    'a withdrawn start without a previous exit keeps the typed exit');

  v_record := pg_temp.person('Both dates moved later', '2020-01-01', '2026-05-31');
  perform pg_temp.step(v_record, 'plan_start', today + 14);
  update public.employee_records set entry_date = today + 20, exit_date = today + 60 where id = v_record;
  perform pg_temp.step(v_record, 'cancel_scheduled', today);
  perform pg_temp.assert_employment(v_record, format('%s..%s | 2020-01-01..2026-05-31', today + 20, today + 60),
    'an edited entry after the previous exit keeps both edited dates and the earlier employment');

  -- A planned return that becomes due by itself: its day passes without a further step.
  v_record := pg_temp.person('Due return', '2020-01-01', '2026-05-31');
  perform pg_temp.step(v_record, 'plan_start', today + 14);
  update public.employee_records set entry_date = today - 1 where id = v_record;
  update public.personnel_employment_lifecycles set scheduled_for = today - 1 where employee_record_id = v_record;
  begin
    perform pg_temp.step(v_record, 'cancel_scheduled', today);
    raise exception 'a due return was withdrawn';
  exception when others then
    if sqlerrm not like '%no_scheduled_transition%' then raise; end if;
  end;
  perform pg_temp.step(v_record, 'exit', today);
  perform pg_temp.assert_employment(v_record, format('%s..%s | 2020-01-01..2026-05-31', today - 1, today), 'a due return');

  -- An employment that has not begun was never one.
  v_record := pg_temp.person('Not begun', today + 10, today + 20);
  perform pg_temp.step(v_record, 'plan_start', today + 40);
  perform pg_temp.assert_employment(v_record, format('%s..-', today + 40), 'a planned employment moved');

  -- Another organization's record stays out of reach, and a row names one organization.
  v_record := pg_temp.person('Foreign', '2020-01-01', '2026-05-31', '12490000-0000-4000-8000-000000000011');
  begin
    perform pg_temp.step(v_record, 'reactivate', '2026-07-06');
    raise exception 'a step reached another organization''s record';
  exception when others then
    if sqlerrm not like '%employee_record_not_found%' then raise; end if;
  end;
  perform pg_temp.assert_employment(v_record, '2020-01-01..2026-05-31', 'another organization''s record');
  begin
    insert into public.employee_earlier_employments (organization_id, employee_record_id, first_day, last_day)
    values ('12490000-0000-4000-8000-000000000010', v_record, '2020-01-01', '2026-05-31');
    raise exception 'an earlier employment names another organization''s record';
  exception when foreign_key_violation then null;
  end;
end;
$$;

-- A month counts everyone employed on one of its days, before an exit and after the return.
insert into public.organizations (id, name, admin_id, unique_code) values
('12490000-0000-4000-8000-000000000012', 'Earlier employments months', '12490000-0000-4000-8000-000000000001', 'EARLYMON'),
('12490000-0000-4000-8000-000000000013', 'Earlier employments repair', '12490000-0000-4000-8000-000000000001', 'EARLYREP');

-- Each result carries the true number of earlier employments in the month. `p_counted` replaces
-- that of the last person; an empty object leaves it out, as the release before this table does.
create function pg_temp.prepare(p_month date, p_people uuid[],
  p_org uuid default '12490000-0000-4000-8000-000000000012', p_counted jsonb default null)
returns uuid language sql as $$
  select public.prepare_time_period('12490000-0000-4000-8000-000000000001', p_org, p_month, month.last_day,
    app_private.compute_p1_23_source_fingerprint(p_org, p_month, month.last_day),
    (select jsonb_agg(jsonb_build_object(
      'id', gen_random_uuid(), 'employee_record_id', person, 'policy_version_id', null,
      'previous_balance_minutes', 0, 'target_minutes', 0, 'source_seconds', 0, 'source_minutes', 0,
      'credited_minutes', 0, 'vacation_minutes', 0, 'sickness_minutes', 0, 'account_event_minutes', 0,
      'period_delta_minutes', 0, 'overtime_candidate_minutes', 0, 'closing_balance_minutes', 0,
      'authoritative_targets', true)
      || coalesce(case when person = p_people[cardinality(p_people)] then p_counted end, jsonb_build_object('earlier_employments', (
        select count(*) from public.employee_earlier_employments earlier
        where earlier.organization_id = p_org and earlier.employee_record_id = person
          and coalesce(earlier.first_day, p_month) <= month.last_day and earlier.last_day >= p_month
      )))) from unnest(p_people) person),
    '[]', '[]', '[]', gen_random_uuid(), repeat('c', 64))
  from (select (p_month + interval '1 month' - interval '1 day')::date as last_day) month
$$;

do $$
declare
  v_admin constant uuid := '12490000-0000-4000-8000-000000000001';
  v_org constant uuid := '12490000-0000-4000-8000-000000000012';
  v_stays uuid := pg_temp.person('Stays', '2020-01-01', p_org => '12490000-0000-4000-8000-000000000012');
  v_returned uuid := pg_temp.person('Returned', '2020-01-01', '2026-05-10', p_org => '12490000-0000-4000-8000-000000000012');
  v_both uuid[] := array[v_stays, v_returned];
  v_case record;
  v_before text;
  v_after text;
  v_planned text;
begin
  v_before := app_private.compute_p1_23_source_fingerprint(v_org, '2026-05-01', '2026-05-31');

  -- A planned return changes what a month was prepared from, and its withdrawal changes it back.
  perform public.set_personnel_employment_transition(v_admin, v_org, v_returned, 0, 'plan_start',
    (clock_timestamp() at time zone 'Europe/Berlin')::date + 14, 'Rückkehr geplant', '[]', gen_random_uuid(), repeat('a', 64));
  v_planned := app_private.compute_p1_23_source_fingerprint(v_org, '2026-05-01', '2026-05-31');
  perform pg_temp.prepare('2026-05-01', v_both);
  perform public.set_personnel_employment_transition(v_admin, v_org, v_returned, 1, 'cancel_scheduled',
    (clock_timestamp() at time zone 'Europe/Berlin')::date, 'Rückkehr zurückgenommen', '[]', gen_random_uuid(), repeat('b', 64));
  v_after := app_private.compute_p1_23_source_fingerprint(v_org, '2026-05-01', '2026-05-31');
  if v_planned = v_before or v_after = v_planned then
    raise exception 'a planned return or its withdrawal leaves the month''s fingerprint unchanged';
  end if;

  perform public.set_personnel_employment_transition(v_admin, v_org, v_returned, 2, 'reactivate', '2026-07-06',
    'Rückkehr', '[]', gen_random_uuid(), repeat('d', 64));
  if app_private.compute_p1_23_source_fingerprint(v_org, '2026-05-01', '2026-05-31') = v_after then
    raise exception 'a return leaves the fingerprint of the exit month unchanged';
  end if;

  for v_case in
    select * from (values
      ('2026-04-01'::date, v_both, array[v_stays]),
      ('2026-05-01', v_both, array[v_stays]),
      ('2026-06-01', array[v_stays], v_both),
      ('2026-07-01', v_both, array[v_stays])
    ) item(month, employed, wrong)
  loop
    begin
      perform pg_temp.prepare(v_case.month, v_case.wrong);
      raise exception 'the month % was prepared with the wrong people', v_case.month;
    exception when others then
      if sqlerrm not like '%incomplete_period_population%' then raise; end if;
    end;
    perform pg_temp.prepare(v_case.month, v_case.employed);
  end loop;

  -- Exit and return in one month: the person belongs to it by the record's own dates too, so only
  -- the number tells that a result missed the days before the exit.
  perform pg_temp.step(v_returned, 'exit', '2026-07-31', v_org);
  update public.employee_records set entry_date = '2020-01-01', exit_date = '2026-05-10' where id = v_returned;
  perform pg_temp.step(v_returned, 'reactivate', '2026-05-20', v_org);
  perform pg_temp.assert_employment(v_returned, '2026-05-20..- | 2020-01-01..2026-05-10', 'exit and return in one month');
  for v_case in
    select * from (values
      ('{}'::jsonb),
      ('{"earlier_employments": 0}'),
      ('{"earlier_employments": 2}')
    ) item(counted)
  loop
    begin
      perform pg_temp.prepare('2026-05-01', v_both, p_counted => v_case.counted);
      raise exception 'May was prepared with %', v_case.counted;
    exception when others then
      if sqlerrm not like '%incomplete_period_population%' then raise; end if;
    end;
  end loop;
  perform pg_temp.prepare('2026-05-01', v_both);
  -- A month without an earlier employment needs no number.
  perform pg_temp.prepare('2026-06-01', v_both, p_counted => '{}');

  -- One result per person, also when both employments lie in the month; no person of another organization.
  if (select array_agg(employed.employee_record_id order by employed.employee_record_id)
      from app_private.employee_records_employed_between(v_org, '2026-05-01', '2026-07-31') employed
      where employed.employee_record_id = any(v_both))
    is distinct from (select array_agg(person order by person) from unnest(v_both) person)
  then raise exception 'a person with two employments in the days is not counted once'; end if;
  if exists (
    select 1 from app_private.employee_records_employed_between(v_org, '2020-01-01', '2026-07-31') employed
    join public.employee_records record on record.id = employed.employee_record_id
    where record.organization_id <> v_org
  ) then raise exception 'the days count a person of another organization'; end if;
end;
$$;

-- A repair leaves the record with the dates it had, so only the earlier employment tells a
-- prepared month that its people or their days changed.
create function pg_temp.close_may() returns text language plpgsql as $$
begin
  perform public.close_time_period('12490000-0000-4000-8000-000000000001', period.organization_id, period.id,
    gen_random_uuid(), repeat('d', 64))
  from public.time_periods period
  where period.organization_id = '12490000-0000-4000-8000-000000000013' and period.period_start_date = '2026-05-01';
  return 'closed';
exception when others then
  return sqlerrm;
end;
$$;

do $$
declare
  v_org constant uuid := '12490000-0000-4000-8000-000000000013';
  v_stays uuid := pg_temp.person('Stays', '2020-01-01', p_org => '12490000-0000-4000-8000-000000000013');
  v_repaired uuid := pg_temp.person('Repaired', '2026-07-06', p_org => '12490000-0000-4000-8000-000000000013');
  v_june text;
  v_may text;
  v_found text;
begin
  perform public.open_time_account(v_org, person, 0, '2026-05-01', 'Test-Eröffnung',
    '12490000-0000-4000-8000-000000000001', gen_random_uuid(), repeat('a', 64))
  from unnest(array[v_stays, v_repaired]) person;
  v_june := app_private.compute_p1_23_source_fingerprint(v_org, '2026-06-01', '2026-06-30');

  perform pg_temp.prepare('2026-05-01', array[v_stays], v_org);
  perform pg_temp.repair(v_repaired, '2020-01-01', '2026-05-15', v_org);
  perform pg_temp.assert_employment(v_repaired, '2026-07-06..- | 2020-01-01..2026-05-15', 'the repair');
  v_found := pg_temp.close_may();
  if v_found is distinct from 'stale_calculation' then raise exception 'May after a repair added a person: %', v_found; end if;

  perform pg_temp.prepare('2026-05-01', array[v_stays, v_repaired], v_org);
  perform pg_temp.repair(v_repaired, '2020-01-01', '2026-05-31', v_org);
  v_found := pg_temp.close_may();
  if v_found is distinct from 'stale_calculation' then raise exception 'May after a repair moved the last day: %', v_found; end if;

  -- A repair with the same days changes nothing, and the month between never held a row.
  v_may := app_private.compute_p1_23_source_fingerprint(v_org, '2026-05-01', '2026-05-31');
  perform pg_temp.repair(v_repaired, '2020-01-01', '2026-05-31', v_org);
  if app_private.compute_p1_23_source_fingerprint(v_org, '2026-05-01', '2026-05-31') is distinct from v_may then
    raise exception 'a repair with the same days changes the month''s fingerprint';
  end if;
  if app_private.compute_p1_23_source_fingerprint(v_org, '2026-06-01', '2026-06-30') is distinct from v_june then
    raise exception 'a month without an earlier employment has another fingerprint';
  end if;
  perform pg_temp.prepare('2026-05-01', array[v_stays, v_repaired], v_org);
  v_found := pg_temp.close_may();
  if v_found is distinct from 'closed' then raise exception 'May prepared after the repair: %', v_found; end if;
end;
$$;

-- Only the server reads the table, and only the step function writes it.
do $$
declare
  v_role text;
  v_privilege text;
begin
  if not (select relrowsecurity from pg_class where oid = 'public.employee_earlier_employments'::regclass) then
    raise exception 'row level security is off';
  end if;
  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    foreach v_privilege in array array['select', 'insert', 'update', 'delete', 'truncate'] loop
      if has_table_privilege(v_role, 'public.employee_earlier_employments', v_privilege)
        is distinct from (v_role = 'service_role' and v_privilege = 'select')
      then raise exception '% has the wrong % right', v_role, v_privilege; end if;
    end loop;
    if has_function_privilege(v_role, 'app_private.employee_records_employed_between(uuid, date, date)', 'execute') then
      raise exception '% may call the month''s population', v_role;
    end if;
  end loop;
end;
$$;

rollback;
