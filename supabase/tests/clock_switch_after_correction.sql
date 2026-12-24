\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
set local role postgres;

-- werk-flow/werkflow-planning#1240: after a correction changed what runs, a switch to the activity the
-- running segment still records is a new activity. Each worker started three hours ago and works on the
-- job since one hour. A switch to that job
-- 1. changes nothing while the segment counts as recorded: without a correction, while one waits for its
--    review, once one was rejected, after one that only moved the start, and after a second correction
--    gave the job back,
-- 2. ends the segment and starts a new one after an approved correction into a break or to no job, once,
-- 3. changes nothing when it was captured without signal before the approval,
-- 4. is refused, and records nothing, for a job the person is no longer assigned to; work without a job goes on,
-- 5. is refused for a person of another organization.

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select ('12400000-0000-4000-8000-0000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'switch-corrected-' || n || '@example.test', '', now(),
  '{}'::jsonb, '{"first_name":"Erika","last_name":"Beispiel"}'::jsonb, now(), now()
from generate_series(10, 22) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('12400000-0000-4000-8000-000000000001', 'Beispiel Haustechnik', '12400000-0000-4000-8000-000000000010', 'SWITCHCOR1'),
  ('12400000-0000-4000-8000-000000000002', 'Andere Haustechnik', '12400000-0000-4000-8000-000000000022', 'SWITCHCOR2');
insert into public.organization_members (organization_id, user_id, role)
select '12400000-0000-4000-8000-000000000001', ('12400000-0000-4000-8000-0000000000' || n)::uuid, 'employee'
from generate_series(11, 21) n;
insert into public.jobs (id, organization_id, title, job_number, status, execution_state, created_by) values (
  '12400000-0000-4000-8000-000000000003', '12400000-0000-4000-8000-000000000001', 'Heizung', 'SWITCHCOR-1',
  'in_bearbeitung', 'in_progress', '12400000-0000-4000-8000-000000000010'
);
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by)
select '12400000-0000-4000-8000-000000000001', '12400000-0000-4000-8000-000000000003',
  ('12400000-0000-4000-8000-0000000000' || n)::uuid, '12400000-0000-4000-8000-000000000010'
from generate_series(11, 21) n;

create function pg_temp.person(p_worker integer) returns uuid language sql as $$
  select ('12400000-0000-4000-8000-0000000000' || p_worker)::uuid;
$$;
create function pg_temp.record_of(p_worker integer) returns uuid language sql as $$
  select id from public.employee_records
  where user_id = pg_temp.person(p_worker) and organization_id = '12400000-0000-4000-8000-000000000001';
$$;
-- Part 0 is the session, 1 the work without a job, 2 the work on the job that runs.
create function pg_temp.part(p_worker integer, p_part integer) returns uuid language sql as $$
  select ('12400000-0000-4000-8000-000000' || p_worker || '000' || p_part)::uuid;
$$;

set local session_replication_role = replica;
insert into public.time_sessions (id, organization_id, employee_record_id, user_id, status, started_at)
select pg_temp.part(n, 0), '12400000-0000-4000-8000-000000000001', pg_temp.record_of(n), pg_temp.person(n),
  'open', now() - interval '3 hours'
from generate_series(11, 21) n;
insert into public.time_segments (
  id, organization_id, session_id, employee_record_id, kind, allocation_kind, job_id,
  started_at, ended_at, start_source, end_source
)
select pg_temp.part(n, 1), '12400000-0000-4000-8000-000000000001'::uuid, pg_temp.part(n, 0), pg_temp.record_of(n),
  'work'::public.time_segment_kind, 'unallocated'::public.time_allocation_kind, null::uuid,
  now() - interval '3 hours', now() - interval '1 hour',
  'employee'::public.time_capture_source, 'employee'::public.time_capture_source
from generate_series(11, 21) n
union all
select pg_temp.part(n, 2), '12400000-0000-4000-8000-000000000001', pg_temp.part(n, 0), pg_temp.record_of(n),
  'work', 'job', '12400000-0000-4000-8000-000000000003', now() - interval '1 hour', null, 'employee', null
from generate_series(11, 21) n;
set local session_replication_role = origin;

create function pg_temp.fence() returns jsonb language sql as $$
  select jsonb_build_object('timelineRevision', coalesce((select revision from public.time_timeline_revisions
    where organization_id = '12400000-0000-4000-8000-000000000001'), 0));
