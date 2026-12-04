-- The standby rule (migration
-- 20270111100007_count_standby_without_a_call_out_by_an_organization_rule.sql):
-- a new organization has no switch, so standby without a call-out counts
-- nothing. Only the organization's Admin switches it, from a start date after
-- every closed period; the switch records who, when, and the value before and
-- after, and the history refuses UPDATE and DELETE. The server writes only
-- through the function. A switch holds the period-order lock a close takes. A
-- switch that reaches a period changes its fingerprint; a carried-over row and
-- a later switch do not. A switch on or before the carried-over rows' 1
-- January 1970 is refused. From the start of an organization's first Admin
-- switch on, a preparation that credits standby against the rule is refused;
-- before it nothing is checked, for a new and an older organization alike
-- (lib/time-tracking/standby-rule.property.test.ts holds the same cases).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('68300000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'standby-admin@example.test', '', now(), '{}',
 '{"first_name":"Admin","last_name":"Standby"}', now(), now()),
('68300000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'standby-buero@example.test', '', now(), '{}',
 '{"first_name":"Büro","last_name":"Standby"}', now(), now()),
('68300000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'standby-foreign-admin@example.test', '', now(), '{}',
 '{"first_name":"Fremd","last_name":"Standby"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('68300000-0000-4000-8000-000000000010', 'Standby rule SQL',
  '68300000-0000-4000-8000-000000000001', 'STANDBYA'),
('68300000-0000-4000-8000-000000000011', 'Standby rule foreign SQL',
  '68300000-0000-4000-8000-000000000003', 'STANDBYB');
insert into public.organization_members (organization_id, user_id, role) values
('68300000-0000-4000-8000-000000000010', '68300000-0000-4000-8000-000000000002', 'buero');

-- March 2026 is closed.
insert into public.time_periods
  (organization_id, period_start_date, period_end_date, state, prepared_by, current_close_version_id) values
('68300000-0000-4000-8000-000000000010', '2026-03-01', '2026-03-31', 'closed',
 '68300000-0000-4000-8000-000000000001', '68300000-0000-4000-8000-000000000040');

-- The fingerprints before any switch, read as postgres for the comparisons below.
create temp table standby_fingerprints on commit drop as
select
  app_private.compute_p1_23_source_fingerprint('68300000-0000-4000-8000-000000000010', '2026-04-01', '2026-04-30') as april,
  app_private.compute_p1_23_source_fingerprint('68300000-0000-4000-8000-000000000010', '2026-05-01', '2026-05-31') as may,
  app_private.compute_p1_23_source_fingerprint('68300000-0000-4000-8000-000000000011', '2026-05-01', '2026-05-31') as foreign_may;

do $$
begin
  if exists (
    select 1 from public.standby_working_time_rules where organization_id = '68300000-0000-4000-8000-000000000010'
  ) then
    raise exception 'a new organization starts with a standby switch';
  end if;
end;
$$;

-- The server's role, as the action calls the function.
set local role service_role;

do $$
declare
  v_org constant uuid := '68300000-0000-4000-8000-000000000010';
  v_admin constant uuid := '68300000-0000-4000-8000-000000000001';
  v_buero constant uuid := '68300000-0000-4000-8000-000000000002';
  v_foreign_admin constant uuid := '68300000-0000-4000-8000-000000000003';
  v_rule public.standby_working_time_rules;
