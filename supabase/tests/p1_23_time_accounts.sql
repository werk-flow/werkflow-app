begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('23000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'p1-23-admin@example.test', '', now(), '{}',
 '{"first_name":"Admin","last_name":"P123"}', now(), now()),
('23000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'p1-23-employee@example.test', '', now(), '{}',
 '{"first_name":"Employee","last_name":"P123"}', now(), now()),
('23000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'p1-23-outsider@example.test', '', now(), '{}',
 '{"first_name":"Outsider","last_name":"P123"}', now(), now()),
('23000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'p1-23-buero@example.test', '', now(), '{}',
 '{"first_name":"Buero","last_name":"P123"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code)
values ('23000000-0000-0000-0000-000000000010', 'P1-23 SQL',
  '23000000-0000-0000-0000-000000000001', 'P123SQL');
insert into public.organization_members (organization_id, user_id, role)
values ('23000000-0000-0000-0000-000000000010',
  '23000000-0000-0000-0000-000000000002', 'employee');

-- Exercise the real trigger independently of unrelated correction prerequisites.
create temporary table correction_period_probe (
  organization_id uuid not null,
  before_snapshot jsonb not null,
  applied_snapshot jsonb not null
);
create trigger correction_period_probe_guard before insert on correction_period_probe
  for each row execute function app_private.guard_time_correction_closed_period();
grant insert on correction_period_probe to service_role;

-- Close and reopen check the order of an organization's periods, so both
-- take one organization-level advisory lock; a transaction holds it until it
-- ends. This reads whether the current transaction holds it.
create function pg_temp.holds_period_order_lock(p_organization_id uuid)
returns boolean language sql as $$
  select exists (
    select 1 from pg_locks held
    where held.locktype = 'advisory' and held.pid = pg_backend_pid()
      and held.granted and held.objsubid = 1
      and ((held.classid::bigint << 32) | held.objid::bigint)
        = hashtextextended(p_organization_id::text || ':p1-23-period-order', 0)
  );
$$;
grant execute on function pg_temp.holds_period_order_lock(uuid) to service_role;

create function pg_temp.assert_balance(p_account uuid, p_expected integer, p_step text)
returns void language plpgsql as $$
declare
  balance integer;
  booked bigint;
begin
  select current_balance_minutes into balance from public.time_accounts where id = p_account;
  select sum(minutes) into booked from public.time_account_events where account_id = p_account;
  if balance is distinct from p_expected or balance is distinct from booked then
    raise exception '%: current balance %, bookings %, expected %', p_step, balance, booked, p_expected;
  end if;
end;
$$;
grant execute on function pg_temp.assert_balance(uuid, integer, text) to service_role;

set local role service_role;

do $$
declare
  admin_employee_id uuid;
  employee_id uuid;
  admin_account_id uuid;
  employee_account_id uuid;
  source_fingerprint text;
  employee_results jsonb;
  daily_results jsonb;
  v_calculation_id uuid;
  replayed_calculation_id uuid;
  finding_id uuid;
  close_id uuid;
  replayed_close_id uuid;
  mapping_id uuid;
  export_id uuid;
  adjustment_id uuid;
  account_version_after_submit bigint;
  document_id uuid := '23000000-0000-0000-0000-000000000090';
  code_mappings jsonb;
  closing_kind text;
  closing_snapshot jsonb;
  period_version_before_decision bigint;
  decision_id uuid;
  replayed_decision_id uuid;
  decide_source text;
  july_period_id uuid;
  later_decision_finding_id uuid;
  order_probe_period_id uuid;
  order_source text;
begin
  select id into admin_employee_id from public.employee_records
    where organization_id = '23000000-0000-0000-0000-000000000010'
      and user_id = '23000000-0000-0000-0000-000000000001';
  select id into employee_id from public.employee_records
    where organization_id = '23000000-0000-0000-0000-000000000010'
      and user_id = '23000000-0000-0000-0000-000000000002';
  if admin_employee_id is null or employee_id is null then
    raise exception 'employee record prerequisite missing (admin %, employee %)',
      admin_employee_id, employee_id;
  end if;
  begin
    perform app_private.assert_p1_23_period_open(
      '23000000-0000-0000-0000-000000000010', null
    );
    raise exception 'null effective date was accepted';
  exception when others then
    if sqlerrm not like '%invalid_effective_date%' then raise; end if;
  end;
  update public.employee_records set entry_date = '2026-07-01'
    where id in (admin_employee_id, employee_id);

  admin_account_id := public.open_time_account(
    '23000000-0000-0000-0000-000000000010', admin_employee_id, 0, '2026-07-01',
    'Test-Eröffnung', '23000000-0000-0000-0000-000000000001',
    '23000000-0000-0000-0000-000000000020', repeat('a', 64));
  employee_account_id := public.open_time_account(
    '23000000-0000-0000-0000-000000000010', employee_id, 15, '2026-07-02',
    'Test-Eröffnung', '23000000-0000-0000-0000-000000000001',
    '23000000-0000-0000-0000-000000000021', repeat('b', 64));
  perform pg_temp.assert_balance(employee_account_id, 15, 'opening balance');

  perform public.correct_time_account_opening_date(
    '23000000-0000-0000-0000-000000000010', employee_account_id, '2026-07-01', 'Eintritt',
    '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000022', repeat('c', 64));
  perform pg_temp.assert_balance(employee_account_id, 15, 'opening date correction');

  -- A Büro member proposes and the Admin decides: a proposer never decides
  -- their own request (supabase/tests/time_account_approval_scope.sql).
  insert into public.organization_members (organization_id, user_id, role)
  values ('23000000-0000-0000-0000-000000000010', '23000000-0000-0000-0000-000000000004', 'buero');
  update public.employee_records set entry_date = '2026-08-01'
    where organization_id = '23000000-0000-0000-0000-000000000010'
      and user_id = '23000000-0000-0000-0000-000000000004';
  adjustment_id := public.submit_time_account_adjustment(
    '23000000-0000-0000-0000-000000000010', employee_account_id,
    (select version from public.time_accounts where id = employee_account_id),
    'manual_adjustment', 150, '2026-08-21', 'Nachtrag August',
    '23000000-0000-0000-0000-000000000004',
    '23000000-0000-0000-0000-000000000023', repeat('d', 64));
  perform public.decide_time_account_adjustment(
    '23000000-0000-0000-0000-000000000010', adjustment_id, 1, 'approved', 'Geprüft',
    '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000024');
  perform pg_temp.assert_balance(employee_account_id, 165, 'August approval');

  source_fingerprint := app_private.compute_p1_23_source_fingerprint(
    '23000000-0000-0000-0000-000000000010', '2026-07-01', '2026-07-31');
  insert into public.time_entries(
    user_id, organization_id, entry_type, timestamp, is_manual, status
  ) values (
    '23000000-0000-0000-0000-000000000002',
    '23000000-0000-0000-0000-000000000010',
    'clock_in', '2026-08-15 08:00:00+02', true, 'approved'
  );
  if source_fingerprint is distinct from app_private.compute_p1_23_source_fingerprint(
    '23000000-0000-0000-0000-000000000010', '2026-07-01', '2026-07-31'
  ) then raise exception 'future activity invalidated an earlier period'; end if;
  insert into public.organization_closure_days(
    id, organization_id, closure_date, label, created_by
  ) values (
    '23000000-0000-0000-0000-000000000029',
    '23000000-0000-0000-0000-000000000010',
    '2026-07-17', 'Betriebsruhe', '23000000-0000-0000-0000-000000000001'
  );
  if source_fingerprint = app_private.compute_p1_23_source_fingerprint(
    '23000000-0000-0000-0000-000000000010', '2026-07-01', '2026-07-31'
  ) then raise exception 'period closure-day change did not invalidate the calculation'; end if;
  delete from public.organization_closure_days
    where id = '23000000-0000-0000-0000-000000000029';
  if source_fingerprint is distinct from app_private.compute_p1_23_source_fingerprint(
    '23000000-0000-0000-0000-000000000010', '2026-07-01', '2026-07-31'
  ) then raise exception 'restored calendar did not restore the period fingerprint'; end if;
  employee_results := jsonb_build_array(
    jsonb_build_object(
      'id', '23000000-0000-0000-0000-000000000030',
      'employee_record_id', admin_employee_id, 'policy_version_id', null,
      'previous_balance_minutes', 0, 'target_minutes', 0, 'source_seconds', 0,
      'source_minutes', 0, 'credited_minutes', 0, 'vacation_minutes', 0,
      'sickness_minutes', 0, 'account_event_minutes', 0, 'period_delta_minutes', 0,
      'overtime_candidate_minutes', 0, 'closing_balance_minutes', 0,
      'authoritative_targets', false
    ),
    jsonb_build_object(
      'id', '23000000-0000-0000-0000-000000000031',
      'employee_record_id', employee_id, 'policy_version_id', null,
      'previous_balance_minutes', 0, 'target_minutes', 0, 'source_seconds', 3600,
      'source_minutes', 60, 'credited_minutes', 60, 'vacation_minutes', 0,
      'sickness_minutes', 0, 'account_event_minutes', 15, 'period_delta_minutes', 75,
      'overtime_candidate_minutes', 60, 'closing_balance_minutes', 75,
      'authoritative_targets', false
    )
  );
  daily_results := jsonb_build_array(jsonb_build_object(
    'id', '23000000-0000-0000-0000-000000000040',
    'employee_result_id', '23000000-0000-0000-0000-000000000031',
    'employee_record_id', employee_id, 'local_date', '2026-07-15',
    'activity_kind', 'work', 'travel_route', null, 'travel_role', null,
    'standby_context', null, 'credit_percentage', 100, 'source_seconds', 3600,
    'source_minutes', 60, 'credited_seconds', 3600, 'credited_minutes', 60,
    'rounding_delta_seconds', 0, 'target_minutes', 0, 'vacation_minutes', 0,
    'sickness_minutes', 0, 'night_minutes', 0, 'sunday_minutes', 0,
    'public_holiday_minutes', 0
  ));

  v_calculation_id := public.prepare_time_period(
    '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
    '2026-07-01', '2026-07-31', source_fingerprint, employee_results, daily_results,
    -- Two parts of one day from one correction, as buildTimePeriodPreparation names them.
    (select jsonb_agg(jsonb_build_object(
      'employee_result_id', '23000000-0000-0000-0000-000000000031',
      'daily_result_id', '23000000-0000-0000-0000-000000000040',
      'source_kind', 'correction_application', 'source_id', null,
      'source_key', '23000000-0000-0000-0000-000000000041:' || fact,
      'source_fingerprint', repeat('a', 64))) from unnest(array['start', 'resume']) fact),
    jsonb_build_array(jsonb_build_object(
      'employee_record_id', employee_id, 'local_date', null,
      'finding_kind', 'positive_overtime', 'severity', 'approval_required',
      'source_fingerprint', repeat('c', 64), 'explanation', '{"minutes":60}'::jsonb
    )), '23000000-0000-0000-0000-000000000050', repeat('d', 64));
  replayed_calculation_id := public.prepare_time_period(
    '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
    '2026-07-01', '2026-07-31', source_fingerprint, employee_results, daily_results, '[]', '[]',
    '23000000-0000-0000-0000-000000000050', repeat('d', 64));
  if v_calculation_id is distinct from replayed_calculation_id then raise exception 'prepare replay changed identity'; end if;
  if (select count(*) from public.time_period_result_sources
    where daily_result_id = '23000000-0000-0000-0000-000000000040') <> 2
  then raise exception 'two parts of a day from one correction were not both stored'; end if;

  begin
    perform public.prepare_time_period(
      '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
      '2026-07-01', '2026-07-31', source_fingerprint,
      jsonb_build_array(employee_results->0), '[]', '[]', '[]',
      '23000000-0000-0000-0000-000000000051', repeat('e', 64));
    raise exception 'incomplete workforce was accepted';
  exception when others then
    if sqlerrm not like '%incomplete_period_population%' then raise; end if;
  end;

  select finding.id into finding_id from public.time_period_findings finding
    where finding.calculation_id = v_calculation_id;
  begin
    perform public.close_time_period(
      '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
      (select period_id from public.time_period_calculations where id = v_calculation_id),
      '23000000-0000-0000-0000-000000000052', repeat('f', 64));
    raise exception 'unapproved overtime was closed';
  exception when others then
    if sqlerrm not like '%approval_required_finding%' then raise; end if;
  end;
  select period.version into period_version_before_decision
    from public.time_periods period
    join public.time_period_calculations calculation on calculation.period_id = period.id
    where calculation.id = v_calculation_id;
  decision_id := public.decide_time_period_finding(
    '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
    finding_id, 'approved', 'Geprüft', '23000000-0000-0000-0000-000000000053');
  -- The decision signals other sessions through the published period root;
  -- a replay of the same operation writes and signals nothing.
  replayed_decision_id := public.decide_time_period_finding(
    '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
    finding_id, 'approved', 'Geprüft', '23000000-0000-0000-0000-000000000053');
  if replayed_decision_id is distinct from decision_id
    or (select count(*) from public.time_period_finding_decisions
        where organization_id = '23000000-0000-0000-0000-000000000010'
          and operation_id = '23000000-0000-0000-0000-000000000053') <> 1
  then raise exception 'a replayed finding decision did not return the stored decision'; end if;
  -- A concurrent replay waits on the period lock, so it finds the stored
  -- decision only when the lookup runs after the lock.
  decide_source := pg_get_functiondef(
    'public.decide_time_period_finding(uuid,uuid,uuid,public.time_period_finding_decision,text,uuid)'::regprocedure);
  if strpos(decide_source, 'for update of period') = 0
    or strpos(decide_source, 'for update of period') > strpos(decide_source, 'operation_id = p_operation_id')
  then raise exception 'the finding decision replay lookup runs before the period lock'; end if;
  if (select period.version from public.time_periods period
      join public.time_period_calculations calculation on calculation.period_id = period.id
      where calculation.id = v_calculation_id) is distinct from period_version_before_decision + 1
  then raise exception 'a finding decision did not touch the published period root exactly once'; end if;
  if not exists (select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'time_periods')
  then raise exception 'the period root is not published'; end if;

  -- A close of one month and a reopen of the month before check the period
  -- order at the same moment. Both take the organization's period order lock,
  -- so the second waits for the first to commit and then sees its result.
  -- Each probe runs in a subtransaction that rolls back, which releases the
  -- lock, so the reopen probe proves that the reopen itself takes it.
  order_probe_period_id := (select period_id from public.time_period_calculations
    where id = v_calculation_id);
  if pg_temp.holds_period_order_lock('23000000-0000-0000-0000-000000000010')
    then raise exception 'the period order lock was held before the close probe'; end if;
  begin
    perform public.close_time_period(
      '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
      order_probe_period_id, '23000000-0000-0000-0000-0000000000a1', repeat('a', 64));
    if not pg_temp.holds_period_order_lock('23000000-0000-0000-0000-000000000010')
      then raise exception 'a period close does not take the organization period order lock'; end if;
    raise exception 'period_order_probe';
  exception when others then
    if sqlerrm <> 'period_order_probe' then raise; end if;
  end;
  if pg_temp.holds_period_order_lock('23000000-0000-0000-0000-000000000010')
    then raise exception 'the period order lock outlived the close probe'; end if;
  begin
    -- The base close takes no order lock; only the base allows that, so the
    -- probe runs it as the owner.
    set local role postgres;
    perform public.close_time_period_p1_23_base(
      '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
      order_probe_period_id, '23000000-0000-0000-0000-0000000000a2', repeat('a', 64));
    set local role service_role;
    if pg_temp.holds_period_order_lock('23000000-0000-0000-0000-000000000010')
      then raise exception 'the base close took the period order lock'; end if;
    perform public.reopen_time_period(
      '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
      order_probe_period_id, 'Probe', '23000000-0000-0000-0000-0000000000a3', repeat('a', 64));
    if not pg_temp.holds_period_order_lock('23000000-0000-0000-0000-000000000010')
      then raise exception 'a period reopen does not take the organization period order lock'; end if;
    raise exception 'period_order_probe';
  exception when others then
    if sqlerrm <> 'period_order_probe' then raise; end if;
  end;
  if current_user is distinct from 'service_role'
    then raise exception 'the reopen probe left the owner role active'; end if;
  -- The order lock comes before every period lock, so a close and a reopen
  -- cannot wait for each other's period lock while each holds its own.
  foreach order_source in array array[
    pg_get_functiondef('public.close_time_period(uuid,uuid,uuid,uuid,text)'::regprocedure),
    pg_get_functiondef('public.reopen_time_period(uuid,uuid,uuid,text,uuid,text)'::regprocedure)
  ] loop
    if strpos(order_source, ':p1-23-period-order') = 0
      or strpos(order_source, ':p1-23-period-order') > strpos(order_source, ':p1-23-period:')
    then raise exception 'a period close or reopen takes a period lock before the order lock'; end if;
  end loop;

  close_id := public.close_time_period(
    '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
    (select period_id from public.time_period_calculations where id = v_calculation_id),
    '23000000-0000-0000-0000-000000000054', repeat('1', 64));
  perform pg_temp.assert_balance(employee_account_id, 225, 'first July close with August booking');
  replayed_close_id := public.close_time_period(
    '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
    (select period_id from public.time_period_calculations where id = v_calculation_id),
    '23000000-0000-0000-0000-000000000054', repeat('1', 64));
  if close_id is distinct from replayed_close_id then raise exception 'close replay changed identity'; end if;
  perform pg_temp.assert_balance(employee_account_id, 225, 'July close replay');
  if (select closing_balance_total_minutes from public.time_period_close_versions where id = close_id)
      is distinct from 75 then raise exception 'July included an August booking'; end if;
  begin
    perform app_private.assert_p1_23_period_open(
      '23000000-0000-0000-0000-000000000010', '2026-07-15');
    raise exception 'closed effective date was accepted';
  exception when others then
    if sqlerrm not like '%period_closed%' then raise; end if;
  end;
  begin
    perform public.submit_time_account_adjustment(
      '23000000-0000-0000-0000-000000000010', employee_account_id,
      (select version from public.time_accounts where id = employee_account_id),
      'manual_adjustment', 30, '2026-07-15', 'Nachtrag Juli',
      '23000000-0000-0000-0000-000000000004',
      '23000000-0000-0000-0000-000000000055', repeat('9', 64)
    );
    raise exception 'a balance correction was requested for a closed month';
  exception when others then
    if sqlerrm not like '%period_closed%' then raise; end if;
  end;
  -- July is closed while August is open. Midnight closes still affect July.
  foreach closing_kind in array array['clock_out', 'break_end'] loop
    closing_snapshot := jsonb_build_object('facts', jsonb_build_array(jsonb_build_object(
      'timestamp', '2026-07-31T22:00:00Z', 'entryType', closing_kind
    )));
    begin
      insert into pg_temp.correction_period_probe values (
        '23000000-0000-0000-0000-000000000010', closing_snapshot, '{"facts":[]}');
      raise exception 'midnight closing deletion bypassed the closed month';
    exception when others then
      if sqlerrm not like '%period_closed%' then raise; end if;
    end;
    begin
      insert into pg_temp.correction_period_probe values (
        '23000000-0000-0000-0000-000000000010', '{"facts":[]}', closing_snapshot);
      raise exception 'midnight closing addition bypassed the closed month';
    exception when others then
      if sqlerrm not like '%period_closed%' then raise; end if;
    end;
  end loop;
  -- Opening at midnight and closing after midnight belong to open August.
  insert into pg_temp.correction_period_probe values (
    '23000000-0000-0000-0000-000000000010', '{"facts":[]}',
    '{"facts":[{"timestamp":"2026-07-31T22:00:00Z","entryType":"clock_in"},
      {"timestamp":"2026-07-31T22:00:00.001Z","entryType":"clock_out"}]}');
  begin
    update public.time_period_close_versions set source_fingerprint = repeat('2', 64) where id = close_id;
    raise exception 'immutable close version was updated';
  exception when others then
    if sqlerrm not like '%p1_23_history_immutable%' then raise; end if;
  end;

  code_mappings := jsonb_build_array(
    jsonb_build_object('value_kind','target','activity_kind',null,'output_code','SOLL'),
    jsonb_build_object('value_kind','source_attendance','activity_kind',null,'output_code','ANWESEND'),
    jsonb_build_object('value_kind','effective_attendance','activity_kind',null,'output_code','EFFEKTIV'),
    jsonb_build_object('value_kind','vacation','activity_kind',null,'output_code','URLAUB'),
    jsonb_build_object('value_kind','sickness','activity_kind',null,'output_code','KRANK'),
    jsonb_build_object('value_kind','overtime','activity_kind',null,'output_code','MEHRARBEIT'),
    jsonb_build_object('value_kind','night_supplement','activity_kind',null,'output_code','NACHT'),
    jsonb_build_object('value_kind','sunday_supplement','activity_kind',null,'output_code','SONNTAG'),
    jsonb_build_object('value_kind','public_holiday_supplement','activity_kind',null,'output_code','FEIERTAG'),
    jsonb_build_object('value_kind','manual_adjustment','activity_kind',null,'output_code','KORREKTUR'),
    jsonb_build_object('value_kind','expiry','activity_kind',null,'output_code','VERFALL'),
    jsonb_build_object('value_kind','payout','activity_kind',null,'output_code','AUSZAHLUNG'),
    jsonb_build_object('value_kind','opening_balance','activity_kind',null,'output_code','START'),
    jsonb_build_object('value_kind','closing_balance','activity_kind',null,'output_code','SALDO'),
    jsonb_build_object('value_kind','credited_activity','activity_kind','work','output_code','ARBEIT'),
    jsonb_build_object('value_kind','credited_activity','activity_kind','travel','output_code','FAHRT'),
    jsonb_build_object('value_kind','credited_activity','activity_kind','break','output_code','PAUSE'),
    jsonb_build_object('value_kind','credited_activity','activity_kind','internal_activity','output_code','INTERN'),
    jsonb_build_object('value_kind','credited_activity','activity_kind','standby','output_code','BEREITSCHAFT'),
    jsonb_build_object('value_kind','credited_activity','activity_kind','callout','output_code','EINSATZ')
  );
  mapping_id := public.create_payroll_mapping_version(
    '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
    jsonb_build_array(
      jsonb_build_object('employee_record_id', admin_employee_id, 'external_employee_reference', 'MA-001'),
      jsonb_build_object('employee_record_id', employee_id, 'external_employee_reference', 'MA-002')
    ), code_mappings, '23000000-0000-0000-0000-000000000060', repeat('3', 64));
  export_id := public.reserve_payroll_export(
    '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
    (select period_id from public.time_period_calculations where id = v_calculation_id), mapping_id,
    'p1-23-v1', repeat('4', 64), null,
    '23000000-0000-0000-0000-000000000061', repeat('5', 64));
  insert into public.documents (
    id, organization_id, storage_path, original_file_name, display_name,
    mime_type, size_bytes, uploaded_by, metadata
  ) values (document_id, '23000000-0000-0000-0000-000000000010',
    '23000000-0000-0000-0000-000000000010/p1-23/test.zip', 'test.zip', 'Testexport', 'application/zip', 123,
    '23000000-0000-0000-0000-000000000001', '{"kind":"payroll_export"}');
  perform public.finalize_payroll_export(
    '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
    export_id, document_id, repeat('6', 64), 123,
    '23000000-0000-0000-0000-000000000062');
  if (select state from public.payroll_exports where id = export_id) is distinct from 'ready'
    then raise exception 'export was not finalized'; end if;

  perform public.reopen_time_period(
    '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
    (select period_id from public.time_period_calculations where id = v_calculation_id),
    'Korrektur erforderlich', '23000000-0000-0000-0000-000000000070', repeat('7', 64));
  perform pg_temp.assert_balance(employee_account_id, 165, 'July reopen with August booking');
  if (select state from public.time_periods
      where id = (select period_id from public.time_period_calculations where id = v_calculation_id))
      is distinct from 'reopened'
    or not exists (select 1 from public.time_period_close_versions where id = close_id)
    or (select state from public.payroll_exports where id = export_id) is distinct from 'ready'
    then raise exception 'reopen discarded the close version or the export history'; end if;
  if (select count(*) from public.time_account_events
      where organization_id = '23000000-0000-0000-0000-000000000010'
        and event_kind = 'period_reopen_reversal')
     <> (select count(*) from public.time_accounts
      where organization_id = '23000000-0000-0000-0000-000000000010')
    then raise exception 'reopen did not record one reversal event per account'; end if;
  perform app_private.assert_p1_23_period_open(
    '23000000-0000-0000-0000-000000000010', '2026-07-15');

  adjustment_id := public.submit_time_account_adjustment(
    '23000000-0000-0000-0000-000000000010', employee_account_id,
    (select version from public.time_accounts where id = employee_account_id),
    'manual_adjustment', 30, '2026-07-15', 'Abgelehnter Test',
    '23000000-0000-0000-0000-000000000004',
    '23000000-0000-0000-0000-000000000071', repeat('8', 64)
  );
  select version into account_version_after_submit
  from public.time_accounts where id = employee_account_id;
  perform public.decide_time_account_adjustment(
    '23000000-0000-0000-0000-000000000010', adjustment_id, 1,
    'rejected', 'Nicht übernehmen',
    '23000000-0000-0000-0000-000000000001',
    '23000000-0000-0000-0000-000000000072'
  );
  if (select current_balance_minutes from public.time_accounts where id = employee_account_id) is distinct from 165
     or (select version from public.time_accounts where id = employee_account_id) is distinct from account_version_after_submit
    then raise exception 'rejected adjustment mutated the account root'; end if;

  -- The close counts only the latest decision of an approval-required
  -- finding, the decision the period page shows
  -- (readLatestFindingDecisions in lib/time-accounts/decision-reads.ts).
  -- The earlier decision of each case is a fixture for a decision already
  -- stored, written directly with its own decided_at; the later one goes
  -- through the function where the case needs it.
  july_period_id := (select period_id from public.time_period_calculations where id = v_calculation_id);
  v_calculation_id := public.prepare_time_period(
    '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
    '2026-07-01', '2026-07-31',
    app_private.compute_p1_23_source_fingerprint(
      '23000000-0000-0000-0000-000000000010', '2026-07-01', '2026-07-31'),
    jsonb_set(jsonb_set(employee_results,
      '{0,id}', '"23000000-0000-0000-0000-000000000032"'),
      '{1,id}', '"23000000-0000-0000-0000-000000000033"'),
    '[]', '[]',
    jsonb_build_array(jsonb_build_object(
      'employee_record_id', employee_id, 'local_date', null,
      'finding_kind', 'positive_overtime', 'severity', 'approval_required',
      'source_fingerprint', repeat('c', 64), 'explanation', '{"minutes":60}'::jsonb
    )), '23000000-0000-0000-0000-000000000080', repeat('9', 64));
  select finding.id into later_decision_finding_id from public.time_period_findings finding
    where finding.calculation_id = v_calculation_id;
  insert into public.time_period_finding_decisions (
    organization_id, finding_id, decision, reason, decided_by, operation_id,
    responsibility_snapshot, decided_at
  ) values (
    '23000000-0000-0000-0000-000000000010', later_decision_finding_id, 'approved', 'Geprüft',
    '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000081',
    '{"responsibility":"time_approval"}', now() - interval '1 minute'
  );
  -- The function now refuses a decision after an approval, but rows written
  -- before that rule can hold one, so the rejection is written directly too.
  insert into public.time_period_finding_decisions (
    organization_id, finding_id, decision, reason, decided_by, operation_id,
    responsibility_snapshot
  ) values (
    '23000000-0000-0000-0000-000000000010', later_decision_finding_id, 'rejected',
    'Doch nicht freigegeben', '23000000-0000-0000-0000-000000000001',
    '23000000-0000-0000-0000-000000000082', '{"responsibility":"time_approval"}'
  );
  begin
    perform public.close_time_period(
      '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
      july_period_id, '23000000-0000-0000-0000-000000000083', repeat('a', 64));
    raise exception 'a period closed on an approval that a later rejection withdrew';
  exception when others then
    if sqlerrm not like '%approval_required_finding%' then raise; end if;
  end;

  v_calculation_id := public.prepare_time_period(
    '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
    '2026-07-01', '2026-07-31',
    app_private.compute_p1_23_source_fingerprint(
      '23000000-0000-0000-0000-000000000010', '2026-07-01', '2026-07-31'),
    jsonb_set(jsonb_set(employee_results,
      '{0,id}', '"23000000-0000-0000-0000-000000000034"'),
      '{1,id}', '"23000000-0000-0000-0000-000000000035"'),
    '[]', '[]',
    jsonb_build_array(jsonb_build_object(
      'employee_record_id', employee_id, 'local_date', null,
      'finding_kind', 'positive_overtime', 'severity', 'approval_required',
      'source_fingerprint', repeat('c', 64), 'explanation', '{"minutes":60}'::jsonb
    )), '23000000-0000-0000-0000-000000000084', repeat('b', 64));
  select finding.id into later_decision_finding_id from public.time_period_findings finding
    where finding.calculation_id = v_calculation_id;
  insert into public.time_period_finding_decisions (
    organization_id, finding_id, decision, reason, decided_by, operation_id,
    responsibility_snapshot, decided_at
  ) values (
    '23000000-0000-0000-0000-000000000010', later_decision_finding_id, 'rejected', 'Erst prüfen',
    '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000085',
    -- A rejection whose transaction began after this one but committed first:
    -- its time is later than this transaction's start. The approval that
    -- follows must still sort after it.
    '{"responsibility":"time_approval"}', clock_timestamp()
  );
  perform public.decide_time_period_finding(
    '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
    later_decision_finding_id, 'approved', 'Geprüft',
    '23000000-0000-0000-0000-000000000086');
  -- An approval is final: a stale second form can neither withdraw nor repeat it.
  begin
    perform public.decide_time_period_finding(
      '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
      later_decision_finding_id, 'rejected', 'Veraltetes Formular',
      '23000000-0000-0000-0000-000000000088');
    raise exception 'a rejection was recorded after an approval';
  exception when others then
    if sqlerrm not like '%finding_already_decided%' then raise; end if;
  end;
  begin
    perform public.decide_time_period_finding(
      '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
      later_decision_finding_id, 'approved', 'Doppelt',
      '23000000-0000-0000-0000-000000000089');
    raise exception 'a second approval was recorded';
  exception when others then
    if sqlerrm not like '%finding_already_decided%' then raise; end if;
  end;
  perform public.close_time_period(
    '23000000-0000-0000-0000-000000000001', '23000000-0000-0000-0000-000000000010',
    july_period_id, '23000000-0000-0000-0000-000000000087', repeat('c', 64));
  perform pg_temp.assert_balance(employee_account_id, 225, 'second July close with August booking');
  if (select state from public.time_periods where id = july_period_id) is distinct from 'closed'
    then raise exception 'a period did not close on an approval that followed a rejection'; end if;