$$;
create function pg_temp.fact(p_worker integer, p_kind text, p_job boolean, p_moved interval) returns jsonb
language sql as $$
  select jsonb_build_object('factId', 'start', 'employeeRecordId', pg_temp.record_of(p_worker),
    'userId', pg_temp.person(p_worker), 'entryType', 'clock_in',
    'timestamp', now() - interval '1 hour' + p_moved,
    'jobId', case when p_job then '12400000-0000-4000-8000-000000000003' end,
    'activityKind', p_kind, 'isManual', false);
$$;
-- Files a correction of the activity that runs, or of the correction `p_corrects`.
create function pg_temp.file(
  p_worker integer, p_kind text, p_activity text, p_job boolean,
  p_moved interval default '0', p_corrects uuid default null
) returns uuid language plpgsql as $$
declare
  v_source jsonb;
begin
  perform set_config('TimeZone', 'UTC', true);
  if p_corrects is null then
    select jsonb_build_object('kind', 'canonical_segment', 'id', id, 'version', updated_at::text) into v_source
    from public.time_segments where id = pg_temp.part(p_worker, 2);
  else
    select jsonb_build_object('kind', 'correction_application', 'id', id, 'version', source_fingerprint)
    into v_source from public.time_correction_applications where id = p_corrects;
  end if;
  return (public.create_time_correction_request(
    p_organization_id => '12400000-0000-4000-8000-000000000001',
    p_subject_employee_record_id => pg_temp.record_of(p_worker),
    p_actor_id => pg_temp.person(p_worker),
    p_operation_id => gen_random_uuid(), p_kind => p_kind, p_reason => 'Anders gearbeitet',
    p_source_scope_key => encode(sha256(v_source::text::bytea), 'hex'),
    p_source_fingerprint => encode(sha256(gen_random_uuid()::text::bytea), 'hex'),
    p_before_snapshot => jsonb_build_object('schemaVersion', 1, 'facts',
      jsonb_build_array(pg_temp.fact(p_worker, 'work', true, '0'))),
    p_proposed_snapshot => jsonb_build_object('schemaVersion', 1, 'facts',
      jsonb_build_array(pg_temp.fact(p_worker, p_activity, p_job, p_moved))),
    p_sources => jsonb_build_array(v_source), p_responsibility_snapshot => pg_temp.fence(), p_request => '{}'::jsonb
  ) ->> 'requestId')::uuid;
end;
$$;
-- The office's decision; for an approval the correction it applied.
create function pg_temp.decide(p_request uuid, p_decision text) returns uuid language sql as $$
  select (public.decide_time_correction(
    p_request, '12400000-0000-4000-8000-000000000010', gen_random_uuid(), 1, p_decision,
    case when p_decision = 'reject' then 'So nicht' end, pg_temp.fence()) ->> 'applicationId')::uuid;
$$;
-- The person's switch to the job, or to work without one; with a captured time from a phone without signal.
create function pg_temp.switch(
  p_worker integer, p_job boolean default true, p_captured_at timestamptz default null,
  p_organization uuid default '12400000-0000-4000-8000-000000000001', p_actor integer default null
) returns text language sql as $$
  select public.transition_time_activity(
    p_organization_id => p_organization, p_actor_id => pg_temp.person(coalesce(p_actor, p_worker)),
    p_operation_id => gen_random_uuid(), p_request_hash => repeat('c', 64), p_action => 'switch',
    p_expected_session_id => pg_temp.part(p_worker, 0),
    p_expected_version => (select version from public.time_sessions where id = pg_temp.part(p_worker, 0)),
    p_segment_kind => 'work', p_allocation_kind => (case when p_job then 'job' else 'unallocated' end)::public.time_allocation_kind,
    p_job_id => case when p_job then '12400000-0000-4000-8000-000000000003'::uuid end,
    p_captured_at => p_captured_at, p_sent_at => case when p_captured_at is not null then now() end
  ) ->> 'outcome';
$$;
-- The segments of the shift in order: its kind, whether on the job, and whether it runs.
create function pg_temp.shift(p_worker integer) returns text language sql as $$
  select string_agg(concat_ws(' ', kind, case when job_id is not null then 'job' end,
    case when ended_at is null then 'runs' end), ', ' order by started_at, id)
  from public.time_segments where session_id = pg_temp.part(p_worker, 0);
