-- An absence and the close of its month at the same time
-- (migration 20271222120006_name_closed_months_an_absence_misses.sql). An
-- absence that runs first makes the close wait and refuse its stale
-- calculation, also before the month has a period row. A close that runs first
-- makes the absence wait; the absence is then recorded and the month named. Two
-- absences and a close never meet in a deadlock.
--
-- The sessions need committed rows, so this file writes four synthetic
-- organizations through dblink connections and deletes them at the start (a run
-- that broke off) and at the end. The main session only orchestrates and rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('absence_setup', 'dbname=postgres user=supabase_admin');
select dblink_connect('absence_write', 'dbname=postgres user=postgres');
select dblink_connect('absence_second', 'dbname=postgres user=postgres');
select dblink_connect('absence_close', 'dbname=postgres user=postgres');
-- This session waits inside the main one, which Postgres cannot see as a deadlock.
select dblink_exec('absence_second', 'set lock_timeout = ''5s''');

-- Account events and period history are immutable, so the cleanup of this
-- file's own organizations runs with triggers off.
create temporary table absence_cleanup (statement text) on commit drop;
insert into absence_cleanup values ($cleanup$
do $$
declare
  v_orgs constant uuid[] := array[
    '10761000-0000-4000-8000-000000000010', '10761000-0000-4000-8000-000000000011',
    '10761000-0000-4000-8000-000000000012', '10761000-0000-4000-8000-000000000013'];
  v_table record;
begin
  perform set_config('session_replication_role', 'replica', true);
  for v_table in
    select columns.table_name from information_schema.columns columns
    join information_schema.tables tables using (table_schema, table_name)
    where columns.table_schema = 'public' and columns.column_name = 'organization_id'
      and tables.table_type = 'BASE TABLE'
  loop
    execute format('delete from public.%I where organization_id = any ($1)', v_table.table_name) using v_orgs;
  end loop;
  delete from public.organizations where id = any (v_orgs);
  perform set_config('session_replication_role', 'origin', true);
  delete from auth.users where id in
    ('10761000-0000-4000-8000-000000000001', '10761000-0000-4000-8000-000000000002');
end $$
$cleanup$);
select dblink_exec('absence_setup', statement) from absence_cleanup;

