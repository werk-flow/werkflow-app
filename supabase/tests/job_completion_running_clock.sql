\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
set local role postgres;

-- werk-flow/werkflow-planning#1242 and point 1 of werk-flow/werkflow-planning#1399: a job, and its
-- project, count the people who really work on it (activeJobClocks), so nothing else holds its completion.
-- Each worker has a recorded job A in project P and another job B in project Q.
-- 1. An approved correction moves running time: A is free and B is held at once, and back again. A break, a
--    drive or a waiting or rejected correction holds nothing new.
-- 2. The completion follows: A completes, B waits until the clock ends.
-- 3. The next clock action counts for the job it names.
-- 4. A start in older entries without an end holds its job on its own Berlin day only.
-- 5. A live session that nobody ended holds its job on every day.
-- 6. The correction of another person or of another organization moves nothing here.

-- Part 0 is the person, 1 job A, 2 job B, 3 project P, 4 project Q, 5 the session, 6 what runs.
create function pg_temp.id(p_worker integer, p_part integer) returns uuid language sql as $$
  select ('12420000-0000-4000-8000-' || lpad(p_worker::text || '0' || p_part, 12, '0'))::uuid;
$$;
-- Workers 11 to 49 belong to the first organization, 71 to the second; 10 and 70 are their admins.
create function pg_temp.org(p_worker integer) returns uuid language sql as $$
  select ('12420000-0000-4000-8000-00000000000' || case when p_worker < 70 then 1 else 2 end)::uuid;
$$;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select pg_temp.id(n, 0), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'job-clock-' || n || '@example.test', '', now(), '{}'::jsonb,
  '{"first_name":"Erika","last_name":"Beispiel"}'::jsonb, now(), now()
from unnest(array(select generate_series(10, 49)) || array[70, 71]) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  (pg_temp.org(10), 'Beispiel Haustechnik', pg_temp.id(10, 0), 'JOBCLOCK1'),
  (pg_temp.org(70), 'Andere Haustechnik', pg_temp.id(70, 0), 'JOBCLOCK2');
create temporary table workers on commit drop as
select n from unnest(array(select generate_series(11, 49)) || array[71]) n;
insert into public.organization_members (organization_id, user_id, role)
select pg_temp.org(n), pg_temp.id(n, 0), 'employee' from workers;
insert into public.projects (id, organization_id, name, created_by)
select pg_temp.id(n, part), pg_temp.org(n), 'Projekt ' || part,
  pg_temp.id(case when n < 70 then 10 else 70 end, 0)
from workers, unnest(array[3, 4]) part;
insert into public.jobs (
  id, organization_id, project_id, title, job_number, status, execution_state, created_by
)
select pg_temp.id(n, part), pg_temp.org(n), pg_temp.id(n, part + 2), 'Heizung', 'JOBCLOCK-' || n || '-' || part,
  'in_bearbeitung', 'in_progress', pg_temp.id(case when n < 70 then 10 else 70 end, 0)
from workers, unnest(array[1, 2]) part;
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by)
select pg_temp.org(n), pg_temp.id(n, part), pg_temp.id(n, 0),
  pg_temp.id(case when n < 70 then 10 else 70 end, 0)
from workers, unnest(array[1, 2]) part;

create function pg_temp.record_of(p_worker integer) returns uuid language sql as $$
  select id from public.employee_records
  where user_id = pg_temp.id(p_worker, 0) and organization_id = pg_temp.org(p_worker);
$$;
-- The session of a worker and the work that runs in it since `p_since`, on job `p_job` or on none.
create function pg_temp.run(p_worker integer, p_job uuid, p_since timestamptz default now() - interval '1 hour')
returns void language plpgsql as $$
begin
  insert into public.time_sessions (id, organization_id, employee_record_id, user_id, status, started_at)
  values (pg_temp.id(p_worker, 5), pg_temp.org(p_worker), pg_temp.record_of(p_worker),
    pg_temp.id(p_worker, 0), 'open', p_since);
  insert into public.time_segments (
    id, organization_id, session_id, employee_record_id, kind, allocation_kind, job_id, started_at, start_source
  ) values (
    pg_temp.id(p_worker, 6), pg_temp.org(p_worker), pg_temp.id(p_worker, 5), pg_temp.record_of(p_worker), 'work',
    (case when p_job is null then 'unallocated' else 'job' end)::public.time_allocation_kind, p_job,
    p_since, 'employee'
  );
