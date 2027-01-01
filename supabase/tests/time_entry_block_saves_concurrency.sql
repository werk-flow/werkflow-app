-- save_time_entry_block against a second session (migrations
-- 20271222120009_save_a_recorded_block_at_once.sql and
-- 20271222120020_refuse_a_direct_change_of_corrected_time.sql). Of a save and the
-- close of its month, of two saves of one block, of a save and a Zeitkorrektur
-- of the block, and of a save and the approval of the block (migration
-- 20271222120151_review_the_times_the_approver_saw.sql), one wins: the other waits
-- for it and is refused, and no block is left half written. Two saves of different blocks
-- queue at the organization's revision instead of meeting in a deadlock, and the
-- second is told to check again.
--
-- The sessions need committed rows, so this file writes one synthetic
-- organization through dblink connections and deletes it at the start (a run
-- that broke off) and at the end. The main session only orchestrates and rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('block_save_setup', 'dbname=postgres user=supabase_admin');
select dblink_connect('block_save_first', 'dbname=postgres user=postgres');
select dblink_connect('block_save_second', 'dbname=postgres user=postgres');
select dblink_exec('block_save_first', 'set lock_timeout = ''20s''');
select dblink_exec('block_save_second', 'set lock_timeout = ''20s''');

-- Account events and period history are immutable, so the cleanup of this
-- file's own organization runs with triggers off.
create temporary table block_save_cleanup (statement text) on commit drop;
insert into block_save_cleanup values ($cleanup$
do $$
declare
  v_table record;
begin
  perform set_config('session_replication_role', 'replica', true);
  for v_table in
    select columns.table_name from information_schema.columns columns
    join information_schema.tables tables using (table_schema, table_name)
    where columns.table_schema = 'public' and columns.column_name = 'organization_id'
      and tables.table_type = 'BASE TABLE'
  loop
    execute format('delete from public.%I where organization_id = $1', v_table.table_name)
      using '11470000-0000-4000-8000-000000000030'::uuid;
  end loop;
  -- No cascade runs with triggers off.
  delete from app_private.time_correction_applied_sources
  where organization_id = '11470000-0000-4000-8000-000000000030';
  delete from app_private.write_attempts where organization_id = '11470000-0000-4000-8000-000000000030';
  delete from public.organizations where id = '11470000-0000-4000-8000-000000000030';
  perform set_config('session_replication_role', 'origin', true);
  delete from auth.users where id in
    ('11470000-0000-4000-8000-000000000031', '11470000-0000-4000-8000-000000000032');
end $$
$cleanup$);
select dblink_exec('block_save_setup', statement) from block_save_cleanup;

