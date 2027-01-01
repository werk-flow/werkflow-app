-- A sickness report or an approved vacation for a closed month is recorded, the
-- month keeps its numbers, and read_closed_months_missing_absences names it
-- (migration 20271222120006_name_closed_months_an_absence_misses.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('10760000-0000-4000-8000-00000000000' || number)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'closed-months-' || number || '@example.test', '', now(), '{}',
  '{"first_name":"Max","last_name":"Mustermann"}', now(), now()
from generate_series(1, 6) as number;
insert into public.organizations (id, name, admin_id, unique_code) values
('10760000-0000-4000-8000-000000000010', 'Closed months cases', '10760000-0000-4000-8000-000000000001', 'CLMOCASE'),
('10760000-0000-4000-8000-000000000011', 'Closed months paths', '10760000-0000-4000-8000-000000000001', 'CLMOPATH'),
('10760000-0000-4000-8000-000000000012', 'Closed months foreign', '10760000-0000-4000-8000-000000000001', 'CLMOFORE');
insert into public.organization_members (organization_id, user_id, role) values
('10760000-0000-4000-8000-000000000010', '10760000-0000-4000-8000-000000000002', 'employee'),
('10760000-0000-4000-8000-000000000010', '10760000-0000-4000-8000-000000000003', 'employee'),
('10760000-0000-4000-8000-000000000010', '10760000-0000-4000-8000-000000000004', 'employee'),
('10760000-0000-4000-8000-000000000010', '10760000-0000-4000-8000-000000000005', 'employee'),
('10760000-0000-4000-8000-000000000011', '10760000-0000-4000-8000-000000000002', 'employee'),
('10760000-0000-4000-8000-000000000011', '10760000-0000-4000-8000-000000000006', 'employee');
update public.employee_records set entry_date = '2026-06-01'
where organization_id in ('10760000-0000-4000-8000-000000000010', '10760000-0000-4000-8000-000000000011');
-- This person starts after the closed months, so no period has a result for them.
update public.employee_records set entry_date = '2026-08-01'
where organization_id = '10760000-0000-4000-8000-000000000011' and user_id = '10760000-0000-4000-8000-000000000006';

create function pg_temp.record_of(p_org uuid, p_user integer) returns uuid language sql as $$
  select id from public.employee_records
  where organization_id = p_org and user_id = ('10760000-0000-4000-8000-00000000000' || p_user)::uuid
$$;

-- Prepares and closes one month with the given stored days, through the real functions.
create function pg_temp.close_month(p_org uuid, p_month date, p_days jsonb, p_policies jsonb default '{}')
returns void language plpgsql as $$
declare
  v_admin constant uuid := '10760000-0000-4000-8000-000000000001';
  v_end constant date := (p_month + interval '1 month' - interval '1 day')::date;
  v_results jsonb;
  v_daily jsonb;
  v_calculation uuid;
  v_period uuid;
begin
  select jsonb_agg(jsonb_build_object(
    'id', gen_random_uuid(), 'employee_record_id', account.employee_record_id,
    'policy_version_id', p_policies ->> account.employee_record_id::text,
    'previous_balance_minutes', 0, 'target_minutes', 0, 'source_seconds', 0, 'source_minutes', 0,
    'credited_minutes', 0, 'vacation_minutes', 0, 'sickness_minutes', 0, 'account_event_minutes', 0,
    'period_delta_minutes', 0, 'overtime_candidate_minutes', 0, 'closing_balance_minutes', 0,
    'authoritative_targets', true))
  into v_results from public.time_accounts account where account.organization_id = p_org;
  -- The day's minutes stand on its first row; a second activity carries zeros.
  select jsonb_agg(jsonb_build_object(
    'id', gen_random_uuid(), 'employee_result_id', result ->> 'id', 'employee_record_id', day ->> 'record',
    'local_date', day ->> 'date', 'activity_kind', activity, 'credit_percentage', 100,
    'source_seconds', 0, 'source_minutes', 0, 'credited_seconds', 0, 'credited_minutes', 0,
    'rounding_delta_seconds', 0,
    'target_minutes', case activity when 'work' then (day -> 'stored' ->> 0)::integer else 0 end,
    'vacation_minutes', case activity when 'work' then (day -> 'stored' ->> 1)::integer else 0 end,
    'sickness_minutes', case activity when 'work' then (day -> 'stored' ->> 2)::integer else 0 end,
    'night_minutes', 0, 'sunday_minutes', 0, 'public_holiday_minutes', 0))
  into v_daily from jsonb_array_elements(p_days) day
  join jsonb_array_elements(v_results) result on result ->> 'employee_record_id' = day ->> 'record'
  cross join unnest(array['work', 'internal_activity']) activity;
  v_calculation := public.prepare_time_period(v_admin, p_org, p_month, v_end,
    app_private.compute_p1_23_source_fingerprint(p_org, p_month, v_end),
    v_results, v_daily, '[]', '[]', gen_random_uuid(), repeat('c', 64));
  select period_id into strict v_period from public.time_period_calculations where id = v_calculation;
  perform public.close_time_period(v_admin, p_org, v_period, gen_random_uuid(), repeat('d', 64));
end $$;

-- One case per person and day of June 2026: what the preparation stored at the
-- close as [target, vacation, sickness], the absences that count now, and
-- whether the month is named. lib/time-accounts/absence-closed-months.test.ts
-- reads this table and runs it through the preparation. A month closed before
-- werk-flow/werkflow-planning#1535 holds the planned minutes of an absence on a
-- closure day; one closed after it holds none.
create temporary table month_cases on commit drop as
select value as item from jsonb_array_elements($cases$
[
  {"id": "no absence, still none", "person": "paid", "day": 1, "base": 480, "atClose": {}, "now": {}, "stored": [480, 0, 0], "named": false},
  {"id": "sickness reported after the close", "person": "paid", "day": 2, "base": 480, "atClose": {}, "now": {"sickness": "full"}, "stored": [480, 0, 0], "named": true},
  {"id": "vacation approved after the close", "person": "paid", "day": 3, "base": 480, "atClose": {}, "now": {"vacation": "full"}, "stored": [480, 0, 0], "named": true},
  {"id": "half a day of sickness after the close", "person": "paid", "day": 4, "base": 480, "atClose": {}, "now": {"sickness": "half_day"}, "stored": [480, 0, 0], "named": true},
  {"id": "vacation the month counts", "person": "paid", "day": 5, "base": 480, "atClose": {"vacation": "full"}, "now": {"vacation": "full"}, "stored": [0, 480, 0], "named": false},
  {"id": "counted vacation cancelled", "person": "paid", "day": 6, "base": 480, "atClose": {"vacation": "full"}, "now": {}, "stored": [0, 480, 0], "named": true},
  {"id": "sickness inside a counted vacation: vacation keeps the day", "person": "paid", "day": 7, "base": 480, "atClose": {"vacation": "full"}, "now": {"vacation": "full", "sickness": "full"}, "stored": [0, 480, 0], "named": false},
  {"id": "that vacation cancelled, the sickness stays", "person": "paid", "day": 8, "base": 480, "atClose": {"vacation": "full", "sickness": "full"}, "now": {"sickness": "full"}, "stored": [0, 480, 0], "named": true},
  {"id": "vacation approved over counted sickness", "person": "paid", "day": 9, "base": 480, "atClose": {"sickness": "full"}, "now": {"vacation": "full", "sickness": "full"}, "stored": [0, 0, 480], "named": true},
  {"id": "sickness the month counts", "person": "paid", "day": 10, "base": 480, "atClose": {"sickness": "full"}, "now": {"sickness": "full"}, "stored": [0, 0, 480], "named": false},
  {"id": "sickness inside a counted half day of vacation", "person": "paid", "day": 11, "base": 480, "atClose": {"vacation": "half_day"}, "now": {"vacation": "half_day", "sickness": "full"}, "stored": [240, 240, 0], "named": true},
  {"id": "that sickness cancelled again", "person": "paid", "day": 12, "base": 480, "atClose": {"vacation": "half_day", "sickness": "full"}, "now": {"vacation": "half_day"}, "stored": [0, 0, 480], "named": true},
  {"id": "a full day of sickness beats half a day of vacation", "person": "paid", "day": 13, "base": 480, "atClose": {"vacation": "half_day", "sickness": "full"}, "now": {"vacation": "half_day", "sickness": "full"}, "stored": [0, 0, 480], "named": false},
  {"id": "half a day of an odd target", "person": "paid", "day": 14, "base": 455, "atClose": {"sickness": "half_day"}, "now": {"sickness": "half_day"}, "stored": [228, 0, 227], "named": false},
  {"id": "half a day becomes a full one", "person": "paid", "day": 15, "base": 480, "atClose": {"sickness": "half_day"}, "now": {"sickness": "full"}, "stored": [240, 0, 240], "named": true},
  {"id": "a full day becomes half a day", "person": "paid", "day": 16, "base": 480, "atClose": {"sickness": "full"}, "now": {"sickness": "half_day"}, "stored": [0, 0, 480], "named": true},
  {"id": "half a day of sickness beside half a day of vacation", "person": "paid", "day": 17, "base": 480, "atClose": {"vacation": "half_day"}, "now": {"vacation": "half_day", "sickness": "half_day"}, "stored": [240, 240, 0], "named": false},
  {"id": "a day off", "person": "paid", "day": 18, "base": 0, "atClose": {}, "now": {"sickness": "full"}, "stored": [0, 0, 0], "named": false},
  {"id": "counted sickness cancelled on a closure day", "person": "paid", "day": 19, "base": 480, "closure": true, "closedBefore1535": true, "atClose": {"sickness": "full"}, "now": {}, "stored": [0, 0, 480], "named": true},
  {"id": "half a day of vacation on a school day: the school day keeps it", "person": "paid", "day": 20, "base": 480, "school": true, "atClose": {"vacation": "half_day"}, "now": {"vacation": "half_day"}, "stored": [0, 0, 0], "named": false},
  {"id": "counted vacation cancelled on a school day", "person": "paid", "day": 21, "base": 480, "school": true, "atClose": {"vacation": "full"}, "now": {}, "stored": [0, 480, 0], "named": true},
  {"id": "sickness reported for a closure day", "person": "paid", "day": 22, "base": 480, "closure": true, "atClose": {}, "now": {"sickness": "full"}, "stored": [0, 0, 0], "named": false},
  {"id": "sickness reported for a school day", "person": "paid", "day": 23, "base": 480, "school": true, "differsFromPreparation": "the stored day looks like a day off", "atClose": {}, "now": {"sickness": "full"}, "stored": [0, 0, 0], "named": false},
  {"id": "counted half day of sickness on a closure day", "person": "paid", "day": 24, "base": 480, "closure": true, "closedBefore1535": true, "differsFromPreparation": "the stored day looks like a full day", "atClose": {"sickness": "half_day"}, "now": {"sickness": "half_day"}, "stored": [0, 0, 480], "named": true},
  {"id": "counted vacation kept on a closure day", "person": "paid", "day": 25, "base": 480, "closure": true, "closedBefore1535": true, "atClose": {"vacation": "full"}, "now": {"vacation": "full"}, "stored": [0, 480, 0], "named": false},
  {"id": "vacation without minutes cancelled on a closure day", "person": "paid", "day": 26, "base": 480, "closure": true, "atClose": {"vacation": "full"}, "now": {}, "stored": [0, 0, 0], "named": false},
  {"id": "half a day of sickness without minutes on a closure day", "person": "paid", "day": 27, "base": 480, "closure": true, "atClose": {"sickness": "half_day"}, "now": {"sickness": "half_day"}, "stored": [0, 0, 0], "named": false},
  {"id": "informational vacation the month counts", "person": "informational", "day": 1, "base": 480, "informational": true, "atClose": {"vacation": "full"}, "now": {"vacation": "full"}, "stored": [480, 480, 0], "named": false},
  {"id": "informational half day the month counts", "person": "informational", "day": 2, "base": 480, "informational": true, "atClose": {"vacation": "half_day"}, "now": {"vacation": "half_day"}, "stored": [480, 240, 0], "named": false},
  {"id": "informational full day becomes half a day", "person": "informational", "day": 3, "base": 480, "informational": true, "atClose": {"vacation": "full"}, "now": {"vacation": "half_day"}, "stored": [480, 480, 0], "named": true},
  {"id": "informational half day becomes a full one", "person": "informational", "day": 4, "base": 480, "informational": true, "atClose": {"vacation": "half_day"}, "now": {"vacation": "full"}, "stored": [480, 240, 0], "named": true},
  {"id": "informational vacation approved after the close", "person": "informational", "day": 5, "base": 480, "informational": true, "atClose": {}, "now": {"vacation": "full"}, "stored": [480, 0, 0], "named": true},
  {"id": "informational half day of an odd target", "person": "informational", "day": 6, "base": 455, "informational": true, "atClose": {"sickness": "half_day"}, "now": {"sickness": "half_day"}, "stored": [455, 0, 227], "named": false},
  {"id": "half a day before the policy changed inside the month", "person": "policy_changed", "day": 10, "base": 480, "differsFromPreparation": "the stored day does not show its policy", "atClose": {"vacation": "half_day"}, "now": {"vacation": "half_day"}, "stored": [240, 240, 0], "named": true},
  {"id": "a full day before the policy changed inside the month", "person": "policy_changed", "day": 11, "base": 480, "atClose": {"vacation": "full"}, "now": {"vacation": "full"}, "stored": [0, 480, 0], "named": false},
  {"id": "a full day after the policy changed inside the month", "person": "policy_changed", "day": 20, "base": 480, "informational": true, "differsFromPreparation": "the stored day does not show its policy", "atClose": {"vacation": "full"}, "now": {"vacation": "full"}, "stored": [480, 480, 0], "named": true},
  {"id": "half a day before the assignment began inside the month", "person": "assignment_changed", "day": 10, "base": 480, "differsFromPreparation": "the stored day does not show its policy", "atClose": {"sickness": "half_day"}, "now": {"sickness": "half_day"}, "stored": [240, 0, 240], "named": true}
]
$cases$::jsonb);

do $$
declare
  v_org constant uuid := '10760000-0000-4000-8000-000000000010';
  v_admin constant uuid := '10760000-0000-4000-8000-000000000001';
  v_people jsonb;
  v_policy uuid;
  v_versions uuid[];
  v_case record;
  v_named boolean;
begin
  v_people := jsonb_build_object(
    'paid', pg_temp.record_of(v_org, 2), 'informational', pg_temp.record_of(v_org, 3),
    'policy_changed', pg_temp.record_of(v_org, 4), 'assignment_changed', pg_temp.record_of(v_org, 5));
  perform public.open_time_account(v_org, record.id, 0, '2026-06-01', 'Test-Eröffnung', v_admin,
    gen_random_uuid(), repeat('a', 64))
  from public.employee_records record where record.organization_id = v_org;

  -- One policy is informational all month, one from 16 June on.
  insert into public.time_account_policies (organization_id, name) values (v_org, 'Nachrichtlich')
  returning id into v_policy;
  insert into public.time_account_policy_versions (organization_id, policy_id, version, effective_from,
    vacation_treatment, sickness_treatment, operation_id, request_hash, confirmed_by)
  values (v_org, v_policy, 1, '2026-01-01', 'informational', 'informational', gen_random_uuid(),
    repeat('e', 64), v_admin)
  returning array[id] into v_versions;
  insert into public.time_account_policy_assignments (organization_id, employee_record_id, policy_id,
    valid_from, operation_id, request_hash, assigned_by, reason)
  values
    (v_org, (v_people ->> 'informational')::uuid, v_policy, '2026-01-01', gen_random_uuid(), repeat('f', 64), v_admin, 'Test'),
    (v_org, (v_people ->> 'assignment_changed')::uuid, v_policy, '2026-06-16', gen_random_uuid(), repeat('f', 64), v_admin, 'Test');
  insert into public.time_account_policies (organization_id, name) values (v_org, 'Ab Juni nachrichtlich')
  returning id into v_policy;
  insert into public.time_account_policy_versions (organization_id, policy_id, version, effective_from,
    vacation_treatment, sickness_treatment, operation_id, request_hash, confirmed_by)
  values (v_org, v_policy, 1, '2026-01-01', 'paid', 'paid', gen_random_uuid(), repeat('e', 64), v_admin);
  with changed as (
    insert into public.time_account_policy_versions (organization_id, policy_id, version, effective_from,
      vacation_treatment, sickness_treatment, operation_id, request_hash, confirmed_by)
    values (v_org, v_policy, 2, '2026-06-16', 'informational', 'informational', gen_random_uuid(),
      repeat('e', 64), v_admin)
    returning id
  ) select v_versions || changed.id into v_versions from changed;
  insert into public.time_account_policy_assignments (organization_id, employee_record_id, policy_id,
    valid_from, operation_id, request_hash, assigned_by, reason)
  values (v_org, (v_people ->> 'policy_changed')::uuid, v_policy, '2026-01-01', gen_random_uuid(),
    repeat('f', 64), v_admin, 'Test');

  update month_cases set item = item || jsonb_build_object(
    'record', v_people ->> (item ->> 'person'), 'date', date '2026-05-31' + (item ->> 'day')::integer);
  perform pg_temp.close_month(v_org, '2026-06-01', (select jsonb_agg(item) from month_cases),
    jsonb_build_object(v_people ->> 'informational', v_versions[1],
      v_people ->> 'assignment_changed', v_versions[1], v_people ->> 'policy_changed', v_versions[2]));

  insert into public.vacation_requests (organization_id, employee_record_id, start_date, end_date, day_portion, status)
  select v_org, (item ->> 'record')::uuid, (item ->> 'date')::date, (item ->> 'date')::date,
    item -> 'now' ->> 'vacation', 'approved'
  from month_cases where item -> 'now' ? 'vacation';
  insert into public.sickness_reports (organization_id, employee_record_id, start_date, end_date, day_portion)
  select v_org, (item ->> 'record')::uuid, (item ->> 'date')::date, (item ->> 'date')::date,
    item -> 'now' ->> 'sickness'
  from month_cases where item -> 'now' ? 'sickness';

  for v_case in
    select item ->> 'person' as person, item ->> 'id' as id, (item ->> 'record')::uuid as record,
      (item ->> 'date')::date as day, (item ->> 'named')::boolean as named
    from month_cases
  loop
    v_named := exists (
      select 1 from public.read_closed_months_missing_absences(v_org, array[v_case.record], v_case.day, v_case.day) month
      where month.period_start_date = '2026-06-01' and month.differing_dates = array[v_case.day]);
    if v_named is distinct from v_case.named then
      raise exception '% / %: named is %, not %', v_case.person, v_case.id, v_named, v_case.named;
    end if;
  end loop;

  -- A whole month in one call, for several people: one row for each person.
  if (select count(*) from public.read_closed_months_missing_absences(v_org,
      array(select value::uuid from jsonb_each_text(v_people)), '2026-06-01', '2026-06-30'))
    is distinct from (select count(distinct item ->> 'person') from month_cases where (item ->> 'named')::boolean)
  then
    raise exception 'a call for several people does not name each of them once';
  end if;

  -- Reopened, prepared and closed again with the absences that count now, the month stores what
  -- it stored before where neither the absence nor the rule for days off changed. The days the function cannot tell apart stay named,
  -- so a lasting hint asks the absence history too (lib/time-accounts/closed-months-missing-absences.ts).
  perform public.reopen_time_period(v_admin, v_org,
    (select id from public.time_periods where organization_id = v_org and period_start_date = '2026-06-01'),
    'Abwesenheiten nachtragen', gen_random_uuid(), repeat('b', 64));
  delete from month_cases where item -> 'atClose' <> item -> 'now' or item ? 'closedBefore1535';
  perform pg_temp.close_month(v_org, '2026-06-01', (select jsonb_agg(item) from month_cases),
    jsonb_build_object(v_people ->> 'informational', v_versions[1],
      v_people ->> 'assignment_changed', v_versions[1], v_people ->> 'policy_changed', v_versions[2]));
  for v_case in
    select item ->> 'id' as id, (item ->> 'record')::uuid as record, (item ->> 'date')::date as day,
      item ? 'differsFromPreparation' as undecided
    from month_cases
  loop
    v_named := exists (select 1
      from public.read_closed_months_missing_absences(v_org, array[v_case.record], v_case.day, v_case.day));
    if v_named is distinct from v_case.undecided then
      raise exception 'closed again / %: named is %, not %', v_case.id, v_named, v_case.undecided;
    end if;
  end loop;
end $$;

-- Every path that changes the days, in June and July, both closed.
create function pg_temp.weekdays(p_record uuid, p_month date, p_sick_from date, p_sick_to date)
returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('record', p_record, 'date', day::date, 'stored', case
    when extract(isodow from day) > 5 then '[0,0,0]'::jsonb
    when day::date between p_sick_from and p_sick_to then '[0,0,480]'::jsonb
    else '[480,0,0]'::jsonb end))
  from generate_series(p_month::timestamp, p_month + interval '1 month' - interval '1 day', interval '1 day') day
