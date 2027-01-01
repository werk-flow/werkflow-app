-- Two people save one step's details at the same time, both over the values both saw
-- (migration 20271222120154_save_the_shown_step_details.sql, werk-flow/werkflow-planning#1538).
-- The second save waits for the first one's row lock, then meets a requirement nobody showed
-- it: it is refused, and the requirement stays. A save beside a reorder of the same list waits
-- for it and is stored: both lock the job before its steps, so neither holds what the other needs.
--
-- A field worker's tick beside a reorder or a save waits as well and is stored, whichever starts
-- first, and two ticks of different steps of a job do not wait for each other
-- (migration 20271222120209_tick_in_the_list_order.sql, werk-flow/werkflow-planning#1575).
--
-- The sessions need committed rows, so this file writes one synthetic organization through
-- dblink connections and deletes it at the start (a run that broke off) and at the end. Only
-- the stack's superuser may open dblink without password authentication; the main session
-- only orchestrates and rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('step_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('step_race_first', 'dbname=postgres user=postgres');
select dblink_connect('step_race_second', 'dbname=postgres user=postgres');

create temporary table step_race_cleanup (statement text) on commit drop;
insert into step_race_cleanup values
  ('delete from public.organizations where id = ''15380000-0000-4000-8000-000000000110'''),
  ('delete from auth.users where id in (''15380000-0000-4000-8000-000000000101'', ''15380000-0000-4000-8000-000000000102'')');
select dblink_exec('step_race_setup', statement) from step_race_cleanup;

select dblink_exec('step_race_setup', $setup$
do $$
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  ('15380000-0000-4000-8000-000000000101', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'step-race-admin@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now()),
  ('15380000-0000-4000-8000-000000000102', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'step-race-worker@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Max","last_name":"Mustermann"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('15380000-0000-4000-8000-000000000110', 'Haustechnik Sonnenberg Schritte',
   '15380000-0000-4000-8000-000000000101', 'STEPRACE');
  insert into public.organization_members (organization_id, user_id, role) values
  ('15380000-0000-4000-8000-000000000110', '15380000-0000-4000-8000-000000000102', 'employee');
  insert into public.jobs (id, organization_id, job_number, title, created_by) values
  ('15380000-0000-4000-8000-000000000120', '15380000-0000-4000-8000-000000000110',
   'RACE-1', 'Wartung', '15380000-0000-4000-8000-000000000101'),
  ('15380000-0000-4000-8000-000000000121', '15380000-0000-4000-8000-000000000110',
   'RACE-2', 'Heizungsprüfung', '15380000-0000-4000-8000-000000000101');
  insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
  ('15380000-0000-4000-8000-000000000110', '15380000-0000-4000-8000-000000000120',
   '15380000-0000-4000-8000-000000000102', '15380000-0000-4000-8000-000000000101'),
  ('15380000-0000-4000-8000-000000000110', '15380000-0000-4000-8000-000000000121',
   '15380000-0000-4000-8000-000000000102', '15380000-0000-4000-8000-000000000101');
  insert into public.job_instruction_items (id, organization_id, job_id, content, sort_order, created_by) values
  ('15380000-0000-4000-8000-000000000130', '15380000-0000-4000-8000-000000000110',
   '15380000-0000-4000-8000-000000000120', 'Ventil prüfen', 0, '15380000-0000-4000-8000-000000000101'),
  ('15380000-0000-4000-8000-000000000131', '15380000-0000-4000-8000-000000000110',
   '15380000-0000-4000-8000-000000000120', 'Leitung entleeren', 1, '15380000-0000-4000-8000-000000000101'),
  ('15380000-0000-4000-8000-000000000140', '15380000-0000-4000-8000-000000000110',
   '15380000-0000-4000-8000-000000000121', 'Filter reinigen', 0, '15380000-0000-4000-8000-000000000101'),
  ('15380000-0000-4000-8000-000000000141', '15380000-0000-4000-8000-000000000110',
   '15380000-0000-4000-8000-000000000121', 'Druck prüfen', 1, '15380000-0000-4000-8000-000000000101');
end $$
$setup$);
select dblink_exec('step_race_first', 'set role service_role');
select dblink_exec('step_race_second', 'set role service_role');

create temporary table step_race_pids on commit drop as
select 'step_race_first' as session, pid from dblink('step_race_first', 'select pg_backend_pid()') as first(pid integer)
union all
select 'step_race_second', pid from dblink('step_race_second', 'select pg_backend_pid()') as second(pid integer);

create function pg_temp.save_step(p_step text, p_notes text, p_evidence text) returns text language sql as $$
  select format($save$
    select public.update_shown_instruction_item_details('15380000-0000-4000-8000-000000000110',
      %L, '15380000-0000-4000-8000-000000000101',
      '{"item_kind": "checklist", "requirement_state": "required", "group_label": null, "notes": null,
        "evidence": [], "predecessor_item_ids": []}',
      'checklist', 'required', null, %L, %L, '{}')::text
  $save$, p_step, p_notes, p_evidence)
$$;

create function pg_temp.reorder_steps(p_job text, p_steps text) returns text language sql as $$
  select format($reorder$
    select public.reorder_instruction_items('15380000-0000-4000-8000-000000000110', %L, null, %L)::text
  $reorder$, p_job, p_steps)
$$;

-- The field worker ticks a step at an even version and reopens it at an odd one.
create function pg_temp.tick_step(p_step text, p_version bigint) returns text language sql as $$
  select format($tick$
    select public.set_instruction_item_completion('15380000-0000-4000-8000-000000000110',
      '15380000-0000-4000-8000-000000000102', %L, %s, %L)::text
  $tick$, p_step, p_version, p_version % 2 = 0)
$$;

-- Sends the statement and answers once its session waits for a lock (true) or is done (false).
create function pg_temp.waits_once_sent(p_session text, p_statement text) returns boolean language plpgsql as $$
declare
  v_pid integer := (select pid from step_race_pids where session = p_session);
begin
  perform dblink_send_query(p_session, p_statement);
  -- The runner bounds the file, so no deadline of its own.
  while cardinality(pg_blocking_pids(v_pid)) = 0 and dblink_is_busy(p_session) = 1 loop
  end loop;
  return cardinality(pg_blocking_pids(v_pid)) > 0;
end;
$$;

create function pg_temp.send_until_it_waits(p_session text, p_statement text) returns void language plpgsql as $$
begin
  if not pg_temp.waits_once_sent(p_session, p_statement) then
    raise exception '% never waited for a lock', p_session;
  end if;
end;
$$;

-- The sent statement's error, or OK.
create function pg_temp.answer_of(p_session text) returns text language plpgsql as $$
declare
  v_error text;
begin
  perform * from dblink_get_result(p_session, false) as answer(done text);
  v_error := dblink_error_message(p_session);
  perform * from dblink_get_result(p_session, false) as answer(done text);
  return v_error;
end;
$$;

-- Another change holds the row of p_table. The first statement waits, then the second one, and the
-- other change commits. Returns both answers.
create function pg_temp.answers_at_once(p_table text, p_id text, p_first text, p_second text)
returns text language plpgsql as $$
declare
  v_first text;
begin
  perform dblink_exec('step_race_setup', 'begin');
  perform * from dblink('step_race_setup',
    format('select id::text from public.%I where id = %L for update', p_table, p_id)) as answer(id text);
  perform pg_temp.send_until_it_waits('step_race_first', p_first);
  perform pg_temp.send_until_it_waits('step_race_second', p_second);
  perform dblink_exec('step_race_setup', 'commit');
  v_first := pg_temp.answer_of('step_race_first');
  return concat_ws(' / ', v_first, pg_temp.answer_of('step_race_second'));
end;
$$;

do $$
declare
  v_error text;
  v_state text;
begin
  -- One person adds a requirement and has not committed; the other changes only the note.
  perform dblink_exec('step_race_first', 'begin');
  perform * from dblink('step_race_first', pg_temp.save_step('15380000-0000-4000-8000-000000000130', null,
    '[{"id": "15380000-0000-4000-8000-0000000000aa", "description": "Foto erforderlich", "document_category": "photo", "sort_order": 0}]'
  )) as answer(done text);
  perform pg_temp.send_until_it_waits('step_race_second',
    pg_temp.save_step('15380000-0000-4000-8000-000000000130', 'Notiz', '[]'));
  perform dblink_exec('step_race_first', 'commit');
  v_error := pg_temp.answer_of('step_race_second');
  if v_error not like '%instruction_item_details_stale%' then
    raise exception 'a save beside another one answered: %', v_error;
  end if;

  v_error := pg_temp.answers_at_once('jobs', '15380000-0000-4000-8000-000000000120',
    pg_temp.reorder_steps('15380000-0000-4000-8000-000000000120',
      '{15380000-0000-4000-8000-000000000131,15380000-0000-4000-8000-000000000130}'),
    pg_temp.save_step('15380000-0000-4000-8000-000000000131', 'Notiz', '[]'));
  if v_error is distinct from 'OK / OK' then
    raise exception 'a reorder beside a save answered: %', v_error;
  end if;

  select state into v_state from dblink('step_race_setup', $read$
    select string_agg(concat_ws(' ', item.content, coalesce(item.notes, '-'), (
      select string_agg(requirement.description, ',')
      from public.job_instruction_item_evidence_requirements requirement
      where requirement.instruction_item_id = item.id)), '; ' order by item.sort_order)
    from public.job_instruction_items item where item.job_id = '15380000-0000-4000-8000-000000000120'
  $read$) as answer(state text);
  if v_state is distinct from 'Leitung entleeren Notiz; Ventil prüfen - Foto erforderlich' then
    raise exception 'the changes at once left: %', v_state;
  end if;
end $$;

-- The job's row is held while the other change starts first, the step's row while the tick does:
-- a tick that locked its step before its job would deadlock with the other change in every case.
do $$
declare
  c_job constant text := '15380000-0000-4000-8000-000000000121';
  c_filter constant text := '15380000-0000-4000-8000-000000000140';
  c_pressure constant text := '15380000-0000-4000-8000-000000000141';
  v_case record;
  v_answers text;
  v_state text;
begin
  for v_case in
    select * from (values
      ('a tick after a reorder', 'jobs', c_job,
        pg_temp.reorder_steps(c_job, format('{%s,%s}', c_pressure, c_filter)), pg_temp.tick_step(c_filter, 0),
        'Druck prüfen - 0; Filter reinigen - 1'),
      ('a tick before a reorder', 'job_instruction_items', c_pressure,
        pg_temp.tick_step(c_pressure, 0), pg_temp.reorder_steps(c_job, format('{%s,%s}', c_filter, c_pressure)),
        'Filter reinigen - 1; Druck prüfen - 1'),
      ('a tick after a save', 'jobs', c_job,
        pg_temp.save_step(c_filter, 'Notiz', '[]'), pg_temp.tick_step(c_filter, 1),
        'Filter reinigen Notiz 2; Druck prüfen - 1'),
      ('a tick before a save', 'job_instruction_items', c_pressure,
        pg_temp.tick_step(c_pressure, 1), pg_temp.save_step(c_pressure, 'Notiz', '[]'),
        'Filter reinigen Notiz 2; Druck prüfen Notiz 2')
    ) as at_once(name, held_table, held_id, first_statement, second_statement, expected_state)
  loop
    v_answers := pg_temp.answers_at_once(
      v_case.held_table, v_case.held_id, v_case.first_statement, v_case.second_statement);
    if v_answers is distinct from 'OK / OK' then
      raise exception '% answered: %', v_case.name, v_answers;
    end if;
    select state into v_state from dblink('step_race_setup', $read$
      select string_agg(concat_ws(' ', item.content, coalesce(item.notes, '-'), item.completion_version), '; '
        order by item.sort_order)
      from public.job_instruction_items item where item.job_id = '15380000-0000-4000-8000-000000000121'
    $read$) as answer(state text);
    if v_state is distinct from v_case.expected_state then
      raise exception '% left: %', v_case.name, v_state;
    end if;
  end loop;

  perform dblink_exec('step_race_first', 'begin');
  perform * from dblink('step_race_first', pg_temp.tick_step(c_filter, 2)) as answer(version text);
  if pg_temp.waits_once_sent('step_race_second', pg_temp.tick_step(c_pressure, 2)) then
    raise exception 'a tick waited for the tick of another step';
  end if;
  v_answers := pg_temp.answer_of('step_race_second');
  perform dblink_exec('step_race_first', 'commit');
  if v_answers is distinct from 'OK' then
    raise exception 'a tick beside the tick of another step answered: %', v_answers;
  end if;

  v_answers := pg_temp.answers_at_once('jobs', '15380000-0000-4000-8000-000000000120', $delete$
    select public.delete_instruction_item('15380000-0000-4000-8000-000000000110',
      '15380000-0000-4000-8000-000000000131')::text
  $delete$, pg_temp.tick_step('15380000-0000-4000-8000-000000000131', 0));
  if v_answers not like 'OK / %instruction_item_not_found%' then
    raise exception 'a tick after the delete of its step answered: %', v_answers;
  end if;
end $$;

select dblink_exec('step_race_setup', statement) from step_race_cleanup;
select dblink_disconnect('step_race_second');
select dblink_disconnect('step_race_first');
select dblink_disconnect('step_race_setup');
rollback;
