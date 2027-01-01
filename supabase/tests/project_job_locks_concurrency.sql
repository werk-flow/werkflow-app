-- A project change and a save on its last job must both commit, whichever starts first.
-- Each pair gets its own project. Only this synthetic organization crosses sessions.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('setup', 'dbname=postgres user=postgres');
select dblink_connect('project_change', 'dbname=postgres user=postgres');
select dblink_connect('job_change', 'dbname=postgres user=postgres');

create function pg_temp.cleanup() returns void language plpgsql as $$
begin
  perform dblink_exec('setup', $cleanup$
    do $delete$
    begin
      perform set_config('app.deleting_organization_ids', '15980000-0000-4000-8000-000000000010', true);
      delete from public.organizations where id = '15980000-0000-4000-8000-000000000010';
      delete from auth.users where id in ('15980000-0000-4000-8000-000000000001', '15980000-0000-4000-8000-000000000002');
    end $delete$
  $cleanup$);
end $$;
select pg_temp.cleanup();

select dblink_exec('setup', $setup$
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('15980000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'project-admin@example.test', '', now(), '{}',
   '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
  ('15980000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000000',
   'authenticated', 'authenticated', 'project-worker@example.test', '', now(), '{}',
   '{"first_name":"Max","last_name":"Mustermann"}', now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('15980000-0000-4000-8000-000000000010', 'Project locks', '15980000-0000-4000-8000-000000000001', 'PROJLOCK');
  insert into public.organization_members (organization_id, user_id, role) values
  ('15980000-0000-4000-8000-000000000010', '15980000-0000-4000-8000-000000000002', 'employee');
  insert into public.clients (id, organization_id, name, client_type) values
  ('15980000-0000-4000-8000-000000000020', '15980000-0000-4000-8000-000000000010', 'Client', 'gewerblich');
$setup$);
select dblink_exec('project_change', 'set role service_role');
select dblink_exec('job_change', 'set role service_role');

do $$
declare
  org constant uuid := '15980000-0000-4000-8000-000000000010';
  actor constant uuid := '15980000-0000-4000-8000-000000000001';
  worker constant uuid := '15980000-0000-4000-8000-000000000002';
  client constant uuid := '15980000-0000-4000-8000-000000000020';
  project_pid integer := (select pid from dblink('project_change', 'select pg_backend_pid()') as r(pid integer));
  job_pid integer := (select pid from dblink('job_change', 'select pg_backend_pid()') as r(pid integer));
  scenario record;
  label text;
  v_project uuid;
  first_job uuid;
  later_job uuid;
  park text;
  basis text;
  project_call text;
  job_call text;
  job_answer text;
  project_answer text;
  failures text[] := '{}';
begin
  for scenario in
    select * from (values
      ('unpark', 'tick', 'share'), ('unpark', 'billing', 'key share'), ('unpark', 'basis', 'update'),
      ('unpark', 'calendar', 'update'),
      ('customer', 'basis', 'update'),
      ('park', 'basis', 'update'), ('park', 'billing', 'key share'), ('park', 'tick', 'share')
    ) as pair(project_action, job_action, job_lock)
    cross join (values (true), (false)) as starting_order(project_first)
  loop
    label := concat(scenario.project_action, ' and ', scenario.job_action,
      case when scenario.project_first then ' (project first)' else ' (job first)' end);
    v_project := (left(gen_random_uuid()::text, 34) || '00')::uuid;
    -- A PL/pgSQL loop can fetch ten rows before its first write. The tick must be beyond that batch.
    first_job := (left(v_project::text, 34) || '01')::uuid;
    later_job := (left(v_project::text, 34) || '11')::uuid;
    perform dblink_exec('setup', format($seed$
      insert into public.projects (id, organization_id, name, created_by, execution_state_override)
      values (%1$L, %2$L, 'Project', %3$L, 'in_progress');
      insert into public.jobs (id, organization_id, project_id, title, created_by, execution_state)
      select (left(%1$L, 34) || lpad(n::text, 2, '0'))::uuid, %2$L, %1$L, 'Job ' || n, %3$L, 'not_started'
      from generate_series(1, 11) n;
    $seed$, v_project, org, actor));
    park := format($park$
      select public.park_work_target(%1$L, %2$L, 'project', %3$L, 0, 'material', null,
        (select id from public.employee_records where organization_id = %1$L and user_id = %2$L),
        (now() at time zone 'Europe/Berlin')::date)::text
    $park$, org, actor, v_project);
    basis := format($basis$
      select public.record_work_charging_basis(%L, %L, 'job', %L, 0, gen_random_uuid(),
        'festpreis', 'Erika Musterfrau', '2026-07-15', 'telefon', '', 48000, 'Montage')::text
    $basis$, actor, org, later_job);

    if scenario.job_action = 'tick' then
      perform dblink_exec('setup', format($step$
        insert into public.job_assignments (organization_id, job_id, user_id, assigned_by)
        values (%1$L, %2$L, %3$L, %4$L);
        insert into public.job_instruction_items (id, organization_id, job_id, content, sort_order, created_by)
        values (%2$L, %1$L, %2$L, 'Filter reinigen', 0, %4$L)
      $step$, org, later_job, worker, actor));
      perform * from dblink('setup', format('select public.name_work_lead(%L, %L, %L, null, %L, null)',
        org, actor, v_project, worker)) as r(result text);
      job_call := format('select public.set_instruction_item_completion(%L, %L, %L, 0, true)', org, worker, later_job);
    elsif scenario.job_action = 'billing' then
      perform * from dblink('setup', basis) as r(result text);
      job_call := format($bill$
        select public.save_billing_step(%1$L, %2$L, 'job', %3$L, 0, gen_random_uuid(), null,
          jsonb_build_array(jsonb_build_object('sourceKind', 'festpreis', 'sourceId', id, 'basisVersion', 1,
            'quantity', '1', 'decision', 'billable', 'unitPriceCents', 20000, 'priceQuantity', 1,
            'taxRateBasisPoints', 1900, 'amountCents', 20000, 'unitLabel', 'psch')))
        from public.work_charging_bases where job_id = %3$L
      $bill$, actor, org, later_job);
    elsif scenario.job_action = 'calendar' then
      job_call := format($calendar$
        select (public.unpark_job_into_schedule(%L, %L, %L, 1, 'Im Kalender neu eingeplant',
          '{"planned_date": "2037-11-02"}', false, '{}', '2037-11-02', '{}', '[]', '{}', 'fingerprint', null, null, false)).id::text
      $calendar$, org, actor, later_job);
    else
      job_call := basis;
    end if;

    if scenario.project_action = 'unpark' then
      perform * from dblink('setup', park) as r(result text);
      project_call := format('select public.unpark_work_target(%L, %L, ''project'', %L, 1, ''Absprache mit dem Kunden.'')',
        org, actor, v_project);
    elsif scenario.project_action = 'customer' then
      project_call := format('select public.update_project_with_jobs(%L, %L, %L)',
        org, v_project, jsonb_build_object('client_id', client));
    else
      project_call := park;
    end if;

    -- Pause the project writer before it reaches the last job. A customer change
    -- takes the client reference first and updates the jobs in no particular order.
    if scenario.project_first then
      perform dblink_exec('setup', 'begin');
      perform * from dblink('setup', case when scenario.project_action = 'customer'
        then format('select id from public.clients where id = %L for update', client)
        else format('select id from public.jobs where id = %L for update', first_job) end) as r(id uuid);
      perform dblink_send_query('project_change', project_call);
      while cardinality(pg_blocking_pids(project_pid)) = 0 and dblink_is_busy('project_change') = 1 loop
      end loop;
      if cardinality(pg_blocking_pids(project_pid)) = 0 then
        raise exception '% never waited for setup', label;
      end if;
    end if;
    -- Pause the job writer at its own first row lock. Its call takes that same lock again.
    perform dblink_exec('job_change', 'begin');
    -- Nothing may hold that row yet. Waiting for it here would hang the test.
    perform * from dblink('job_change', format('select id from public.jobs where id = %L for %s nowait',
      later_job, scenario.job_lock), false) as r(id uuid);
    if not found then
      raise exception '%: the last job was already held: %', label, dblink_error_message('job_change');
    end if;
    if scenario.project_first then
      perform dblink_exec('setup', 'commit');
    else
      perform dblink_send_query('project_change', project_call);
    end if;
    -- Wait for the last job, even if the first lock has only just been released.
    while not (job_pid = any(pg_blocking_pids(project_pid))) and dblink_is_busy('project_change') = 1 loop
    end loop;
    if not (job_pid = any(pg_blocking_pids(project_pid))) then
      raise exception '% never waited for the last job', label;
    end if;
    perform * from dblink('job_change', job_call, false) as r(result text);
    job_answer := dblink_error_message('job_change');
    perform dblink_exec('job_change', 'commit');
    perform * from dblink_get_result('project_change', false) as r(result text);
    project_answer := dblink_error_message('project_change');
    perform * from dblink_get_result('project_change') as r(result text);
    if job_answer is distinct from 'OK' or project_answer is distinct from 'OK' then
      failures := array_append(failures, format('%s: %s / %s', label, split_part(project_answer, chr(10), 1),
        split_part(job_answer, chr(10), 1)));
      continue;
    end if;

    if scenario.project_action = 'customer' then
      if (select p.client_id from public.projects p where p.id = v_project) is distinct from client
        or (select count(*) from public.jobs j where j.project_id = v_project and j.client_id = client) <> 11
      then raise exception '% did not change the customer on the project and all jobs', label; end if;
    else
      if (select p.status_override from public.projects p where p.id = v_project)
          is distinct from (case when scenario.project_action = 'park' then 'geparkt' else 'in_bearbeitung' end)::public.project_status
        or (select count(*) from public.jobs j where j.project_id = v_project
          and j.status = case when scenario.project_action = 'park' then 'geparkt' else 'nicht_bearbeitet' end::public.job_status) <> 11
        or (select count(*) from public.work_blockers b where (b.project_id = v_project or b.job_id in (
          select j.id from public.jobs j where j.project_id = v_project))
          and b.state::text = case when scenario.project_action = 'park' then 'open' else 'resolved' end) <> 12
      then raise exception '% left the wrong parking state', label; end if;
    end if;
    if scenario.job_action = 'tick' then
      if (select i.is_completed and i.completion_version = 1 and i.last_status_changed_by = worker
          from public.job_instruction_items i where i.id = later_job) is distinct from true
      then raise exception '% lost the worker tick', label; end if;
    elsif scenario.job_action = 'billing' then
      if (select sum(position.amount_cents) from public.billing_step_positions position
          join public.billing_steps step on step.id = position.step_id where step.job_id = later_job) is distinct from 20000
      then raise exception '% lost the billing step', label; end if;
    elsif scenario.job_action = 'calendar' then
      if (select count(*) from public.work_blocker_events event
          join public.work_blockers blocker on blocker.id = event.blocker_id
          where blocker.job_id = later_job and event.event_type = 'unparked') <> 1
        or (select j.planned_date from public.jobs j where j.id = later_job) is distinct from '2037-11-02'
      then raise exception '% did not return the job once with its new date', label; end if;
    elsif (select b.fixed_price_cents from public.work_charging_bases b where b.job_id = later_job) is distinct from 48000
    then raise exception '% lost the charging basis', label; end if;
  end loop;
  perform pg_temp.cleanup();
  if cardinality(failures) > 0 then raise exception E'Concurrent saves failed:\n%', array_to_string(failures, chr(10)); end if;
end $$;

select dblink_disconnect('job_change');
select dblink_disconnect('project_change');
select dblink_disconnect('setup');
rollback;
