-- Two saves of one person's clock at the same moment (migration
-- 20271222120210_one_end_at_sign_out_and_one_open_start.sql). Of two ends of one open day, one is
-- saved, whether a sign-out, the clock or the office writes it. Of two open starts in two
-- organizations, one is saved, whether by hand or by the clock.
--
-- The sessions need committed rows, so this file writes two synthetic organizations through dblink
-- connections and deletes them at the start (a run that broke off) and at the end. Each case has a
-- person of its own. The main session only orchestrates and rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('clock_setup', 'dbname=postgres user=supabase_admin');
select dblink_connect('clock_gate', 'dbname=postgres user=postgres');
select dblink_connect('clock_first', 'dbname=postgres user=postgres');
select dblink_connect('clock_second', 'dbname=postgres user=postgres');
select dblink_exec('clock_first', 'set lock_timeout = ''20s''; set role service_role');
select dblink_exec('clock_second', 'set lock_timeout = ''20s''; set role service_role');

-- Clock events are immutable, so the cleanup of this file's own organizations runs with triggers off.
create temporary table clock_cleanup (statement text) on commit drop;
insert into clock_cleanup values ($cleanup$
do $$
declare
  v_orgs constant uuid[] := array['15850000-0000-4000-8000-000000000001', '15850000-0000-4000-8000-000000000002'];
  v_table record;
begin
  perform set_config('session_replication_role', 'replica', true);
  for v_table in
    select columns.table_name from information_schema.columns columns
    join information_schema.tables tables using (table_schema, table_name)
    where columns.table_schema = 'public' and columns.column_name = 'organization_id'
      and tables.table_type = 'BASE TABLE'
  loop
    execute format('delete from public.%I where organization_id = any($1)', v_table.table_name) using v_orgs;
  end loop;
  delete from public.organizations where id = any(v_orgs);
  perform set_config('session_replication_role', 'origin', true);
  delete from auth.users where id in (
    select ('15850000-0000-4000-8000-000000000' || n)::uuid from generate_series(100, 120) n
  );
end $$
$cleanup$);
select dblink_exec('clock_setup', statement) from clock_cleanup;
select dblink_exec('clock_setup', $setup$
do $$
begin
  insert into auth.users (id, email, raw_user_meta_data)
  select ('15850000-0000-4000-8000-000000000' || n)::uuid, 'clock-race-' || n || '@example.test',
    '{"first_name":"Erika","last_name":"Beispiel"}'
  from generate_series(100, 120) n;
  insert into public.organizations (id, name, admin_id, unique_code)
  select ('15850000-0000-4000-8000-00000000000' || n)::uuid, 'Uhr gleichzeitig ' || n,
    '15850000-0000-4000-8000-000000000100', 'UHRRACE' || n
  from generate_series(1, 2) n;
  insert into public.organization_members (organization_id, user_id, role)
  select ('15850000-0000-4000-8000-00000000000' || organization)::uuid,
    ('15850000-0000-4000-8000-000000000' || n)::uuid, 'employee'
  from generate_series(1, 2) organization, generate_series(101, 120) n;
  -- The open day of each person whose end is raced, in the first organization.
  insert into public.time_entries (organization_id, user_id, entry_type, timestamp, is_manual, status)
  select '15850000-0000-4000-8000-000000000001', ('15850000-0000-4000-8000-000000000' || n)::uuid,
    'clock_in', greatest(
      date_trunc('day', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin', now() - interval '1 hour'
    ), true, 'approved'
  from generate_series(101, 106) n;
end $$
$setup$);

-- The statement of one save, at the revision its action reads now.
create function pg_temp.save(p_kind text, p_person integer, p_organization integer) returns text language plpgsql as $$
declare
  v_person constant uuid := '15850000-0000-4000-8000-000000000' || p_person;
  v_org constant uuid := '15850000-0000-4000-8000-00000000000' || p_organization;
  v_today constant timestamptz := date_trunc('day', now() at time zone 'Europe/Berlin') at time zone 'Europe/Berlin';
  v_revision bigint;
begin
  select coalesce(max(revision), 0) into v_revision from public.time_timeline_revisions where organization_id = v_org;
  if p_kind = 'sign-out' then
    return format('select %L from public.insert_sign_out_clock_out(%L, %L, %s, clock_timestamp())',
      'saved', v_person, v_org, v_revision);
  elsif p_kind in ('manual start', 'manual end') then
    return format($call$select 'saved' from public.insert_manual_time_entries(
        '15850000-0000-4000-8000-000000000100', 'admin', %L, %L, %s, %L, 'approved')$call$,
      v_org, v_person, v_revision, jsonb_build_array(jsonb_build_object(
        'entry_type', case p_kind when 'manual end' then 'clock_out' else 'clock_in' end,
        'timestamp', case p_kind when 'manual end' then now() else greatest(v_today, now() - interval '1 hour') end)));
  end if;
  return format($call$select 'saved' from public.transition_time_activity(
      p_organization_id => %L, p_actor_id => %L, p_operation_id => gen_random_uuid(),
      p_request_hash => repeat('a', 64), p_action => %L, p_segment_kind => %L, p_allocation_kind => %L,
      p_captured_at => %L, p_sent_at => %L)$call$,
    v_org, v_person, case p_kind when 'clock end' then 'end_legacy' else 'start' end,
    case when p_kind <> 'clock end' then 'work' end, case when p_kind <> 'clock end' then 'unallocated' end,
    case p_kind when 'late clock start' then now() end, case p_kind when 'late clock start' then now() end);
end;
$$;

create function pg_temp.pid(p_connection text) returns integer language sql as $$
  select pid from dblink(p_connection, 'select pg_backend_pid()') as session(pid integer)
$$;
create function pg_temp.wait_until_blocked(p_connection text, p_pid integer) returns void language plpgsql as $$
begin
  while cardinality(pg_blocking_pids(p_pid)) = 0 loop
    if dblink_is_busy(p_connection) = 0 then raise exception '% did not wait for the other save', p_connection; end if;
  end loop;
end;
$$;
-- 'saved', or the error of the statement sent before.
create function pg_temp.outcome(p_connection text) returns text language plpgsql as $$
declare
  v_result text;
  v_error text;
begin
  select result into v_result from dblink_get_result(p_connection, false) as answer(result text);
  v_error := substring(dblink_error_message(p_connection) from 'ERROR:\s+([a-z_ ]+)');
  -- An empty result ends the statement.
  perform * from dblink_get_result(p_connection, false) as answer(result text);
  return coalesce(v_result, v_error, 'no answer');
end;
$$;
create function pg_temp.expect(p_what text, p_actual text, p_expected text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected
  then raise exception '%: % instead of %', p_what, coalesce(p_actual, 'nothing'), p_expected; end if;
end;
$$;
create function pg_temp.saved_rows(p_person integer, p_type text) returns text language sql as $$
  select (
    (select count(*) from public.time_entries where entry_type = p_type
      and user_id = ('15850000-0000-4000-8000-000000000' || p_person)::uuid)
    + (select count(*) from public.time_sessions where p_type = 'clock_in'
      and user_id = ('15850000-0000-4000-8000-000000000' || p_person)::uuid)
  )::text
$$;

-- The first save has written and not committed when the second asks. Both read the day before.
create function pg_temp.race(
  p_person integer, p_type text, p_first text, p_first_organization integer,
  p_second text, p_second_organization integer, p_refusal text
) returns void language plpgsql as $$
declare
  v_what constant text := p_second || ' after ' || p_first;
  v_first constant text := pg_temp.save(p_first, p_person, p_first_organization);
  v_second constant text := pg_temp.save(p_second, p_person, p_second_organization);
  v_result text;
begin
  perform dblink_exec('clock_first', 'begin');
  select result into v_result from dblink('clock_first', v_first) as answer(result text);
  perform pg_temp.expect(p_first || ' alone', v_result, 'saved');
  perform dblink_send_query('clock_second', v_second);
  perform pg_temp.wait_until_blocked('clock_second', pg_temp.pid_of('clock_second'));
  perform dblink_exec('clock_first', 'commit');
  perform pg_temp.expect(v_what, pg_temp.outcome('clock_second'), p_refusal);
  perform pg_temp.expect(v_what || ', saved rows', pg_temp.saved_rows(p_person, p_type), '1');
end;
$$;

-- Both saves stand in the middle of their locks: a third session holds the person's record in the
-- second organization, which each of them needs. Whichever goes on first, neither may block the other.
create function pg_temp.race_from_the_middle(
  p_person integer, p_first text, p_first_organization integer, p_second text, p_second_organization integer
) returns void language plpgsql as $$
declare
  v_what constant text := p_first || ' and ' || p_second || ' from the middle';
  v_first constant text := pg_temp.save(p_first, p_person, p_first_organization);
  v_second constant text := pg_temp.save(p_second, p_person, p_second_organization);
  v_outcomes text[];
begin
  perform dblink_exec('clock_gate', 'begin');
  perform * from dblink('clock_gate', format('select 1 from public.employee_records
    where organization_id = ''15850000-0000-4000-8000-000000000002''
      and user_id = ''15850000-0000-4000-8000-000000000%s'' for update', p_person)) as held(one integer);
  perform dblink_send_query('clock_first', v_first);
  perform pg_temp.wait_until_blocked('clock_first', pg_temp.pid_of('clock_first'));
  perform dblink_send_query('clock_second', v_second);
  perform pg_temp.wait_until_blocked('clock_second', pg_temp.pid_of('clock_second'));
  perform dblink_exec('clock_gate', 'commit');
  v_outcomes := array[pg_temp.outcome('clock_first'), pg_temp.outcome('clock_second')];
  if (v_outcomes[1] = 'saved') is not distinct from (v_outcomes[2] = 'saved')
    or not v_outcomes && array['working_in_other_org', 'time_transition_working_other_org']
  then raise exception '%: %', v_what, v_outcomes; end if;
  perform pg_temp.expect(v_what || ', saved rows', pg_temp.saved_rows(p_person, 'clock_in'), '1');
end;
$$;

-- A busy connection cannot be asked for its backend, so each is asked once, before the races.
create temporary table clock_backends on commit drop as
select connection, pg_temp.pid(connection) as pid from unnest(array['clock_first', 'clock_second']) connection;
create function pg_temp.pid_of(p_connection text) returns integer language sql as $$
  select pid from clock_backends where connection = p_connection
$$;

do $$
begin
  perform pg_temp.race(101, 'clock_out', 'sign-out', 1, 'sign-out', 1, 'timeline_changed');
  perform pg_temp.race(102, 'clock_out', 'clock end', 1, 'sign-out', 1, 'timeline_changed');
  perform pg_temp.race(103, 'clock_out', 'sign-out', 1, 'clock end', 1, 'time_transition_legacy_state_changed');
  perform pg_temp.race(104, 'clock_out', 'manual end', 1, 'sign-out', 1, 'timeline_changed');
  perform pg_temp.race(105, 'clock_out', 'sign-out', 1, 'manual end', 1, 'timeline_changed');

  perform pg_temp.race(107, 'clock_in', 'manual start', 1, 'manual start', 2, 'working_in_other_org');
  perform pg_temp.race(108, 'clock_in', 'manual start', 2, 'manual start', 1, 'working_in_other_org');
  perform pg_temp.race(109, 'clock_in', 'manual start', 1, 'clock start', 2, 'time_transition_working_other_org');
  perform pg_temp.race(110, 'clock_in', 'clock start', 2, 'manual start', 1, 'working_in_other_org');
  perform pg_temp.race(111, 'clock_in', 'manual start', 2, 'late clock start', 1, 'time_transition_working_other_org');
  perform pg_temp.race(112, 'clock_in', 'late clock start', 1, 'manual start', 2, 'working_in_other_org');

  perform pg_temp.race_from_the_middle(113, 'manual start', 1, 'clock start', 2);
  perform pg_temp.race_from_the_middle(114, 'clock start', 2, 'manual start', 1);
  perform pg_temp.race_from_the_middle(115, 'manual start', 1, 'late clock start', 2);
  perform pg_temp.race_from_the_middle(116, 'late clock start', 2, 'manual start', 1);
  perform pg_temp.race_from_the_middle(117, 'manual start', 1, 'manual start', 2);
end;
$$;

select dblink_exec('clock_setup', statement) from clock_cleanup;
select dblink_disconnect('clock_setup');
select dblink_disconnect('clock_gate');
select dblink_disconnect('clock_first');
select dblink_disconnect('clock_second');
rollback;
