-- Assignment removal must not roll back an overlapping Anlage edit.
-- A single removal and a whole-team replacement must both serialize safely.
-- A customer, site or contact edit waits for neither, nor for a busy signal row.
-- Only these committed synthetic fixtures cross sessions; cleanup runs at both ends.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('equipment_setup', 'dbname=postgres user=postgres');
select dblink_connect('equipment_remove', 'dbname=postgres user=postgres');
select dblink_connect('equipment_edit', 'dbname=postgres user=postgres');
create temporary table equipment_cleanup (statement text) on commit drop;
insert into equipment_cleanup values
  ($cleanup$do $$ begin
    perform set_config('app.deleting_organization_ids', '58410000-0000-4000-8000-000000000010', true);
    delete from public.organizations where id = '58410000-0000-4000-8000-000000000010';
  end $$;$cleanup$),
  ($cleanup$delete from auth.users where id in (
    '58410000-0000-4000-8000-000000000001', '58410000-0000-4000-8000-000000000002',
    '58410000-0000-4000-8000-000000000003')$cleanup$);
select dblink_exec('equipment_setup', statement) from equipment_cleanup;
select dblink_exec('equipment_setup', $setup$
do $$ begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select person.id::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    person.email, '', now(), '{}', jsonb_build_object('first_name', person.name, 'last_name', 'Musterfrau'), now(), now()
  from (values
    ('58410000-0000-4000-8000-000000000001', 'equipment-race-office@example.test', 'Erika'),
    ('58410000-0000-4000-8000-000000000002', 'equipment-race-worker@example.test', 'Max'),
    ('58410000-0000-4000-8000-000000000003', 'equipment-race-colleague@example.test', 'Mara')
  ) person(id, email, name);
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('58410000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Signal',
   '58410000-0000-4000-8000-000000000001', 'EQPRACE');
  insert into public.organization_members (organization_id, user_id, role) values
  ('58410000-0000-4000-8000-000000000010', '58410000-0000-4000-8000-000000000002', 'employee'),
  ('58410000-0000-4000-8000-000000000010', '58410000-0000-4000-8000-000000000003', 'employee');
  insert into public.clients (id, organization_id, name) values
  ('58410000-0000-4000-8000-000000000020', '58410000-0000-4000-8000-000000000010', 'Hausverwaltung Lindenhof');
  insert into public.client_sites (id, organization_id, client_id, name, is_primary, created_by) values
  ('58410000-0000-4000-8000-000000000021', '58410000-0000-4000-8000-000000000010',
   '58410000-0000-4000-8000-000000000020', 'Heizraum', true, '58410000-0000-4000-8000-000000000001');
  insert into public.jobs (id, organization_id, title, created_by, client_id, site_id) values
  ('58410000-0000-4000-8000-000000000030', '58410000-0000-4000-8000-000000000010',
   'Wärmepumpe prüfen', '58410000-0000-4000-8000-000000000001',
   '58410000-0000-4000-8000-000000000020', '58410000-0000-4000-8000-000000000021');
  insert into public.job_assignments (id, job_id, user_id, assigned_by) values
  ('58410000-0000-4000-8000-000000000050', '58410000-0000-4000-8000-000000000030',
   '58410000-0000-4000-8000-000000000002', '58410000-0000-4000-8000-000000000001');
  perform public.create_installed_equipment('58410000-0000-4000-8000-000000000010',
    '58410000-0000-4000-8000-000000000040',
    '{"clientId":"58410000-0000-4000-8000-000000000020","siteId":"58410000-0000-4000-8000-000000000021",
      "name":"Anlage vor Disposition","category":"heat_generation","state":"active","identifiers":[]}',
    '58410000-0000-4000-8000-000000000001', '58410000-0000-4000-8000-0000000000a1');
  perform set_config('app.installed_equipment_write', 'true', true);
  insert into public.installed_equipment_work_links (organization_id, equipment_id, job_id, created_by) values
  ('58410000-0000-4000-8000-000000000010', '58410000-0000-4000-8000-000000000040',
   '58410000-0000-4000-8000-000000000030', '58410000-0000-4000-8000-000000000001');
end $$;
$setup$);

-- Wait for the blocking fact, with no sleep or private deadline.
do $$
declare
  remover integer;
  editor integer;
  gate integer;
  blockers integer[];
  answer text;
  saved_name text;
  signals integer;
  connection text;
  command text;
  failure text;
  saved_street text;