$$;
create function pg_temp.closed_state(p_org uuid) returns jsonb language sql as $$
  select jsonb_build_object(
    'periods', (select jsonb_agg(to_jsonb(row) order by row.id) from public.time_periods row where organization_id = p_org),
    'results', (select jsonb_agg(to_jsonb(row) order by row.id) from public.time_period_employee_results row where organization_id = p_org),
    'daily', (select jsonb_agg(to_jsonb(row) order by row.id) from public.time_period_daily_results row where organization_id = p_org),
    'accounts', (select jsonb_agg(to_jsonb(row) order by row.id) from public.time_accounts row where organization_id = p_org),
    'events', (select jsonb_agg(to_jsonb(row) order by row.id) from public.time_account_events row where organization_id = p_org))
$$;
create function pg_temp.expect_months(p_label text, p_expected text[]) returns void language plpgsql as $$
declare
  v_org constant uuid := '10760000-0000-4000-8000-000000000011';
  v_record constant uuid := pg_temp.record_of(v_org, 2);
  v_months text[];
begin
  -- The read runs with its caller's rights, so it is asked as the server asks it.
  set local role service_role;
  select coalesce(array_agg(month.period_start_date::text order by month.period_start_date), '{}') into v_months
  from public.read_closed_months_missing_absences(v_org, array[v_record], '2026-01-01', 'infinity') month;
  reset role;
  if v_months is distinct from p_expected then
    raise exception '%: the server names %, not %', p_label, v_months, p_expected;
  end if;
