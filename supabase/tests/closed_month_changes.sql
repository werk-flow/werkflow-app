-- What changed for a person after a month was closed without it, and what the
-- month stored (migration 20271222120026_read_changes_after_a_close.sql). The
-- cases run the functions the app calls, so they hold the payloads those write.
-- June and July 2026 are closed. Everything runs in one transaction, so a change
-- stands at the time of the preparation, which already counts as after it.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('11550000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'month-changes@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code) values
('11550000-0000-4000-8000-000000000010', 'Month changes', '11550000-0000-4000-8000-000000000001', 'MOCHANGE'),
('11550000-0000-4000-8000-000000000011', 'Month changes foreign', '11550000-0000-4000-8000-000000000001', 'MOCHFORE');

create function pg_temp.person(p_name text, p_entry date default null, p_exit date default null,
  p_org uuid default '11550000-0000-4000-8000-000000000010')
returns uuid language sql as $$
  insert into public.employee_records (organization_id, last_name, entry_date, exit_date)
  values (p_org, p_name, p_entry, p_exit) returning id
$$;

-- A Wochenplan that stood before the months were closed: eight hours on each weekday.
create function pg_temp.plan(p_record uuid, p_from date) returns uuid language sql as $$
  insert into public.work_schedules (organization_id, employee_record_id, valid_from, monday_minutes,
    tuesday_minutes, wednesday_minutes, thursday_minutes, friday_minutes, saturday_minutes, sunday_minutes)
  values ('11550000-0000-4000-8000-000000000010', p_record, p_from, 480, 480, 480, 480, 480, 0, 0)
  returning id
$$;

create function pg_temp.step(p_record uuid, p_kind public.personnel_employment_transition_kind, p_on date,
  p_version bigint default 0)
returns uuid language sql as $$
  select public.set_personnel_employment_transition('11550000-0000-4000-8000-000000000001',
    '11550000-0000-4000-8000-000000000010', p_record, p_version, p_kind, p_on, 'Nachtrag', '[]',
    gen_random_uuid(), repeat('f', 64))
$$;

create temporary table people on commit drop as
select pg_temp.person('Stored', '2026-01-01') as stored;

create temporary table expected (
  person text not null, month date not null, cause text not null, change jsonb not null
) on commit drop;

do $$
declare
  v_admin constant uuid := '11550000-0000-4000-8000-000000000001';
  v_org constant uuid := '11550000-0000-4000-8000-000000000010';
  v_foreign constant uuid := '11550000-0000-4000-8000-000000000011';
  v_june constant date := '2026-06-01';
  v_july constant date := '2026-07-01';
  v_week constant integer[] := array[480, 480, 480, 480, 480, 0, 0];
  v_stored uuid := (select stored from people);
  v_result uuid;
  v_calculation uuid;
  v_month date;
  v_end date;
  v_record uuid;
  v_plan uuid;
  v_report uuid;
  v_days record;
  v_wrong text;