end;
$$;
create function pg_temp.fence(p_worker integer) returns jsonb language sql as $$
  select jsonb_build_object('timelineRevision', coalesce((select revision from public.time_timeline_revisions
    where organization_id = pg_temp.org(p_worker)), 0));
$$;
-- A fact of a correction as lib/time-corrections/segment-snapshot.ts and merge-proposal.ts store it for running
-- time: from `p_moved` after the recorded start on, the activity and the job. A break opens with `clock_in` too.
create function pg_temp.fact(p_worker integer, p_kind text, p_job uuid, p_moved interval default '0')
returns jsonb language sql as $$
  select jsonb_build_object('factId', format('%s:%s', pg_temp.id(p_worker, 6), p_moved),
    'employeeRecordId', pg_temp.record_of(p_worker), 'userId', pg_temp.id(p_worker, 0), 'entryType', 'clock_in',
    'timestamp', now() - interval '1 hour' + p_moved, 'jobId', p_job, 'activityKind', p_kind, 'isManual', false,
    'activity', case when p_kind = 'break' then jsonb_build_object('kind', 'break', 'allocationKind', 'none')
      else jsonb_build_object('kind', p_kind, 'jobId', p_job,
          'allocationKind', case when p_job is null then 'unallocated' else 'job' end)
        || case when p_kind = 'travel' then '{"travelRoute": "site_to_site", "travelRole": "driver"}'::jsonb
          else '{}'::jsonb end
      end);
$$;
-- The person files what ran instead, for the running work or for the correction `p_corrects`.
create function pg_temp.file(p_worker integer, p_facts jsonb, p_corrects uuid default null) returns uuid
language plpgsql as $$
declare
  v_source jsonb;
begin
  perform set_config('TimeZone', 'UTC', true);
  if p_corrects is null then
    select jsonb_build_object('kind', 'canonical_segment', 'id', id, 'version', updated_at::text) into v_source
    from public.time_segments where id = pg_temp.id(p_worker, 6);
  else
    select jsonb_build_object('kind', 'correction_application', 'id', id, 'version', source_fingerprint)
    into v_source from public.time_correction_applications where id = p_corrects;
  end if;
  return (public.create_time_correction_request(
    p_organization_id => pg_temp.org(p_worker), p_subject_employee_record_id => pg_temp.record_of(p_worker),
    p_actor_id => pg_temp.id(p_worker, 0), p_operation_id => gen_random_uuid(),
    p_kind => 'reallocate', p_reason => 'Anders gearbeitet',
    p_source_scope_key => encode(sha256(v_source::text::bytea), 'hex'),
    p_source_fingerprint => encode(sha256(gen_random_uuid()::text::bytea), 'hex'),
    p_before_snapshot => jsonb_build_object('schemaVersion', 1, 'facts',
      jsonb_build_array(pg_temp.fact(p_worker, 'work', pg_temp.id(p_worker, 1)))),
    p_proposed_snapshot => jsonb_build_object('schemaVersion', 1, 'facts', p_facts),
    p_sources => jsonb_build_array(v_source), p_responsibility_snapshot => pg_temp.fence(p_worker),
    p_request => '{}'::jsonb
  ) ->> 'requestId')::uuid;
end;
$$;
-- The office's decision; for an approval the correction it applied.
create function pg_temp.decide(p_worker integer, p_request uuid, p_decision text) returns uuid language sql as $$
  select (public.decide_time_correction(
    p_request, pg_temp.id(case when p_worker < 70 then 10 else 70 end, 0), gen_random_uuid(), 1, p_decision,
    case when p_decision = 'reject' then 'So nicht' end, pg_temp.fence(p_worker)) ->> 'applicationId')::uuid;
