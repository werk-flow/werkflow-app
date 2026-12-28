-- A job's schedule is its first scheduled visit, or empty without one, also
-- when two people change two visits of the job at the same moment. Each
-- projection must wait for the other and then read the visits again. A visit
-- save beside a team edit of its job never undoes it (20271222120032).
-- Only these committed synthetic fixtures cross sessions; cleanup runs at both ends.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('plan_setup', 'dbname=postgres user=postgres');
select dblink_connect('plan_first', 'dbname=postgres user=postgres');
select dblink_connect('plan_second', 'dbname=postgres user=postgres');
create temporary table plan_cleanup (statement text) on commit drop;
insert into plan_cleanup values
  ($cleanup$do $$ begin
    perform set_config('app.deleting_organization_ids', 'b1da0000-0000-4000-8000-000000000010', true);
    delete from public.organizations where id = 'b1da0000-0000-4000-8000-000000000010';
  end $$;$cleanup$),
  ($cleanup$delete from auth.users where id = 'b1da0000-0000-4000-8000-000000000001'$cleanup$);
select dblink_exec('plan_setup', statement) from plan_cleanup;
select dblink_exec('plan_setup', $setup$
do $$ begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('b1da0000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'plan-race-office@example.test', '', now(), '{}',
   '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('b1da0000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Planung',
   'b1da0000-0000-4000-8000-000000000001', 'PLANRACE');
  insert into public.jobs (id, organization_id, title, created_by) values
  ('b1da0000-0000-4000-8000-000000000030', 'b1da0000-0000-4000-8000-000000000010',
   'Heizung warten', 'b1da0000-0000-4000-8000-000000000001');
  insert into public.planning_occurrences (
    id, organization_id, job_id, entry_kind, time_kind, start_date, end_date_exclusive,
    timezone, status, created_by, updated_by
  )
  select visit.id::uuid, 'b1da0000-0000-4000-8000-000000000010', 'b1da0000-0000-4000-8000-000000000030',
    'job_visit', 'all_day', visit.day, visit.day + 1, 'Europe/Berlin', 'scheduled',
    'b1da0000-0000-4000-8000-000000000001', 'b1da0000-0000-4000-8000-000000000001'
  from (values
    ('b1da0000-0000-4000-8000-000000000041', current_date + 10),
    ('b1da0000-0000-4000-8000-000000000042', current_date + 20)
  ) visit(id, day);
  perform app_private.project_plan_onto_job('b1da0000-0000-4000-8000-000000000010',
    'b1da0000-0000-4000-8000-000000000030', null, '{}');
end $$;
$setup$);

-- Wait for the blocking fact, with no sleep or private deadline.
do $$
declare
  first_session integer;
  second_session integer;
  planned date;
  cancel_visit constant text := $cancel$
    select public.set_planning_occurrence_status('b1da0000-0000-4000-8000-000000000010',
      'b1da0000-0000-4000-8000-000000000001', %L, 1, 'cancelled', 'Kunde hat abgesagt')
  $cancel$;
  read_planned constant text :=
    'select planned_date from public.jobs where id = ''b1da0000-0000-4000-8000-000000000030''';
begin
  select pid into first_session from dblink('plan_first', 'select pg_backend_pid()') as session(pid integer);
  select pid into second_session from dblink('plan_second', 'select pg_backend_pid()') as session(pid integer);
  select day into planned from dblink('plan_setup', read_planned) as job(day date);
  if planned is distinct from current_date + 10 then
    raise exception 'the race must start from a job planned for its first visit, not %', planned;
  end if;

  perform dblink_exec('plan_first', 'begin');
  perform * from dblink('plan_first',
    format(cancel_visit, 'b1da0000-0000-4000-8000-000000000041')) as result(version integer);
  perform dblink_send_query('plan_second', format(cancel_visit, 'b1da0000-0000-4000-8000-000000000042'));
  -- It waits for the first one, or it already answered from the visits it saw.
  while dblink_is_busy('plan_second') = 1
    and not first_session = any(pg_blocking_pids(second_session)) loop
  end loop;
  perform dblink_exec('plan_first', 'commit');
  perform * from dblink_get_result('plan_second', false) as result(version integer);
  if dblink_error_message('plan_second') is distinct from 'OK' then
    raise exception 'the second cancellation must succeed: %', dblink_error_message('plan_second');
  end if;
  perform * from dblink_get_result('plan_second', false) as result(version integer);

  select day into planned from dblink('plan_setup', read_planned) as job(day date);
  if planned is not null then
    raise exception 'both visits are cancelled, but the job is still planned for %', planned;
  end if;