begin
  -- The Wochenplan before each case, so the close counts it.
  v_record := pg_temp.person('Followed plan');
  perform pg_temp.plan(v_record, '2026-07-01');
  v_record := pg_temp.person('Moved plan');
  perform pg_temp.plan(v_record, '2026-06-15');
  v_record := pg_temp.person('Deleted plan');
  perform pg_temp.plan(v_record, '2026-07-01');

  -- Everyone so far is employed in both months, so each needs an account and a result. The admin's
  -- own record starts today.
  perform public.open_time_account(v_org, record.id, 0, v_june, 'Test-Eröffnung', v_admin,
    gen_random_uuid(), repeat('a', 64))
  from public.employee_records record where record.organization_id = v_org and record.user_id is null;

  foreach v_month in array array[v_june, v_july] loop
    v_end := (v_month + interval '1 month' - interval '1 day')::date;
    v_result := gen_random_uuid();
    -- The minutes of a day stand on its first row; a second activity carries zeros.
    v_calculation := public.prepare_time_period(v_admin, v_org, v_month, v_end,
      app_private.compute_p1_23_source_fingerprint(v_org, v_month, v_end),
      (select jsonb_agg(jsonb_build_object(
        'id', case when account.employee_record_id = v_stored then v_result else gen_random_uuid() end,
        'employee_record_id', account.employee_record_id, 'policy_version_id', null,
        'previous_balance_minutes', 0, 'target_minutes', 0, 'source_seconds', 0, 'source_minutes', 0,
        'credited_minutes', 0, 'vacation_minutes', 0, 'sickness_minutes', 0, 'account_event_minutes', 0,
        'period_delta_minutes', 0, 'overtime_candidate_minutes', 0, 'closing_balance_minutes', 0,
        'authoritative_targets', true))
        from public.time_accounts account where account.organization_id = v_org),
      (select jsonb_agg(jsonb_build_object(
        'id', gen_random_uuid(), 'employee_result_id', v_result, 'employee_record_id', v_stored,
        'local_date', v_month + day.number, 'activity_kind', day.activity, 'credit_percentage', 100,
        'source_seconds', 0, 'source_minutes', 0, 'credited_seconds', 0, 'credited_minutes', 0,
        'rounding_delta_seconds', 0, 'target_minutes', day.target, 'vacation_minutes', day.vacation,
        'sickness_minutes', day.sickness, 'night_minutes', 0, 'sunday_minutes', 0, 'public_holiday_minutes', 0))
        from (values
          (2, 'work', 0, 0, 480), (0, 'work', 480, 0, 0), (0, 'internal_activity', 0, 0, 0), (1, 'work', 240, 240, 0)
        ) day(number, activity, target, vacation, sickness)),
      '[]', '[]', gen_random_uuid(), repeat('c', 64));
    perform public.close_time_period(v_admin, v_org, calculation.period_id, gen_random_uuid(), repeat('d', 64))
    from public.time_period_calculations calculation where calculation.id = v_calculation;
  end loop;

  -- The Wochenplan.
  v_record := pg_temp.person('New plan');
  perform public.add_work_schedule(v_admin, v_org, v_record, '2026-06-15', v_week, null);

  select id into strict v_record from public.employee_records where organization_id = v_org and last_name = 'Followed plan';
  perform public.add_work_schedule(v_admin, v_org, v_record, '2026-06-01', v_week, null);

  perform public.add_work_schedule(v_admin, v_org, pg_temp.person('Later plan'), '2026-08-01', v_week, null);

  select schedule.id into strict v_plan from public.work_schedules schedule
  join public.employee_records record on record.id = schedule.employee_record_id
  where record.organization_id = v_org and record.last_name = 'Moved plan';
  perform public.update_work_schedule(v_admin, v_org, v_plan, '2026-07-06', v_week, null);

  select schedule.id into strict v_plan from public.work_schedules schedule
  join public.employee_records record on record.id = schedule.employee_record_id
  where record.organization_id = v_org and record.last_name = 'Deleted plan';
  perform public.delete_work_schedule(v_admin, v_org, v_plan);

  -- Each keeps the entry the history holds, for the months from the plan's earliest start on.
  insert into expected
  select item.person, month, 'schedule', event.event_payload
  from (values
    ('New plan', array[v_june, v_july]), ('Followed plan', array[v_june, v_july]),
    ('Moved plan', array[v_june, v_july]), ('Deleted plan', array[v_july])
  ) item(person, months)
  join public.employee_records record on record.organization_id = v_org and record.last_name = item.person
  join public.employee_record_events event on event.employee_record_id = record.id
  cross join unnest(item.months) month;

  -- The entry and exit dates in the master data.
  perform public.create_employee_record(v_admin, v_org, null, 'New record', null, '2026-07-10', null);
  perform public.create_employee_record(v_admin, v_org, null, 'New record without entry', null, null, null);
  v_record := public.create_employee_record(v_admin, v_org, null, 'New record, entry added', null, null, null);
  perform public.update_employee_master_data(v_admin, v_org, v_record, '{"entry_date":"2026-06-10"}');
  perform public.update_employee_master_data(v_admin, v_org,
    pg_temp.person('Entry moved', '2026-06-01'), '{"entry_date":"2026-06-10"}');
  perform public.update_employee_master_data(v_admin, v_org,
    pg_temp.person('Entry added'), '{"entry_date":"2026-06-10"}');
  perform public.update_employee_master_data(v_admin, v_org,
    pg_temp.person('Exit added', '2026-01-01'), '{"exit_date":"2026-06-15"}');
  perform public.update_employee_master_data(v_admin, v_org,
    pg_temp.person('Exit moved', '2026-01-01', '2026-06-15'), '{"exit_date":"2026-07-15"}');
  perform public.update_employee_master_data(v_admin, v_org, pg_temp.person('Other field'), '{"city":"Musterstadt"}');

  -- The employment steps.
  perform pg_temp.step(pg_temp.person('Exit', '2026-01-01'), 'exit', '2026-06-15');
  perform pg_temp.step(pg_temp.person('Later exit', '2026-01-01', '2026-06-15'), 'exit', '2026-06-24');
  perform pg_temp.step(pg_temp.person('Earlier exit', '2026-01-01', '2026-06-24'), 'exit', '2026-06-15');
  perform pg_temp.step(pg_temp.person('Exit planned', '2026-01-01'), 'plan_exit', '2999-01-01');
  perform pg_temp.step(pg_temp.person('Exit planned over an exit', '2026-01-01', '2026-06-15'), 'plan_exit', '2999-01-01');
  perform pg_temp.step(pg_temp.person('Comeback', '2026-01-01', '2026-05-31'), 'start', '2026-07-06');
  perform pg_temp.step(pg_temp.person('Reactivated', '2026-01-01', '2026-05-31'), 'reactivate', '2026-07-06');
  perform pg_temp.step(pg_temp.person('Exit withdrawn', '2026-01-01', '2026-06-15'), 'reverse', '2026-07-06');
  perform pg_temp.step(pg_temp.person('Exit withdrawn, no entry', null, '2026-06-15'), 'reverse', '2026-07-06');
  perform pg_temp.step(pg_temp.person('Exit after a comeback withdrawn', '2026-07-06', '2026-07-20'), 'reverse', '2026-07-21');
  v_record := pg_temp.person('Comeback plan withdrawn', '2026-01-01', '2026-06-15');
  perform pg_temp.step(v_record, 'plan_start', '2999-01-01');
  perform pg_temp.step(v_record, 'cancel_scheduled', '2026-07-06', 1);
  perform pg_temp.step(pg_temp.person('Inactive', '2026-01-01'), 'mark_inactive', '2026-06-15');

  -- The contract decides no target of a closed month.
  perform public.add_employment_condition(v_admin, v_org, pg_temp.person('Contract'), '2026-06-01', 'vollzeit', 40, 30, null);

  -- The first entry of a plan after a close says what the plan was, so a person's entries come oldest first.
  v_record := pg_temp.person('Plan corrected again');
  insert into public.employee_record_events (organization_id, employee_record_id, event_type, event_payload, created_by, created_at)
  select v_org, v_record, 'schedule_updated',
    jsonb_build_object('before', jsonb_build_object('valid_from', '2026-07-01'), 'after', jsonb_build_object('valid_from', '2026-07-01'), 'place', place),
    v_admin, now() + place * interval '1 second'
  from unnest(array[2, 1, 3]) place;
  insert into expected
  select 'Plan corrected again', v_july, 'schedule', event.event_payload
  from public.employee_record_events event where event.employee_record_id = v_record;
  if (select array_agg((change.change ->> 'place')::integer) from public.read_changes_after_close(v_org, v_july, '2026-07-31') change
      where change.employee_record_id = v_record) is distinct from array[1, 2, 3]
  then
    raise exception 'the entries of a plan do not come oldest first';
  end if;

  -- Entries no function above writes: around the preparation, unreadable, and of another organization.
  insert into public.employee_record_events (organization_id, employee_record_id, event_type, event_payload, created_by, created_at)
  values
    (v_org, pg_temp.person('Counted removal'), 'membership_removed', '{"exit_date":"2026-06-20"}', v_admin, now() - interval '1 second'),
    (v_org, pg_temp.person('Late removal'), 'membership_removed', '{"exit_date":"2026-06-20"}', v_admin, now() + interval '1 second'),
    (v_org, pg_temp.person('Unreadable plan'), 'schedule_added', '{"valid_from":"2026-06-41"}', v_admin, now()),
    (v_org, pg_temp.person('Unreadable exit'), 'employment_transition', '{"transitionKind":"exit","effectiveOn":"bald"}', v_admin, now()),
    (v_foreign, pg_temp.person('Foreign', p_org => v_foreign), 'membership_removed', '{"exit_date":"2026-06-20"}', v_admin, now());

  insert into expected
  select item.person, month, 'employment', jsonb_build_object('start_date', item.first_day, 'end_date', item.last_day)
  from (values
    ('New record', array[v_july], '2026-07-10', null),
    ('New record, entry added', array[v_june, v_july], '2026-06-10', null),
    ('New record, entry added', array[v_june], '0001-01-01', '2026-06-09'),
    ('Entry moved', array[v_june], '2026-06-01', '2026-06-09'),
    ('Entry added', array[v_june], '0001-01-01', '2026-06-09'),
    ('Exit added', array[v_june, v_july], '2026-06-16', null),
    ('Exit moved', array[v_june, v_july], '2026-06-16', '2026-07-15'),
    ('Exit', array[v_june, v_july], '2026-06-16', null),
    ('Later exit', array[v_june, v_july], '2026-06-16', null),
    ('Earlier exit', array[v_june, v_july], '2026-06-16', null),
    ('Exit planned over an exit', array[v_june, v_july], '2026-06-16', null),
    ('Comeback', array[v_july], '2026-07-06', null),
    ('Reactivated', array[v_july], '2026-07-06', null),
    ('Exit withdrawn', array[v_june, v_july], '2026-01-01', null),
    ('Exit withdrawn, no entry', array[v_june, v_july], '0001-01-01', null),
    ('Exit after a comeback withdrawn', array[v_july], '2026-07-06', null),
    ('Comeback plan withdrawn', array[v_june, v_july], '2026-01-01', null),
    ('Late removal', array[v_june, v_july], '2026-06-21', null),
    ('Unreadable exit', array[v_june, v_july], '0001-01-01', null)
  ) item(person, months, first_day, last_day)
  cross join unnest(item.months) month;
  insert into expected
  select 'Unreadable plan', month, 'schedule', '{"valid_from":"2026-06-41"}'::jsonb
  from unnest(array[v_june, v_july]) month;

  -- An absence comes with its own payload (closed_months_missing_absences.sql).
  v_record := pg_temp.person('Sick');
  insert into public.sickness_reports (organization_id, employee_record_id, start_date, end_date, status)
  values (v_org, v_record, '2026-06-10', '2026-06-10', 'cancelled') returning id into v_report;
  insert into public.sickness_report_events (organization_id, sickness_report_id, employee_record_id, event_type, event_payload, created_by)
  values (v_org, v_report, v_record, 'cancelled', '{"start_date":"2026-06-10","end_date":"2026-06-10","reason":"Irrtum"}', v_admin);
  insert into expected values ('Sick', v_june, 'absence', '{"start_date":"2026-06-10","end_date":"2026-06-10","reason":"Irrtum"}');

  create temporary table answered on commit drop as
  select record.last_name as person, change.period_start_date as month, change.cause, change.change
  from public.read_changes_after_close(v_org, '2026-01-01', 'infinity') change
  join public.employee_records record on record.id = change.employee_record_id;
  select string_agg(format('%s %s: %s %s %s', side, person, month, cause, change), E'\n') into v_wrong
  from (
    (select 'unexpected' as side, * from answered except all select 'unexpected', * from expected)
    union all
    (select 'missing', * from expected except all select 'missing', * from answered)
  ) difference;
  if v_wrong is not null then raise exception E'the changes after the close differ:\n%', v_wrong; end if;

  -- The server reads them with its own rights; one month and another organization alone.
  set local role service_role;
  if (select array_agg(distinct change.period_start_date) from public.read_changes_after_close(v_org, v_july, '2026-07-31') change)
      is distinct from array[v_july]
    or exists (select 1 from public.read_changes_after_close(v_foreign, '2026-01-01', 'infinity'))
  then
    raise exception 'a month that was not asked for, or another organization, has changes';
  end if;

  select * into strict v_days from public.read_closed_month_days(v_org, array[v_stored], v_june, '2026-06-30');
  if v_days.period_start_date is distinct from v_june
    or v_days.employee_record_id is distinct from v_stored
    or v_days.days is distinct from array['2026-06-01', '2026-06-02', '2026-06-03']::date[]
    or v_days.target_minutes is distinct from array[480, 240, 0]
    or v_days.vacation_minutes is distinct from array[0, 240, 0]
    or v_days.sickness_minutes is distinct from array[0, 0, 480]
  then
    raise exception 'June stored %', v_days;
  end if;
  if (select count(*) from public.read_closed_month_days(v_org, array[v_stored], v_june, 'infinity')) <> 2
    or exists (select 1 from public.read_closed_month_days(v_org, array[v_record], v_june, 'infinity'))
    or exists (select 1 from public.read_closed_month_days(v_foreign, array[v_stored], v_june, 'infinity'))
  then
    raise exception 'the stored days are not those of each asked month, person and organization';
  end if;
  reset role;

  -- A reopened month waits for its next close and names nothing.
  perform public.reopen_time_period(v_admin, v_org, period.id, 'Nachtrag', gen_random_uuid(), repeat('e', 64))
  from public.time_periods period where period.organization_id = v_org and period.period_start_date = v_july;
  if exists (select 1 from public.read_changes_after_close(v_org, v_july, '2026-07-31'))
    or exists (select 1 from public.read_closed_month_days(v_org, array[v_stored], v_july, '2026-07-31'))
  then
    raise exception 'a reopened month has changes after its close';
  end if;
end;
$$;

do $$
declare
  v_function text;
begin
  foreach v_function in array array[
    'public.read_changes_after_close(uuid, date, date)',
    'public.read_closed_month_days(uuid, uuid[], date, date)'
  ] loop
    if has_function_privilege('anon', v_function, 'execute')
      or has_function_privilege('authenticated', v_function, 'execute')
      or not has_function_privilege('service_role', v_function, 'execute')
    then
      raise exception 'only the server may call %', v_function;
    end if;
  end loop;
end;
$$;

rollback;