end $$;

do $$
declare
  v_org constant uuid := '10760000-0000-4000-8000-000000000011';
  v_foreign constant uuid := '10760000-0000-4000-8000-000000000012';
  v_admin constant uuid := '10760000-0000-4000-8000-000000000001';
  v_user constant uuid := '10760000-0000-4000-8000-000000000002';
  v_record constant uuid := pg_temp.record_of(v_org, 2);
  v_newcomer constant uuid := pg_temp.record_of(v_org, 6);
  v_before jsonb;
  v_report public.sickness_reports;
  v_request public.vacation_requests;
  v_june uuid;
  v_july uuid;
  v_locks integer;
begin
  perform public.open_time_account(v_org, record.id, 0, '2026-06-01', 'Test-Eröffnung', v_admin,
    gen_random_uuid(), repeat('a', 64))
  from public.employee_records record where record.organization_id = v_org and record.id <> v_newcomer;
  perform pg_temp.close_month(v_org, '2026-06-01', pg_temp.weekdays(v_record, '2026-06-01', null, null));
  perform pg_temp.close_month(v_org, '2026-07-01', pg_temp.weekdays(v_record, '2026-07-01', null, null));
  v_before := pg_temp.closed_state(v_org);
  perform pg_temp.expect_months('without an absence', '{}');

  -- The person reports, the office corrects, and the report ends and is cancelled.
  v_report := public.create_sickness_report(v_user, v_org, v_record, 'krankheit', '2026-06-30', '2026-07-02', 'full', false, true);
  perform pg_temp.expect_months('a self-report over the end of June', '{2026-06-01,2026-07-01}');
  v_report := public.end_sickness_report(v_user, v_org, v_report.id, '2026-06-30');
  perform pg_temp.expect_months('the report ends in June', '{2026-06-01}');
  v_report := public.correct_sickness_report(v_admin, v_org, v_report.id, 'krankheit', '2026-07-01', '2026-07-02', 'full', 'Attest');
  perform pg_temp.expect_months('the report moves to July', '{2026-07-01}');
  v_report := public.correct_sickness_report(v_admin, v_org, v_report.id, 'krankheit', '2026-06-27', '2026-06-28', 'full', 'Attest');
  perform pg_temp.expect_months('the report covers a weekend', '{}');
  v_report := public.correct_sickness_report(v_admin, v_org, v_report.id, 'krankheit', '2026-06-29', null, 'full', 'Attest');
  perform pg_temp.expect_months('the report has no end', '{2026-06-01,2026-07-01}');
  perform public.cancel_sickness_report(v_admin, v_org, v_report.id, 'Irrtum');
  perform pg_temp.expect_months('a report no month counted is cancelled', '{}');
  v_report := public.create_sickness_report(v_admin, v_org, v_record, 'krankheit', '2026-08-03', null, 'full', false, false);
  perform pg_temp.expect_months('the office reports days after the closed months', '{}');
  perform public.cancel_sickness_report(v_admin, v_org, v_report.id, 'Irrtum');

  -- Vacation counts from its approval to its cancellation.
  v_request := public.create_vacation_request(v_user, v_org, v_record, '2026-06-29', '2026-06-30', 'full', null, null);
  perform pg_temp.expect_months('a pending request', '{}');
  perform public.decide_vacation_request(v_admin, v_org, v_request.id, 'reject', 'Nein', null);
  perform pg_temp.expect_months('a rejected request', '{}');
  v_request := public.create_vacation_request(v_user, v_org, v_record, '2026-06-29', '2026-06-30', 'full', null, null);
  perform public.decide_vacation_request(v_admin, v_org, v_request.id, 'approve', null, '{"2026":2}');
  perform pg_temp.expect_months('an approved request', '{2026-06-01}');

  -- Only the organization that owns the person reads the person's months.
  if exists (select 1 from public.read_closed_months_missing_absences(v_foreign, array[v_record], '2026-01-01', 'infinity'))
    or exists (select 1 from public.read_closed_months_missing_absences(v_org,
      array[pg_temp.record_of(v_foreign, 1)], '2026-01-01', 'infinity'))
  then
    raise exception 'a month of another organization is named';
  end if;
  perform public.cancel_approved_vacation_request(v_admin, v_org, v_request.id, 'Irrtum');
  perform pg_temp.expect_months('the approved vacation is cancelled', '{}');
  if pg_temp.closed_state(v_org) is distinct from v_before then
    raise exception 'an absence changed a closed month or an account';
  end if;

  -- A reopened month is not named; closed again with the report it counts it,
  -- and then the cancellation is what it misses.
  v_report := public.create_sickness_report(v_admin, v_org, v_record, 'krankheit', '2026-06-29', '2026-06-30', 'full', false, false);
  select id into strict v_june from public.time_periods where organization_id = v_org and period_start_date = '2026-06-01';
  select id into strict v_july from public.time_periods where organization_id = v_org and period_start_date = '2026-07-01';
  perform public.reopen_time_period(v_admin, v_org, v_july, 'Nachtrag', gen_random_uuid(), repeat('1', 64));
  perform pg_temp.expect_months('July is reopened', '{2026-06-01}');
  perform public.reopen_time_period(v_admin, v_org, v_june, 'Nachtrag', gen_random_uuid(), repeat('2', 64));
  perform pg_temp.expect_months('June is reopened', '{}');
  perform pg_temp.close_month(v_org, '2026-06-01', pg_temp.weekdays(v_record, '2026-06-01', '2026-06-29', '2026-06-30'));
  perform pg_temp.expect_months('June is closed with the report', '{}');
  perform public.cancel_sickness_report(v_admin, v_org, v_report.id, 'Irrtum');
  perform pg_temp.expect_months('the counted report is cancelled', '{2026-06-01}');

  -- Only a write that changes the days that count holds its months. This
  -- organization has no period row and no earlier write here.
  select count(*) into v_locks from pg_locks where pid = pg_backend_pid() and locktype = 'advisory';
  insert into public.vacation_requests (organization_id, employee_record_id, start_date, end_date)
  values (v_foreign, pg_temp.record_of(v_foreign, 1), '2026-09-01', '2026-09-02')
  returning * into v_request;
  if (select count(*) from pg_locks where pid = pg_backend_pid() and locktype = 'advisory') is distinct from v_locks then
    raise exception 'a pending request holds its month';
  end if;
  update public.vacation_requests set status = 'approved' where id = v_request.id;
  if (select count(*) from pg_locks where pid = pg_backend_pid() and locktype = 'advisory') is distinct from v_locks + 1 then
    raise exception 'an approved vacation does not hold its month';
  end if;

  -- Deleting a person without results, or the whole organization, still removes their absences.
  perform public.create_sickness_report(v_admin, v_org, v_newcomer, 'krankheit', '2026-08-03', '2026-08-04', 'full', false, false);
  delete from public.employee_records where id = v_newcomer;
  if exists (select 1 from public.sickness_reports where organization_id = v_org and employee_record_id = v_newcomer) then
    raise exception 'the deleted person keeps a sickness report';
  end if;
  delete from public.organizations where id = v_org;
  if exists (select 1 from public.vacation_requests where organization_id = v_org) then
    raise exception 'the deleted organization keeps a vacation request';
  end if;