begin
  -- Büro and the Admin of another organization are refused, and nothing is written.
  begin
    perform public.save_standby_working_time_rule(v_buero, v_org, true, '2026-05-01', 0);
    raise exception 'Büro switched the standby rule';
  exception when others then
    if sqlerrm is distinct from 'not_authorized' then raise; end if;
  end;
  begin
    perform public.save_standby_working_time_rule(v_foreign_admin, v_org, true, '2026-05-01', 0);
    raise exception 'a foreign Admin switched the standby rule';
  exception when others then
    if sqlerrm is distinct from 'not_authorized' then raise; end if;
  end;

  -- A start in or before a closed period is refused: the switch would reach it.
  begin
    perform public.save_standby_working_time_rule(v_admin, v_org, true, '2026-03-15', 0);
    raise exception 'a switch inside a closed period was saved';
  exception when sqlstate 'WFP01' then null;
  end;
  begin
    perform public.save_standby_working_time_rule(v_admin, v_org, true, '2026-02-01', 0);
    raise exception 'a switch before a closed period was saved';
  exception when sqlstate 'WFP01' then null;
  end;
  -- The server cannot write the history past the function.
  begin
    insert into public.standby_working_time_rules (
      organization_id, effective_from, counts_as_working_time, previous_counts_as_working_time, recorded_by
    ) values (v_org, '2026-06-01', true, false, v_admin);
    raise exception 'the server wrote a switch past the function';
  exception when insufficient_privilege then null;
  end;

  -- The value already in force, and a form older than the history, are refused.
  begin
    perform public.save_standby_working_time_rule(v_admin, v_org, false, '2026-05-01', 0);
    raise exception 'an unchanged rule was saved';
  exception when others then
    if sqlerrm is distinct from 'standby_rule_unchanged' then raise; end if;
  end;
  begin
    perform public.save_standby_working_time_rule(v_admin, v_org, true, '2026-05-01', 1);
    raise exception 'a stale form saved the rule';
  exception when others then
    if sqlerrm is distinct from 'settings_changed' then raise; end if;
  end;
  -- A start on or before the carried-over rows' 1 January 1970 would lose to them from that day on.
  begin
    perform public.save_standby_working_time_rule(v_admin, v_org, true, '1970-01-01', 0);
    raise exception 'a switch on the carried-over rows'' start was saved';
  exception when others then
    if sqlerrm is distinct from 'standby_rule_before_carried_over' then raise; end if;
  end;
  begin
    perform public.save_standby_working_time_rule(v_admin, v_org, true, '1969-12-31', 0);
    raise exception 'a switch before the carried-over rows'' start was saved';
  exception when others then
    if sqlerrm is distinct from 'standby_rule_before_carried_over' then raise; end if;
  end;
  if exists (select 1 from public.standby_working_time_rules where organization_id = v_org) then
    raise exception 'a refused switch left a row';
  end if;

  -- The Admin's switch from May: recorded with who, when, before and after.
  perform public.save_standby_working_time_rule(v_admin, v_org, true, '2026-05-01', 0);
  select * into strict v_rule from public.standby_working_time_rules where organization_id = v_org;
  if v_rule.effective_from is distinct from '2026-05-01' or not v_rule.counts_as_working_time
    or v_rule.previous_counts_as_working_time is distinct from false or v_rule.carried_over
    or v_rule.recorded_by is distinct from v_admin or v_rule.recorded_at is distinct from now()
  then
    raise exception 'the switch was recorded as %', to_jsonb(v_rule);
  end if;
end;
$$;

reset role;

do $$
declare
  v_org constant uuid := '68300000-0000-4000-8000-000000000010';
  v_foreign_org constant uuid := '68300000-0000-4000-8000-000000000011';
  v_admin constant uuid := '68300000-0000-4000-8000-000000000001';
  v_order_lock constant bigint := hashtextextended(v_org::text || ':p1-23-period-order', 0);
  v_before standby_fingerprints;
  v_records uuid[];
  v_older_record uuid;
  v_employee_results jsonb;
  v_standby_row jsonb;
  v_stored public.time_period_daily_results;