end $$;

-- A visit save beside a team edit of its job, in each order. A team edit
-- changes the people on a visit without a new version of it, so the save names
-- the people it read. Whoever is second waits, and a person is never on the
-- visit without being on the team, or the other way round.
select dblink_exec('plan_setup', $setup$
  insert into public.planning_occurrences (
    id, organization_id, job_id, legacy_source_job_id, entry_kind, time_kind, start_date, end_date_exclusive,
    timezone, status, created_by, updated_by
  ) values ('b1da0000-0000-4000-8000-000000000043', 'b1da0000-0000-4000-8000-000000000010',
    'b1da0000-0000-4000-8000-000000000030', 'b1da0000-0000-4000-8000-000000000030',
    'job_visit', 'all_day', current_date + 30, current_date + 31, 'Europe/Berlin', 'scheduled',
    'b1da0000-0000-4000-8000-000000000001', 'b1da0000-0000-4000-8000-000000000001')
$setup$);
-- Sends the statement on p_waiting and returns once it waits for p_holding or has answered.
create function pg_temp.send_and_wait(p_waiting text, p_holding text, p_statement text) returns void
language plpgsql as $$
declare
  waiting integer;
  holding integer;
begin
  select pid into waiting from dblink(p_waiting, 'select pg_backend_pid()') as session(pid integer);
  select pid into holding from dblink(p_holding, 'select pg_backend_pid()') as session(pid integer);
  perform dblink_send_query(p_waiting, p_statement);
  while dblink_is_busy(p_waiting) = 1 and not holding = any(pg_blocking_pids(waiting)) loop
  end loop;
end;
$$;
-- The answer of the statement sent before: OK or its error.
create function pg_temp.answer(p_connection text) returns text language plpgsql as $$
declare
  message text;
begin
  perform * from dblink_get_result(p_connection, false) as result(value text);
  message := dblink_error_message(p_connection);
  perform * from dblink_get_result(p_connection, false) as result(value text);
  return message;
end;
$$;
do $$
declare
  person uuid;
  message text;
  first_message text;
  state text;
  started_at timestamptz;
  -- %1$L: the people the save read, and keeps.
  save_visit constant text := $save$
    select public.update_planning_occurrence('b1da0000-0000-4000-8000-000000000010',
      'b1da0000-0000-4000-8000-000000000001', 'b1da0000-0000-4000-8000-000000000043',
      (select version from public.planning_occurrences where id = 'b1da0000-0000-4000-8000-000000000043'),
      jsonb_build_object('startDate', current_date + 32, 'endDateExclusive', current_date + 33,
        'expectedEmployeeRecordIds', to_jsonb(%1$L::uuid[])),
      (select coalesce(jsonb_agg(jsonb_build_object('employeeRecordId', id)), '[]') from unnest(%1$L::uuid[]) id),
      '{}', 'capacity', '{}', 'qualification')::text
  $save$;
  edit_team constant text := $edit$
    select (public.update_job_with_assignments('b1da0000-0000-4000-8000-000000000010',
      'b1da0000-0000-4000-8000-000000000030', 'b1da0000-0000-4000-8000-000000000001', '{}', true, %L,
      current_date, '{}', '[]', '{}', 'fingerprint', null, null, false)).id::text
  $edit$;
  -- Who is on the visit and on the team, and the visit's first day from today.
  read_state constant text := $read$
    select format('visit %s, team %s, day %s',
      (select count(*) from public.planning_occurrence_assignments where occurrence_id = 'b1da0000-0000-4000-8000-000000000043'),
      (select count(*) from public.job_assignments where job_id = 'b1da0000-0000-4000-8000-000000000030'),
      (select start_date - current_date from public.planning_occurrences where id = 'b1da0000-0000-4000-8000-000000000043'))
  $read$;
  with_person text;
  without_person constant text := format(edit_team, '{}');
