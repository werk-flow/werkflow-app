-- No function decides by a project's state while a job is just changing it
-- (werk-flow/werkflow-planning#1255). The project has no own state, so its jobs
-- decide:
-- 1. Its last open job is being cancelled: a change by hand, parking, a
--    reservation, a purchase order and a work template
--    (werk-flow/werkflow-planning#1326) are each refused at once.
-- 2. A row that only refers to a job is being added: the reservation, the order
--    and the template go through at once. Parking writes the job too, so it is
--    refused at once instead of waiting for that row.
-- 3. The clock holds the responsible person and goes on to a job: parking waits
--    for the person and holds no job meanwhile.
--
-- The sessions need committed rows, so this file writes one synthetic
-- organization through dblink connections and deletes it at the start (a run
-- that broke off) and at the end. The main session only orchestrates and rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('state_setup', 'dbname=postgres user=supabase_admin');
select dblink_connect('state_job', 'dbname=postgres user=postgres');
select dblink_connect('state_call', 'dbname=postgres user=postgres');
-- The work and stock histories are immutable, so the cleanup of this file's own
-- organization runs with triggers off.
create temporary table state_cleanup (statement text) on commit drop;
insert into state_cleanup values ($cleanup$
do $$
declare
  v_org constant uuid := '12551000-0000-4000-8000-000000000010';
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
  delete from auth.users where id = '12551000-0000-4000-8000-000000000001';
end $$
$cleanup$);
select dblink_exec('state_setup', statement) from state_cleanup;

select dblink_exec('state_setup', $setup$
do $$
declare
  v_template uuid;
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('12551000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'project-state-race@example.test', '', now(), '{}',
   '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('12551000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Projektstand',
   '12551000-0000-4000-8000-000000000001', 'STATERACE');
  insert into public.inventory_suppliers (id, organization_id, name) values
  ('12551000-0000-4000-8000-000000000060', '12551000-0000-4000-8000-000000000010', 'Großhandel Nordrohr');
  insert into public.inventory_items (id, organization_id, name, item_type, unit) values
  ('12551000-0000-4000-8000-000000000020', '12551000-0000-4000-8000-000000000010',
   'Pressfitting 15 mm', 'material', 'piece');
  insert into public.inventory_locations (id, organization_id, name, location_type) values
  ('12551000-0000-4000-8000-000000000030', '12551000-0000-4000-8000-000000000010', 'Hauptlager', 'storage');
  insert into public.projects (id, organization_id, name, created_by) values
  ('12551000-0000-4000-8000-000000000040', '12551000-0000-4000-8000-000000000010',
   'Bad Musterstraße', '12551000-0000-4000-8000-000000000001');
  insert into public.jobs (id, organization_id, project_id, title, created_by, execution_state) values
  ('12551000-0000-4000-8000-000000000051', '12551000-0000-4000-8000-000000000010',
   '12551000-0000-4000-8000-000000000040', 'Rohinstallation', '12551000-0000-4000-8000-000000000001',
   'cancelled'),
  ('12551000-0000-4000-8000-000000000052', '12551000-0000-4000-8000-000000000010',
   '12551000-0000-4000-8000-000000000040', 'Montage', '12551000-0000-4000-8000-000000000001',
   'not_started');
  insert into public.job_material_lines (id, organization_id, project_id, item_id, planned_quantity) values
  ('12551000-0000-4000-8000-000000000070', '12551000-0000-4000-8000-000000000010',
   '12551000-0000-4000-8000-000000000040', '12551000-0000-4000-8000-000000000020', 10);
  perform public.record_inventory_movement('12551000-0000-4000-8000-000000000010',
    '12551000-0000-4000-8000-000000000001', '12551000-0000-4000-8000-000000000020',
    '12551000-0000-4000-8000-000000000030', 'initial_count', 100);
  v_template := public.create_work_template('12551000-0000-4000-8000-000000000010', 'project',
    'Heizungswartung', '12551000-0000-4000-8000-000000000001');
  perform public.save_work_template_draft('12551000-0000-4000-8000-000000000010', v_template,
    '12551000-0000-4000-8000-000000000001', 'Heizungswartung', null,
    '[{"id":"12551000-0000-4000-8000-000000000081","item_kind":"task","content":"Anlage prüfen",
      "requirement_state":"required","sort_order":0}]');
  perform public.publish_work_template('12551000-0000-4000-8000-000000000010', v_template,
    '12551000-0000-4000-8000-000000000001');
end $$;
$setup$);

create function pg_temp.call_statement(p_call text) returns text language sql as $$
  select case p_call
    when 'change by hand' then $call$
      select execution_state::text from public.transition_work_execution(
        p_organization_id => '12551000-0000-4000-8000-000000000010',
        p_actor_id => '12551000-0000-4000-8000-000000000001', p_target_type => 'project',
        p_target_id => '12551000-0000-4000-8000-000000000040', p_expected_version => 0,
        p_to_state => 'in_progress', p_reason => 'Absprache mit dem Kunden.')
    $call$
    when 'parking' then $call$
      select public.park_work_target('12551000-0000-4000-8000-000000000010',
        '12551000-0000-4000-8000-000000000001', 'project', '12551000-0000-4000-8000-000000000040', 0,
        'material', null, (select id from public.employee_records
          where organization_id = '12551000-0000-4000-8000-000000000010'
            and user_id = '12551000-0000-4000-8000-000000000001'),
        (now() at time zone 'Europe/Berlin')::date)::text
    $call$
    when 'reservation' then $call$
      select public.set_job_material_reservation('12551000-0000-4000-8000-000000000010',
        '12551000-0000-4000-8000-000000000001', '12551000-0000-4000-8000-000000000070',
        '12551000-0000-4000-8000-000000000020', '12551000-0000-4000-8000-000000000030', 5)::text
    $call$
    when 'order' then $call$
      select public.create_purchase_order('12551000-0000-4000-8000-000000000010',
        '12551000-0000-4000-8000-000000000001', '12551000-0000-4000-8000-0000000000f1',
        '12551000-0000-4000-8000-000000000060', null, '12551000-0000-4000-8000-000000000040', null,
        'bestellt', null, null, '[{"itemId":"12551000-0000-4000-8000-000000000020","quantity":2,
          "unitText":"Stück","unit":"piece"}]')::text
    $call$
    when 'template' then $call$
      select public.apply_work_template('12551000-0000-4000-8000-000000000010',
        (select current_published_version_id from public.work_templates
          where organization_id = '12551000-0000-4000-8000-000000000010'),
        '12551000-0000-4000-8000-000000000001', 'project-state-race',
        p_project_id => '12551000-0000-4000-8000-000000000040')::text
    $call$
  end;