$$;
create function pg_temp.approve(p_worker integer, p_facts jsonb, p_corrects uuid default null) returns uuid
language sql as $$
  select pg_temp.decide(p_worker, pg_temp.file(p_worker, p_facts, p_corrects), 'approve');
$$;
create function pg_temp.clocks(p_organization uuid, p_job uuid, p_project uuid) returns text language sql as $$
  select app_private.build_work_gate_snapshot(p_organization, p_job, p_project) ->> 'activeJobClocks';
$$;
-- Who holds a worker's jobs and their projects.
create function pg_temp.held(p_worker integer) returns text language sql as $$
  select format('A %s, B %s, P %s, Q %s',
    pg_temp.clocks(pg_temp.org(p_worker), pg_temp.id(p_worker, 1), null),
    pg_temp.clocks(pg_temp.org(p_worker), pg_temp.id(p_worker, 2), null),
    pg_temp.clocks(pg_temp.org(p_worker), null, pg_temp.id(p_worker, 3)),
    pg_temp.clocks(pg_temp.org(p_worker), null, pg_temp.id(p_worker, 4)));
$$;
create function pg_temp.expect(p_what text, p_actual text, p_expected text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected
  then raise exception '%: % instead of %', p_what, coalesce(p_actual, 'nothing'), coalesce(p_expected, 'nothing'); end if;
end;
$$;
create function pg_temp.complete(p_job uuid) returns text language plpgsql as $$
begin
  perform public.transition_work_execution(
    p_organization_id => pg_temp.org(10), p_actor_id => pg_temp.id(10, 0), p_target_type => 'job',
    p_target_id => p_job, p_expected_version => (select execution_version from public.jobs where id = p_job),
    p_to_state => 'execution_complete');
  return (select execution_state::text from public.jobs where id = p_job);
exception when raise_exception then
  return sqlerrm;
end;
$$;
-- The person's clock: goes on with work on a job, or ends.
create function pg_temp.clock(p_worker integer, p_job uuid) returns text language sql as $$
  select public.transition_time_activity(
    p_organization_id => pg_temp.org(p_worker), p_actor_id => pg_temp.id(p_worker, 0),
    p_operation_id => gen_random_uuid(), p_request_hash => repeat('c', 64),
    p_action => (case when p_job is null then 'end' else 'switch' end)::public.time_operation_kind,
    p_expected_session_id => pg_temp.id(p_worker, 5),
    p_expected_version => (select version from public.time_sessions where id = pg_temp.id(p_worker, 5)),
    p_segment_kind => case when p_job is not null then 'work'::public.time_segment_kind end,
    p_allocation_kind => case when p_job is not null then 'job'::public.time_allocation_kind end,
    p_job_id => p_job
  ) ->> 'outcome';
$$;

set local session_replication_role = replica;
select pg_temp.run(n, pg_temp.id(n, 1)) from generate_series(11, 25) n;
-- Worker 16 works without a job, and worker 41 works on the job of worker 40.
update public.time_segments set job_id = null, allocation_kind = 'unallocated' where id = pg_temp.id(16, 6);
select pg_temp.run(40, pg_temp.id(40, 1)), pg_temp.run(41, pg_temp.id(40, 1)), pg_temp.run(71, pg_temp.id(71, 1));
-- Nobody ended this session for three days.
select pg_temp.run(35, pg_temp.id(35, 1), now() - interval '3 days');
set local session_replication_role = origin;

-- 1. The job of running time.
do $$
declare
  v_first uuid;
begin
  perform pg_temp.expect('running time as recorded', pg_temp.held(11), 'A 1, B 0, P 1, Q 0');
  perform pg_temp.file(12, jsonb_build_array(pg_temp.fact(12, 'work', pg_temp.id(12, 2))));
  perform pg_temp.expect('a correction that waits', pg_temp.held(12), 'A 1, B 0, P 1, Q 0');
  perform pg_temp.decide(13, pg_temp.file(13, jsonb_build_array(pg_temp.fact(13, 'work', pg_temp.id(13, 2)))), 'reject');
  perform pg_temp.expect('a rejected correction', pg_temp.held(13), 'A 1, B 0, P 1, Q 0');

  perform pg_temp.approve(14, jsonb_build_array(pg_temp.fact(14, 'work', pg_temp.id(14, 2))));
  perform pg_temp.expect('work moved to job B', pg_temp.held(14), 'A 0, B 1, P 0, Q 1');
  perform pg_temp.approve(15, jsonb_build_array(pg_temp.fact(15, 'break', null)));
  perform pg_temp.expect('work that was a break', pg_temp.held(15), 'A 0, B 0, P 0, Q 0');
  perform pg_temp.expect('work without a job', pg_temp.held(16), 'A 0, B 0, P 0, Q 0');
  perform pg_temp.approve(16, jsonb_build_array(pg_temp.fact(16, 'work', pg_temp.id(16, 2))));
  perform pg_temp.expect('work without a job moved to job B', pg_temp.held(16), 'A 0, B 1, P 0, Q 1');
  perform pg_temp.approve(17, jsonb_build_array(pg_temp.fact(17, 'work', null)));
  perform pg_temp.expect('work moved off its job', pg_temp.held(17), 'A 0, B 0, P 0, Q 0');
  perform pg_temp.approve(18, jsonb_build_array(pg_temp.fact(18, 'callout', pg_temp.id(18, 2))));
  perform pg_temp.expect('work that was a call-out on job B', pg_temp.held(18), 'A 0, B 1, P 0, Q 1');
  perform pg_temp.approve(19, jsonb_build_array(pg_temp.fact(19, 'travel', pg_temp.id(19, 2))));
  perform pg_temp.expect('work that was a drive to job B', pg_temp.held(19), 'A 0, B 0, P 0, Q 0');
  -- The older shape names the activity in `activityKind` only.
  perform pg_temp.approve(25, jsonb_build_array(pg_temp.fact(25, 'travel', pg_temp.id(25, 2)) - 'activity'));
  perform pg_temp.expect('a drive to job B in the older shape', pg_temp.held(25), 'A 0, B 0, P 0, Q 0');

  v_first := pg_temp.approve(20, jsonb_build_array(pg_temp.fact(20, 'work', pg_temp.id(20, 2))));
  perform pg_temp.approve(20, jsonb_build_array(pg_temp.fact(20, 'work', pg_temp.id(20, 1), '10 minutes')), v_first);
  perform pg_temp.expect('a second correction back to job A', pg_temp.held(20), 'A 1, B 0, P 1, Q 0');
  -- Stored out of order: the time decides which one runs on.
  perform pg_temp.approve(21, jsonb_build_array(
    pg_temp.fact(21, 'work', pg_temp.id(21, 2), '30 minutes'), pg_temp.fact(21, 'work', pg_temp.id(21, 1))));
  perform pg_temp.expect('work on job A and then on job B', pg_temp.held(21), 'A 0, B 1, P 0, Q 1');
  perform pg_temp.approve(22, '[]'::jsonb);
  perform pg_temp.expect('a correction that leaves nothing open', pg_temp.held(22), 'A 1, B 0, P 1, Q 0');
end;
$$;

-- 2. The completion.
do $$
begin
  perform pg_temp.expect('completing job A while its time runs',
    pg_temp.complete(pg_temp.id(23, 1)), 'work_transition_completion_blocked');
  perform pg_temp.approve(23, jsonb_build_array(pg_temp.fact(23, 'work', pg_temp.id(23, 2))));
  perform pg_temp.expect('completing job A after the correction',
    pg_temp.complete(pg_temp.id(23, 1)), 'execution_complete');
  perform pg_temp.expect('completing job B after the correction',
    pg_temp.complete(pg_temp.id(23, 2)), 'work_transition_completion_blocked');
  perform pg_temp.clock(23, null);
  perform pg_temp.expect('completing job B after the clock-out',
    pg_temp.complete(pg_temp.id(23, 2)), 'execution_complete');
end;
$$;

-- 3. The person goes on with job A.
do $$
begin
  perform pg_temp.approve(24, jsonb_build_array(pg_temp.fact(24, 'work', pg_temp.id(24, 2))));
  perform pg_temp.expect('the switch back to job A', pg_temp.clock(24, pg_temp.id(24, 1)), 'active');
  perform pg_temp.expect('work after the switch', pg_temp.held(24), 'A 1, B 0, P 1, Q 0');
end;
$$;

-- 4. Older entries. A project never counted them, so only the jobs are named.
set local session_replication_role = replica;
insert into public.time_entries (organization_id, user_id, entry_type, timestamp, is_manual, status, job_id)
select pg_temp.org(entry.worker), pg_temp.id(entry.worker, 0), 'clock_in',
  (date_trunc('day', now() at time zone 'Europe/Berlin') + entry.since) at time zone 'Europe/Berlin',
  true, entry.status::public.time_entry_status, pg_temp.id(entry.worker, 1)
from (values
  (30, interval '-17 hours', 'approved'), (31, interval '-17 hours', 'pending'),
  (32, interval '-1 second', 'approved'), (33, interval '0', 'approved'), (34, interval '0', 'pending')
) entry(worker, since, status);
set local session_replication_role = origin;
do $$
begin
  perform pg_temp.expect('a waiting start of yesterday', pg_temp.held(31), 'A 0, B 0, P 0, Q 0');
  perform pg_temp.expect('an approved start in the last second of yesterday', pg_temp.held(32), 'A 0, B 0, P 0, Q 0');
  perform pg_temp.expect('an approved start at the midnight of today', pg_temp.held(33), 'A 1, B 0, P 0, Q 0');
  perform pg_temp.expect('a waiting start at the midnight of today', pg_temp.held(34), 'A 1, B 0, P 0, Q 0');
  perform pg_temp.expect('completing the job of a start of yesterday',
    pg_temp.complete(pg_temp.id(30, 1)), 'execution_complete');
  perform pg_temp.expect('completing the job of a start of today',
    pg_temp.complete(pg_temp.id(33, 1)), 'work_transition_completion_blocked');
end;
$$;

-- 5. The clock still runs since three days ago.
select pg_temp.expect('a live session of three days ago', pg_temp.held(35), 'A 1, B 0, P 1, Q 0');

-- 6. Other people and other organizations.
do $$
begin
  perform pg_temp.expect('two people on one job', pg_temp.held(40), 'A 2, B 0, P 2, Q 0');
  perform pg_temp.approve(41, jsonb_build_array(pg_temp.fact(41, 'work', pg_temp.id(41, 2))));
  perform pg_temp.expect('the other one moved to their job B', pg_temp.held(41), 'A 0, B 1, P 0, Q 1');
  perform pg_temp.expect('the one who stayed', pg_temp.held(40), 'A 1, B 0, P 1, Q 0');

  perform pg_temp.approve(71, jsonb_build_array(pg_temp.fact(71, 'work', pg_temp.id(71, 2))));
  perform pg_temp.expect('the correction in the other organization', pg_temp.held(71), 'A 0, B 1, P 0, Q 1');
  perform pg_temp.expect('this organization after it', pg_temp.held(11), 'A 1, B 0, P 1, Q 0');
  perform pg_temp.expect('the job of the other organization asked from here',
    pg_temp.clocks(pg_temp.org(10), pg_temp.id(71, 2), null), '0');
  perform pg_temp.expect('its project asked from here',
    pg_temp.clocks(pg_temp.org(10), null, pg_temp.id(71, 4)), '0');
end;
$$;

rollback;
