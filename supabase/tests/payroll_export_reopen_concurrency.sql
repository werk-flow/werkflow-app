-- A payroll export reserved while a reopen of its month is still committing
-- waits for the reopen and is then refused. Without the wait it reads the
-- month as closed and starts a payroll file for a month that is open again.
--
-- The sessions need committed rows, so this file writes one synthetic
-- organization through dblink connections and deletes it at the start (a run
-- that broke off) and at the end. The main session only orchestrates and rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('export_race_setup', 'dbname=postgres user=supabase_admin');
select dblink_connect('export_race_reopen', 'dbname=postgres user=postgres');
select dblink_connect('export_race_export', 'dbname=postgres user=postgres');

-- Closed months, their events and exports are immutable history, so the cleanup
-- of this file's own organization runs with triggers off.
create temporary table export_race_cleanup (statement text) on commit drop;
insert into export_race_cleanup values ($cleanup$
do $$
declare
  v_org constant uuid := '26144000-0000-4000-8000-000000000010';
  v_table record;
begin
  perform set_config('session_replication_role', 'replica', true);
  for v_table in
    select columns.table_name from information_schema.columns columns
    join information_schema.tables tables using (table_schema, table_name)
    where columns.table_schema = 'public' and columns.column_name = 'organization_id'
      and tables.table_type = 'BASE TABLE'
  loop
    execute format('delete from public.%I where organization_id = $1', v_table.table_name) using v_org;
  end loop;
  delete from public.organizations where id = v_org;
  perform set_config('session_replication_role', 'origin', true);
  delete from auth.users where id = '26144000-0000-4000-8000-000000000001';
end $$
$cleanup$);
select dblink_exec('export_race_setup', statement) from export_race_cleanup;

-- June closes through the real prepare and close functions, with a confirmed mapping.
select dblink_exec('export_race_setup', $setup$
do $$
declare
  v_org constant uuid := '26144000-0000-4000-8000-000000000010';
  v_admin constant uuid := '26144000-0000-4000-8000-000000000001';
  v_record uuid;
  v_calculation uuid;
  v_period uuid;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values (v_admin, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    'export-race-admin@example.test', '', now(), '{}'::jsonb,
    '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code)
  values (v_org, 'Haustechnik Sonnenberg Lohnexportrennen', v_admin, 'EXPRACE');
  select id into v_record from public.employee_records where organization_id = v_org and user_id = v_admin;
  update public.employee_records set entry_date = '2026-06-01' where id = v_record;
  perform public.open_time_account(v_org, v_record, 0, '2026-06-01', 'Test-Eröffnung',
    v_admin, '26144000-0000-4000-8000-000000000020', repeat('a', 64));
  v_calculation := public.prepare_time_period(
    v_admin, v_org, '2026-06-01', '2026-06-30',
    app_private.compute_p1_23_source_fingerprint(v_org, '2026-06-01', '2026-06-30'),
    jsonb_build_array(jsonb_build_object(
      'id', '26144000-0000-4000-8000-000000000021', 'employee_record_id', v_record,
      'policy_version_id', null, 'previous_balance_minutes', 0, 'target_minutes', 0,
      'source_seconds', 0, 'source_minutes', 0, 'credited_minutes', 0, 'vacation_minutes', 0,
      'sickness_minutes', 0, 'account_event_minutes', 0, 'period_delta_minutes', 0,
      'overtime_candidate_minutes', 0, 'closing_balance_minutes', 0, 'authoritative_targets', false)),
    '[]', '[]', '[]', '26144000-0000-4000-8000-000000000022', repeat('b', 64));
  select period_id into v_period from public.time_period_calculations where id = v_calculation;
  perform public.close_time_period(v_admin, v_org, v_period, '26144000-0000-4000-8000-000000000023', repeat('c', 64));
  perform public.create_payroll_mapping_version(v_admin, v_org,
    jsonb_build_array(jsonb_build_object('employee_record_id', v_record, 'external_employee_reference', 'MA-001')),
    (select jsonb_agg(jsonb_build_object('value_kind', value_kind, 'activity_kind', null,
        'output_code', upper(value_kind::text)))
      from unnest(enum_range(null::public.payroll_mapping_value_kind)) value_kind
      where value_kind <> 'credited_activity')
    || (select jsonb_agg(jsonb_build_object('value_kind', 'credited_activity', 'activity_kind', activity_kind,
        'output_code', upper(activity_kind::text)))
      from unnest(enum_range(null::public.time_segment_kind)) activity_kind),
    '26144000-0000-4000-8000-000000000024', repeat('d', 64));
end $$
$setup$);

create temporary table export_race_export_pid on commit drop as
select pid from dblink('export_race_export', 'select pg_backend_pid()') as export(pid integer);

-- The reopen holds its transaction open.
select dblink_exec('export_race_reopen', 'begin');
select dblink_exec('export_race_reopen', $reopen$
do $$
begin
  perform public.reopen_time_period('26144000-0000-4000-8000-000000000001',
    '26144000-0000-4000-8000-000000000010',
    (select id from public.time_periods where organization_id = '26144000-0000-4000-8000-000000000010'),
    'Nachtrag fehlt', '26144000-0000-4000-8000-000000000030', repeat('e', 64));
end $$
$reopen$);
select dblink_send_query('export_race_export', $export$
  select public.reserve_payroll_export('26144000-0000-4000-8000-000000000001',
    '26144000-0000-4000-8000-000000000010',
    (select id from public.time_periods where organization_id = '26144000-0000-4000-8000-000000000010'),
    (select id from public.payroll_mapping_versions where organization_id = '26144000-0000-4000-8000-000000000010'),
    'p1-23-v2', repeat('f', 64), null, '26144000-0000-4000-8000-000000000031', repeat('1', 64))
$export$);

do $$
declare
  v_pid integer := (select pid from export_race_export_pid);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if dblink_is_busy('export_race_export') = 0 then
      raise exception 'a payroll export was reserved without waiting for the reopen of its month';
    end if;
    if clock_timestamp() > v_deadline then
      raise exception 'the payroll export neither waited for the reopen nor answered';
    end if;
  end loop;
end $$;

select dblink_exec('export_race_reopen', 'commit');

do $$
declare
  v_state text;
  v_exports bigint;
begin
  perform * from dblink_get_result('export_race_export', false) as result(export_id uuid);
  if dblink_error_message('export_race_export') not like '%period_not_closed%' then
    raise exception 'the payroll export of the reopened month answered: %',
      dblink_error_message('export_race_export');
  end if;
  perform * from dblink_get_result('export_race_export', false) as result(export_id uuid);
  select state, exports into v_state, v_exports from dblink('export_race_setup', $read$
    select period.state::text, (select count(*) from public.payroll_exports
      where organization_id = '26144000-0000-4000-8000-000000000010')
    from public.time_periods period where period.organization_id = '26144000-0000-4000-8000-000000000010'
  $read$) as result(state text, exports bigint);
  if v_state is distinct from 'reopened' or v_exports is distinct from 0 then
    raise exception 'after the reopen the month is % with % payroll exports', v_state, v_exports;
  end if;
end $$;

select dblink_exec('export_race_setup', statement) from export_race_cleanup;
select dblink_disconnect('export_race_setup');
select dblink_disconnect('export_race_reopen');
select dblink_disconnect('export_race_export');
rollback;