begin
  select id into person from dblink('plan_setup', $person$
    select id from public.employee_records where organization_id = 'b1da0000-0000-4000-8000-000000000010'
      and user_id = 'b1da0000-0000-4000-8000-000000000001'
  $person$) as found_person(id uuid);
  with_person := format(edit_team, '{b1da0000-0000-4000-8000-000000000001}');

  -- Pause a work start at its first lock. The visit move must wait for the
  -- job without holding a second lock the start needs to refresh reviews.
  perform dblink_exec('plan_first', 'begin');
  perform * from dblink('plan_first', $hold$
    select id from public.jobs where id = 'b1da0000-0000-4000-8000-000000000030' for no key update
  $hold$) as job(id uuid);
  perform dblink_exec('plan_second', 'begin');
  perform pg_temp.send_and_wait('plan_second', 'plan_first', format(save_visit, '{}'));
  if dblink_is_busy('plan_second') = 0 then
    raise exception 'the move did not wait for the job held by the work start: %', pg_temp.answer('plan_second');
  end if;
  select result.execution_state into state from dblink('plan_first', $start$
    select execution_state from public.transition_work_execution('b1da0000-0000-4000-8000-000000000010',
      'b1da0000-0000-4000-8000-000000000001', 'job', 'b1da0000-0000-4000-8000-000000000030', 0, 'in_progress')
  $start$) as result(execution_state text);
  if state is distinct from 'in_progress' then
    raise exception 'work did not start while the visit move waited: %', state;
  end if;
  perform dblink_exec('plan_first', 'set constraints all immediate');
  perform dblink_exec('plan_first', 'rollback');
  message := pg_temp.answer('plan_second');
  if message is distinct from 'OK' then
    raise exception 'the visit move failed alongside a work start: %', message;
  end if;
  perform dblink_exec('plan_second', 'set constraints all immediate');
  select value into state from dblink('plan_second', read_state) as result(value text);
  if state is distinct from 'visit 0, team 0, day 32' then
    raise exception 'the visit did not move after the work start released the job: %', state;
  end if;
  perform dblink_exec('plan_second', 'rollback');

  -- The person joins, not committed: the save that read nobody waits and is refused.
  perform dblink_exec('plan_first', 'begin');
  perform * from dblink('plan_first', with_person) as result(value text);
  perform pg_temp.send_and_wait('plan_second', 'plan_first', format(save_visit, '{}'));
  perform dblink_exec('plan_first', 'commit');
  message := pg_temp.answer('plan_second');
  select value into state from dblink('plan_setup', read_state) as result(value text);
  if message not like '%stale_planning_occurrence%' or state is distinct from 'visit 1, team 1, day 30' then
    raise exception 'a visit save must be refused while a person joins the team, and keep them: % (%)', message, state;
  end if;

  -- The person leaves, not committed: the save that read them waits and is refused.
  perform dblink_exec('plan_first', 'begin');
  perform * from dblink('plan_first', without_person) as result(value text);
  perform pg_temp.send_and_wait('plan_second', 'plan_first', format(save_visit, array[person]));
  perform dblink_exec('plan_first', 'commit');
  message := pg_temp.answer('plan_second');
  select value into state from dblink('plan_setup', read_state) as result(value text);
  if message not like '%stale_planning_occurrence%' or state is distinct from 'visit 0, team 0, day 30' then
    raise exception 'a visit save must be refused while a person leaves the team, and not put them back: % (%)', message, state;
  end if;

  -- The save first, not committed: the team edit waits and applies to the saved people.
  perform * from dblink('plan_setup', with_person) as result(value text);
  perform dblink_exec('plan_first', 'begin');
  perform * from dblink('plan_first', format(save_visit, array[person])) as result(value text);
  perform pg_temp.send_and_wait('plan_second', 'plan_first', without_person);
  started_at := clock_timestamp();
  perform dblink_exec('plan_first', 'commit');
  raise notice 'one visit move, entire commit: %', clock_timestamp() - started_at;
  message := pg_temp.answer('plan_second');
  select value into state from dblink('plan_setup', read_state) as result(value text);
  if message is distinct from 'OK' or state is distinct from 'visit 0, team 0, day 32' then
    raise exception 'a team edit after a visit save must take the person off the visit and the team: % (%)', message, state;
  end if;

  -- The save holds the visit and its people and the team edit holds the job:
  -- each waits for the other, and PostgreSQL ends exactly one of them.
  perform * from dblink('plan_setup', with_person) as result(value text);
  perform dblink_exec('plan_first', 'begin');
  perform * from dblink('plan_first', $hold$
    select id::text from public.planning_occurrences
    where id = 'b1da0000-0000-4000-8000-000000000043' for update
  $hold$) as result(value text);
  perform * from dblink('plan_first', $hold$
    select id::text from public.planning_occurrence_assignments
    where occurrence_id = 'b1da0000-0000-4000-8000-000000000043' for update
  $hold$) as result(value text);
  perform pg_temp.send_and_wait('plan_second', 'plan_first', without_person);
  perform * from dblink('plan_first', format(save_visit, array[person]), false) as result(value text);
  first_message := dblink_error_message('plan_first');
  perform dblink_exec('plan_first', case when first_message = 'OK' then 'commit' else 'rollback' end);
  message := pg_temp.answer('plan_second');
  select value into state from dblink('plan_setup', read_state) as result(value text);
  if not (
    (first_message = 'OK' and message like '%deadlock detected%' and state = 'visit 1, team 1, day 32')
    or (first_message like '%deadlock detected%' and message = 'OK' and state = 'visit 0, team 0, day 32')
  ) then
    raise exception 'a visit save and a team edit that wait for each other must leave one of them whole: save %, team edit % (%)',
      first_message, message, state;
  end if;