end;
$$;

set local role authenticated;
select set_config(
  'request.jwt.claim.sub',
  '23000000-0000-0000-0000-000000000002',
  true
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'time_periods_closed_requires_close_version'
      and conrelid = 'public.time_periods'::regclass
  ) then
    raise exception 'closed periods can lose their close version';
  end if;
  -- Each calculation holds an Admin row and the employee's own row: only the
  -- three own rows are visible.
  if (select count(*) from public.time_period_employee_results) <> 3
     or (select count(*) from public.time_period_employee_results
         where id in ('23000000-0000-0000-0000-000000000031',
                      '23000000-0000-0000-0000-000000000033',
                      '23000000-0000-0000-0000-000000000035')) <> 3
    then raise exception 'employee result visibility was not limited to own rows'; end if;
end;
$$;

select set_config(
  'request.jwt.claim.sub',
  '23000000-0000-0000-0000-000000000003',
  true
);

do $$
begin
  if (select count(*) from public.time_periods
      where organization_id = '23000000-0000-0000-0000-000000000010') <> 0
    then raise exception 'outsider could read time periods'; end if;
  if exists (select 1 from public.time_accounts
      where organization_id = '23000000-0000-0000-0000-000000000010')
     or exists (select 1 from public.time_period_employee_results
      where organization_id = '23000000-0000-0000-0000-000000000010')
     or exists (select 1 from public.payroll_exports
      where organization_id = '23000000-0000-0000-0000-000000000010')
    then raise exception 'outsider could read time accounts, period results or payroll exports'; end if;
  if has_function_privilege('authenticated',
      'public.prepare_time_period(uuid,uuid,date,date,text,jsonb,jsonb,jsonb,jsonb,uuid,text)', 'EXECUTE')
     or has_function_privilege('anon',
      'public.prepare_time_period(uuid,uuid,date,date,text,jsonb,jsonb,jsonb,jsonb,uuid,text)', 'EXECUTE')
     or has_function_privilege('authenticated',
      'public.close_time_period(uuid,uuid,uuid,uuid,text)', 'EXECUTE')
     or has_function_privilege('anon',
      'public.close_time_period(uuid,uuid,uuid,uuid,text)', 'EXECUTE')
     or has_function_privilege('authenticated',
      'public.reopen_time_period(uuid,uuid,uuid,text,uuid,text)', 'EXECUTE')
     or has_function_privilege('anon',
      'public.reopen_time_period(uuid,uuid,uuid,text,uuid,text)', 'EXECUTE')
    then raise exception 'application role retained P1-23 mutation RPC execution'; end if;
  if has_function_privilege('service_role',
      'public.prepare_time_period_p1_23_base(uuid,uuid,date,date,text,jsonb,jsonb,jsonb,jsonb,uuid,text)', 'EXECUTE')
     or has_function_privilege('service_role',
      'public.close_time_period_p1_23_base(uuid,uuid,uuid,uuid,text)', 'EXECUTE')
     or has_function_privilege('service_role',
      'public.reopen_time_period_p1_23_base(uuid,uuid,uuid,text,uuid,text)', 'EXECUTE')
    then raise exception 'service role can bypass P1-23 authorization wrappers'; end if;
end;
$$;

rollback;
