\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('project_signal_setup', 'dbname=postgres user=postgres');

create function pg_temp.cleanup_project_signals() returns void language plpgsql as $$
begin
  perform dblink_exec('project_signal_setup', $cleanup$
    delete from public.organizations where id = 'c2400000-0000-4000-8000-000000000010';
    delete from auth.users where id = 'c2400000-0000-4000-8000-000000000001';
  $cleanup$);
end $$;
select pg_temp.cleanup_project_signals();

-- Committed preconditions keep their initial membership out of each tested transaction.
select dblink_exec('project_signal_setup', $setup$
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('c2400000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'project-signals@example.test', '', now(), '{}', '{}', now(), now());
  insert into public.organizations (id, name, admin_id, unique_code)
  values ('c2400000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Projektbedarf',
    'c2400000-0000-4000-8000-000000000001', 'C24SIGNAL');
  insert into public.projects (id, organization_id, name, created_by, execution_state_override)
  values
    ('c2400000-0000-4000-8000-000000000040', 'c2400000-0000-4000-8000-000000000010', 'Storniert', 'c2400000-0000-4000-8000-000000000001', null),
    ('c2400000-0000-4000-8000-000000000041', 'c2400000-0000-4000-8000-000000000010', 'Auch storniert', 'c2400000-0000-4000-8000-000000000001', null),
    ('c2400000-0000-4000-8000-000000000042', 'c2400000-0000-4000-8000-000000000010', 'Gemischt', 'c2400000-0000-4000-8000-000000000001', null),
    ('c2400000-0000-4000-8000-000000000043', 'c2400000-0000-4000-8000-000000000010', 'Übersteuert', 'c2400000-0000-4000-8000-000000000001', 'in_progress');
  insert into public.jobs (id, organization_id, title, created_by, project_id, execution_state)
  values
    ('c2400000-0000-4000-8000-000000000050', 'c2400000-0000-4000-8000-000000000010', 'Storniert', 'c2400000-0000-4000-8000-000000000001', 'c2400000-0000-4000-8000-000000000040', 'cancelled'),
    ('c2400000-0000-4000-8000-000000000051', 'c2400000-0000-4000-8000-000000000010', 'Auch storniert', 'c2400000-0000-4000-8000-000000000001', 'c2400000-0000-4000-8000-000000000041', 'cancelled'),
    ('c2400000-0000-4000-8000-000000000052', 'c2400000-0000-4000-8000-000000000010', 'Stornierter Teil', 'c2400000-0000-4000-8000-000000000001', 'c2400000-0000-4000-8000-000000000042', 'cancelled'),
    ('c2400000-0000-4000-8000-000000000053', 'c2400000-0000-4000-8000-000000000010', 'Offener Teil', 'c2400000-0000-4000-8000-000000000001', 'c2400000-0000-4000-8000-000000000042', 'not_started'),
    ('c2400000-0000-4000-8000-000000000054', 'c2400000-0000-4000-8000-000000000010', 'Übersteuerter Teil', 'c2400000-0000-4000-8000-000000000001', 'c2400000-0000-4000-8000-000000000043', 'cancelled');
  insert into public.inventory_page_signals (organization_id)
    values ('c2400000-0000-4000-8000-000000000010') on conflict do nothing;
$setup$);

select dblink_connect('project_signal_test', 'dbname=postgres user=postgres');
select dblink_exec('project_signal_test', $helper$
  create temporary table signal_writes (organization_id uuid);
  create function pg_temp.observe_project_signal() returns trigger language plpgsql as $$
  begin insert into pg_temp.signal_writes values (new.organization_id); return new; end $$;
  create function pg_temp.check_project_signal(command text, expected integer) returns void language plpgsql as $$
  begin
    update public.inventory_page_signals set updated_at = '2000-01-01'
      where organization_id = 'c2400000-0000-4000-8000-000000000010';
    truncate pg_temp.signal_writes;
    execute command;
    if exists (select 1 from pg_temp.signal_writes) then
      raise exception 'membership must not lock the signal before deferred triggers run';
    end if;
    set constraints all immediate;
    if (select count(*) from pg_temp.signal_writes) is distinct from expected::bigint
      or exists (select 1 from pg_temp.signal_writes where organization_id <> 'c2400000-0000-4000-8000-000000000010') then
      raise exception 'expected % signal writes, got %', expected, (select count(*) from pg_temp.signal_writes);
    end if;
  end $$;
$helper$);

-- Each case has a new transaction, restoring fixtures and transaction-local state.
-- No metadata/material write may provide the missing membership invalidation.
do $tests$
declare
  scenario record;
  message text;
begin
  for scenario in select * from (values
    ('inserting two active jobs into cancelled projects signals once',
      $case$insert into public.jobs (organization_id, title, created_by, project_id) values
        ('c2400000-0000-4000-8000-000000000010', 'Neuer Auftrag', 'c2400000-0000-4000-8000-000000000001', 'c2400000-0000-4000-8000-000000000040'),
        ('c2400000-0000-4000-8000-000000000010', 'Weiterer Auftrag', 'c2400000-0000-4000-8000-000000000001', 'c2400000-0000-4000-8000-000000000041')$case$, 1),
    ('moving the only active job cancels its source and reopens its target once',
      $case$update public.jobs set project_id = 'c2400000-0000-4000-8000-000000000040' where id = 'c2400000-0000-4000-8000-000000000053'$case$, 1),
    ('a move that only reopens the destination signals once',
      $case$insert into public.jobs (id, organization_id, title, created_by) values ('c2400000-0000-4000-8000-000000000055', 'c2400000-0000-4000-8000-000000000010', 'Einzelauftrag', 'c2400000-0000-4000-8000-000000000001');
        update public.jobs set project_id = 'c2400000-0000-4000-8000-000000000040' where id = 'c2400000-0000-4000-8000-000000000055'$case$, 1),
    ('detaching the only active job cancels its source once',
      $case$update public.jobs set project_id = null where id = 'c2400000-0000-4000-8000-000000000053'$case$, 1),
    ('deleting the only active job cancels its project once',
      $case$delete from public.jobs where id = 'c2400000-0000-4000-8000-000000000053'$case$, 1),
    ('deleting the last cancelled job returns its project to the empty fallback once',
      $case$delete from public.jobs where id = 'c2400000-0000-4000-8000-000000000050'$case$, 1),
    ('ordinary title schedule and legacy status edits do not signal',
      $case$update public.jobs set title = 'Neuer Titel', planned_date = current_date, status = 'in_bearbeitung' where id = 'c2400000-0000-4000-8000-000000000053'$case$, 0),
    ('an unchanged project id does not signal',
      $case$update public.jobs set project_id = project_id where id = 'c2400000-0000-4000-8000-000000000053'$case$, 0),
    ('moving a cancelled job between nonempty cancelled projects does not signal',
      $case$update public.jobs set project_id = 'c2400000-0000-4000-8000-000000000041' where id = 'c2400000-0000-4000-8000-000000000052'$case$, 0),
    ('a project override keeps membership changes silent',
      $case$delete from public.jobs where id = 'c2400000-0000-4000-8000-000000000054'$case$, 0),
    ('a move and its reversal leave cancellation unchanged and do not signal',
      $case$update public.jobs set project_id = 'c2400000-0000-4000-8000-000000000040' where id = 'c2400000-0000-4000-8000-000000000053';
        update public.jobs set project_id = 'c2400000-0000-4000-8000-000000000042' where id = 'c2400000-0000-4000-8000-000000000053'$case$, 0),
    ('standalone job creation does not signal project demand',
      $case$insert into public.jobs (organization_id, title, created_by) values ('c2400000-0000-4000-8000-000000000010', 'Einzelauftrag', 'c2400000-0000-4000-8000-000000000001')$case$, 0)
  ) cases(invariant, command, expected) loop
    perform dblink_exec('project_signal_test', 'begin');
    perform dblink_exec('project_signal_test', $observer$
      create trigger c24_observe_signal after insert or update on public.inventory_page_signals
        for each row execute function pg_temp.observe_project_signal();
    $observer$);
    perform * from dblink('project_signal_test', format('select pg_temp.check_project_signal(%L, %s)',
      scenario.command, scenario.expected)) as checked(result text);
    perform dblink_exec('project_signal_test', 'rollback');
  end loop;
exception when others then
  get stacked diagnostics message = message_text;
  begin
    perform dblink_disconnect('project_signal_test');
    perform pg_temp.cleanup_project_signals();
    perform dblink_disconnect('project_signal_setup');
  exception when others then
    raise exception '%', message using detail = 'Fixture cleanup also failed: ' || sqlerrm;
  end;
  raise exception '%: %', scenario.invariant, message;
end $tests$;

-- Concurrent deletion of the last two active siblings must serialize the
-- baseline reads, even when the first deferred check found no change.
select dblink_connect('project_signal_other', 'dbname=postgres user=postgres');
do $race$
declare
  first_pid integer;
  second_pid integer;
  deleted bigint;
  connection text;
  message text;
  cancelled boolean;
  signalled boolean;
begin
  perform dblink_exec('project_signal_setup', $setup$
    insert into public.jobs (id, organization_id, title, created_by, project_id)
    values ('c2400000-0000-4000-8000-000000000056', 'c2400000-0000-4000-8000-000000000010',
      'Zweiter offener Teil', 'c2400000-0000-4000-8000-000000000001', 'c2400000-0000-4000-8000-000000000042');
    update public.inventory_page_signals set updated_at = '2000-01-01'
      where organization_id = 'c2400000-0000-4000-8000-000000000010';
  $setup$);
  select pid into first_pid from dblink('project_signal_test', 'select pg_backend_pid()') as session(pid integer);
  select pid into second_pid from dblink('project_signal_other', 'select pg_backend_pid()') as session(pid integer);
  perform dblink_exec('project_signal_test', $first$
    begin;
    delete from public.jobs where id = 'c2400000-0000-4000-8000-000000000053';
    set constraints all immediate;
  $first$);
  perform dblink_exec('project_signal_other', 'begin');
  perform dblink_send_query('project_signal_other', $second$
    with removed as (delete from public.jobs where id = 'c2400000-0000-4000-8000-000000000056' returning id)
    select count(*) from removed
  $second$);
  while not first_pid = any(pg_blocking_pids(second_pid)) loop
    if dblink_is_busy('project_signal_other') = 0 then
      raise exception 'concurrent sibling deletion must wait before reading its cancellation baseline';
    end if;
  end loop;
  perform dblink_exec('project_signal_test', 'commit');
  select count into deleted from dblink_get_result('project_signal_other') as removed(count bigint);
  perform * from dblink_get_result('project_signal_other') as done(count bigint);
  if deleted is distinct from 1 then raise exception 'the waiting sibling deletion must finish'; end if;
  select changed into signalled from dblink('project_signal_setup', $read$
    select updated_at <> '2000-01-01'::timestamptz from public.inventory_page_signals
    where organization_id = 'c2400000-0000-4000-8000-000000000010'
  $read$) as facts(changed boolean);
  if signalled is distinct from false then
    raise exception 'deleting one of two active siblings must not signal unchanged cancellation';
  end if;
  perform dblink_exec('project_signal_other', 'commit');
  select state, changed into cancelled, signalled from dblink('project_signal_setup', $read$
    select app_private.resolve_project_execution_state('c2400000-0000-4000-8000-000000000042') = 'cancelled',
      updated_at <> '2000-01-01'::timestamptz
    from public.inventory_page_signals where organization_id = 'c2400000-0000-4000-8000-000000000010'
  $read$) as facts(state boolean, changed boolean);
  if cancelled is distinct from true or signalled is distinct from true then
    raise exception 'concurrent sibling deletions must signal the final derived cancellation';
  end if;
exception when others then
  get stacked diagnostics message = message_text;
  begin
    foreach connection in array array['project_signal_other', 'project_signal_test'] loop
      if dblink_is_busy(connection) = 1 then perform dblink_cancel_query(connection); end if;
      perform dblink_disconnect(connection);
    end loop;
    perform pg_temp.cleanup_project_signals();
    perform dblink_disconnect('project_signal_setup');
  exception when others then
    raise exception '%', message using detail = 'Fixture cleanup also failed: ' || sqlerrm;
  end;
  raise;
end $race$;
-- A project deletion must not form a cycle with a move's advisory lock and
-- another child's row lock. Pin the destination's FK before membership locks.
select dblink_exec('project_signal_test', $helper$
  create function pg_temp.try_project_move(command text) returns text language plpgsql as $$
  begin execute command; return 'moved'; exception when foreign_key_violation then return sqlstate; end $$;
$helper$);
do $lock_order$
declare
  mover_pid integer;
  deleter_pid integer;
  project_pid integer;
  deleted bigint;
  answer text;
  connection text;
  message text;
begin
  perform dblink_exec('project_signal_setup', $setup$
    insert into public.projects (id, organization_id, name, created_by)
    values ('c2400000-0000-4000-8000-000000000044', 'c2400000-0000-4000-8000-000000000010',
      'Zielprojekt', 'c2400000-0000-4000-8000-000000000001');
    insert into public.jobs (id, organization_id, title, created_by, project_id) values
      ('c2400000-0000-4000-8000-000000000057', 'c2400000-0000-4000-8000-000000000010', 'Vorhandener Auftrag',
        'c2400000-0000-4000-8000-000000000001', 'c2400000-0000-4000-8000-000000000044'),
      ('c2400000-0000-4000-8000-000000000058', 'c2400000-0000-4000-8000-000000000010', 'Zu verschiebender Auftrag',
        'c2400000-0000-4000-8000-000000000001', null);
  $setup$);
  select pid into mover_pid from dblink('project_signal_test', 'select pg_backend_pid()') as session(pid integer);
  select pid into deleter_pid from dblink('project_signal_other', 'select pg_backend_pid()') as session(pid integer);
  select pid into project_pid from dblink('project_signal_setup', 'select pg_backend_pid()') as session(pid integer);
  perform dblink_exec('project_signal_setup', 'begin');
  perform * from dblink('project_signal_setup', $hold$
    select id from public.projects where id = 'c2400000-0000-4000-8000-000000000044' for update
  $hold$) as project(id uuid);
  perform dblink_exec('project_signal_test', 'begin');
  perform dblink_send_query('project_signal_test', $move$
    select pg_temp.try_project_move($command$update public.jobs set project_id = 'c2400000-0000-4000-8000-000000000044'
      where id = 'c2400000-0000-4000-8000-000000000058'$command$)
  $move$);
  while not project_pid = any(pg_blocking_pids(mover_pid)) loop
    if dblink_is_busy('project_signal_test') = 0 then raise exception 'the move must wait for its destination FK'; end if;
  end loop;
  perform dblink_exec('project_signal_other', 'begin');
  perform dblink_send_query('project_signal_other', $delete$
    with removed as (delete from public.jobs where id = 'c2400000-0000-4000-8000-000000000057' returning id)
    select count(*) from removed
  $delete$);
  while dblink_is_busy('project_signal_other') = 1 loop
    if mover_pid = any(pg_blocking_pids(deleter_pid)) then
      raise exception 'a move waiting for its destination FK must not hold its membership advisory lock';
    end if;
  end loop;
  select count into deleted from dblink_get_result('project_signal_other') as removed(count bigint);
  perform * from dblink_get_result('project_signal_other') as done(count bigint);
  if deleted is distinct from 1 then raise exception 'the existing child deletion must finish'; end if;
  perform dblink_exec('project_signal_other', 'commit');
  perform dblink_exec('project_signal_setup', $delete_project$
    delete from public.projects where id = 'c2400000-0000-4000-8000-000000000044'; commit;
  $delete_project$);
  select result into answer from dblink_get_result('project_signal_test') as moved(result text);
  perform * from dblink_get_result('project_signal_test') as done(result text);
  if answer is distinct from '23503' then
    raise exception 'the move into a deleted destination must fail its FK without a deadlock, got %', answer;
  end if;
  perform dblink_exec('project_signal_test', 'commit');
exception when others then
  get stacked diagnostics message = message_text;
  begin
    foreach connection in array array['project_signal_test', 'project_signal_other'] loop
      if dblink_is_busy(connection) = 1 then perform dblink_cancel_query(connection); end if;
      perform dblink_disconnect(connection);
    end loop;
    perform dblink_exec('project_signal_setup', 'rollback');
    perform pg_temp.cleanup_project_signals();
    perform dblink_disconnect('project_signal_setup');
  exception when others then
    raise exception '%', message using detail = 'Fixture cleanup also failed: ' || sqlerrm;
  end;
  raise;
end $lock_order$;

select dblink_disconnect('project_signal_other');

select dblink_disconnect('project_signal_test');
select pg_temp.cleanup_project_signals();
select dblink_disconnect('project_signal_setup');
rollback;