end $$;

-- A batch writes events in request order, then projects all its jobs. Pause
-- the reverse batch after its event for job 2, before it locks any job.
-- The forward batch must still be able to move other visits of both jobs.
select dblink_exec('plan_setup', $setup$
  insert into public.jobs (id, organization_id, title, created_by)
  select md5('plan-job-' || n)::uuid, 'b1da0000-0000-4000-8000-000000000010',
    'Wartung ' || n, 'b1da0000-0000-4000-8000-000000000001' from generate_series(1,100) n;
  insert into public.planning_occurrences (
    id, organization_id, job_id, entry_kind, time_kind, start_date, end_date_exclusive,
    timezone, status, created_by, updated_by
  )
  select md5('plan-visit-' || n)::uuid, 'b1da0000-0000-4000-8000-000000000010',
    md5('plan-job-' || (1 + (n - 1) % 100))::uuid, 'job_visit', 'all_day',
    current_date + 40, current_date + 41, 'Europe/Berlin', 'scheduled',
    'b1da0000-0000-4000-8000-000000000001', 'b1da0000-0000-4000-8000-000000000001'
  from (select generate_series(1,102) as n union all values (201), (202)) visits
$setup$);
do $$
declare
  move_batch constant text := $batch$
    select public.batch_reschedule_planning_occurrences('b1da0000-0000-4000-8000-000000000010',
      'b1da0000-0000-4000-8000-000000000001', gen_random_uuid(), 'Kunde hat verschoben',
      (select jsonb_agg(jsonb_build_object('occurrenceId', md5('plan-visit-' || n)::uuid,
        'expectedVersion', 1, 'startDate', current_date + 45, 'endDateExclusive', current_date + 46)
        order by ordinal) from unnest(%L::integer[]) with ordinality item(n, ordinal)),
      '{}', 'capacity', '{}', 'qualification')
  $batch$;
  message text;
  moved integer;
  started_at timestamptz;
