-- A release never hands over a project from a state that a job is just leaving
-- (werk-flow/werkflow-planning#1253). The project has no own state, so its jobs
-- decide:
-- 1. A job is being reopened: the release is refused at once.
-- 2. A job is being added: the release waits for it, then counts it.
-- 3. A charging basis is being saved, which locks the job and then its project:
--    the release is refused at once, so the two never wait for each other.
--
-- The sessions need committed rows, so this file writes one synthetic
-- organization through dblink connections and deletes it at the start (a run
-- that broke off) and at the end. The main session only orchestrates and rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('handover_setup', 'dbname=postgres user=supabase_admin');
select dblink_connect('handover_job', 'dbname=postgres user=postgres');
select dblink_connect('handover_release', 'dbname=postgres user=postgres');
-- A handover's history is immutable, so the cleanup of this file's own
-- organization runs with triggers off.
create temporary table handover_cleanup (statement text) on commit drop;
insert into handover_cleanup values ($cleanup$
do $$
declare
  v_org constant uuid := '12531000-0000-4000-8000-000000000010';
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
  delete from auth.users where id = '12531000-0000-4000-8000-000000000001';
end $$
$cleanup$);
select dblink_exec('handover_setup', statement) from handover_cleanup;

select dblink_exec('handover_setup', $setup$
do $$ begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('12531000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'project-handover-race@example.test', '', now(), '{}',
   '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('12531000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Übergabe',
   '12531000-0000-4000-8000-000000000001', 'PRJRACE');
  insert into public.projects (id, organization_id, name, created_by) values
  ('12531000-0000-4000-8000-000000000060', '12531000-0000-4000-8000-000000000010',
   'Bad Musterstraße', '12531000-0000-4000-8000-000000000001');
  insert into public.jobs (id, organization_id, project_id, title, created_by, execution_state) values
  ('12531000-0000-4000-8000-000000000051', '12531000-0000-4000-8000-000000000010',
   '12531000-0000-4000-8000-000000000060', 'Rohinstallation', '12531000-0000-4000-8000-000000000001',
   'execution_complete'),
  ('12531000-0000-4000-8000-000000000052', '12531000-0000-4000-8000-000000000010',
   '12531000-0000-4000-8000-000000000060', 'Montage', '12531000-0000-4000-8000-000000000001',
   'execution_complete');
  insert into public.documents (id, organization_id, display_name, original_file_name, size_bytes,
    storage_path, uploaded_by) values
  ('12531000-0000-4000-8000-000000000070', '12531000-0000-4000-8000-000000000010', 'Prüfprotokoll',
   'pruefprotokoll.pdf', 1,
   '12531000-0000-4000-8000-000000000010/12531000-0000-4000-8000-000000000070/pruefprotokoll.pdf',
   '12531000-0000-4000-8000-000000000001');
  insert into public.document_links (organization_id, document_id, project_id, created_by) values
  ('12531000-0000-4000-8000-000000000010', '12531000-0000-4000-8000-000000000070',
   '12531000-0000-4000-8000-000000000060', '12531000-0000-4000-8000-000000000001');
  perform public.save_work_handover_draft(
    p_organization_id => '12531000-0000-4000-8000-000000000010',
    p_actor_id => '12531000-0000-4000-8000-000000000001', p_target_type => 'project',
    p_target_id => '12531000-0000-4000-8000-000000000060',
    p_package_id => '12531000-0000-4000-8000-000000000080', p_expected_version => 0,
    p_request_id => '12531000-0000-4000-8000-000000000081',
    p_items => '[{"id":"12531000-0000-4000-8000-000000000082","source_kind":"document_version",
      "document_id":"12531000-0000-4000-8000-000000000070","document_version_number":1,
      "document_storage_path":"12531000-0000-4000-8000-000000000010/12531000-0000-4000-8000-000000000070/pruefprotokoll.pdf",
      "customer_label":"Prüfprotokoll","sort_order":0}]');
end $$;
$setup$);

-- The release with the gates of the moment it is sent, so a refusal is about
-- the crossing change and not about an old preview.
create function pg_temp.release_statement() returns text language sql as $$
  select $release$
    select public.release_work_handover(
      p_organization_id => '12531000-0000-4000-8000-000000000010',
      p_actor_id => '12531000-0000-4000-8000-000000000001',
      p_package_id => '12531000-0000-4000-8000-000000000080',
      p_release_id => '12531000-0000-4000-8000-000000000090', p_request_id => gen_random_uuid(),
      p_expected_package_version => 1, p_expected_execution_version => 0,
      p_expected_gate_fingerprint => public.get_work_handover_gate_snapshot(
        '12531000-0000-4000-8000-000000000010', '12531000-0000-4000-8000-000000000001',
        'project', '12531000-0000-4000-8000-000000000060') ->> 'fingerprint',
      p_handover_reason => 'Übergabe an Kunden', p_override_gates => true,
      p_override_reason => 'Offene Punkte sind ausgewiesen.',
      p_target_snapshot => '{}', p_time_summary => '{}', p_material_summary => '{}',
      p_responsibility_snapshot => '{}', p_unassessed_facts => '[]',
      p_item_payloads => '[{"draft_item_id":"12531000-0000-4000-8000-000000000082","customer_payload":{}}]',
      p_document_id => gen_random_uuid(), p_document_link_id => gen_random_uuid(),
      p_storage_path => '12531000-0000-4000-8000-000000000010/work-handover-packages/'
        || '12531000-0000-4000-8000-000000000090/' || gen_random_uuid() || '-sql-test-v1-' || repeat('b', 64) || '.html',
      p_file_name => 'uebergabe.html', p_size_bytes => 1,
      p_renderer_version => 'sql-test-v1', p_content_hash => repeat('b', 64))::text
  $release$;