begin
  select pid into remover from dblink('equipment_remove', 'select pg_backend_pid()') as session(pid integer);
  select pid into editor from dblink('equipment_edit', 'select pg_backend_pid()') as session(pid integer);

  -- Another save holds the signal row for as long as this one runs: the address
  -- is saved all the same, without its signal.
  perform dblink_exec('equipment_setup', 'begin');
  perform dblink_exec('equipment_setup', $busy$
    insert into public.job_equipment_signals (assignment_id, organization_id, user_id) values
    ('58410000-0000-4000-8000-000000000050', '58410000-0000-4000-8000-000000000010',
     '58410000-0000-4000-8000-000000000002')
  $busy$);
  perform dblink_send_query('equipment_edit', $edit$
    select 1 from public.update_client_site('58410000-0000-4000-8000-000000000001',
      '58410000-0000-4000-8000-000000000010', '58410000-0000-4000-8000-000000000021', '{"street":"Lindenweg 4"}')
  $edit$);
  perform * from dblink_get_result('equipment_edit', false) as result(done integer);
  if dblink_error_message('equipment_edit') is distinct from 'OK' then
    raise exception 'a site edit must survive a signal row it cannot get: %', dblink_error_message('equipment_edit');
  end if;
  perform * from dblink_get_result('equipment_edit', false) as result(done integer);
  perform dblink_exec('equipment_setup', 'rollback');
  select street, signal_count into saved_street, signals from dblink('equipment_setup', $read$
    select street, (select count(*)::integer from public.job_equipment_signals
      where organization_id = '58410000-0000-4000-8000-000000000010')
    from public.client_sites where id = '58410000-0000-4000-8000-000000000021'
  $read$) as saved(street text, signal_count integer);
  if saved_street is distinct from 'Lindenweg 4' or signals is distinct from 0 then
    raise exception 'the site edit must persist and drop only its signal';
  end if;

  perform dblink_exec('equipment_remove', 'begin');
  answer := dblink_exec('equipment_remove',
    'delete from public.job_assignments where id = ''58410000-0000-4000-8000-000000000050''');
  if answer is distinct from 'DELETE 1' then raise exception 'the race must hold an existing assignment removal'; end if;

  -- The removal stays open throughout, so an edit that finishes did not wait for it.
  perform dblink_send_query('equipment_edit', $edit$
    select 1 from public.update_client_site('58410000-0000-4000-8000-000000000001',
      '58410000-0000-4000-8000-000000000010', '58410000-0000-4000-8000-000000000021', '{"street":"Lindenweg 5"}')
  $edit$);
  while dblink_is_busy('equipment_edit') = 1 loop
    if remover = any(pg_blocking_pids(editor)) then
      raise exception 'a site edit must not wait for an assignment removal';
    end if;
  end loop;
  perform * from dblink_get_result('equipment_edit', false) as result(done integer);
  if dblink_error_message('equipment_edit') is distinct from 'OK' then
    raise exception 'a site edit must survive a concurrent assignment removal: %', dblink_error_message('equipment_edit');
  end if;
  perform * from dblink_get_result('equipment_edit', false) as result(done integer);

  perform dblink_send_query('equipment_edit', $edit$
    select 1 from public.update_installed_equipment_details('58410000-0000-4000-8000-000000000010',
      '58410000-0000-4000-8000-000000000040',
      (select version from public.installed_equipment where id = '58410000-0000-4000-8000-000000000040'),
      '{"name":"Anlage nach Disposition","category":"heat_generation","identifiers":[],"reason":"Typenschild geprüft"}',
      '58410000-0000-4000-8000-000000000001', '58410000-0000-4000-8000-0000000000a2')
  $edit$);
  while not remover = any(pg_blocking_pids(editor)) loop
    if dblink_is_busy('equipment_edit') = 0 then
      raise exception 'the office edit must wait for the overlapping assignment removal';
    end if;
  end loop;
  perform dblink_exec('equipment_remove', 'commit');
  perform * from dblink_get_result('equipment_edit', false) as result(done integer);
  if dblink_error_message('equipment_edit') is distinct from 'OK' then
    raise exception 'an Anlage edit must survive concurrent assignment removal: %', dblink_error_message('equipment_edit');
  end if;
  perform * from dblink_get_result('equipment_edit', false) as result(done integer);
  select name, signal_count into saved_name, signals from dblink('equipment_setup', $read$
    select name, (select count(*)::integer from public.job_equipment_signals
      where organization_id = '58410000-0000-4000-8000-000000000010')
    from public.installed_equipment where id = '58410000-0000-4000-8000-000000000040'
  $read$) as saved(name text, signal_count integer);
  if saved_name is distinct from 'Anlage nach Disposition' or signals is distinct from 0 then
    raise exception 'the office edit must persist without a signal to the removed assignment';
  end if;

  -- Put the higher ID first in the heap and in the job/user index. The editor
  -- holds the lower ID while the gate holds the higher one. Team replacement
  -- must wait on the editor before it can delete either row, regardless of scan order.
  perform dblink_exec('equipment_setup', $team$
    insert into public.job_assignments (id, job_id, user_id, assigned_by) values
    ('58410000-0000-4000-8000-000000000051', '58410000-0000-4000-8000-000000000030',
     '58410000-0000-4000-8000-000000000002', '58410000-0000-4000-8000-000000000001'),
    ('58410000-0000-4000-8000-000000000050', '58410000-0000-4000-8000-000000000030',
     '58410000-0000-4000-8000-000000000003', '58410000-0000-4000-8000-000000000001')
  $team$);
  select pid into gate from dblink('equipment_setup', 'select pg_backend_pid()') as session(pid integer);
  perform dblink_exec('equipment_setup', 'begin');
  perform * from dblink('equipment_setup', $gate$
    select id from public.job_assignments where id = '58410000-0000-4000-8000-000000000051' for update
  $gate$) as held(id uuid);
  perform dblink_send_query('equipment_edit', $edit$
    select 1 from public.update_installed_equipment_details('58410000-0000-4000-8000-000000000010',
      '58410000-0000-4000-8000-000000000040',
      (select version from public.installed_equipment where id = '58410000-0000-4000-8000-000000000040'),
      '{"name":"Anlage nach Teamwechsel","category":"heat_generation","identifiers":[],"reason":"Typenschild geprüft"}',
      '58410000-0000-4000-8000-000000000001', '58410000-0000-4000-8000-0000000000a3')
  $edit$);
  while not gate = any(pg_blocking_pids(editor)) loop
    if dblink_is_busy('equipment_edit') = 0 then
      raise exception 'the office edit must hold the lower assignment while the higher one is locked';
    end if;
  end loop;
  perform dblink_exec('equipment_remove', 'begin');
  -- Exercise the heap order a DELETE is free to use, rather than a lucky plan.
  perform dblink_exec('equipment_remove', 'set local enable_indexscan = off; set local enable_bitmapscan = off');
  perform dblink_send_query('equipment_remove', $replace$
    select 1 from public.replace_job_assignments_with_assessment(
      '58410000-0000-4000-8000-000000000010', '58410000-0000-4000-8000-000000000030',
      '{}'::uuid[], '58410000-0000-4000-8000-000000000001', current_date,
      '{}'::uuid[], '{}'::jsonb, '{}'::jsonb, null, null, null, false)
  $replace$);
  loop
    blockers := pg_blocking_pids(remover);
    exit when cardinality(blockers) > 0;
    if dblink_is_busy('equipment_remove') = 0 then
      raise exception 'team replacement must wait for the overlapping Anlage edit';
    end if;
  end loop;
  if not editor = any(blockers) or not exists (
    select 1 from pg_locks lock
    where lock.pid = remover and lock.locktype = 'tuple'
      and lock.relation = 'public.job_assignments'::regclass
      and format('(%s,%s)', lock.page, lock.tuple) = (
        select ctid::text from public.job_assignments
        where id = '58410000-0000-4000-8000-000000000050'
      )
  ) then
    raise exception 'team replacement must lock removal targets in assignment-ID order before deleting either assignee';
  end if;
  perform dblink_exec('equipment_setup', 'commit');
  perform * from dblink_get_result('equipment_edit', false) as result(done integer);
  if dblink_error_message('equipment_edit') is distinct from 'OK' then
    raise exception 'an Anlage edit must survive overlapping whole-team replacement: %', dblink_error_message('equipment_edit');
  end if;
  perform * from dblink_get_result('equipment_edit', false) as result(done integer);
  perform * from dblink_get_result('equipment_remove', false) as result(done integer);
  if dblink_error_message('equipment_remove') is distinct from 'OK' then
    raise exception 'whole-team replacement must survive an overlapping Anlage edit: %', dblink_error_message('equipment_remove');
  end if;
  perform * from dblink_get_result('equipment_remove', false) as result(done integer);
  perform dblink_exec('equipment_remove', 'commit');
  select name, signal_count into saved_name, signals from dblink('equipment_setup', $read$
    select name, (select count(*)::integer from public.job_equipment_signals
      where organization_id = '58410000-0000-4000-8000-000000000010')
    from public.installed_equipment where id = '58410000-0000-4000-8000-000000000040'
    and not exists (select 1 from public.job_assignments where job_id = '58410000-0000-4000-8000-000000000030')
  $read$) as saved(name text, signal_count integer);
  if saved_name is distinct from 'Anlage nach Teamwechsel' or signals is distinct from 0 then
    raise exception 'both saves must persist and the removed team must retain no equipment signals';
  end if;
exception when others then
  failure := sqlerrm;
  begin
    foreach connection in array array['equipment_remove', 'equipment_edit'] loop
      if dblink_is_busy(connection) = 1 then perform dblink_cancel_query(connection); end if;
      perform dblink_disconnect(connection);
    end loop;
    perform dblink_exec('equipment_setup', 'rollback');
    for command in select statement from equipment_cleanup loop
      perform dblink_exec('equipment_setup', command);
    end loop;
  exception when others then
    raise exception '%', failure using detail = 'Fixture cleanup failed too: ' || sqlerrm;
  end;
  raise;
end $$;
select dblink_exec('equipment_setup', statement) from equipment_cleanup;
select dblink_disconnect('equipment_remove');
select dblink_disconnect('equipment_edit');
select dblink_disconnect('equipment_setup');
rollback;
