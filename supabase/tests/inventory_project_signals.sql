\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
-- Open every connection before fixtures commit, so a failed connection leaves nothing behind.
select dblink_connect('project_signal_setup', 'dbname=postgres user=postgres');
select dblink_connect('project_signal_test', 'dbname=postgres user=postgres');
select dblink_connect('project_signal_holder', 'dbname=postgres user=postgres');

create function pg_temp.cleanup_project_signals() returns void language plpgsql as $$
begin
  perform dblink_exec('project_signal_setup', $cleanup$
    delete from public.organizations where id in
      ('c2400000-0000-4000-8000-000000000010', 'c2400000-0000-4000-8000-000000000011');
    delete from auth.users where id in
      ('c2400000-0000-4000-8000-000000000001', 'c2400000-0000-4000-8000-000000000002');
  $cleanup$);
end $$;
select pg_temp.cleanup_project_signals();

-- Every step after the fixture commit runs under one cleanup handler.
do $tests$
declare
  scenario record;
  step text := 'fixture setup';
  test_pid integer;
  holder_pid integer;
  deleted bigint;
  signalled boolean;
  connection text;
  message text;
begin
  -- Committed preconditions keep their initial membership out of each tested transaction.
  perform dblink_exec('project_signal_setup', $setup$
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values
      ('c2400000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'project-signals@example.test', '', now(), '{}', '{}', now(), now()),
      ('c2400000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'project-signals-foreign@example.test', '', now(), '{}', '{}', now(), now());
    insert into public.organizations (id, name, admin_id, unique_code)
    values
      ('c2400000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Projektbedarf',
        'c2400000-0000-4000-8000-000000000001', 'C24SIGNAL'),
      ('c2400000-0000-4000-8000-000000000011', 'Heizungsbau Talblick Projektbedarf',
        'c2400000-0000-4000-8000-000000000002', 'C24FOREIGN');
    insert into public.projects (id, organization_id, name, created_by)
    values
      ('c2400000-0000-4000-8000-000000000040', 'c2400000-0000-4000-8000-000000000010', 'Badsanierung', 'c2400000-0000-4000-8000-000000000001'),
      ('c2400000-0000-4000-8000-000000000041', 'c2400000-0000-4000-8000-000000000010', 'Heizungstausch', 'c2400000-0000-4000-8000-000000000001'),
      ('c2400000-0000-4000-8000-000000000045', 'c2400000-0000-4000-8000-000000000011', 'Fremdes Projekt', 'c2400000-0000-4000-8000-000000000002');
    insert into public.jobs (id, organization_id, title, created_by, project_id)
    values
      ('c2400000-0000-4000-8000-000000000050', 'c2400000-0000-4000-8000-000000000010', 'Rohinstallation', 'c2400000-0000-4000-8000-000000000001', 'c2400000-0000-4000-8000-000000000040'),
      ('c2400000-0000-4000-8000-000000000051', 'c2400000-0000-4000-8000-000000000010', 'Endmontage', 'c2400000-0000-4000-8000-000000000001', 'c2400000-0000-4000-8000-000000000040'),
      ('c2400000-0000-4000-8000-000000000052', 'c2400000-0000-4000-8000-000000000010', 'Einzelauftrag', 'c2400000-0000-4000-8000-000000000001', null),
      ('c2400000-0000-4000-8000-000000000059', 'c2400000-0000-4000-8000-000000000011', 'Fremder Auftrag', 'c2400000-0000-4000-8000-000000000002', 'c2400000-0000-4000-8000-000000000045');
  $setup$);

  -- A signal only updates its organization's row, so each organization has one from its creation on.
  step := 'a new organization has its signal row';
  if (select count from dblink('project_signal_setup', $read$
    select count(*) from public.inventory_page_signals where organization_id in
      ('c2400000-0000-4000-8000-000000000010', 'c2400000-0000-4000-8000-000000000011')
  $read$) as facts(count bigint)) is distinct from 2 then
    raise exception 'creating an organization must create its signal row';
  end if;

  step := 'test helpers';
  perform dblink_exec('project_signal_test', $helper$
    create temporary table signal_writes (organization_id uuid);
    create function pg_temp.observe_project_signal() returns trigger language plpgsql as $$
    begin insert into pg_temp.signal_writes values (new.organization_id); return new; end $$;
    create function pg_temp.check_project_signal(command text, expected integer, organization uuid)
    returns void language plpgsql as $$
    begin
      update public.inventory_page_signals set updated_at = '2000-01-01'
        where organization_id in ('c2400000-0000-4000-8000-000000000010', 'c2400000-0000-4000-8000-000000000011');
      truncate pg_temp.signal_writes;
      execute command;
      if exists (select 1 from pg_temp.signal_writes) then
        raise exception 'membership must not write the signal before deferred triggers run';
      end if;
      set constraints all immediate;
      if (select count(*) from pg_temp.signal_writes) is distinct from expected::bigint
        or exists (select 1 from pg_temp.signal_writes where organization_id <> organization) then
        raise exception 'expected % signal writes for %, got %', expected, organization,
          (select count(*) from pg_temp.signal_writes);
      end if;
    end $$;
  $helper$);

  -- Each case has a new transaction, restoring fixtures. No metadata or
  -- material write may provide the membership invalidation.
  for scenario in select * from (values
    ('inserting two jobs into projects signals once',
      $case$insert into public.jobs (organization_id, title, created_by, project_id) values
        ('c2400000-0000-4000-8000-000000000010', 'Neuer Auftrag', 'c2400000-0000-4000-8000-000000000001', 'c2400000-0000-4000-8000-000000000040'),
        ('c2400000-0000-4000-8000-000000000010', 'Weiterer Auftrag', 'c2400000-0000-4000-8000-000000000001', 'c2400000-0000-4000-8000-000000000041')$case$,
      1, 'c2400000-0000-4000-8000-000000000010'),
    ('moving a job to another project signals once',
      $case$update public.jobs set project_id = 'c2400000-0000-4000-8000-000000000041' where id = 'c2400000-0000-4000-8000-000000000050'$case$,
      1, 'c2400000-0000-4000-8000-000000000010'),
    ('attaching a standalone job to a project signals once',
      $case$update public.jobs set project_id = 'c2400000-0000-4000-8000-000000000040' where id = 'c2400000-0000-4000-8000-000000000052'$case$,
      1, 'c2400000-0000-4000-8000-000000000010'),
    ('detaching a job from its project signals once',
      $case$update public.jobs set project_id = null where id = 'c2400000-0000-4000-8000-000000000051'$case$,
      1, 'c2400000-0000-4000-8000-000000000010'),
    ('deleting a project''s job signals once',
      $case$delete from public.jobs where id = 'c2400000-0000-4000-8000-000000000050'$case$,
      1, 'c2400000-0000-4000-8000-000000000010'),
    ('deleting a project signals once for its detached jobs',
      $case$delete from public.projects where id = 'c2400000-0000-4000-8000-000000000040'$case$,
      1, 'c2400000-0000-4000-8000-000000000010'),
    ('a move and its reversal coalesce into one signal',
      $case$update public.jobs set project_id = 'c2400000-0000-4000-8000-000000000041' where id = 'c2400000-0000-4000-8000-000000000050';
        update public.jobs set project_id = 'c2400000-0000-4000-8000-000000000040' where id = 'c2400000-0000-4000-8000-000000000050'$case$,
      1, 'c2400000-0000-4000-8000-000000000010'),
    ('ordinary title schedule and legacy status edits do not signal',
      $case$update public.jobs set title = 'Neuer Titel', planned_date = current_date, status = 'in_bearbeitung' where id = 'c2400000-0000-4000-8000-000000000050'$case$,
      0, 'c2400000-0000-4000-8000-000000000010'),
    ('an unchanged project id does not signal',
      $case$update public.jobs set project_id = project_id where id = 'c2400000-0000-4000-8000-000000000050'$case$,
      0, 'c2400000-0000-4000-8000-000000000010'),
    ('creating and deleting standalone jobs does not signal',
      $case$insert into public.jobs (organization_id, title, created_by) values ('c2400000-0000-4000-8000-000000000010', 'Weiterer Einzelauftrag', 'c2400000-0000-4000-8000-000000000001');
        delete from public.jobs where id = 'c2400000-0000-4000-8000-000000000052'$case$,
      0, 'c2400000-0000-4000-8000-000000000010'),
    ('a foreign organization''s membership change signals only that organization',
      $case$delete from public.jobs where id = 'c2400000-0000-4000-8000-000000000059'$case$,
      1, 'c2400000-0000-4000-8000-000000000011'),
    ('deleting the organization does not signal',
      $case$delete from public.organizations where id = 'c2400000-0000-4000-8000-000000000010'$case$,
      0, 'c2400000-0000-4000-8000-000000000010')
  ) cases(invariant, command, expected, organization) loop
    step := scenario.invariant;
    perform dblink_exec('project_signal_test', 'begin');
    perform dblink_exec('project_signal_test', $observer$
      create trigger c24_observe_signal after insert or update on public.inventory_page_signals
        for each row execute function pg_temp.observe_project_signal();
    $observer$);
    perform * from dblink('project_signal_test', format('select pg_temp.check_project_signal(%L, %s, %L)',
      scenario.command, scenario.expected, scenario.organization)) as checked(result text);
    perform dblink_exec('project_signal_test', 'rollback');
  end loop;

  -- The membership statement must not wait for the signal row: another
  -- session holds it, and only the commit writes the signal after its release.
  step := 'a held signal row lock delays only the commit';
  perform dblink_exec('project_signal_setup', $sentinel$
    update public.inventory_page_signals set updated_at = '2000-01-01'
      where organization_id = 'c2400000-0000-4000-8000-000000000010';
  $sentinel$);
  select pid into test_pid from dblink('project_signal_test', 'select pg_backend_pid()') as session(pid integer);
  select pid into holder_pid from dblink('project_signal_holder', 'select pg_backend_pid()') as session(pid integer);
  perform dblink_exec('project_signal_holder', 'begin');
  perform * from dblink('project_signal_holder', $hold$
    select id from public.inventory_page_signals
    where organization_id = 'c2400000-0000-4000-8000-000000000010' for update
  $hold$) as held(id uuid);
  perform dblink_exec('project_signal_test', 'begin');
  perform dblink_send_query('project_signal_test', $delete$
    with removed as (delete from public.jobs where id = 'c2400000-0000-4000-8000-000000000051' returning id)
    select count(*) from removed
  $delete$);
  while dblink_is_busy('project_signal_test') = 1 loop
    if holder_pid = any(pg_blocking_pids(test_pid)) then
      raise exception 'the membership statement must not wait for the signal row lock';
    end if;
  end loop;
  select count into deleted from dblink_get_result('project_signal_test') as removed(count bigint);
  perform * from dblink_get_result('project_signal_test') as done(count bigint);
  if deleted is distinct from 1 then raise exception 'the membership statement must delete its job'; end if;
  perform dblink_send_query('project_signal_test', 'commit');
  while not holder_pid = any(pg_blocking_pids(test_pid)) loop
    if dblink_is_busy('project_signal_test') = 0 then
      raise exception 'the commit must write the signal under the signal row lock';
    end if;
  end loop;
  perform dblink_exec('project_signal_holder', 'rollback');
  perform * from dblink_get_result('project_signal_test') as committed(status text);
  perform * from dblink_get_result('project_signal_test') as done(status text);
  select changed into signalled from dblink('project_signal_setup', $read$
    select updated_at <> '2000-01-01'::timestamptz from public.inventory_page_signals
    where organization_id = 'c2400000-0000-4000-8000-000000000010'
  $read$) as facts(changed boolean);
  if signalled is distinct from true then
    raise exception 'the commit must signal after the signal row lock is released';
  end if;

  -- An organization's deletion or settings save holds its row FOR UPDATE, and
  -- a deletion then waits for the job's row: the commit's signal must neither
  -- wait for the organization's row nor be lost while another session holds it.
  for scenario in select * from (values
    ('for update', 'an organization held for deletion or a settings save neither blocks nor loses the signal'),
    ('for no key update', 'an organization edit neither blocks nor loses the signal')
  ) holds(lock_mode, invariant) loop
    step := scenario.invariant;
    -- Reattaching signals at its own commit, so the sentinel is set afterwards.
    perform dblink_exec('project_signal_setup', $reset$
      update public.jobs set project_id = 'c2400000-0000-4000-8000-000000000040'
        where id = 'c2400000-0000-4000-8000-000000000050';
    $reset$);
    perform dblink_exec('project_signal_setup', $reset$
      update public.inventory_page_signals set updated_at = '2000-01-01'
        where organization_id = 'c2400000-0000-4000-8000-000000000010';
    $reset$);
    perform dblink_exec('project_signal_holder', 'begin');
    perform * from dblink('project_signal_holder', format(
      'select id from public.organizations where id = %L %s',
      'c2400000-0000-4000-8000-000000000010', scenario.lock_mode)) as held(id uuid);
    perform dblink_exec('project_signal_test', $detach$
      begin;
      update public.jobs set project_id = null where id = 'c2400000-0000-4000-8000-000000000050';
    $detach$);
    perform dblink_send_query('project_signal_test', 'commit');
    while dblink_is_busy('project_signal_test') = 1 loop
      if holder_pid = any(pg_blocking_pids(test_pid)) then
        raise exception 'the commit waited for the organization''s row';
      end if;
    end loop;
    perform * from dblink_get_result('project_signal_test') as committed(status text);
    perform * from dblink_get_result('project_signal_test') as done(status text);
    perform dblink_exec('project_signal_holder', 'rollback');
    select changed into signalled from dblink('project_signal_setup', $read$
      select updated_at <> '2000-01-01'::timestamptz from public.inventory_page_signals
      where organization_id = 'c2400000-0000-4000-8000-000000000010'
    $read$) as facts(changed boolean);
    if signalled is distinct from true then
      raise exception 'the detach must signal while another session holds the organization';
    end if;
  end loop;

  -- The real deletion: it holds the organization, cascades and waits for a
  -- job another session detaches. That commit's signal must not wait for the
  -- deletion in turn, so the deletion completes once the detach commits.
  step := 'an organization deletion waiting for a detach completes';
  perform dblink_exec('project_signal_holder', $detach$
    begin;
    update public.jobs set project_id = null where id = 'c2400000-0000-4000-8000-000000000059';
  $detach$);
  perform dblink_send_query('project_signal_test', $delete$
    with removed as (delete from public.organizations where id = 'c2400000-0000-4000-8000-000000000011' returning id)
    select count(*) from removed
  $delete$);
  while not holder_pid = any(pg_blocking_pids(test_pid)) loop
    if dblink_is_busy('project_signal_test') = 0 then
      raise exception 'the deletion must wait for the detached job';
    end if;
  end loop;
  perform dblink_exec('project_signal_holder', 'commit');
  select count into deleted from dblink_get_result('project_signal_test') as removed(count bigint);
  perform * from dblink_get_result('project_signal_test') as done(count bigint);
  if deleted is distinct from 1 then raise exception 'the deletion must remove its organization'; end if;
exception when others then
  get stacked diagnostics message = message_text;
  begin
    foreach connection in array array['project_signal_test', 'project_signal_holder'] loop
      if dblink_is_busy(connection) = 1 then perform dblink_cancel_query(connection); end if;
      perform dblink_disconnect(connection);
    end loop;
    perform pg_temp.cleanup_project_signals();
    perform dblink_disconnect('project_signal_setup');
  exception when others then
    raise exception '%: %', step, message using detail = 'Fixture cleanup also failed: ' || sqlerrm;
  end;
  raise exception '%: %', step, message;
end $tests$;

select dblink_disconnect('project_signal_holder');
select dblink_disconnect('project_signal_test');
select pg_temp.cleanup_project_signals();
select dblink_disconnect('project_signal_setup');
rollback;