begin
  perform dblink_exec('plan_first', 'begin');
  perform * from dblink('plan_first', $hold$
    select id from public.planning_occurrences where id = md5('plan-visit-101')::uuid for update
  $hold$) as visit(id uuid);
  perform pg_temp.send_and_wait('plan_second', 'plan_first', format(move_batch, array[102,101]));
  if dblink_is_busy('plan_second') = 0 then
    raise exception 'the reverse batch did not wait for visit 101: %', pg_temp.answer('plan_second');
  end if;
  perform * from dblink('plan_first', format(move_batch, array[201,202])) as result(ids uuid[]);
  perform dblink_exec('plan_first', 'commit');
  message := pg_temp.answer('plan_second');
  select total into moved from dblink('plan_setup', $read$
    select count(*) from public.planning_occurrences
    where organization_id = 'b1da0000-0000-4000-8000-000000000010' and start_date = current_date + 45
  $read$) as result(total integer);
  if message is distinct from 'OK' or moved is distinct from 4 then
    raise exception 'opposite batches must move all four visits: % moved (%)', moved, message;
  end if;

  perform dblink_exec('plan_first', 'begin');
  select cardinality(ids) into moved
  from dblink('plan_first', format(move_batch, array(select generate_series(1,100)))) as result(ids uuid[]);
  if moved is distinct from 100 then raise exception 'expected a full batch, moved % visits', moved; end if;
  started_at := clock_timestamp();
  perform dblink_exec('plan_first', 'commit');
  raise notice '100 visit moves across 100 jobs, entire commit: %', clock_timestamp() - started_at;

  -- The new project job signals inventory before reviewing its visit. A
  -- cancellation on another job reviews first, then waits for that signal.
  perform dblink_exec('plan_first', 'begin');
  perform dblink_exec('plan_first', $project$
    insert into public.projects (id, organization_id, name, created_by) values
      ('b1da0000-0000-4000-8000-000000000050', 'b1da0000-0000-4000-8000-000000000010',
       'Umbau', 'b1da0000-0000-4000-8000-000000000001');
    insert into public.jobs (organization_id, project_id, title, planned_date, created_by) values
      ('b1da0000-0000-4000-8000-000000000010', 'b1da0000-0000-4000-8000-000000000050',
       'Montage', current_date + 30, 'b1da0000-0000-4000-8000-000000000001');
    set constraints public.jobs_inventory_insert_signal immediate
  $project$);
  perform dblink_exec('plan_second', 'begin');
  perform * from dblink('plan_second', $cancel$
    select execution_state from public.transition_work_execution('b1da0000-0000-4000-8000-000000000010',
      'b1da0000-0000-4000-8000-000000000001', 'job', 'b1da0000-0000-4000-8000-000000000030',
      0, 'cancelled', 'Kunde hat abgesagt')
  $cancel$) as result(state text);
  perform pg_temp.send_and_wait('plan_second', 'plan_first', 'set constraints all immediate');
  if dblink_is_busy('plan_second') = 0 then
    raise exception 'cancellation did not wait for the inventory signal: %', pg_temp.answer('plan_second');
  end if;
  perform dblink_exec('plan_first', 'set constraints all immediate');
  perform dblink_exec('plan_first', 'rollback');
  message := pg_temp.answer('plan_second');
  if message is distinct from 'OK' then
    raise exception 'the two jobs must review independently while signalling inventory: %', message;
  end if;
  perform dblink_exec('plan_second', 'rollback');
end $$;

select dblink_exec('plan_setup', statement) from plan_cleanup;
select dblink_disconnect('plan_setup');
select dblink_disconnect('plan_first');
select dblink_disconnect('plan_second');
rollback;