-- An Admin and an employee, both with a Zeitkonto from June 2026 on. Each has a
-- block on 10 July, the employee one on 10 June as well.
select dblink_exec('block_save_setup', $setup$
do $$
declare
  v_org constant uuid := '11470000-0000-4000-8000-000000000030';
  v_admin constant uuid := '11470000-0000-4000-8000-000000000031';
  v_employee constant uuid := '11470000-0000-4000-8000-000000000032';
  v_record record;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  (v_admin, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'block-save-race-admin@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now()),
  (v_employee, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'block-save-race-employee@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Max","last_name":"Mustermann"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code)
  values (v_org, 'Haustechnik Sonnenberg Blockzeiten', v_admin, 'BLOCKRAC');
  insert into public.organization_members (organization_id, user_id, role) values (v_org, v_employee, 'employee');
  update public.employee_records set entry_date = '2026-06-01' where organization_id = v_org;
  for v_record in select id from public.employee_records where organization_id = v_org loop
    perform public.open_time_account(v_org, v_record.id, 0, '2026-06-01', 'Test-Eröffnung',
      v_admin, gen_random_uuid(), repeat('a', 64));
  end loop;
  insert into public.time_entries (organization_id, user_id, entry_type, timestamp, is_manual, status)
  select v_org, block.user_id, boundary.entry_type,
    (block.day || ' ' || boundary.wall_time || '+02')::timestamptz, true, 'approved'
  from (values (v_employee, '2026-06-10'), (v_employee, '2026-07-10'), (v_admin, '2026-07-10'))
    as block(user_id, day)
  cross join (values ('clock_in', '07:00'), ('break_start', '12:00'), ('break_end', '12:30'), ('clock_out', '16:00'))
    as boundary(entry_type, wall_time);
end $$
$setup$);

create temporary table block_save_pid on commit drop as
select pid from dblink('block_save_second', 'select pg_backend_pid()') as second(pid integer);

-- One person's block of a month as text.
create function pg_temp.block_times(p_user uuid, p_month date) returns text language sql as $$
  select string_agg(entry.entry_type || to_char(entry.timestamp at time zone 'Europe/Berlin', ' DD HH24:MI'), ', '
    order by entry.timestamp)
  from public.time_entries entry
  where entry.organization_id = '11470000-0000-4000-8000-000000000030' and entry.user_id = p_user
    and entry.timestamp >= p_month and entry.timestamp < p_month + interval '1 month'
$$;

-- The Admin's save that moves that block one day later, as read now.
create function pg_temp.move_block(p_user uuid, p_month date) returns text language sql as $$
  select format($save$
do $body$
begin
  perform public.save_time_entry_block('11470000-0000-4000-8000-000000000031',
    '11470000-0000-4000-8000-000000000030', %L, %L, %L, %L, '[]', '{}');
end $body$
$save$, p_user,
    (select revision from public.time_timeline_revisions
      where organization_id = '11470000-0000-4000-8000-000000000030'),
    jsonb_agg(jsonb_build_object('id', entry.id, 'updated_at', entry.updated_at)),
    jsonb_agg(jsonb_build_object('id', entry.id, 'timestamp', entry.timestamp + interval '1 day')))
  from public.time_entries entry
  where entry.organization_id = '11470000-0000-4000-8000-000000000030' and entry.user_id = p_user
    and entry.timestamp >= p_month and entry.timestamp < p_month + interval '1 month'
$$;

-- The Admin's Zeitkorrektur that moves the clock-in of the employee's July block
-- half an hour later, as read now. It applies at once.
create function pg_temp.correct_clock_in() returns text language sql as $$
  select format($correct$
do $body$
begin
  perform public.create_time_correction_request(
    p_organization_id => '11470000-0000-4000-8000-000000000030', p_subject_employee_record_id => %L,
    p_actor_id => '11470000-0000-4000-8000-000000000031', p_operation_id => gen_random_uuid(),
    p_kind => 'edit', p_reason => 'Falsch gebucht', p_source_scope_key => repeat('e', 64),
    p_source_fingerprint => repeat('f', 64), p_before_snapshot => %L, p_proposed_snapshot => %L,
    p_sources => %L, p_responsibility_snapshot => %L);
end $body$
$correct$, record.id,
    jsonb_build_object('schemaVersion', 1, 'facts', jsonb_build_array(fact.value)),
    jsonb_build_object('schemaVersion', 1, 'facts', jsonb_build_array(
      fact.value || jsonb_build_object('timestamp', entry.timestamp + interval '30 minutes'))),
    jsonb_build_array(jsonb_build_object('kind', 'legacy_entry', 'id', entry.id,
      'version', (entry.updated_at at time zone 'UTC')::text || '+00')),
    jsonb_build_object('timelineRevision', (select revision from public.time_timeline_revisions
      where organization_id = entry.organization_id)))
  from public.time_entries entry
  join public.employee_records record
    on record.organization_id = entry.organization_id and record.user_id = entry.user_id
  cross join lateral (select jsonb_build_object('factId', entry.id, 'employeeRecordId', record.id,
    'userId', entry.user_id, 'entryType', entry.entry_type, 'timestamp', entry.timestamp,
    'jobId', null, 'activityKind', null, 'isManual', true) as value) fact
  where entry.organization_id = '11470000-0000-4000-8000-000000000030'
    and entry.user_id = '11470000-0000-4000-8000-000000000032'
    and entry.entry_type = 'clock_in' and entry.timestamp >= '2026-07-01'
$$;

-- The Admin's approval of the employee's block of a month, as read now.
create function pg_temp.approve_block(p_month date) returns text language sql as $$
  select format($approve$
do $body$
begin
  perform public.review_seen_time_entries('11470000-0000-4000-8000-000000000031',
    '11470000-0000-4000-8000-000000000030', %L, 'approved',
    array['11470000-0000-4000-8000-000000000032'::uuid]);
end $body$
$approve$, jsonb_agg(jsonb_build_object('id', entry.id, 'updated_at', entry.updated_at)))
  from public.time_entries entry
  where entry.organization_id = '11470000-0000-4000-8000-000000000030'
    and entry.user_id = '11470000-0000-4000-8000-000000000032'
    and entry.timestamp >= p_month and entry.timestamp < p_month + interval '1 month'
$$;

-- Prepares June from the time recorded now, and answers the statement that closes it.
create function pg_temp.prepare_june() returns text language plpgsql as $$
begin
  perform dblink_exec('block_save_setup', $prepare$
do $body$
declare
  v_org constant uuid := '11470000-0000-4000-8000-000000000030';
begin
  perform public.prepare_time_period('11470000-0000-4000-8000-000000000031', v_org, '2026-06-01', '2026-06-30',
    app_private.compute_p1_23_source_fingerprint(v_org, '2026-06-01', '2026-06-30'),
    (select jsonb_agg(jsonb_build_object(
      'id', gen_random_uuid(), 'employee_record_id', record.id,
      'policy_version_id', null, 'previous_balance_minutes', 0, 'target_minutes', 0,
      'source_seconds', 0, 'source_minutes', 0, 'credited_minutes', 0, 'vacation_minutes', 0,
      'sickness_minutes', 0, 'account_event_minutes', 0, 'period_delta_minutes', 0,
      'overtime_candidate_minutes', 0, 'closing_balance_minutes', 0, 'authoritative_targets', false))
      from public.employee_records record where record.organization_id = v_org),
    '[]', '[]', '[]', gen_random_uuid(), repeat('c', 64));
end $body$
$prepare$);
  return $close$
do $body$
begin
  perform public.close_time_period('11470000-0000-4000-8000-000000000031', period.organization_id, period.id,
    gen_random_uuid(), repeat('d', 64))
  from public.time_periods period where period.organization_id = '11470000-0000-4000-8000-000000000030';
end $body$
$close$;
end;
$$;

-- Starts the second statement while the first is uncommitted. It must wait for
-- the first; answers how it ended once the first committed.
create function pg_temp.race(p_first text, p_second text) returns text language plpgsql as $$
declare
  v_pid constant integer := (select pid from block_save_pid);
  v_answer text;
begin
  perform dblink_exec('block_save_first', 'begin');
  perform dblink_exec('block_save_first', p_first);
  perform dblink_send_query('block_save_second', p_second);
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if dblink_is_busy('block_save_second') = 0 then
      raise exception 'the second session did not wait for the first';
    end if;
  end loop;
  perform dblink_exec('block_save_first', 'commit');
  perform * from dblink_get_result('block_save_second', false) as result(status text);
  v_answer := dblink_error_message('block_save_second');
  -- The empty result that ends the query frees the connection for the next race.
  perform * from dblink_get_result('block_save_second', false) as result(status text);
  return v_answer;
end;
$$;

do $$
declare
  v_admin constant uuid := '11470000-0000-4000-8000-000000000031';
  v_employee constant uuid := '11470000-0000-4000-8000-000000000032';
  v_moved constant text := 'clock_in 11 07:00, break_start 11 12:00, break_end 11 12:30, clock_out 11 16:00';
  v_close text;
  v_save text;
  v_answer text;
  v_state text;
begin
  -- The save first: the close waits, then refuses, because its preparation misses the save.
  v_close := pg_temp.prepare_june();
  v_answer := pg_temp.race(pg_temp.move_block(v_employee, '2026-06-01'), v_close);
  if v_answer is null or v_answer not like '%stale_calculation%' then
    raise exception 'the close of June answered % beside a save of a June block', v_answer;
  end if;
  if pg_temp.block_times(v_employee, '2026-06-01') is distinct from v_moved then
    raise exception 'the save before the close left %', pg_temp.block_times(v_employee, '2026-06-01');
  end if;

  -- The close first: the save waits, then meets a closed month.
  v_close := pg_temp.prepare_june();
  v_answer := pg_temp.race(v_close, pg_temp.move_block(v_employee, '2026-06-01'));
  if v_answer is null or v_answer not like '%period_closed%' then
    raise exception 'a save answered % after its month closed', v_answer;
  end if;
  if pg_temp.block_times(v_employee, '2026-06-01') is distinct from v_moved then
    raise exception 'the refused save changed the closed month to %', pg_temp.block_times(v_employee, '2026-06-01');
  end if;
  select state::text into v_state from public.time_periods
  where organization_id = '11470000-0000-4000-8000-000000000030';
  if v_state is distinct from 'closed' then raise exception 'June is % after its close', v_state; end if;

  -- Two saves of one block, both read before either was written.
  v_save := pg_temp.move_block(v_employee, '2026-07-01');
  v_answer := pg_temp.race(v_save, v_save);
  if v_answer is null or v_answer not like '%stale_version%' then
    raise exception 'the second save of one block answered %', v_answer;
  end if;
  if pg_temp.block_times(v_employee, '2026-07-01') is distinct from v_moved then
    raise exception 'two saves of one block left %', pg_temp.block_times(v_employee, '2026-07-01');
  end if;

  -- Two saves of different blocks: the second waits at the revision and must check again.
  v_answer := pg_temp.race(pg_temp.move_block(v_employee, '2026-07-01'), pg_temp.move_block(v_admin, '2026-07-01'));
  if v_answer is null or v_answer not like '%timeline_changed%' then
    raise exception 'a save beside another person''s save answered %', v_answer;
  end if;
  if pg_temp.block_times(v_admin, '2026-07-01') is distinct from replace(v_moved, ' 11 ', ' 10 ') then
    raise exception 'the refused save left %', pg_temp.block_times(v_admin, '2026-07-01');
  end if;

  -- The save first: the correction waits, then meets an entry that changed since it was read.
  v_answer := pg_temp.race(pg_temp.move_block(v_employee, '2026-07-01'), pg_temp.correct_clock_in());
  if v_answer is null or v_answer not like '%time_correction_source_stale_or_wrong_subject%' then
    raise exception 'a correction beside a save of its block answered %', v_answer;
  end if;
  if exists (select 1 from public.time_correction_applications
    where organization_id = '11470000-0000-4000-8000-000000000030')
  then raise exception 'the refused correction was applied'; end if;
  if pg_temp.block_times(v_employee, '2026-07-01') is distinct from replace(v_moved, ' 11 ', ' 13 ') then
    raise exception 'the save before the correction left %', pg_temp.block_times(v_employee, '2026-07-01');
  end if;

  -- The correction first: the save waits, then meets a replaced entry whose version still matches.
  v_answer := pg_temp.race(pg_temp.correct_clock_in(), pg_temp.move_block(v_employee, '2026-07-01'));
  if v_answer is null or v_answer not like '%stale_version%' then
    raise exception 'a save beside a correction of its block answered %', v_answer;
  end if;
  if pg_temp.block_times(v_employee, '2026-07-01') is distinct from replace(v_moved, ' 11 ', ' 13 ') then
    raise exception 'the save after the correction left %', pg_temp.block_times(v_employee, '2026-07-01');
  end if;

  -- The save first: the approval waits, then meets times the approver did not see.
  perform dblink_exec('block_save_setup', $pending$
    insert into public.time_entries (organization_id, user_id, entry_type, timestamp, is_manual, status) values
    ('11470000-0000-4000-8000-000000000030', '11470000-0000-4000-8000-000000000032', 'clock_in',
      '2026-08-10 07:00+02', true, 'pending'),
    ('11470000-0000-4000-8000-000000000030', '11470000-0000-4000-8000-000000000032', 'clock_out',
      '2026-08-10 16:00+02', true, 'pending')
  $pending$);
  v_answer := pg_temp.race(pg_temp.move_block(v_employee, '2026-08-01'), pg_temp.approve_block('2026-08-01'));
  if v_answer is null or v_answer not like '%stale_version%' then
    raise exception 'an approval beside a save of its block answered %', v_answer;
  end if;
  if (select count(*) from public.time_entries entry
    where entry.organization_id = '11470000-0000-4000-8000-000000000030' and entry.status = 'pending') is distinct from 2::bigint
  then raise exception 'an approval covered times that changed while it waited'; end if;
end $$;

select dblink_exec('block_save_setup', statement) from block_save_cleanup;
select dblink_disconnect('block_save_setup');
select dblink_disconnect('block_save_first');
select dblink_disconnect('block_save_second');
rollback;
