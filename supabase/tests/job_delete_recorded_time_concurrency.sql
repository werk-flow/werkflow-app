-- Deleting a job against a second session that records time on it (werk-flow/werkflow-planning#1210,
-- migration 20271222120022_keep_a_job_that_recorded_time_names.sql). A Zeitkorrektur names its job in
-- JSON, so only the lock its revision takes makes the two wait for each other. Whichever comes second
-- is refused: no request is left naming a job that is gone.
--
-- The sessions need committed rows, so this file writes one synthetic organization through dblink
-- connections and deletes it at the start (a run that broke off) and at the end. The main session only
-- orchestrates and rolls back. It holds an advisory lock until then, so a run from another worktree on
-- the shared stack waits instead of deleting this run's rows.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
select pg_advisory_xact_lock(hashtextextended('supabase/tests/job_delete_recorded_time_concurrency.sql', 0));
create extension if not exists dblink with schema extensions;
select dblink_connect('job_time_setup', 'dbname=postgres user=supabase_admin');
select dblink_connect('job_time_first', 'dbname=postgres user=postgres');
select dblink_connect('job_time_second', 'dbname=postgres user=postgres');
select dblink_exec(session, 'set lock_timeout = ''20s''; set role service_role')
from unnest(array['job_time_first', 'job_time_second']) session;

-- Correction history is immutable, so the cleanup of this file's own organization runs with triggers off.
create temporary table job_time_cleanup (statement text) on commit drop;
insert into job_time_cleanup values ($cleanup$
do $$
declare
  c_org constant uuid := '12100000-0000-4000-8000-000000000020';
  v_table record;
begin
  perform set_config('session_replication_role', 'replica', true);
  for v_table in
    select columns.table_schema, columns.table_name from information_schema.columns columns
    join information_schema.tables tables using (table_schema, table_name)
    where columns.table_schema in ('public', 'app_private') and columns.column_name = 'organization_id'
      and tables.table_type = 'BASE TABLE'
  loop
    execute format('delete from %I.%I where organization_id = $1', v_table.table_schema, v_table.table_name)
      using c_org;
  end loop;
  delete from public.organizations where id = c_org;
  perform set_config('session_replication_role', 'origin', true);
  delete from auth.users where id in
    ('12100000-0000-4000-8000-000000000021', '12100000-0000-4000-8000-000000000022');
end $$
$cleanup$);
select dblink_exec('job_time_setup', statement) from job_time_cleanup;

