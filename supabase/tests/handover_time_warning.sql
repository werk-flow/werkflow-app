-- werk-flow/werkflow-planning#1193: the Übergabe warns „Keine Zeitbuchung vorhanden“
-- (missingTimeContext) only when no live segment, no stored entry and no fact of an approved
-- correction names the job, or a job of the project. A correction that still waits is no time.
begin;

create function pg_temp.timeline_fence() returns jsonb language sql as $$
  select jsonb_build_object('timelineRevision', coalesce((select revision from public.time_timeline_revisions
    where organization_id = '11930000-0000-4000-8000-000000000010'), 0));
$$;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('11930000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'handover-time-admin@example.test', '', now(), '{}',
 '{"first_name":"Admin","last_name":"Handover"}', now(), now()),
('11930000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'handover-time-worker@example.test', '', now(), '{}',
 '{"first_name":"Worker","last_name":"Handover"}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code) values
('11930000-0000-4000-8000-000000000010', 'Handover Time SQL', '11930000-0000-4000-8000-000000000001', 'HNDTIME');
insert into public.organization_members (organization_id, user_id, role) values
('11930000-0000-4000-8000-000000000010', '11930000-0000-4000-8000-000000000002', 'employee');
insert into public.projects (id, organization_id, name, created_by) values
('11930000-0000-4000-8000-000000000050', '11930000-0000-4000-8000-000000000010', 'Mit Live-Zeit', '11930000-0000-4000-8000-000000000001'),
('11930000-0000-4000-8000-000000000051', '11930000-0000-4000-8000-000000000010', 'Ohne Zeit', '11930000-0000-4000-8000-000000000001');
insert into public.jobs (id, organization_id, project_id, title, job_number, created_by) values
('11930000-0000-4000-8000-000000000020', '11930000-0000-4000-8000-000000000010', '11930000-0000-4000-8000-000000000050', 'live', 'HT-1', '11930000-0000-4000-8000-000000000001'),
('11930000-0000-4000-8000-000000000021', '11930000-0000-4000-8000-000000000010', '11930000-0000-4000-8000-000000000051', 'none', 'HT-2', '11930000-0000-4000-8000-000000000001'),
('11930000-0000-4000-8000-000000000022', '11930000-0000-4000-8000-000000000010', null, 'stored', 'HT-3', '11930000-0000-4000-8000-000000000001'),
('11930000-0000-4000-8000-000000000023', '11930000-0000-4000-8000-000000000010', null, 'added', 'HT-4', '11930000-0000-4000-8000-000000000001');
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by)
select job.organization_id, job.id, '11930000-0000-4000-8000-000000000002', '11930000-0000-4000-8000-000000000001'
from public.jobs job where job.organization_id = '11930000-0000-4000-8000-000000000010';

select set_config('app.time_capture_write', 'true', true);
insert into public.time_sessions (id, organization_id, employee_record_id, user_id, status, started_at, ended_at)
select '11930000-0000-4000-8000-000000000030', record.organization_id, record.id, record.user_id, 'closed',
  '2026-06-05T06:00Z', '2026-06-05T14:00Z'
from public.employee_records record
where record.organization_id = '11930000-0000-4000-8000-000000000010'
  and record.user_id = '11930000-0000-4000-8000-000000000002';
insert into public.time_segments (
  organization_id, session_id, employee_record_id, kind, allocation_kind, job_id,
  started_at, ended_at, start_source, end_source, started_by, ended_by
)
select session.organization_id, session.id, session.employee_record_id, 'work', 'job',
  '11930000-0000-4000-8000-000000000020', session.started_at, session.ended_at,
  'employee', 'employee', session.user_id, session.user_id
from public.time_sessions session where session.id = '11930000-0000-4000-8000-000000000030';
insert into public.time_entries (organization_id, user_id, entry_type, timestamp, job_id, is_manual) values
('11930000-0000-4000-8000-000000000010', '11930000-0000-4000-8000-000000000002', 'clock_in',
 '2026-06-04T06:00Z', '11930000-0000-4000-8000-000000000022', true),
('11930000-0000-4000-8000-000000000010', '11930000-0000-4000-8000-000000000002', 'clock_out',
 '2026-06-04T09:00Z', '11930000-0000-4000-8000-000000000022', true);

do $$
declare
  v_org constant uuid := '11930000-0000-4000-8000-000000000010';
  v_admin constant uuid := '11930000-0000-4000-8000-000000000001';
  v_worker constant uuid := '11930000-0000-4000-8000-000000000002';
  v_added constant uuid := '11930000-0000-4000-8000-000000000023';
  v_record uuid := (select id from public.employee_records where organization_id = v_org and user_id = v_worker);
  v_facts jsonb;
  v_request uuid;
  v_case record;
begin
  for v_case in
    select * from (values
      ('11930000-0000-4000-8000-000000000020'::uuid, null::uuid, 0, 'a job with live time only'),
      ('11930000-0000-4000-8000-000000000021'::uuid, null::uuid, 1, 'a job without time'),
      ('11930000-0000-4000-8000-000000000022'::uuid, null::uuid, 0, 'a job with stored entries'),
      (null::uuid, '11930000-0000-4000-8000-000000000050'::uuid, 0, 'a project whose job has live time only'),
      (null::uuid, '11930000-0000-4000-8000-000000000051'::uuid, 1, 'a project without time')
    ) expected(job_id, project_id, missing, label)
  loop
    if (app_private.build_work_gate_snapshot(v_org, v_case.job_id, v_case.project_id)
      ->> 'missingTimeContext')::integer is distinct from v_case.missing
    then raise exception '% has the wrong missingTimeContext, expected %', v_case.label, v_case.missing; end if;
  end loop;

  select jsonb_build_object('schemaVersion', 1, 'facts', jsonb_agg(jsonb_build_object(
    'factId', fact.fact_id, 'userId', v_worker, 'employeeRecordId', v_record, 'entryType', fact.entry_type,
    'timestamp', fact.instant, 'jobId', fact.job_id, 'isManual', true) order by fact.instant))
  into v_facts
  from (values
    ('in', 'clock_in', '2026-06-03T06:00:00.000Z', v_added),
    ('out', 'clock_out', '2026-06-03T09:00:00.000Z', v_added)
  ) fact(fact_id, entry_type, instant, job_id);
  v_request := (public.create_time_correction_request(
    p_organization_id => v_org, p_subject_employee_record_id => v_record, p_actor_id => v_worker,
    p_operation_id => gen_random_uuid(), p_kind => 'add', p_reason => 'Zeit nachtragen',
    p_source_scope_key => repeat('a', 64), p_source_fingerprint => repeat('b', 64),
    p_before_snapshot => '{"schemaVersion":1,"facts":[]}', p_proposed_snapshot => v_facts,
    p_sources => '[]', p_responsibility_snapshot => pg_temp.timeline_fence()
  ) ->> 'requestId')::uuid;
  if (app_private.build_work_gate_snapshot(v_org, v_added, null) ->> 'missingTimeContext')::integer
    is distinct from 1
  then raise exception 'a correction that waits for its approval counts as recorded time'; end if;
  perform public.decide_time_correction(
    v_request, v_admin, gen_random_uuid(), 1, 'approve', null, pg_temp.timeline_fence()
  );
  if (app_private.build_work_gate_snapshot(v_org, v_added, null) ->> 'missingTimeContext')::integer
    is distinct from 0
  then raise exception 'a job with approved added time only is said to have no time'; end if;
end;
$$;

rollback;