$$;

-- Sends the call and answers how it ended: its refusal, or OK. It must never
-- wait for the other session. Polls the blocking fact, with no sleep or private deadline.
create function pg_temp.end_of_call(p_call text) returns text language plpgsql as $$
declare
  v_job_pid integer;
  v_call_pid integer;
  v_end text;
begin
  select pid into v_job_pid from dblink('state_job', 'select pg_backend_pid()') as session(pid integer);
  select pid into v_call_pid from dblink('state_call', 'select pg_backend_pid()') as session(pid integer);
  perform dblink_send_query('state_call', pg_temp.call_statement(p_call));
  while dblink_is_busy('state_call') = 1 loop
    if v_job_pid = any(pg_blocking_pids(v_call_pid)) then
      raise exception 'the % must not wait for a job while it holds the project', p_call;
    end if;
  end loop;
  perform * from dblink_get_result('state_call', false) as result(answer text);
  v_end := dblink_error_message('state_call');
  perform * from dblink_get_result('state_call', false) as result(answer text);
  return v_end;
end;
$$;

do $$
declare
  v_case record;
  v_end text;
  v_call text;
  v_connection text;
  v_failure text;
  v_job_pid integer;
  v_call_pid integer;
begin
  -- 1. The cancellation of the last open job has not committed yet.
  perform dblink_exec('state_job', 'begin');
  perform * from dblink('state_job', $cancel$
    select execution_state::text from public.transition_work_execution(
      p_organization_id => '12551000-0000-4000-8000-000000000010',
      p_actor_id => '12551000-0000-4000-8000-000000000001', p_target_type => 'job',
      p_target_id => '12551000-0000-4000-8000-000000000052', p_expected_version => 0,
      p_to_state => 'cancelled', p_reason => 'Kunde hat abgesagt.')
  $cancel$) as cancelled(state text);
  for v_case in select * from (values
    ('change by hand', 'work_transition_stale_version'), ('parking', 'work_transition_stale_version'),
    ('reservation', 'work_state_changing'), ('order', 'work_state_changing'),
    ('template', 'work_state_changing')
  ) cases(call, refusal) loop
    v_end := pg_temp.end_of_call(v_case.call);
    if strpos(v_end, v_case.refusal) = 0 then
      raise exception 'the % during the cancellation of the last job ended with % instead of %',
        v_case.call, v_end, v_case.refusal;
    end if;
  end loop;
  perform dblink_exec('state_job', 'rollback');

  -- 2. A new planned line of a job holds the job only for its reference.
  perform dblink_exec('state_job', 'begin');
  perform dblink_exec('state_job', $line$
    insert into public.job_material_lines (organization_id, job_id, item_id, planned_quantity) values
    ('12551000-0000-4000-8000-000000000010', '12551000-0000-4000-8000-000000000052',
     '12551000-0000-4000-8000-000000000020', 3)
  $line$);
  v_end := pg_temp.end_of_call('parking');
  if strpos(v_end, 'work_transition_stale_version') = 0 then
    raise exception 'the parking beside a new row that refers to a job ended with %', v_end;
  end if;
  foreach v_call in array array['reservation', 'order', 'template'] loop
    v_end := pg_temp.end_of_call(v_call);
    if v_end is distinct from 'OK' then
      raise exception 'the % beside a new row that refers to a job was refused: %', v_call, v_end;
    end if;
  end loop;
  perform dblink_exec('state_job', 'rollback');

  -- 3. The clock takes the person first, then the job.
  perform dblink_exec('state_job', 'begin');
  perform * from dblink('state_job', $person$
    select id::text from public.employee_records
    where organization_id = '12551000-0000-4000-8000-000000000010'
      and user_id = '12551000-0000-4000-8000-000000000001' for update
  $person$) as person(id text);
  select pid into v_job_pid from dblink('state_job', 'select pg_backend_pid()') as session(pid integer);
  select pid into v_call_pid from dblink('state_call', 'select pg_backend_pid()') as session(pid integer);
  perform dblink_exec('state_call', 'begin');
  perform dblink_send_query('state_call', pg_temp.call_statement('parking'));
  while not v_job_pid = any(pg_blocking_pids(v_call_pid)) loop
    if dblink_is_busy('state_call') = 0 then
      raise exception 'the parking did not wait for the responsible person';
    end if;
  end loop;
  -- Fails at once when parking already holds the job.
  perform * from dblink('state_job', $job$
    select id::text from public.jobs
    where id = '12551000-0000-4000-8000-000000000052' for no key update nowait
  $job$) as job(id text);
  perform dblink_exec('state_job', 'rollback');
  perform * from dblink_get_result('state_call', false) as result(answer text);
  v_end := dblink_error_message('state_call');
  perform * from dblink_get_result('state_call', false) as result(answer text);
  perform dblink_exec('state_call', 'rollback');
  if v_end is distinct from 'OK' then
    raise exception 'the parking after the clock was refused: %', v_end;
  end if;

  -- Control: with no session in the way the change by hand goes through too.
  v_end := pg_temp.end_of_call('change by hand');
  if v_end is distinct from 'OK' then
    raise exception 'the change by hand without a crossing change was refused: %', v_end;
  end if;
exception when others then
  v_failure := sqlerrm;
  begin
    foreach v_connection in array array['state_job', 'state_call'] loop
      if dblink_is_busy(v_connection) = 1 then perform dblink_cancel_query(v_connection); end if;
      perform dblink_disconnect(v_connection);
    end loop;
    perform dblink_exec('state_setup', statement) from state_cleanup;
  exception when others then
    raise exception '%', v_failure using detail = 'Fixture cleanup failed too: ' || sqlerrm;
  end;
  raise;
end $$;
select dblink_exec('state_setup', statement) from state_cleanup;
select dblink_disconnect('state_call');
select dblink_disconnect('state_job');
select dblink_disconnect('state_setup');
rollback;