$$;
create function pg_temp.expect(p_what text, p_actual text, p_expected text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected
  then raise exception '%: % instead of %', p_what, coalesce(p_actual, 'nothing'), coalesce(p_expected, 'nothing'); end if;
end;
$$;
-- The error a statement raises, or null. What the statement wrote before is undone.
create function pg_temp.refusal(p_statement text) returns text language plpgsql as $$
begin
  execute p_statement;
  return null;
exception when others then
  return sqlerrm;
end;
$$;

-- 1. The segment counts as recorded: nothing changes.
do $$
declare
  v_first uuid;
begin
  perform pg_temp.file(12, 'reclassify', 'break', false);
  perform pg_temp.decide(pg_temp.file(13, 'reclassify', 'break', false), 'reject');
  perform pg_temp.decide(pg_temp.file(14, 'edit', 'work', true, '-10 minutes'), 'approve');
  v_first := pg_temp.decide(pg_temp.file(15, 'reallocate', 'work', false), 'approve');
  perform pg_temp.decide(pg_temp.file(15, 'reallocate', 'work', true, '0', v_first), 'approve');
  for worker in 11..15 loop
    perform pg_temp.expect('the switch of ' || worker, pg_temp.switch(worker), 'no_change');
    perform pg_temp.expect('the shift of ' || worker, pg_temp.shift(worker), 'work, work job runs');
  end loop;
end;
$$;

-- 2. A correction made something else of it: the job starts again, and only once.
do $$
declare
  v_first uuid;
begin
  perform pg_temp.decide(pg_temp.file(16, 'reclassify', 'break', false), 'approve');
  perform pg_temp.decide(pg_temp.file(17, 'reallocate', 'work', false), 'approve');
  -- The second correction moves the start and keeps the break.
  v_first := pg_temp.decide(pg_temp.file(18, 'reclassify', 'break', false), 'approve');
  perform pg_temp.decide(pg_temp.file(18, 'edit', 'break', false, '10 minutes', v_first), 'approve');
  for worker in 16..18 loop
    perform pg_temp.expect('the switch of ' || worker, pg_temp.switch(worker), 'active');
    perform pg_temp.expect('the shift of ' || worker, pg_temp.shift(worker), 'work, work job, work job runs');
    perform pg_temp.expect('the end of what ran for ' || worker, (
      select (corrected.ended_at = resumed.started_at)::text
      from public.time_segments corrected
      join public.time_segments resumed on resumed.session_id = corrected.session_id and resumed.ended_at is null
      where corrected.id = pg_temp.part(worker, 2)
    ), 'true');
    perform pg_temp.expect('the second switch of ' || worker, pg_temp.switch(worker), 'no_change');
  end loop;
end;
$$;

-- 3. Captured half an hour before the approval, the choice meant the job that then ran. Captured after
--    the approval, it goes back to the job.
do $$
begin
  perform pg_temp.decide(pg_temp.file(19, 'reclassify', 'break', false), 'approve');
  perform pg_temp.expect('a switch captured before the approval',
    pg_temp.switch(19, true, now() - interval '30 minutes'), 'no_change');
  perform pg_temp.expect('the shift after it', pg_temp.shift(19), 'work, work job runs');
  perform pg_temp.expect('a switch captured after the approval', pg_temp.switch(19, true, now()), 'active');
  perform pg_temp.expect('the shift after that', pg_temp.shift(19), 'work, work job, work job runs');
end;
$$;

-- 4. The person is no longer assigned to the job.
do $$
begin
  perform pg_temp.decide(pg_temp.file(20, 'reclassify', 'break', false), 'approve');
  delete from public.job_assignments where user_id = pg_temp.person(20);
  perform pg_temp.expect('a switch to a job without assignment',
    pg_temp.refusal('select pg_temp.switch(20)'), 'time_transition_job_not_assigned');
  perform pg_temp.expect('the shift after the refusal', pg_temp.shift(20), 'work, work job runs');
  perform pg_temp.expect('work without a job', pg_temp.switch(20, false), 'active');
end;
$$;

-- 5. Another organization's person never moves this shift.
do $$
begin
  perform pg_temp.decide(pg_temp.file(21, 'reclassify', 'break', false), 'approve');
  perform pg_temp.expect('a person of another organization here',
    pg_temp.refusal('select pg_temp.switch(21, p_actor => 22)'), 'time_transition_not_authorized');
  perform pg_temp.expect('the shift named from another organization',
    pg_temp.refusal($call$select pg_temp.switch(21, p_organization => '12400000-0000-4000-8000-000000000002')$call$),
    'time_transition_not_authorized');
  perform pg_temp.expect('the shift after both', pg_temp.shift(21), 'work, work job runs');
end;
$$;

rollback;