begin
  -- The switch holds the period-order lock until commit: a close of any month waits for it.
  if not exists (
    select 1 from pg_catalog.pg_locks lock_row
    where lock_row.locktype = 'advisory' and lock_row.pid = pg_backend_pid() and lock_row.objsubid = 1
      and ((lock_row.classid::bigint << 32) | lock_row.objid::bigint) = v_order_lock
  ) then
    raise exception 'a switch does not hold the period-order lock';
  end if;

  -- Also postgres, a writer past every grant, cannot start a switch in a closed period.
  begin
    insert into public.standby_working_time_rules (
      organization_id, effective_from, counts_as_working_time, previous_counts_as_working_time, recorded_by
    ) values (v_org, '2026-03-31', true, false, v_admin);
    raise exception 'a direct switch inside a closed period was saved';
  exception when sqlstate 'WFP01' then null;
  end;

  select * into strict v_before from standby_fingerprints;
  if app_private.compute_p1_23_source_fingerprint(v_org, '2026-04-01', '2026-04-30')
    is distinct from v_before.april
  then
    raise exception 'a switch from May moved April';
  end if;
  if app_private.compute_p1_23_source_fingerprint(v_org, '2026-05-01', '2026-05-31')
    is not distinct from v_before.may
  then
    raise exception 'a switch from May left a prepared May current';
  end if;

  -- A carried-over row moves no fingerprint: no prepared period turns stale by the migration.
  insert into public.standby_working_time_rules (
    organization_id, effective_from, counts_as_working_time, carried_over
  ) values (v_foreign_org, '1970-01-01', true, true);
  if app_private.compute_p1_23_source_fingerprint(v_foreign_org, '2026-05-01', '2026-05-31')
    is distinct from v_before.foreign_may
  then
    raise exception 'a carried-over rule moved a fingerprint';
  end if;

  -- An organization from before the rule, before its first switch: its policy's
  -- 50 percent credit of standby away from the site is stored, not refused.
  update public.employee_records set entry_date = '2026-01-01' where organization_id = v_foreign_org;
  select jsonb_agg(jsonb_build_object(
    'id', md5('older-result' || record.id::text)::uuid, 'employee_record_id', record.id,
    'policy_version_id', null, 'previous_balance_minutes', 0, 'target_minutes', 0,
    'source_seconds', 0, 'source_minutes', 0, 'credited_minutes', 0, 'vacation_minutes', 0,
    'sickness_minutes', 0, 'account_event_minutes', 0, 'period_delta_minutes', 0,
    'overtime_candidate_minutes', 0, 'closing_balance_minutes', 0, 'authoritative_targets', false
  ) order by record.id), (array_agg(record.id order by record.id))[1]
  into v_employee_results, v_older_record
  from public.employee_records record where record.organization_id = v_foreign_org;
  perform public.prepare_time_period(
    '68300000-0000-4000-8000-000000000003', v_foreign_org, '2026-06-01', '2026-06-30',
    app_private.compute_p1_23_source_fingerprint(v_foreign_org, '2026-06-01', '2026-06-30'),
    v_employee_results,
    jsonb_build_array(jsonb_build_object(
      'id', '68300000-0000-4000-8000-000000000063',
      'employee_result_id', md5('older-result' || v_older_record::text)::uuid,
      'employee_record_id', v_older_record, 'local_date', '2026-06-10', 'activity_kind', 'standby',
      'standby_context', 'remote', 'credit_percentage', 50, 'source_seconds', 3600, 'source_minutes', 60,
      'credited_seconds', 1800, 'credited_minutes', 30, 'rounding_delta_seconds', 0)),
    '[]', '[]', '68300000-0000-4000-8000-000000000064', repeat('a', 64));
  select * into v_stored from public.time_period_daily_results
  where organization_id = v_foreign_org and id = '68300000-0000-4000-8000-000000000063';
  if v_stored.id is null then
    raise exception 'an older organization''s standby credit before its first switch was not stored';
  end if;
  if v_stored.credit_percentage is distinct from 50 then
    raise exception 'an older organization''s standby was stored at % percent, not its policy''s 50',
      v_stored.credit_percentage;
  end if;
  if v_stored.credited_minutes is distinct from 30 then
    raise exception 'an older organization''s standby hour was stored as % credited minutes, not 30',
      v_stored.credited_minutes;
  end if;

  -- The database checks a stored credit only from the start of an Admin's first switch on.
  if app_private.standby_credit_checked_on(gen_random_uuid(), '2026-06-10') then
    raise exception 'the credit check covers an organization without any switch';
  end if;
  if app_private.standby_credit_checked_on(v_foreign_org, '2026-06-10') then
    raise exception 'the credit check covers an older organization before its first switch';
  end if;
  if app_private.standby_credit_checked_on(v_org, '2026-04-30') then
    raise exception 'the credit check covers a day before the first switch';
  end if;
  if not app_private.standby_credit_checked_on(v_org, '2026-05-01') then
    raise exception 'the credit check skips the first switch''s start';
  end if;
  -- The older organization's Admin switches from May: the check starts there too.
  perform public.save_standby_working_time_rule(
    '68300000-0000-4000-8000-000000000003', v_foreign_org, false, '2026-05-01', 1);
  if app_private.standby_credit_checked_on(v_foreign_org, '2026-04-30') then
    raise exception 'the credit check covers an older organization''s day before its first switch';
  end if;
  if not app_private.standby_credit_checked_on(v_foreign_org, '2026-06-10') then
    raise exception 'the credit check skips an older organization after its first switch';
  end if;

  -- From May standby counts: a June result that credits remote standby with 0 percent,
  -- as the previous release would, is refused; 100 percent is stored.
  update public.employee_records set entry_date = '2026-01-01' where organization_id = v_org;
  select array_agg(record.id order by record.id) into v_records
  from public.employee_records record where record.organization_id = v_org;
  select jsonb_agg(jsonb_build_object(
    'id', md5('standby-result' || record_id::text)::uuid, 'employee_record_id', record_id,
    'policy_version_id', null, 'previous_balance_minutes', 0, 'target_minutes', 0,
    'source_seconds', 0, 'source_minutes', 0, 'credited_minutes', 0, 'vacation_minutes', 0,
    'sickness_minutes', 0, 'account_event_minutes', 0, 'period_delta_minutes', 0,
    'overtime_candidate_minutes', 0, 'closing_balance_minutes', 0, 'authoritative_targets', false
  )) into v_employee_results from unnest(v_records) record_id;

  -- April lies before the switch from May: the database checks no credit there,
  -- so a weight the rule would not give, 50 percent, is stored. (The app writes only
  -- the starter policy, whose 0 percent for standby away from the site the rule
  -- gives too, so the previous release and this one credit a new organization alike.)
  perform public.prepare_time_period(
    v_admin, v_org, '2026-04-01', '2026-04-30',
    app_private.compute_p1_23_source_fingerprint(v_org, '2026-04-01', '2026-04-30'),
    (select jsonb_agg(employee_result || jsonb_build_object(
      'id', md5('april-result' || (employee_result ->> 'employee_record_id'))::uuid))
     from jsonb_array_elements(v_employee_results) employee_result),
    jsonb_build_array(jsonb_build_object(
      'id', '68300000-0000-4000-8000-000000000065',
      'employee_result_id', md5('april-result' || v_records[1]::text)::uuid,
      'employee_record_id', v_records[1], 'local_date', '2026-04-10', 'activity_kind', 'standby',
      'standby_context', 'remote', 'credit_percentage', 50, 'source_seconds', 3600, 'source_minutes', 60,
      'credited_seconds', 1800, 'credited_minutes', 30, 'rounding_delta_seconds', 0)),
    '[]', '[]', '68300000-0000-4000-8000-000000000066', repeat('b', 64));
  select * into v_stored from public.time_period_daily_results
  where organization_id = v_org and id = '68300000-0000-4000-8000-000000000065';
  if v_stored.id is null or v_stored.credit_percentage is distinct from 50 then
    raise exception 'a new organization''s month before its first switch was refused or changed: %',
      to_jsonb(v_stored);
  end if;

  v_standby_row := jsonb_build_object(
    'id', '68300000-0000-4000-8000-000000000060',
    'employee_result_id', md5('standby-result' || v_records[1]::text)::uuid,
    'employee_record_id', v_records[1], 'local_date', '2026-06-10', 'activity_kind', 'standby',
    'standby_context', 'remote', 'credit_percentage', 0, 'source_seconds', 3600, 'source_minutes', 60,
    'credited_seconds', 0, 'credited_minutes', 0, 'rounding_delta_seconds', 0
  );
  begin
    perform public.prepare_time_period(
      v_admin, v_org, '2026-06-01', '2026-06-30',
      app_private.compute_p1_23_source_fingerprint(v_org, '2026-06-01', '2026-06-30'),
      v_employee_results, jsonb_build_array(v_standby_row), '[]', '[]',
      '68300000-0000-4000-8000-000000000061', repeat('e', 64));
    raise exception 'a result crediting standby against the rule was stored';
  exception when others then
    if sqlerrm is distinct from 'standby_credit_mismatch' then raise; end if;
  end;
  perform public.prepare_time_period(
    v_admin, v_org, '2026-06-01', '2026-06-30',
    app_private.compute_p1_23_source_fingerprint(v_org, '2026-06-01', '2026-06-30'),
    v_employee_results,
    jsonb_build_array(v_standby_row || jsonb_build_object(
      'credit_percentage', 100, 'credited_seconds', 3600, 'credited_minutes', 60)),
    '[]', '[]', '68300000-0000-4000-8000-000000000062', repeat('f', 64));
  select * into v_stored from public.time_period_daily_results
  where organization_id = v_org and id = '68300000-0000-4000-8000-000000000060';
  if v_stored.id is null then
    raise exception 'a standby credit by the switched rule was not stored';
  end if;
  if v_stored.credit_percentage is distinct from 100 then
    raise exception 'standby the switched rule counts was stored at % percent, not 100', v_stored.credit_percentage;
  end if;
  if v_stored.credited_minutes is distinct from 60 then
    raise exception 'a standby hour the switched rule counts was stored as % credited minutes, not 60',
      v_stored.credited_minutes;
  end if;

  -- The history is a ledger: no rewrite, no deletion, also not as postgres.
  begin
    update public.standby_working_time_rules set counts_as_working_time = false where organization_id = v_org;
    raise exception 'a switch was rewritten';
  exception when others then
    if sqlerrm is distinct from 'event_ledger_history_immutable' then raise; end if;
  end;
  begin
    delete from public.standby_working_time_rules where organization_id = v_org;
    raise exception 'a switch was deleted';
  exception when others then
    if sqlerrm is distinct from 'event_ledger_history_immutable' then raise; end if;
  end;
end;
$$;

-- Server-only: no client reads the history or calls the save; the server writes only through the save.
do $$
begin
  if has_table_privilege('authenticated', 'public.standby_working_time_rules', 'select')
    or has_table_privilege('anon', 'public.standby_working_time_rules', 'select')
    or has_table_privilege('service_role', 'public.standby_working_time_rules', 'insert')
    or has_table_privilege('service_role', 'public.standby_working_time_rules', 'update')
    or has_table_privilege('service_role', 'public.standby_working_time_rules', 'delete')
    or has_function_privilege('authenticated', 'public.save_standby_working_time_rule(uuid, uuid, boolean, date, integer)', 'execute')
    or has_function_privilege('anon', 'public.save_standby_working_time_rule(uuid, uuid, boolean, date, integer)', 'execute')
    or not has_function_privilege('service_role', 'public.save_standby_working_time_rule(uuid, uuid, boolean, date, integer)', 'execute')
  then
    raise exception 'the standby rule grants differ from server-only';
  end if;
end;
$$;

rollback;