end $$;

-- The history of the absences, read for the lasting hint: only changes the
-- current close of a month they can touch did not count (migration
-- 20271222120017_read_absence_changes_after_a_close.sql). June is prepared and
-- closed twice in this transaction, so its preparation is now(); its close is
-- moved half a minute later, as a quick office closes it.
set local session_replication_role = replica;
update public.time_period_close_versions set closed_at = now() + interval '30 seconds'
where organization_id = '10760000-0000-4000-8000-000000000010';
set local session_replication_role = origin;
do $$
declare
  v_org constant uuid := '10760000-0000-4000-8000-000000000010';
  v_foreign constant uuid := '10760000-0000-4000-8000-000000000012';
  v_admin constant uuid := '10760000-0000-4000-8000-000000000001';
  v_record constant uuid := pg_temp.record_of(v_org, 2);
  v_report uuid;
  v_request uuid;
  v_foreign_report uuid;
  v_read text[];
  v_expected text[];
begin
  insert into public.sickness_reports (organization_id, employee_record_id, start_date, end_date, status)
  values (v_org, v_record, '2026-06-10', '2026-06-10', 'cancelled') returning id into v_report;
  insert into public.vacation_requests (organization_id, employee_record_id, start_date, end_date, status)
  values (v_org, v_record, '2026-06-10', '2026-06-10', 'cancelled') returning id into v_request;
  insert into public.sickness_reports (organization_id, employee_record_id, start_date, end_date, status)
  values (v_foreign, pg_temp.record_of(v_foreign, 1), '2026-06-10', '2026-06-10', 'cancelled')
  returning id into v_foreign_report;

  create temporary table change_cases on commit drop as
  select * from (values
    ('a report after the close', 'sickness', 'reported', '{"start_date":"2026-06-10","end_date":"2026-06-10"}', interval '1 day', true),
    ('a report without an end', 'sickness', 'reported', '{"start_date":"2026-05-10","end_date":null}', interval '1 day', true),
    ('a cancelled report', 'sickness', 'cancelled', '{"start_date":"2026-06-10","end_date":"2026-06-10"}', interval '1 day', true),
    ('a report moved out of June', 'sickness', 'corrected',
      '{"before":{"start_date":"2026-06-30","end_date":"2026-06-30"},"after":{"start_date":"2026-08-01","end_date":null}}', interval '1 day', true),
    ('a report moved after June', 'sickness', 'corrected',
      '{"before":{"start_date":"2026-07-01","end_date":"2026-07-02"},"after":{"start_date":"2026-07-03","end_date":null}}', interval '1 day', false),
    ('an open report ended in June', 'sickness', 'ended', '{"before":{"end_date":null},"after":{"end_date":"2026-06-09"}}', interval '1 day', true),
    ('an open report ended after June', 'sickness', 'ended', '{"before":{"end_date":null},"after":{"end_date":"2026-07-01"}}', interval '1 day', false),
    ('a change without its days', 'sickness', 'corrected', '{}', interval '1 day', true),
    ('a change that lost its end', 'sickness', 'reported', '{"start_date":"2026-08-01"}', interval '1 day', true),
    ('a change with one side', 'sickness', 'corrected', '{"before":{"start_date":"2026-08-01","end_date":null}}', interval '1 day', true),
    ('a change that lost its first start', 'sickness', 'corrected',
      '{"before":{"end_date":"2026-07-10","day_portion":"full"},"after":{"start_date":"2026-07-12","end_date":"2026-07-12","day_portion":"full"}}', interval '1 day', true),
    ('a change that lost both starts', 'sickness', 'corrected',
      '{"before":{"end_date":"2026-07-10","day_portion":"full"},"after":{"end_date":"2026-07-12","day_portion":"full"}}', interval '1 day', true),
    ('a change with a day that is none', 'sickness', 'reported', '{"start_date":"2026-08-41","end_date":"2026-08-42"}', interval '1 day', true),
    ('a certificate', 'sickness', 'evidence_updated', '{}', interval '1 day', false),
    ('a report before June', 'sickness', 'reported', '{"start_date":"2026-05-30","end_date":"2026-05-31"}', interval '1 day', false),
    ('a report that waited for the close', 'sickness', 'reported', '{"start_date":"2026-06-10","end_date":"2026-06-10"}', interval '29 seconds', true),
    ('a report the close counted, a second before the preparation', 'sickness', 'reported', '{"start_date":"2026-06-10","end_date":"2026-06-10"}', interval '-1 second', false),
    ('an approved vacation', 'vacation', 'approved', '{"start_date":"2026-06-30","end_date":"2026-07-03"}', interval '1 day', true),
    ('a cancelled vacation', 'vacation', 'cancelled', '{"start_date":"2026-05-28","end_date":"2026-06-01"}', interval '1 day', true),
    ('a vacation after June', 'vacation', 'approved', '{"start_date":"2026-07-01","end_date":"2026-07-03"}', interval '1 day', false),
    ('a requested vacation', 'vacation', 'requested', '{"start_date":"2026-06-10","end_date":"2026-06-10"}', interval '1 day', false),
    ('a vacation the close counted', 'vacation', 'approved', '{"start_date":"2026-06-10","end_date":"2026-06-10"}', interval '-1 second', false)
  ) as change (label, source, event_type, payload, after_preparation, expected);

  insert into public.sickness_report_events (organization_id, sickness_report_id, employee_record_id,
    event_type, event_payload, created_by, created_at)
  select v_org, v_report, v_record, event_type, payload::jsonb || jsonb_build_object('label', label), v_admin, now() + after_preparation
  from change_cases where source = 'sickness';
  insert into public.vacation_request_events (organization_id, vacation_request_id, employee_record_id,
    event_type, event_payload, created_by, created_at)
  select v_org, v_request, v_record, event_type, payload::jsonb || jsonb_build_object('label', label), v_admin, now() + after_preparation
  from change_cases where source = 'vacation';
  insert into public.sickness_report_events (organization_id, sickness_report_id, employee_record_id,
    event_type, event_payload, created_by, created_at)
  values (v_foreign, v_foreign_report, pg_temp.record_of(v_foreign, 1), 'reported',
    '{"start_date":"2026-06-10","end_date":"2026-06-10","label":"another organization"}', v_admin, now() + interval '1 day');

  -- The history of years: absences of June recorded before its close, and later ones after it.
  insert into public.sickness_report_events (organization_id, sickness_report_id, employee_record_id,
    event_type, event_payload, created_by, created_at)
  select v_org, v_report, v_record, 'reported',
    case when number % 2 = 0 then '{"start_date":"2026-06-10","end_date":"2026-06-11","label":"ordinary"}'::jsonb
      else '{"start_date":"2026-07-10","end_date":null,"label":"ordinary"}' end,
    v_admin, now() + number * case when number % 2 = 0 then interval '-1 hour' else interval '1 hour' end
  from generate_series(1, 5000) number;

  set local role service_role;
  select array_agg(event_payload ->> 'label' order by event_payload ->> 'label') into v_read
  from public.read_absence_changes_after_close(v_org, '2026-01-01', 'infinity') change
  where change.period_start_date = '2026-06-01' and change.employee_record_id = v_record;
  reset role;
  select array_agg(label order by label) into v_expected from change_cases where expected;
  if v_read is distinct from v_expected then
    raise exception 'the changes after the close are %, not %', v_read, v_expected;
  end if;
  if (select count(*) from public.read_absence_changes_after_close(v_org, '2026-01-01', 'infinity'))
    is distinct from cardinality(v_expected)
    or exists (select 1 from public.read_absence_changes_after_close(v_org, '2026-07-01', 'infinity'))
    or exists (select 1 from public.read_absence_changes_after_close(v_foreign, '2026-01-01', 'infinity'))
  then
    raise exception 'a month that was not asked for, or that is not closed, has changes';
  end if;

  perform public.reopen_time_period(v_admin, v_org,
    (select id from public.time_periods where organization_id = v_org and period_start_date = '2026-06-01'),
    'Abwesenheiten nachtragen', gen_random_uuid(), repeat('9', 64));
  if exists (select 1 from public.read_absence_changes_after_close(v_org, '2026-01-01', 'infinity')) then
    raise exception 'a reopened month has changes after its close';
  end if;
end $$;

do $$
begin
  if has_function_privilege('anon', 'public.read_closed_months_missing_absences(uuid, uuid[], date, date)', 'execute')
    or has_function_privilege('authenticated', 'public.read_closed_months_missing_absences(uuid, uuid[], date, date)', 'execute')
    or not has_function_privilege('service_role', 'public.read_closed_months_missing_absences(uuid, uuid[], date, date)', 'execute')
    or has_function_privilege('anon', 'public.read_absence_changes_after_close(uuid, date, date)', 'execute')
    or has_function_privilege('authenticated', 'public.read_absence_changes_after_close(uuid, date, date)', 'execute')
    or not has_function_privilege('service_role', 'public.read_absence_changes_after_close(uuid, date, date)', 'execute')
    or has_function_privilege('service_role', 'app_private.hold_time_periods(uuid, date, date, boolean)', 'execute')
    or has_function_privilege('authenticated', 'app_private.hold_time_periods(uuid, date, date, boolean)', 'execute')
  then
    raise exception 'only the server may ask for the closed months and their late changes, and no API role may hold them';
  end if;
end $$;

rollback;