select dblink_exec('job_time_setup', $setup$
do $$
declare
  c_org constant uuid := '12100000-0000-4000-8000-000000000020';
  c_admin constant uuid := '12100000-0000-4000-8000-000000000021';
  c_employee constant uuid := '12100000-0000-4000-8000-000000000022';
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  (c_admin, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'job-time-race-admin@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now()),
  (c_employee, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'job-time-race-employee@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Max","last_name":"Mustermann"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code)
  values (c_org, 'Haustechnik Sonnenberg Auftragszeiten', c_admin, 'JOBTIMER');
  insert into public.organization_members (organization_id, user_id, role) values (c_org, c_employee, 'employee');
  update public.employee_records set entry_date = '2026-06-01' where organization_id = c_org;
  insert into public.jobs (id, organization_id, title, created_by)
  select format('12100000-0000-4000-8000-00000000003%s', number)::uuid, c_org, 'Auftrag ' || number, c_admin
  from generate_series(1, 3) number;
  insert into public.time_entries (id, user_id, organization_id, entry_type, timestamp, is_manual, status)
  values ('12100000-0000-4000-8000-000000000040', c_employee, c_org, 'clock_in', '2026-07-01T07:00:00Z',
    true, 'approved');
end $$
$setup$);

create temporary table job_time_second_pid on commit drop as
select pid from dblink('job_time_second', 'select pg_backend_pid()') as second(pid integer);

-- The employee asks for three hours on the job, on one day in July 2026.
create function pg_temp.file_correction(p_day integer, p_job text) returns text language sql as $$
  select format($file$
    do $do$
    begin
      perform public.create_time_correction_request('12100000-0000-4000-8000-000000000020', employee.id,
        employee.user_id, gen_random_uuid(), 'add', 'Nachgetragen', repeat(md5(gen_random_uuid()::text), 2),
        repeat(md5(gen_random_uuid()::text), 2), '{"schemaVersion":1,"facts":[]}',
        jsonb_build_object('schemaVersion', 1, 'facts', jsonb_build_array(
          jsonb_build_object('factId', gen_random_uuid(), 'employeeRecordId', employee.id,
            'userId', employee.user_id, 'entryType', 'clock_in', 'timestamp', '2026-07-%1$sT07:00:00.000Z',
            'jobId', %2$L, 'isManual', true),
          jsonb_build_object('factId', gen_random_uuid(), 'employeeRecordId', employee.id,
            'userId', employee.user_id, 'entryType', 'clock_out', 'timestamp', '2026-07-%1$sT10:00:00.000Z',
            'jobId', null, 'isManual', true))),
        '[]')
      from public.employee_records employee
      where employee.organization_id = '12100000-0000-4000-8000-000000000020'
        and employee.user_id = '12100000-0000-4000-8000-000000000022';
      if not found then raise exception 'the fixture has no employee record'; end if;
    end $do$
  $file$, p_day, p_job);
$$;

-- The first session runs its statement and keeps it open; the second must wait for it and be refused
-- with p_refusal once the first commits.
create function pg_temp.expect_second_refused(p_label text, p_first text, p_second text, p_refusal text)
returns void language plpgsql as $$
declare
  v_pid constant integer := (select pid from job_time_second_pid);
  v_answer text;
begin
  perform dblink_exec('job_time_first', 'begin');
  perform dblink_exec('job_time_first', p_first);
  perform dblink_send_query('job_time_second', p_second);
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if dblink_is_busy('job_time_second') = 0 then
      raise exception '%: the second session did not wait for the first', p_label;
    end if;
  end loop;
  perform dblink_exec('job_time_first', 'commit');
  perform * from dblink_get_result('job_time_second', false) as result(status text);
  v_answer := dblink_error_message('job_time_second');
  -- The empty result that ends the query frees the connection for the next case.
  perform * from dblink_get_result('job_time_second', false) as result(status text);
  if coalesce(position(p_refusal in v_answer), 0) = 0 then
    raise exception '%: the second session answered % instead of %', p_label, v_answer, p_refusal;
  end if;
end;
$$;

select pg_temp.expect_second_refused('a deletion while a correction is filed',
  pg_temp.file_correction(10, '12100000-0000-4000-8000-000000000031'),
  'delete from public.jobs where id = ''12100000-0000-4000-8000-000000000031''',
  'work_with_history_cannot_be_deleted');
select pg_temp.expect_second_refused('a correction while its job is deleted',
  'delete from public.jobs where id = ''12100000-0000-4000-8000-000000000032''',
  pg_temp.file_correction(11, '12100000-0000-4000-8000-000000000032'),
  'time_correction_stale_source');
select pg_temp.expect_second_refused('a deletion while an entry moves onto the job',
  $entry$do $do$ begin
    perform public.save_time_entry_block('12100000-0000-4000-8000-000000000021', entry.organization_id, entry.user_id,
      revision.revision, jsonb_build_array(jsonb_build_object('id', entry.id, 'updated_at', entry.updated_at)),
      jsonb_build_array(jsonb_build_object('id', entry.id, 'job_id', '12100000-0000-4000-8000-000000000033')), '[]', '{}')
    from public.time_entries entry join public.time_timeline_revisions revision using (organization_id)
    where entry.id = '12100000-0000-4000-8000-000000000040';
    if not found then raise exception 'the fixture has no entry'; end if;
  end $do$$entry$,
  'delete from public.jobs where id = ''12100000-0000-4000-8000-000000000033''',
  'work_with_history_cannot_be_deleted');

do $$
begin
  if (select array_agg(right(id::text, 1) order by id) from public.jobs
      where organization_id = '12100000-0000-4000-8000-000000000020') is distinct from array['1', '3']
  then raise exception 'the races did not leave exactly the two jobs that time names'; end if;
  if (select count(*) from public.time_correction_requests
      where organization_id = '12100000-0000-4000-8000-000000000020') is distinct from 1::bigint
  then raise exception 'a refused correction left a request'; end if;
end;
$$;

select dblink_exec('job_time_setup', statement) from job_time_cleanup;
select dblink_disconnect(session) from unnest(array['job_time_first', 'job_time_second', 'job_time_setup']) session;
rollback;