-- Each organization: an Admin and an employee, both with a Zeitkonto from June on.
select dblink_exec('absence_setup', $setup$
do $$
declare
  v_admin constant uuid := '10761000-0000-4000-8000-000000000001';
  v_user constant uuid := '10761000-0000-4000-8000-000000000002';
  v_org uuid;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  (v_admin, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'absence-close-admin@example.test', '', now(), '{}', '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
  (v_user, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'absence-close-employee@example.test', '', now(), '{}', '{"first_name":"Max","last_name":"Mustermann"}', now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('10761000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Krankmeldung zuerst', v_admin, 'ABSCLOSA'),
  ('10761000-0000-4000-8000-000000000011', 'Haustechnik Sonnenberg ohne Periode', v_admin, 'ABSCLOSB'),
  ('10761000-0000-4000-8000-000000000012', 'Haustechnik Sonnenberg Abschluss zuerst', v_admin, 'ABSCLOSC'),
  ('10761000-0000-4000-8000-000000000013', 'Haustechnik Sonnenberg zwei Abwesenheiten', v_admin, 'ABSCLOSD');
  foreach v_org in array array(select id from public.organizations where admin_id = v_admin) loop
    insert into public.organization_members (organization_id, user_id, role) values (v_org, v_user, 'employee');
    update public.employee_records set entry_date = '2026-06-01' where organization_id = v_org;
    perform public.open_time_account(v_org, record.id, 0, '2026-06-01', 'Test-Eröffnung', v_admin,
      gen_random_uuid(), repeat('a', 64))
    from public.employee_records record where record.organization_id = v_org;
  end loop;
end $$
$setup$);

-- Prepares June with a target of 480 minutes for each person on Monday, 29 June.
create temporary table absence_statements (prepare text, close text, report text) on commit drop;
insert into absence_statements values ($prepare$
do $body$
declare
  v_org constant uuid := %L;
  v_results jsonb;
begin
  select jsonb_agg(jsonb_build_object(
    'id', gen_random_uuid(), 'employee_record_id', record.id, 'policy_version_id', null,
    'previous_balance_minutes', 0, 'target_minutes', 480, 'source_seconds', 0, 'source_minutes', 0,
    'credited_minutes', 0, 'vacation_minutes', 0, 'sickness_minutes', 0, 'account_event_minutes', 0,
    'period_delta_minutes', -480, 'overtime_candidate_minutes', 0, 'closing_balance_minutes', -480,
    'authoritative_targets', true))
  into v_results from public.employee_records record where record.organization_id = v_org;
  perform public.prepare_time_period('10761000-0000-4000-8000-000000000001', v_org, '2026-06-01', '2026-06-30',
    app_private.compute_p1_23_source_fingerprint(v_org, '2026-06-01', '2026-06-30'), v_results,
    (select jsonb_agg(jsonb_build_object(
      'id', gen_random_uuid(), 'employee_result_id', result ->> 'id',
      'employee_record_id', result ->> 'employee_record_id', 'local_date', '2026-06-29',
      'activity_kind', 'work', 'credit_percentage', 100, 'source_seconds', 0, 'source_minutes', 0,
      'credited_seconds', 0, 'credited_minutes', 0, 'rounding_delta_seconds', 0, 'target_minutes', 480,
      'vacation_minutes', 0, 'sickness_minutes', 0, 'night_minutes', 0, 'sunday_minutes', 0,
      'public_holiday_minutes', 0)) from jsonb_array_elements(v_results) result),
    '[]', '[]', gen_random_uuid(), repeat('c', 64));
end $body$
$prepare$, $close$
  select public.close_time_period('10761000-0000-4000-8000-000000000001', organization_id, id,
    gen_random_uuid(), repeat('d', 64))
  from public.time_periods where organization_id = %L
$close$, $report$
  select (public.create_sickness_report('10761000-0000-4000-8000-000000000001', organization_id, id,
    'krankheit', %L, %L, 'full', false, false)).id
  from public.employee_records where organization_id = %L and user_id = %L
$report$);

create temporary table absence_pids on commit drop as
select
  (select pid from dblink('absence_close', 'select pg_backend_pid()') as close_session(pid integer)) as closing,
  (select pid from dblink('absence_write', 'select pg_backend_pid()') as write_session(pid integer)) as writing;

-- Waits until the session's statement is blocked; a statement that ends instead broke the rule.
create function pg_temp.await_blocked(p_connection text, p_pid integer, p_loss text) returns void
language plpgsql as $$
begin
  while cardinality(pg_blocking_pids(p_pid)) = 0 loop
    if extensions.dblink_is_busy(p_connection) = 0 then
      raise exception '%', p_loss;
    end if;
  end loop;
end $$;

-- The answer of a sent statement: OK or its error.
create function pg_temp.answer(p_connection text) returns text language plpgsql as $$
declare
  v_message text;
begin
  perform * from extensions.dblink_get_result(p_connection, false) as result(id uuid);
  v_message := extensions.dblink_error_message(p_connection);
  perform * from extensions.dblink_get_result(p_connection, false) as result(id uuid);
  return v_message;
end $$;

create function pg_temp.named_months(p_org uuid) returns date[] language sql as $$
  select coalesce(array_agg(distinct month), '{}') from extensions.dblink('absence_setup', format(
    'select period_start_date from public.read_closed_months_missing_absences(%L,
      array(select id from public.employee_records where organization_id = %L), ''2026-06-01'', ''infinity'')',
    p_org, p_org)) as named(month date)
$$;

do $$
declare
  v_admin constant uuid := '10761000-0000-4000-8000-000000000001';
  v_user constant uuid := '10761000-0000-4000-8000-000000000002';
  v_sql absence_statements;
  v_pids absence_pids;
  v_org uuid;
  v_message text;
begin
  select * into v_sql from absence_statements;
  select * into v_pids from absence_pids;

  -- The absence runs first: with June prepared, and before June has a period row.
  foreach v_org in array array['10761000-0000-4000-8000-000000000010', '10761000-0000-4000-8000-000000000011']::uuid[] loop
    if v_org = '10761000-0000-4000-8000-000000000010' then
      perform dblink_exec('absence_setup', format(v_sql.prepare, v_org));
    end if;
    perform dblink_exec('absence_write', 'begin');
    perform * from dblink('absence_write', format(v_sql.report, '2026-06-29', '2026-07-01', v_org, v_user)) as report(id uuid);
    if v_org = '10761000-0000-4000-8000-000000000011' then
      perform dblink_exec('absence_setup', format(v_sql.prepare, v_org));
    end if;
    perform dblink_send_query('absence_close', format(v_sql.close, v_org));
    perform pg_temp.await_blocked('absence_close', v_pids.closing,
      'June closed without waiting for a sickness report that began before it');
    perform dblink_exec('absence_write', 'commit');
    v_message := pg_temp.answer('absence_close');
    if v_message not like '%stale_calculation%' then
      raise exception 'the close answered % after a sickness report ran before it', v_message;
    end if;
    if pg_temp.named_months(v_org) is distinct from '{}'::date[] then
      raise exception 'an open month is named';
    end if;
  end loop;

  -- The close runs first: the absence waits, is recorded, and the month is named.
  v_org := '10761000-0000-4000-8000-000000000012';
  perform dblink_exec('absence_setup', format(v_sql.prepare, v_org));
  perform dblink_exec('absence_close', 'begin');
  perform * from dblink('absence_close', format(v_sql.close, v_org)) as closed(id uuid);
  perform dblink_send_query('absence_write', format(v_sql.report, '2026-06-29', '2026-07-01', v_org, v_user));
  perform pg_temp.await_blocked('absence_write', v_pids.writing,
    'a sickness report was recorded without waiting for the close of its month');
  perform dblink_exec('absence_close', 'commit');
  v_message := pg_temp.answer('absence_write');
  if v_message is distinct from 'OK' then
    raise exception 'a sickness report for a month that just closed answered %', v_message;
  end if;
  if pg_temp.named_months(v_org) is distinct from '{2026-06-01}'::date[] then
    raise exception 'the month that closed before the sickness report is not named';
  end if;

  -- Two absences around a waiting close. The second one reaches back into June
  -- after July, while the close waits for the first.
  v_org := '10761000-0000-4000-8000-000000000013';
  perform dblink_exec('absence_setup', format(v_sql.prepare, v_org));
  perform dblink_exec('absence_write', 'begin');
  perform * from dblink('absence_write', format(v_sql.report, '2026-06-29', '2026-07-01', v_org, v_user)) as report(id uuid);
  perform dblink_exec('absence_second', 'begin');
  perform * from dblink('absence_second', format(v_sql.report, '2026-07-06', '2026-07-07', v_org, v_admin)) as report(id uuid);
  perform dblink_send_query('absence_close', format(v_sql.close, v_org));
  perform pg_temp.await_blocked('absence_close', v_pids.closing, 'June closed beside a running sickness report');
  perform * from dblink('absence_second', format(
    'select (public.correct_sickness_report(%L, organization_id, id, ''krankheit'', ''2026-06-29'', ''2026-07-07'', ''full'', ''Attest'')).id
     from public.sickness_reports where organization_id = %L and start_date = ''2026-07-06''', v_admin, v_org)) as report(id uuid);
  perform dblink_exec('absence_write', 'commit');
  perform dblink_exec('absence_second', 'commit');
  v_message := pg_temp.answer('absence_close');
  if v_message not like '%stale_calculation%' then
    raise exception 'the close beside two sickness reports answered %', v_message;
  end if;
end $$;

select dblink_exec('absence_setup', statement) from absence_cleanup;
select dblink_disconnect('absence_setup');
select dblink_disconnect('absence_write');
select dblink_disconnect('absence_second');
select dblink_disconnect('absence_close');
rollback;