$$;

-- How the release that was sent ended: its refusal, or OK.
create function pg_temp.release_end() returns text language plpgsql as $$
declare
  v_end text;
begin
  perform * from dblink_get_result('handover_release', false) as result(answer text);
  v_end := dblink_error_message('handover_release');
  perform * from dblink_get_result('handover_release', false) as result(answer text);
  return v_end;
end;
$$;

-- Wait for the blocking fact, with no sleep or private deadline.
do $$
declare
  v_job_pid integer;
  v_release_pid integer;
  v_end text;
  v_own_state text;
  v_step text;
  v_connection text;
  v_failure text;
begin
  select pid into v_job_pid from dblink('handover_job', 'select pg_backend_pid()') as session(pid integer);
  select pid into v_release_pid from dblink('handover_release', 'select pg_backend_pid()') as session(pid integer);

  -- 1 and 3: the other session holds a job's row. The reopening has changed it;
  -- the charging basis has taken only its first lock, the job's.
  foreach v_step in array array['reopening', 'charging basis'] loop
    perform dblink_exec('handover_job', 'begin');
    if v_step = 'reopening' then
      perform * from dblink('handover_job', $reopen$
        select execution_state::text from public.transition_work_execution(
          p_organization_id => '12531000-0000-4000-8000-000000000010', p_target_type => 'job',
          p_target_id => '12531000-0000-4000-8000-000000000052', p_to_state => 'in_progress',
          p_expected_version => 0, p_actor_id => '12531000-0000-4000-8000-000000000001',
          p_reason => 'Ventil undicht.')
      $reopen$) as reopened(state text);
    else
      perform * from dblink('handover_job', $lock$
        select id from public.jobs where id = '12531000-0000-4000-8000-000000000052' for update
      $lock$) as locked(id uuid);
    end if;
    perform dblink_send_query('handover_release', pg_temp.release_statement());
    while dblink_is_busy('handover_release') = 1 loop
      if v_job_pid = any(pg_blocking_pids(v_release_pid)) then
        raise exception 'a release must not wait for the job of a % while it holds the project', v_step;
      end if;
    end loop;
    v_end := pg_temp.release_end();
    if v_end !~ 'work_handover_gate_stale' then
      raise exception 'a release during a % ended with % instead of work_handover_gate_stale', v_step, v_end;
    end if;
    if v_step = 'reopening' then
      perform dblink_exec('handover_job', 'rollback');
    else
      perform * from dblink('handover_job', $save$
        select public.record_work_charging_basis('12531000-0000-4000-8000-000000000001',
          '12531000-0000-4000-8000-000000000010', 'job', '12531000-0000-4000-8000-000000000052',
          0, '12531000-0000-4000-8000-0000000000a1', 'festpreis', 'Erika Musterfrau',
          '2026-07-15', 'telefon', '', 48000, 'Montage')::text
      $save$) as saved(answer text);
      perform dblink_exec('handover_job', 'commit');
    end if;
  end loop;

  -- 2: the new job holds its project, so the release waits, and then it reads
  -- the jobs as they are after the wait.
  perform dblink_exec('handover_job', 'begin');
  perform dblink_exec('handover_job', $add$
    insert into public.jobs (id, organization_id, project_id, title, created_by) values
    ('12531000-0000-4000-8000-000000000053', '12531000-0000-4000-8000-000000000010',
     '12531000-0000-4000-8000-000000000060', 'Nachrüstung', '12531000-0000-4000-8000-000000000001')
  $add$);
  perform dblink_send_query('handover_release', pg_temp.release_statement());
  while not v_job_pid = any(pg_blocking_pids(v_release_pid)) loop
    if dblink_is_busy('handover_release') = 0 then
      raise exception 'a release must wait for a job that is being added, it ended with %', pg_temp.release_end();
    end if;
  end loop;
  perform dblink_exec('handover_job', 'commit');
  v_end := pg_temp.release_end();
  if v_end !~ 'work_transition_not_allowed' then
    raise exception 'a release with a new job ended with % instead of work_transition_not_allowed', v_end;
  end if;

  select state into v_own_state from dblink('handover_setup', $read$
    select coalesce(execution_state_override::text, 'none') || ' ' || (
      select count(*) from public.work_handover_releases
      where organization_id = '12531000-0000-4000-8000-000000000010')
    from public.projects where id = '12531000-0000-4000-8000-000000000060'
  $read$) as project(state text);
  if v_own_state is distinct from 'none 0' then
    raise exception 'the refused releases left the project at %', v_own_state;
  end if;

  -- Control: with the new job gone and no session in the way, the same release goes through.
  perform dblink_exec('handover_setup', 'delete from public.jobs where id = ''12531000-0000-4000-8000-000000000053''');
  perform dblink_send_query('handover_release', pg_temp.release_statement());
  v_end := pg_temp.release_end();
  if v_end is distinct from 'OK' then
    raise exception 'the release without a crossing change was refused: %', v_end;
  end if;
exception when others then
  v_failure := sqlerrm;
  begin
    foreach v_connection in array array['handover_job', 'handover_release'] loop
      if dblink_is_busy(v_connection) = 1 then perform dblink_cancel_query(v_connection); end if;
      perform dblink_disconnect(v_connection);
    end loop;
    perform dblink_exec('handover_setup', statement) from handover_cleanup;
  exception when others then
    raise exception '%', v_failure using detail = 'Fixture cleanup failed too: ' || sqlerrm;
  end;
  raise;
end $$;
select dblink_exec('handover_setup', statement) from handover_cleanup;
select dblink_disconnect('handover_release');
select dblink_disconnect('handover_job');
select dblink_disconnect('handover_setup');
rollback;
