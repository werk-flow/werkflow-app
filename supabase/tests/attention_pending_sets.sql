-- The two pending sets of the attention counts (migration 20261016100000):
-- list_pending_dispatch_recipients returns exactly the viewer's recipient rows
-- of a current revision of an active dispatch that the viewer has not
-- acknowledged, and list_handover_candidate_projects exactly the projects
-- without an explicit execution state that have a terminal child job. Both
-- are service-role only. lib/attention/count-volume.test.ts proves the rows
-- read; this file proves the sets the database returns.
-- The second transaction proves read_attention_first_sets, which passes both on.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('a7e00000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'attention-sets-admin@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Admin","last_name":"Aufgaben"}'::jsonb, now(), now()),
('a7e00000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'attention-sets-employee@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Emil","last_name":"Aufgaben"}'::jsonb, now(), now()),
('a7e00000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'attention-sets-colleague@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Kai","last_name":"Aufgaben"}'::jsonb, now(), now()),
('a7e00000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'attention-sets-outsider@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Fremd","last_name":"Aufgaben"}'::jsonb, now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('a7e00000-0000-4000-8000-000000000010', 'Attention sets',
 'a7e00000-0000-4000-8000-000000000001', 'ATTSETSA'),
('a7e00000-0000-4000-8000-000000000011', 'Other attention sets',
 'a7e00000-0000-4000-8000-000000000004', 'ATTSETSB');
insert into public.organization_members (organization_id, user_id, role) values
('a7e00000-0000-4000-8000-000000000010', 'a7e00000-0000-4000-8000-000000000002', 'employee'),
('a7e00000-0000-4000-8000-000000000010', 'a7e00000-0000-4000-8000-000000000003', 'employee');

-- Six unscheduled jobs, one dispatch each (see the dispatch block below).
insert into public.jobs (id, organization_id, title, job_number, created_by) values
('a7e00000-0000-4000-8000-000000000021', 'a7e00000-0000-4000-8000-000000000010', 'Offen', 'ATT-0001',
 'a7e00000-0000-4000-8000-000000000001'),
('a7e00000-0000-4000-8000-000000000022', 'a7e00000-0000-4000-8000-000000000010', 'Bestätigt', 'ATT-0002',
 'a7e00000-0000-4000-8000-000000000001'),
('a7e00000-0000-4000-8000-000000000023', 'a7e00000-0000-4000-8000-000000000010', 'Rückfrage', 'ATT-0003',
 'a7e00000-0000-4000-8000-000000000001'),
('a7e00000-0000-4000-8000-000000000024', 'a7e00000-0000-4000-8000-000000000010', 'Geklärt', 'ATT-0004',
 'a7e00000-0000-4000-8000-000000000001'),
('a7e00000-0000-4000-8000-000000000025', 'a7e00000-0000-4000-8000-000000000010', 'Storniert', 'ATT-0005',
 'a7e00000-0000-4000-8000-000000000001'),
('a7e00000-0000-4000-8000-000000000026', 'a7e00000-0000-4000-8000-000000000010', 'Kollege', 'ATT-0006',
 'a7e00000-0000-4000-8000-000000000001');

-- Handover: P1 complete by a finished child, P2 handed over, P3 still running,
-- P4 complete by a legacy child (no execution state, status fertig), P5 by a
-- cancelled child; P6 belongs to another organization.
insert into public.projects (id, organization_id, name, project_number, created_by) values
('a7e00000-0000-4000-8000-000000000041', 'a7e00000-0000-4000-8000-000000000010', 'Fertig', 'ATT-P-1',
 'a7e00000-0000-4000-8000-000000000001'),
('a7e00000-0000-4000-8000-000000000042', 'a7e00000-0000-4000-8000-000000000010', 'Übergeben', 'ATT-P-2',
 'a7e00000-0000-4000-8000-000000000001'),
('a7e00000-0000-4000-8000-000000000043', 'a7e00000-0000-4000-8000-000000000010', 'Läuft', 'ATT-P-3',
 'a7e00000-0000-4000-8000-000000000001'),
('a7e00000-0000-4000-8000-000000000044', 'a7e00000-0000-4000-8000-000000000010', 'Altbestand', 'ATT-P-4',
 'a7e00000-0000-4000-8000-000000000001'),
('a7e00000-0000-4000-8000-000000000045', 'a7e00000-0000-4000-8000-000000000010', 'Storniert', 'ATT-P-5',
 'a7e00000-0000-4000-8000-000000000001'),
('a7e00000-0000-4000-8000-000000000046', 'a7e00000-0000-4000-8000-000000000011', 'Fremd', 'ATT-P-6',
 'a7e00000-0000-4000-8000-000000000004');
insert into public.jobs (id, organization_id, project_id, title, job_number, created_by) values
('a7e00000-0000-4000-8000-000000000051', 'a7e00000-0000-4000-8000-000000000010',
 'a7e00000-0000-4000-8000-000000000041', 'P1 Kind', 'ATT-0011', 'a7e00000-0000-4000-8000-000000000001'),
('a7e00000-0000-4000-8000-000000000052', 'a7e00000-0000-4000-8000-000000000010',
 'a7e00000-0000-4000-8000-000000000042', 'P2 Kind', 'ATT-0012', 'a7e00000-0000-4000-8000-000000000001'),
('a7e00000-0000-4000-8000-000000000053', 'a7e00000-0000-4000-8000-000000000010',
 'a7e00000-0000-4000-8000-000000000043', 'P3 Kind', 'ATT-0013', 'a7e00000-0000-4000-8000-000000000001'),
('a7e00000-0000-4000-8000-000000000054', 'a7e00000-0000-4000-8000-000000000010',
 'a7e00000-0000-4000-8000-000000000044', 'P4 Kind', 'ATT-0014', 'a7e00000-0000-4000-8000-000000000001'),
('a7e00000-0000-4000-8000-000000000055', 'a7e00000-0000-4000-8000-000000000010',
 'a7e00000-0000-4000-8000-000000000045', 'P5 Kind', 'ATT-0015', 'a7e00000-0000-4000-8000-000000000001'),
('a7e00000-0000-4000-8000-000000000056', 'a7e00000-0000-4000-8000-000000000011',
 'a7e00000-0000-4000-8000-000000000046', 'P6 Kind', 'ATT-0016', 'a7e00000-0000-4000-8000-000000000004');
-- The execution guard admits one flagged row per statement, as the owning RPCs write.
create function pg_temp.set_execution(target uuid, state public.work_execution_state, legacy public.job_status)
returns void language plpgsql as $$
begin
  perform set_config('app.work_execution_write', 'true', true);
  update public.jobs set execution_state = state, status = coalesce(legacy, status) where id = target;
end;
$$;
select pg_temp.set_execution('a7e00000-0000-4000-8000-000000000051', 'execution_complete', 'fertig');
select pg_temp.set_execution('a7e00000-0000-4000-8000-000000000056', 'execution_complete', 'fertig');
select pg_temp.set_execution('a7e00000-0000-4000-8000-000000000052', 'handed_over', 'fertig');
select pg_temp.set_execution('a7e00000-0000-4000-8000-000000000053', 'in_progress', 'in_bearbeitung');
select pg_temp.set_execution('a7e00000-0000-4000-8000-000000000055', 'cancelled', null);
-- A legacy child: no execution state, finished by its status alone.
select pg_temp.set_execution('a7e00000-0000-4000-8000-000000000054', null, 'fertig');
select set_config('app.work_execution_write', 'true', true);
update public.projects set execution_state_override = 'handed_over'
where id = 'a7e00000-0000-4000-8000-000000000042';

-- Browser and anonymous roles never execute either function.
do $$
begin
  if has_function_privilege('authenticated', 'public.list_pending_dispatch_recipients(uuid, uuid)', 'execute')
     or has_function_privilege('anon', 'public.list_pending_dispatch_recipients(uuid, uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.list_handover_candidate_projects(uuid)', 'execute')
     or has_function_privilege('anon', 'public.list_handover_candidate_projects(uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.list_pending_dispatch_recipients(uuid, uuid)', 'execute')
     or not has_function_privilege('service_role', 'public.list_handover_candidate_projects(uuid)', 'execute')
    then raise exception 'the pending-set functions are not service-role only'; end if;
end;
$$;

set local role service_role;

do $$
declare
  org constant uuid := 'a7e00000-0000-4000-8000-000000000010';
  admin_user constant uuid := 'a7e00000-0000-4000-8000-000000000001';
  employee_user constant uuid := 'a7e00000-0000-4000-8000-000000000002';
  colleague_user constant uuid := 'a7e00000-0000-4000-8000-000000000003';
  employee_record uuid;
  colleague_record uuid;
  open_dispatch uuid;
  acknowledged_dispatch uuid;
  challenged_dispatch uuid;
  resolved_dispatch uuid;
  cancelled_dispatch uuid;
  colleague_dispatch uuid;
  challenge_id uuid;
  expected uuid[];
  actual uuid[];
begin
  select id into employee_record from public.employee_records where organization_id = org and user_id = employee_user;
  select id into colleague_record from public.employee_records where organization_id = org and user_id = colleague_user;
  if employee_record is null or colleague_record is null then raise exception 'employee record prerequisite missing'; end if;

  open_dispatch := public.issue_planning_dispatch(
    p_organization_id => org, p_actor_id => admin_user, p_job_id => 'a7e00000-0000-4000-8000-000000000021',
    p_recipient_employee_record_ids => array[employee_record], p_readiness_snapshot => '{}'::jsonb,
    p_readiness_fingerprint => repeat('a', 64), p_request_id => 'a7e00000-0000-4000-8000-000000000031');
  acknowledged_dispatch := public.issue_planning_dispatch(
    p_organization_id => org, p_actor_id => admin_user, p_job_id => 'a7e00000-0000-4000-8000-000000000022',
    p_recipient_employee_record_ids => array[employee_record], p_readiness_snapshot => '{}'::jsonb,
    p_readiness_fingerprint => repeat('a', 64), p_request_id => 'a7e00000-0000-4000-8000-000000000032');
  challenged_dispatch := public.issue_planning_dispatch(
    p_organization_id => org, p_actor_id => admin_user, p_job_id => 'a7e00000-0000-4000-8000-000000000023',
    p_recipient_employee_record_ids => array[employee_record], p_readiness_snapshot => '{}'::jsonb,
    p_readiness_fingerprint => repeat('a', 64), p_request_id => 'a7e00000-0000-4000-8000-000000000033');
  resolved_dispatch := public.issue_planning_dispatch(
    p_organization_id => org, p_actor_id => admin_user, p_job_id => 'a7e00000-0000-4000-8000-000000000024',
    p_recipient_employee_record_ids => array[employee_record], p_readiness_snapshot => '{}'::jsonb,
    p_readiness_fingerprint => repeat('a', 64), p_request_id => 'a7e00000-0000-4000-8000-000000000034');
  cancelled_dispatch := public.issue_planning_dispatch(
    p_organization_id => org, p_actor_id => admin_user, p_job_id => 'a7e00000-0000-4000-8000-000000000025',
    p_recipient_employee_record_ids => array[employee_record], p_readiness_snapshot => '{}'::jsonb,
    p_readiness_fingerprint => repeat('a', 64), p_request_id => 'a7e00000-0000-4000-8000-000000000035');
  colleague_dispatch := public.issue_planning_dispatch(
    p_organization_id => org, p_actor_id => admin_user, p_job_id => 'a7e00000-0000-4000-8000-000000000026',
    p_recipient_employee_record_ids => array[colleague_record], p_readiness_snapshot => '{}'::jsonb,
    p_readiness_fingerprint => repeat('a', 64), p_request_id => 'a7e00000-0000-4000-8000-000000000036');

  perform public.acknowledge_planning_dispatch(
    p_organization_id => org, p_actor_id => employee_user, p_dispatch_id => acknowledged_dispatch,
    p_expected_revision_number => 1);
  perform public.challenge_planning_dispatch(
    p_organization_id => org, p_actor_id => employee_user, p_dispatch_id => challenged_dispatch,
    p_expected_revision_number => 1, p_reason => 'Termin passt nicht');
  perform public.challenge_planning_dispatch(
    p_organization_id => org, p_actor_id => employee_user, p_dispatch_id => resolved_dispatch,
    p_expected_revision_number => 1, p_reason => 'Material fehlt');
  select id into challenge_id from public.planning_dispatch_acknowledgements
  where dispatch_id = resolved_dispatch and state = 'challenged';
  perform public.resolve_planning_dispatch_challenge(
    p_organization_id => org, p_actor_id => admin_user, p_acknowledgement_id => challenge_id,
    p_resolution_reason => 'Material liegt bereit');
  perform public.cancel_planning_dispatch(
    p_organization_id => org, p_actor_id => admin_user, p_dispatch_id => cancelled_dispatch,
    p_reason => 'Auftrag entfällt');

  -- The TypeScript derivation (deriveRecipientState) turns these rows into tasks:
  -- no acknowledgement and a resolved challenge are pending, an open challenge
  -- is a question. An acknowledged, a cancelled and a colleague's dispatch never
  -- reached a task, so the database leaves them out.
  expected := array[open_dispatch, challenged_dispatch, resolved_dispatch];
  select array_agg(dispatch_id order by dispatch_id) into actual
  from public.list_pending_dispatch_recipients(org, employee_record);
  if actual is distinct from (select array_agg(id order by id) from unnest(expected) id)
    then raise exception 'pending dispatch recipients: expected %, got %', expected, actual; end if;
  if exists (
    select 1 from public.list_pending_dispatch_recipients(org, employee_record) pending
    join public.planning_dispatches dispatch on dispatch.id = pending.dispatch_id
    where dispatch.current_revision_id <> pending.revision_id
  ) then raise exception 'a pending recipient row is not of the current revision'; end if;
  if (select count(*) from public.list_pending_dispatch_recipients(org, colleague_record)) <> 1
    then raise exception 'the colleague does not see exactly the own dispatch'; end if;
  if exists (select 1 from public.list_pending_dispatch_recipients('a7e00000-0000-4000-8000-000000000011', employee_record))
    then raise exception 'another organization returned the viewer''s dispatches'; end if;

  select array_agg(project_id order by project_id) into actual
  from public.list_handover_candidate_projects(org);
  if actual is distinct from array[
    'a7e00000-0000-4000-8000-000000000041', 'a7e00000-0000-4000-8000-000000000044',
    'a7e00000-0000-4000-8000-000000000045'
  ]::uuid[] then raise exception 'handover candidates: got %', actual; end if;
end;
$$;

reset role;

-- Part two, with organizations of its own: the overdue job set.
-- The overdue job set of the office's attention read (migration
-- 20261231090000): read_manager_attention_sets returns as overdue_jobs exactly
-- the open jobs of the organization whose every scheduled visit has ended, with
-- the end of the last timed and the last all-day visit. Parked, finished,
-- cancelled, never-visited and another organization's jobs never appear, and
-- the set stops at its limit plus one. lib/attention/job-tasks.test.ts proves
-- the Berlin-day rule the TypeScript applies to overdue_jobs.

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('a7f00000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'job-sets-admin@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now()),
('a7f00000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'job-sets-employee@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Max","last_name":"Mustermann"}'::jsonb, now(), now()),
('a7f00000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'job-sets-outsider@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Fremd","last_name":"Firma"}'::jsonb, now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('a7f00000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH',
 'a7f00000-0000-4000-8000-000000000001', 'JOBSETSA'),
('a7f00000-0000-4000-8000-000000000011', 'Hausverwaltung Lindenhof GmbH',
 'a7f00000-0000-4000-8000-000000000003', 'JOBSETSB');
insert into public.organization_members (organization_id, user_id, role) values
('a7f00000-0000-4000-8000-000000000010', 'a7f00000-0000-4000-8000-000000000002', 'employee');

insert into public.projects (id, organization_id, name, project_number, created_by) values
('a7f00000-0000-4000-8000-000000000040', 'a7f00000-0000-4000-8000-000000000010', 'Neubau Lindenstraße',
 'JS-P-1', 'a7f00000-0000-4000-8000-000000000001');

-- Created in number order, so the oldest-first order is the number order.
insert into public.jobs (id, organization_id, title, job_number, status, project_id, created_by, created_at)
select id::uuid, organization_id::uuid, title, job_number, status::public.job_status, project_id::uuid,
  'a7f00000-0000-4000-8000-000000000001', '2026-10-01T08:00:00Z'::timestamptz + n * interval '1 hour'
from (values
  (1, 'a7f00000-0000-4000-8000-000000000021', 'a7f00000-0000-4000-8000-000000000010', 'Ohne alles', 'JS-01', 'nicht_bearbeitet', null),
  (2, 'a7f00000-0000-4000-8000-000000000022', 'a7f00000-0000-4000-8000-000000000010', 'Zugewiesen', 'JS-02', 'nicht_bearbeitet', null),
  (3, 'a7f00000-0000-4000-8000-000000000023', 'a7f00000-0000-4000-8000-000000000010', 'Nur abgesagt', 'JS-03', 'nicht_bearbeitet', null),
  (4, 'a7f00000-0000-4000-8000-000000000024', 'a7f00000-0000-4000-8000-000000000010', 'Geparkt', 'JS-04', 'geparkt', null),
  (5, 'a7f00000-0000-4000-8000-000000000025', 'a7f00000-0000-4000-8000-000000000010', 'Fertig', 'JS-05', 'fertig', null),
  (6, 'a7f00000-0000-4000-8000-000000000026', 'a7f00000-0000-4000-8000-000000000010', 'Gestern besucht', 'JS-06', 'nicht_bearbeitet', null),
  (7, 'a7f00000-0000-4000-8000-000000000027', 'a7f00000-0000-4000-8000-000000000010', 'Nächster Termin folgt', 'JS-07', 'in_bearbeitung', null),
  (8, 'a7f00000-0000-4000-8000-000000000028', 'a7f00000-0000-4000-8000-000000000010', 'Ganztägig vorbei', 'JS-08', 'in_bearbeitung', null),
  (9, 'a7f00000-0000-4000-8000-000000000029', 'a7f00000-0000-4000-8000-000000000010', 'Ganztägig heute', 'JS-09', 'nicht_bearbeitet', null),
  (10, 'a7f00000-0000-4000-8000-000000000030', 'a7f00000-0000-4000-8000-000000000010', 'Im Projekt', 'JS-10', 'nicht_bearbeitet', 'a7f00000-0000-4000-8000-000000000040'),
  (11, 'a7f00000-0000-4000-8000-000000000031', 'a7f00000-0000-4000-8000-000000000010', 'Fertig nach Besuch', 'JS-11', 'fertig', null),
  (12, 'a7f00000-0000-4000-8000-000000000032', 'a7f00000-0000-4000-8000-000000000011', 'Fremd', 'JS-12', 'nicht_bearbeitet', null),
  (13, 'a7f00000-0000-4000-8000-000000000033', 'a7f00000-0000-4000-8000-000000000011', 'Fremd besucht', 'JS-13', 'nicht_bearbeitet', null),
  (14, 'a7f00000-0000-4000-8000-000000000034', 'a7f00000-0000-4000-8000-000000000010', 'Storniert ohne alles', 'JS-14', 'nicht_bearbeitet', null),
  (15, 'a7f00000-0000-4000-8000-000000000035', 'a7f00000-0000-4000-8000-000000000010', 'Storniert nach Besuch', 'JS-15', 'in_bearbeitung', null)
) as job(n, id, organization_id, title, job_number, status, project_id);

-- Cancelling keeps the job's status (preserve_job_legacy_status_on_cancellation): only its state says so.
-- The execution guard admits one flagged row per statement, as the owning RPCs write.
select set_config('app.work_execution_write', 'true', true);
update public.jobs set execution_state = 'cancelled' where id = 'a7f00000-0000-4000-8000-000000000034';
select set_config('app.work_execution_write', 'true', true);
update public.jobs set execution_state = 'cancelled' where id = 'a7f00000-0000-4000-8000-000000000035';
do $$
begin
  if exists (
    select 1 from public.jobs
    where id in ('a7f00000-0000-4000-8000-000000000034', 'a7f00000-0000-4000-8000-000000000035')
      and status not in ('nicht_bearbeitet', 'in_bearbeitung')
  ) then raise exception 'the fixture expects a cancelled job to keep its open status'; end if;
end;
$$;

insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
('a7f00000-0000-4000-8000-000000000010', 'a7f00000-0000-4000-8000-000000000022',
 'a7f00000-0000-4000-8000-000000000002', 'a7f00000-0000-4000-8000-000000000001');

insert into public.planning_occurrences (organization_id, job_id, entry_kind, time_kind, status, start_at, end_at) values
-- Only a cancelled visit: no scheduled visit, so not overdue.
('a7f00000-0000-4000-8000-000000000010', 'a7f00000-0000-4000-8000-000000000023', 'job_visit', 'timed', 'cancelled',
 now() + interval '1 day', now() + interval '1 day 2 hours'),
-- Every visit over: the last one ended a day ago.
('a7f00000-0000-4000-8000-000000000010', 'a7f00000-0000-4000-8000-000000000026', 'job_visit', 'timed', 'scheduled',
 now() - interval '3 days 2 hours', now() - interval '3 days'),
('a7f00000-0000-4000-8000-000000000010', 'a7f00000-0000-4000-8000-000000000026', 'job_visit', 'timed', 'scheduled',
 now() - interval '1 day 2 hours', now() - interval '1 day'),
-- A past visit and one still ahead: not overdue.
('a7f00000-0000-4000-8000-000000000010', 'a7f00000-0000-4000-8000-000000000027', 'job_visit', 'timed', 'scheduled',
 now() - interval '5 days 2 hours', now() - interval '5 days'),
('a7f00000-0000-4000-8000-000000000010', 'a7f00000-0000-4000-8000-000000000027', 'job_visit', 'timed', 'scheduled',
 now() + interval '2 days', now() + interval '2 days 2 hours'),
-- A job of a project whose visit is over.
('a7f00000-0000-4000-8000-000000000010', 'a7f00000-0000-4000-8000-000000000030', 'job_visit', 'timed', 'scheduled',
 now() - interval '2 days 2 hours', now() - interval '2 days'),
-- A cancelled job's past visit.
('a7f00000-0000-4000-8000-000000000010', 'a7f00000-0000-4000-8000-000000000035', 'job_visit', 'timed', 'scheduled',
 now() - interval '4 days 2 hours', now() - interval '4 days'),
-- A finished job's past visit, and another organization's.
('a7f00000-0000-4000-8000-000000000010', 'a7f00000-0000-4000-8000-000000000031', 'job_visit', 'timed', 'scheduled',
 now() - interval '4 days 2 hours', now() - interval '4 days'),
('a7f00000-0000-4000-8000-000000000011', 'a7f00000-0000-4000-8000-000000000033', 'job_visit', 'timed', 'scheduled',
 now() - interval '4 days 2 hours', now() - interval '4 days');
insert into public.planning_occurrences (organization_id, job_id, entry_kind, time_kind, status, start_date, end_date_exclusive) values
-- An all-day visit that ended yesterday in Berlin, and one that runs through today.
('a7f00000-0000-4000-8000-000000000010', 'a7f00000-0000-4000-8000-000000000028', 'job_visit', 'all_day', 'scheduled',
 (now() at time zone 'Europe/Berlin')::date - 2, (now() at time zone 'Europe/Berlin')::date),
('a7f00000-0000-4000-8000-000000000010', 'a7f00000-0000-4000-8000-000000000029', 'job_visit', 'all_day', 'scheduled',
 (now() at time zone 'Europe/Berlin')::date - 1, (now() at time zone 'Europe/Berlin')::date + 1);

set local role service_role;

do $$
declare
  sets jsonb := public.read_manager_attention_sets('a7f00000-0000-4000-8000-000000000010', 100);
  overdue text[];
  last_timed timestamptz;
  last_all_day date;
begin
  select array_agg(job.value ->> 'job_number' order by job.ordinality) into overdue
  from jsonb_array_elements(sets -> 'overdue_jobs') with ordinality as job(value, ordinality);
  if overdue is distinct from array['JS-06', 'JS-08', 'JS-10'] then
    raise exception 'overdue jobs: expected JS-06, JS-08, JS-10, got %', overdue;
  end if;
  if (sets -> 'overdue_jobs' -> 2 ->> 'project_number') is distinct from 'JS-P-1'
    or (sets -> 'overdue_jobs' -> 2 ->> 'project_id') is distinct from 'a7f00000-0000-4000-8000-000000000040'
    or (sets -> 'overdue_jobs' -> 0 ->> 'project_id') is not null
  then raise exception 'an overdue job names its project wrongly: %', sets -> 'overdue_jobs'; end if;
  last_timed := (sets -> 'overdue_jobs' -> 0 ->> 'last_timed_end')::timestamptz;
  if last_timed is null or abs(extract(epoch from (now() - interval '1 day') - last_timed)) > 1
    or (sets -> 'overdue_jobs' -> 0 ->> 'last_all_day_end') is not null
  then raise exception 'the overdue timed job carries the wrong last end: %', sets -> 'overdue_jobs' -> 0; end if;
  last_all_day := (sets -> 'overdue_jobs' -> 1 ->> 'last_all_day_end')::date;
  if last_all_day is distinct from (now() at time zone 'Europe/Berlin')::date
    or (sets -> 'overdue_jobs' -> 1 ->> 'last_timed_end') is not null
  then raise exception 'the overdue all-day job carries the wrong last end: %', sets -> 'overdue_jobs' -> 1; end if;
end;
$$;

do $$
declare
  other jsonb := public.read_manager_attention_sets('a7f00000-0000-4000-8000-000000000011', 100);
  capped jsonb := public.read_manager_attention_sets('a7f00000-0000-4000-8000-000000000010', 0);
begin
  if jsonb_array_length(other -> 'overdue_jobs') is distinct from 1
    or (other -> 'overdue_jobs' -> 0 ->> 'job_number') is distinct from 'JS-13'
  then raise exception 'the overdue job set crosses the organization: %', other; end if;
  if jsonb_array_length(capped -> 'overdue_jobs') is distinct from 1
  then raise exception 'the overdue job set cuts below its limit plus one: %', capped; end if;
end;
$$;

reset role;

do $$
begin
  if has_function_privilege('authenticated', 'public.read_manager_attention_sets(uuid,integer)', 'EXECUTE')
    or has_function_privilege('anon', 'public.read_manager_attention_sets(uuid,integer)', 'EXECUTE')
  then raise exception 'a browser role can read the office''s attention sets'; end if;
end;
$$;

-- Part three, with organizations of its own: the due maintenance set.
-- The due maintenance set of the office's attention read (migration
-- 20270415090000_hold_due_maintenance_in_aufgaben.sql):
-- read_manager_attention_sets returns as due_maintenance exactly the open due
-- items of the organization, without a visit job, whose due date lies at most
-- 15 days after today in Berlin (the 14-day lead time and one day for a read
-- across midnight), earliest due first. Each names its plan
-- number, its plan's Einsatzort and the Anlagen of its own revision that are
-- neither archived nor voided, by name. An item with a visit job, a completed,
-- skipped, cancelled or superseded item, one due on the 16th day and another
-- organization's item never appear, and the set stops at its limit plus one.
-- lib/maintenance/overdue.test.ts proves the 14-day rule that decides among them.

insert into auth.users(id,instance_id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
('51800000-0000-4000-8000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','due-sets-admin@example.test','',now(),'{}','{"first_name":"Erika","last_name":"Musterfrau"}',now(),now()),
('51800000-0000-4000-8000-000000000003','00000000-0000-0000-0000-000000000000','authenticated','authenticated','due-sets-outsider@example.test','',now(),'{}','{"first_name":"Fremd","last_name":"Firma"}',now(),now());
insert into public.organizations(id,name,admin_id,unique_code) values
('51800000-0000-4000-8000-000000000010','Haustechnik Sonnenberg GmbH','51800000-0000-4000-8000-000000000001','DUESETSA'),
('51800000-0000-4000-8000-000000000011','Hausverwaltung Lindenhof GmbH','51800000-0000-4000-8000-000000000003','DUESETSB');
insert into public.clients(id,organization_id,name) values
('51800000-0000-4000-8000-000000000020','51800000-0000-4000-8000-000000000010','Erika Musterfrau'),
('51800000-0000-4000-8000-000000000021','51800000-0000-4000-8000-000000000011','Fremdkunde');
insert into public.client_sites(id,organization_id,client_id,name,is_primary,created_by) values
('51800000-0000-4000-8000-000000000030','51800000-0000-4000-8000-000000000010','51800000-0000-4000-8000-000000000020','Heizzentrale Lindenhof',true,'51800000-0000-4000-8000-000000000001'),
('51800000-0000-4000-8000-000000000031','51800000-0000-4000-8000-000000000011','51800000-0000-4000-8000-000000000021','Fremdort',true,'51800000-0000-4000-8000-000000000003');
insert into public.jobs(id,organization_id,created_by,client_id,site_id,job_number,title) values
('51800000-0000-4000-8000-000000000040','51800000-0000-4000-8000-000000000010','51800000-0000-4000-8000-000000000001','51800000-0000-4000-8000-000000000020','51800000-0000-4000-8000-000000000030','AUF-DUE-1','Wartungsbesuch');
-- Maintenance rows are written only through their RPCs; the seed bypasses the
-- write guards and validation triggers, so every reference is set by hand.
set local session_replication_role = replica;
insert into public.installed_equipment(id,organization_id,client_id,site_id,predecessor_equipment_id,equipment_number,name,category,state,archived_at,archived_by,archive_reason,voided_at,voided_by,void_reason,created_by,updated_by) values
('51800000-0000-4000-8000-000000000050','51800000-0000-4000-8000-000000000010','51800000-0000-4000-8000-000000000020','51800000-0000-4000-8000-000000000030',null,'ANL-DUE-1','Gasbrennwertkessel','heat_generation','active',null,null,null,null,null,null,'51800000-0000-4000-8000-000000000001','51800000-0000-4000-8000-000000000001'),
('51800000-0000-4000-8000-000000000051','51800000-0000-4000-8000-000000000010','51800000-0000-4000-8000-000000000020','51800000-0000-4000-8000-000000000030',null,'ANL-DUE-2','Enthärtungsanlage','heat_generation','active',null,null,null,null,null,null,'51800000-0000-4000-8000-000000000001','51800000-0000-4000-8000-000000000001'),
('51800000-0000-4000-8000-000000000052','51800000-0000-4000-8000-000000000010','51800000-0000-4000-8000-000000000020','51800000-0000-4000-8000-000000000030',null,'ANL-DUE-3','Alter Speicher','heat_generation','removed',now(),'51800000-0000-4000-8000-000000000001','Ausgebaut',null,null,null,'51800000-0000-4000-8000-000000000001','51800000-0000-4000-8000-000000000001'),
('51800000-0000-4000-8000-000000000053','51800000-0000-4000-8000-000000000010','51800000-0000-4000-8000-000000000020','51800000-0000-4000-8000-000000000030','51800000-0000-4000-8000-000000000050','ANL-DUE-4','Falsch erfasst','heat_generation','active',null,null,null,now(),'51800000-0000-4000-8000-000000000001','Falsch erfasst','51800000-0000-4000-8000-000000000001','51800000-0000-4000-8000-000000000001');
insert into public.work_templates(id,organization_id,target_type) values
('51800000-0000-4000-8000-000000000055','51800000-0000-4000-8000-000000000010','job'),
('51800000-0000-4000-8000-000000000056','51800000-0000-4000-8000-000000000011','job');
insert into public.work_template_versions(id,organization_id,template_id,version_number,name) values
('51800000-0000-4000-8000-000000000057','51800000-0000-4000-8000-000000000010','51800000-0000-4000-8000-000000000055',1,'Heizungswartung'),
('51800000-0000-4000-8000-000000000058','51800000-0000-4000-8000-000000000011','51800000-0000-4000-8000-000000000056',1,'Fremdwartung');
-- Plan A covers the four Anlagen in revision 1; plan B of the other organization.
insert into public.maintenance_plans(id,organization_id,plan_number,client_id,site_id,status,current_revision_id,created_by,updated_by) values
('51800000-0000-4000-8000-000000000060','51800000-0000-4000-8000-000000000010','WPL-DUE-A','51800000-0000-4000-8000-000000000020','51800000-0000-4000-8000-000000000030','active','51800000-0000-4000-8000-000000000061','51800000-0000-4000-8000-000000000001','51800000-0000-4000-8000-000000000001'),
('51800000-0000-4000-8000-000000000062','51800000-0000-4000-8000-000000000011','WPL-DUE-B','51800000-0000-4000-8000-000000000021','51800000-0000-4000-8000-000000000031','active','51800000-0000-4000-8000-000000000063','51800000-0000-4000-8000-000000000003','51800000-0000-4000-8000-000000000003');
insert into public.maintenance_plan_revisions(id,organization_id,maintenance_plan_id,revision_number,template_version_id,effective_from_date,first_due_date,interval_months,planned_duration_minutes,next_due_basis,reason,created_by) values
('51800000-0000-4000-8000-000000000061','51800000-0000-4000-8000-000000000010','51800000-0000-4000-8000-000000000060',1,'51800000-0000-4000-8000-000000000057','2026-01-01','2026-01-10',1,120,'planned_due_date','Erstanlage','51800000-0000-4000-8000-000000000001'),
('51800000-0000-4000-8000-000000000063','51800000-0000-4000-8000-000000000011','51800000-0000-4000-8000-000000000062',1,'51800000-0000-4000-8000-000000000058','2026-01-01','2026-01-10',1,120,'planned_due_date','Erstanlage','51800000-0000-4000-8000-000000000003');
insert into public.maintenance_plan_revision_equipment(organization_id,maintenance_plan_revision_id,equipment_id,created_by)
select '51800000-0000-4000-8000-000000000010','51800000-0000-4000-8000-000000000061', equipment_id::uuid,'51800000-0000-4000-8000-000000000001'
from unnest(array['51800000-0000-4000-8000-000000000050','51800000-0000-4000-8000-000000000051',
  '51800000-0000-4000-8000-000000000052','51800000-0000-4000-8000-000000000053']) as equipment_id;
-- Due days count from today in Berlin: D1 overdue, D2 today, D3 the 14th day,
-- D4 the 15th day, D0 the 16th day, D5 overdue with a visit job, D6 to D9
-- settled, DB foreign.
insert into public.maintenance_due_work(id,organization_id,maintenance_plan_id,maintenance_plan_revision_id,original_due_date,due_date,window_start_date,window_end_date,status,job_id,scope_outcome,completed_on,exception_reason,created_by,updated_by)
select id::uuid, organization_id::uuid, plan_id::uuid, revision_id::uuid, today + offset_days, today + offset_days,
  today + offset_days - 10, today + offset_days + 10, status::public.maintenance_due_status, job_id::uuid,
  scope_outcome::public.maintenance_scope_outcome,
  case when status = 'completed' then today + offset_days end,
  case when status in ('skipped', 'cancelled', 'superseded') then 'Ausnahme erfasst' end,
  creator::uuid, creator::uuid
from (select (now() at time zone 'Europe/Berlin')::date as today) berlin,
(values
  ('51800000-0000-4000-8000-000000000071', -30, 'open', null, null),
  ('51800000-0000-4000-8000-000000000072', 0, 'open', null, null),
  ('51800000-0000-4000-8000-000000000073', 14, 'open', null, null),
  ('51800000-0000-4000-8000-000000000074', 15, 'open', null, null),
  ('51800000-0000-4000-8000-000000000070', 16, 'open', null, null),
  ('51800000-0000-4000-8000-000000000075', -5, 'visit_created', '51800000-0000-4000-8000-000000000040', null),
  ('51800000-0000-4000-8000-000000000076', -60, 'completed', '51800000-0000-4000-8000-000000000040', 'complete'),
  ('51800000-0000-4000-8000-000000000077', -3, 'skipped', null, null),
  ('51800000-0000-4000-8000-000000000078', 2, 'cancelled', null, null),
  ('51800000-0000-4000-8000-000000000079', 3, 'superseded', null, null)
) as due_a(id, offset_days, status, job_id, scope_outcome),
lateral (select '51800000-0000-4000-8000-000000000010' as organization_id,
  '51800000-0000-4000-8000-000000000060' as plan_id, '51800000-0000-4000-8000-000000000061' as revision_id,
  '51800000-0000-4000-8000-000000000001' as creator) plan_a
union all
select '51800000-0000-4000-8000-000000000080'::uuid, '51800000-0000-4000-8000-000000000011'::uuid,
  '51800000-0000-4000-8000-000000000062'::uuid, '51800000-0000-4000-8000-000000000063'::uuid,
  today - 1, today - 1, today - 11, today + 9, 'open', null, null, null, null,
  '51800000-0000-4000-8000-000000000003'::uuid, '51800000-0000-4000-8000-000000000003'::uuid
from (select (now() at time zone 'Europe/Berlin')::date as today) berlin;
set local session_replication_role = origin;

set local role service_role;

do $$
declare
  today constant date := (now() at time zone 'Europe/Berlin')::date;
  sets jsonb := public.read_manager_attention_sets('51800000-0000-4000-8000-000000000010', 100);
  due_ids text[];
  first_item jsonb;
begin
  select array_agg(item.value ->> 'id' order by item.ordinality) into due_ids
  from jsonb_array_elements(sets -> 'due_maintenance') with ordinality as item(value, ordinality);
  if due_ids is distinct from array['51800000-0000-4000-8000-000000000071',
    '51800000-0000-4000-8000-000000000072', '51800000-0000-4000-8000-000000000073',
    '51800000-0000-4000-8000-000000000074'] then
    raise exception 'due maintenance: expected the overdue item and those due today, on the 14th and on the 15th day, earliest first, got %', due_ids;
  end if;
  first_item := sets -> 'due_maintenance' -> 0;
  if (first_item ->> 'due_date')::date is distinct from today - 30
    or (first_item ->> 'plan_number') is distinct from 'WPL-DUE-A'
    or (first_item ->> 'site_name') is distinct from 'Heizzentrale Lindenhof'
  then raise exception 'a due item names its date, plan or Einsatzort wrongly: %', first_item; end if;
  if (first_item -> 'equipment_names') is distinct from '["Enthärtungsanlage", "Gasbrennwertkessel"]'::jsonb
  then raise exception 'a due item names other than its revision''s current Anlagen by name: %', first_item -> 'equipment_names'; end if;
  if (sets -> 'requests') is null or (sets -> 'access_proposals') is null or (sets -> 'overdue_jobs') is null
  then raise exception 'the office''s other sets left the read: %', sets; end if;
end;
$$;

do $$
declare
  other jsonb := public.read_manager_attention_sets('51800000-0000-4000-8000-000000000011', 100);
  capped jsonb := public.read_manager_attention_sets('51800000-0000-4000-8000-000000000010', 0);
begin
  if jsonb_array_length(other -> 'due_maintenance') is distinct from 1
    or (other -> 'due_maintenance' -> 0 ->> 'plan_number') is distinct from 'WPL-DUE-B'
    or (other -> 'due_maintenance' -> 0 -> 'equipment_names') is distinct from '[]'::jsonb
  then raise exception 'the due maintenance set crosses the organization: %', other -> 'due_maintenance'; end if;
  if jsonb_array_length(capped -> 'due_maintenance') is distinct from 1
  then raise exception 'the due maintenance set cuts below its limit plus one: %', capped -> 'due_maintenance'; end if;
end;
$$;

reset role;

-- Organization windows, bounds, tenant isolation and the previous build's fixed window.
set local role service_role;
do $$
declare
  org_a constant uuid := '51800000-0000-4000-8000-000000000010';
  org_b constant uuid := '51800000-0000-4000-8000-000000000011';
  actor constant uuid := '51800000-0000-4000-8000-000000000001';
  other_actor constant uuid := '51800000-0000-4000-8000-000000000003';
  invalid_days integer;
  result jsonb;
  capped jsonb;
begin
  if (public.read_manager_attention_sets(org_a,100)->>'maintenance_lookahead_days')::integer is distinct from 14 then
    raise exception 'missing organization settings must keep the 14-day default';
  end if;
  perform public.update_maintenance_lookahead(org_a, actor, 1);
  result := public.read_manager_attention_sets(org_a,100);
  if (result->>'maintenance_lookahead_days')::integer is distinct from 1 or not exists (
    select 1 from jsonb_array_elements(result->'due_maintenance') item
    where item->>'id' = '51800000-0000-4000-8000-000000000073'
  ) then raise exception 'rollback must keep candidates through the old 14-day window after saving one day'; end if;
  capped := public.read_manager_attention_sets(org_a,2);
  if jsonb_array_length(capped->'due_maintenance') is distinct from 3
    or jsonb_array_length(capped->'configured_due_maintenance') is distinct from 2 then
    raise exception 'legacy-only candidates must not overflow a short configured window';
  end if;
  perform public.update_maintenance_lookahead(org_a, actor, 30);
  perform public.update_maintenance_lookahead(org_a, actor, 30);
  if not exists (select 1 from public.organization_settings where organization_id = org_a
    and maintenance_lookahead_days = 30) then
    raise exception 'saving a window must persist the organization value';
  end if;
  if (public.read_manager_attention_sets(org_b,100)->>'maintenance_lookahead_days')::integer is distinct from 14 then
    raise exception 'another organization must never inherit the saved window';
  end if;
  foreach invalid_days in array array[0,91] loop
    begin
      perform public.update_maintenance_lookahead(org_a,actor,invalid_days);
      raise exception 'an out-of-bounds window was saved';
    exception when raise_exception then
      if sqlerrm <> 'invalid_input' then raise; end if;
    end;
    begin
      update public.organization_settings set maintenance_lookahead_days = invalid_days where organization_id = org_a;
      raise exception 'the settings column allowed an out-of-bounds window';
    exception when check_violation then null;
    end;
  end loop;
  begin
    perform public.update_maintenance_lookahead(org_a,other_actor,20);
    raise exception 'a foreign admin changed the organization window';
  exception when raise_exception then
    if sqlerrm <> 'not_authorized' then raise; end if;
  end;
  if has_function_privilege('authenticated', 'public.update_maintenance_lookahead(uuid,uuid,integer)', 'execute')
    or has_function_privilege('anon', 'public.update_maintenance_lookahead(uuid,uuid,integer)', 'execute') then
    raise exception 'a browser role can call the window writer';
  end if;
end;
$$;
reset role;
-- Reuse due fixtures for the 30-day window, plus one day of midnight slack.
set local session_replication_role = replica;
update public.maintenance_due_work set due_date = (now() at time zone 'Europe/Berlin')::date + 25,
  original_due_date = (now() at time zone 'Europe/Berlin')::date + 25,
  window_start_date = (now() at time zone 'Europe/Berlin')::date + 20,
  window_end_date = (now() at time zone 'Europe/Berlin')::date + 35
where id = '51800000-0000-4000-8000-000000000070';
update public.maintenance_due_work set due_date = (now() at time zone 'Europe/Berlin')::date + 31,
  original_due_date = (now() at time zone 'Europe/Berlin')::date + 31,
  window_start_date = (now() at time zone 'Europe/Berlin')::date + 21,
  window_end_date = (now() at time zone 'Europe/Berlin')::date + 41
where id = '51800000-0000-4000-8000-000000000074';
set local session_replication_role = origin;
set local role service_role;
do $$
declare
  result jsonb := public.read_manager_attention_sets('51800000-0000-4000-8000-000000000010',100);
begin
  if not exists (select 1 from jsonb_array_elements(result->'configured_due_maintenance') item
    where item->>'id' = '51800000-0000-4000-8000-000000000070') then
    raise exception 'a 30-day window must include work due in 25 days';
  end if;
  if exists (select 1 from jsonb_array_elements(result->'due_maintenance') item
    where item->>'id' = '51800000-0000-4000-8000-000000000070') then
    raise exception 'a long configured window must not widen the legacy array';
  end if;
  -- Day 31 is a candidate for midnight safety, but not a task on today (unit boundary).
  if not exists (select 1 from jsonb_array_elements(result->'configured_due_maintenance') item
    where item->>'id' = '51800000-0000-4000-8000-000000000074') then
    raise exception 'the window must retain one day of midnight slack';
  end if;
end;
$$;
do $$
declare result jsonb := public.read_manager_attention_sets('51800000-0000-4000-8000-000000000010',3);
begin
  if jsonb_array_length(result->'due_maintenance') is distinct from 3
    or jsonb_array_length(result->'configured_due_maintenance') is distinct from 4 then
    raise exception 'configured-only candidates must not overflow the legacy window';
  end if;
end;
$$;
reset role;
insert into public.organization_members(organization_id,user_id,role) values
('51800000-0000-4000-8000-000000000010','51800000-0000-4000-8000-000000000003','buero');
set local role service_role;
do $$
begin
  begin
    perform public.update_maintenance_lookahead('51800000-0000-4000-8000-000000000010',
      '51800000-0000-4000-8000-000000000003',20);
    raise exception 'a Büro member changed the organization window';
  exception when raise_exception then
    if sqlerrm <> 'not_authorized' then raise; end if;
  end;
  if not exists (select 1 from public.organization_settings
    where organization_id = '51800000-0000-4000-8000-000000000010' and maintenance_lookahead_days = 30) then
    raise exception 'a refused write must leave the window unchanged';
  end if;
end;
$$;
reset role;

rollback;

-- read_attention_first_sets (migration 20271222120010) answers what waits for one person: exactly the
-- waiting rows of their own organization, never a closed one, one not due yet, or another organization's.
--
-- Organization 1 is the one asked about. Both organizations hold a closed row (number 2) and one that is
-- not due yet (number 3) of every kind, and organization 2 also a waiting one (number 1). So the first round
-- must answer nothing at all. Then organization 1 gets its waiting rows, and the second round must answer
-- exactly those. The sets of read_office_attention_sets and read_open_absences, which it passes on, are
-- proven in the files of their domains; here only that they are passed on.
begin;
set local session_replication_role = replica;
create temp table run as select gen_random_uuid() as run, (now() at time zone 'Europe/Berlin')::date as today;
grant select on run to service_role;
create function pg_temp.id(p_kind text, p_organization integer, p_number integer) returns uuid language sql stable as $$
  select md5(run::text||p_kind||p_organization||'-'||p_number)::uuid from run $$;
grant execute on function pg_temp.id(text, integer, integer) to service_role;

-- 0 admin, 1 buero, 2 a field worker nobody named, 3 named by an old configuration, 4 a substitute whose
-- delegation was taken back, 5 a suspended buero member.
insert into auth.users(id,instance_id,aud,role,email,created_at,updated_at)
select pg_temp.id('user',o,p),'00000000-0000-0000-0000-000000000000','authenticated','authenticated',
  'first-sets-'||pg_temp.id('user',o,p)||'@example.test',now(),now() from generate_series(1,2) o, generate_series(0,5) p;
insert into public.organizations(id,name,admin_id,unique_code)
select pg_temp.id('org',o,0),'Erste Mengen '||o,pg_temp.id('user',o,0),upper(left(md5(pg_temp.id('org',o,0)::text),8)) from generate_series(1,2) o;
insert into public.organization_members(organization_id,user_id,role)
select pg_temp.id('org',o,0),pg_temp.id('user',o,p),(case p when 0 then 'admin' when 1 then 'buero' when 5 then 'buero' else 'employee' end)::public.org_role
from generate_series(1,2) o, generate_series(0,5) p;
insert into public.employee_records(id,organization_id,user_id,first_name,last_name)
select pg_temp.id('record',o,p),pg_temp.id('org',o,0),pg_temp.id('user',o,p),'Person',p::text from generate_series(1,2) o, generate_series(0,5) p;
insert into public.personnel_access_lifecycles(organization_id,employee_record_id,state,state_effective_at)
select pg_temp.id('org',o,0),pg_temp.id('record',o,5),'suspended',now()-interval '1 day' from generate_series(1,2) o;
insert into public.organization_responsibility_configurations(id,organization_id,responsibility,mode,effective_from)
select pg_temp.id('configuration',o,1),pg_temp.id('org',o,0),'time_approval','selected',now()-interval '90 days' from generate_series(1,2) o;
insert into public.organization_responsibility_assignments(organization_id,configuration_id,employee_record_id,source)
select pg_temp.id('org',o,0),pg_temp.id('configuration',o,1),pg_temp.id('record',o,3),'direct' from generate_series(1,2) o;
insert into public.organization_responsibility_delegations(organization_id,responsibility,delegator_employee_record_id,
  substitute_employee_record_id,valid_from,valid_until,revoked_from)
select pg_temp.id('org',o,0),'leave_approval',pg_temp.id('record',o,0),pg_temp.id('record',o,4),today-90,today-80,today-85
from run, generate_series(1,2) o;
insert into public.organization_capabilities(id,organization_id,kind,name,default_expiry_warning_days)
select pg_temp.id('certification',o,1),pg_temp.id('org',o,0),'certification','Schein',30 from generate_series(1,2) o;

-- One row of every kind: number 1 waits, 2 is closed, 3 is not due yet.
create function pg_temp.seed(o integer, n integer) returns void language sql as $$
  insert into public.planning_dispatches(id,organization_id,job_id,status,current_revision_id,created_by)
  select pg_temp.id('dispatch',o,n),pg_temp.id('org',o,0),pg_temp.id('job',o,n),'active',pg_temp.id('revision',o,n),pg_temp.id('user',o,0);
  insert into public.planning_dispatch_recipients(organization_id,dispatch_id,revision_id,employee_record_id)
  select pg_temp.id('org',o,0),pg_temp.id('dispatch',o,n),pg_temp.id('revision',o,n),pg_temp.id('record',o,2);
  insert into public.planning_dispatch_acknowledgements(id,organization_id,dispatch_id,revision_id,employee_record_id,state,reason,challenge_resolved_at)
  select pg_temp.id('challenge',o,n),pg_temp.id('org',o,0),pg_temp.id('other dispatch',o,n),pg_temp.id('other revision',o,n),
    pg_temp.id('record',o,3),'challenged','Termin passt nicht',case when n>1 then now() end;
  insert into public.planning_dispatch_acknowledgements(organization_id,dispatch_id,revision_id,employee_record_id,state)
  select pg_temp.id('org',o,0),pg_temp.id('dispatch',o,n),pg_temp.id('revision',o,n),pg_temp.id('record',o,2),'acknowledged' where n>1;
  insert into public.vacation_requests(id,organization_id,employee_record_id,requested_by,start_date,end_date,status,decided_by,decided_at)
  select pg_temp.id('decision',o,n),pg_temp.id('org',o,0),pg_temp.id('record',o,2),pg_temp.id('user',o,2),today-400-n,today-400-n,'rejected',
    pg_temp.id('user',o,0),now()-case when n=1 then interval '2 days' else interval '200 days' end from run;
  insert into public.vacation_requests(id,organization_id,employee_record_id,requested_by,start_date,end_date,status)
  select pg_temp.id('vacation',o,n),pg_temp.id('org',o,0),pg_temp.id('record',o,3),pg_temp.id('user',o,3),today+10*n,today+10*n,
    case when n=1 then 'pending' else 'rejected' end from run;
  -- One report of the field worker, one of somebody else.
  insert into public.sickness_reports(id,organization_id,employee_record_id,start_date,end_date,status,reported_by,updated_at)
  select pg_temp.id('sickness '||p,o,n),pg_temp.id('org',o,0),pg_temp.id('record',o,p),today-300-n,today-300-n,'reported',pg_temp.id('user',o,p),
    now()-case when n=1 then interval '1 day' else interval '200 days' end from run, generate_series(2,3) p;
  insert into public.work_artifacts(id,organization_id,job_id,kind,status,current_revision_id,created_by)
  select pg_temp.id('artifact',o,n),pg_temp.id('org',o,0),pg_temp.id('job',o,n),'defect',
    (case when n=1 then 'submitted' when n=2 then 'approved' else 'draft' end)::public.work_artifact_status,pg_temp.id('evidence',o,n),pg_temp.id('user',o,2);
  insert into public.work_artifact_defect_details(revision_id,organization_id,description,severity,location,due_date,state,resolution_summary)
  select pg_temp.id('evidence',o,n),pg_temp.id('org',o,0),'Tropft','high','Bad',case when n=3 then today+1 else today end,
    (case when n=2 then 'resolved' else 'open' end)::public.work_artifact_defect_state,
    case when n=2 then 'Abgedichtet' end from run;
  insert into public.time_entries(id,organization_id,user_id,entry_type,timestamp,status,is_manual)
  select pg_temp.id('entry',o,n),pg_temp.id('org',o,0),pg_temp.id('user',o,2),'clock_in',now()-n*interval '3 days',
    (case when n=1 then 'pending' else 'approved' end)::public.time_entry_status,true;
  insert into public.time_correction_requests(id,organization_id,subject_employee_record_id,subject_user_id,requested_by,kind,status,source_scope_key,
    reviewed_by,reviewed_at,decision_comment)
  select pg_temp.id('correction',o,n),pg_temp.id('org',o,0),pg_temp.id('record',o,2),pg_temp.id('user',o,2),pg_temp.id('user',o,2),'edit',
    (case when n=1 then 'submitted' else 'rejected' end)::public.time_correction_status,repeat(md5(o||'-'||n),2),
    case when n>1 then pg_temp.id('user',o,0) end,case when n>1 then now() end,case when n>1 then 'Stimmt nicht' end;
  insert into public.entry_change_requests(id,organization_id,entry_id,requested_by,change_type,status)
  select pg_temp.id('change',o,n),pg_temp.id('org',o,0),pg_temp.id('entry',o,n),pg_temp.id('user',o,2),'edit',(case when n=1 then 'pending' else 'rejected' end)::public.change_request_status;
  insert into public.organization_join_requests(id,organization_id,user_id,status,decided_by,decided_at)
  select pg_temp.id('join',o,n),pg_temp.id('org',o,0),pg_temp.id('user',3-o,n),case when n=1 then 'pending' else 'declined' end,
    case when n>1 then pg_temp.id('user',o,0) end,case when n>1 then now() end;
  -- Project 1 was completed by hand, project 2 handed over, and project 3 has one finished job of two.
  insert into public.projects(id,organization_id,name,project_number,created_by,execution_state_override)
  select pg_temp.id('project',o,n),pg_temp.id('org',o,0),'Projekt','EM-'||n,pg_temp.id('user',o,0),
    case n when 1 then 'execution_complete' when 2 then 'handed_over' end::public.work_execution_state;
  insert into public.work_execution_events(organization_id,project_id,event_type,from_state,to_state,previous_version,resulting_version,gate_fingerprint)
  select pg_temp.id('org',o,0),pg_temp.id('project',o,1),'transitioned','in_progress',state::public.work_execution_state,1,2,repeat('a',64)
  from unnest(array['execution_complete','in_progress']) state where n=1;
  insert into public.jobs(id,organization_id,title,job_number,created_by,project_id,status,execution_state)
  select pg_temp.id('job',o,n),pg_temp.id('org',o,0),'Auftrag','EMA-'||n,pg_temp.id('user',o,0),null,
    (case when n=3 then 'in_bearbeitung' else 'fertig' end)::public.job_status,
    case n when 1 then 'execution_complete' when 2 then 'handed_over' end::public.work_execution_state;
  insert into public.work_blockers(id,organization_id,job_id,kind,reason,details,responsible_employee_record_id,next_review_date,state,resolved_by,resolved_at,resolution_note)
  select pg_temp.id('parking',o,n),pg_temp.id('org',o,0),pg_temp.id('job',o,n),'parking','other','Material',pg_temp.id('record',o,1),case when n=3 then today+1 else today end,
    (case when n=2 then 'resolved' else 'open' end)::public.work_blocker_state,
    case when n=2 then pg_temp.id('user',o,0) end,case when n=2 then now() end,case when n=2 then 'Erledigt' end from run;
  insert into public.client_follow_ups(id,organization_id,client_id,title,owner_user_id,due_at,status,created_by,updated_by,completed_by,completed_at)
  select pg_temp.id('follow-up',o,n),pg_temp.id('org',o,0),pg_temp.id('client',o,1),'Nachfassen',pg_temp.id('user',o,1),
    now()+case when n=3 then interval '91 days' else interval '89 days' end,case when n=2 then 'completed' else 'open' end,
    pg_temp.id('user',o,0),pg_temp.id('user',o,0),case when n=2 then pg_temp.id('user',o,1) end,case when n=2 then now() end;
  -- Phone work the server refused: the office settled number 2, a later send number 3.
  insert into public.field_sync_refusals(id,organization_id,operation_id,user_id,kind,outcome,code,fingerprint,captured_at,sent_at,settled_at,settled_by_kind)
  select pg_temp.id('refusal',o,n),pg_temp.id('org',o,0),pg_temp.id('operation',o,n),pg_temp.id('user',o,2),'job.visit_outcome','conflict','office_changed',
    repeat('a',64),now(),now(),case when n>1 then now() end,case n when 2 then 'office' when 3 then 'system' end;
$$;
-- Dispatches answered twice, the jobs of project 3, the certifications, and the second form of a kind.
create function pg_temp.seed_more(o integer) returns void language sql as $$
  -- Answered twice: dispatch 4 was acknowledged and then questioned, so it waits again. Dispatch 5 the other way round.
  insert into public.planning_dispatches(id,organization_id,job_id,status,current_revision_id,created_by)
  select pg_temp.id('dispatch',o,n),pg_temp.id('org',o,0),pg_temp.id('job',o,n),'active',pg_temp.id('revision',o,n),pg_temp.id('user',o,0) from generate_series(4,5) n;
  insert into public.planning_dispatch_recipients(organization_id,dispatch_id,revision_id,employee_record_id)
  select pg_temp.id('org',o,0),pg_temp.id('dispatch',o,n),pg_temp.id('revision',o,n),pg_temp.id('record',o,2) from generate_series(4,5) n;
  insert into public.planning_dispatch_acknowledgements(organization_id,dispatch_id,revision_id,employee_record_id,state,reason,created_at,challenge_resolved_at)
  select pg_temp.id('org',o,0),pg_temp.id('dispatch',o,n),pg_temp.id('revision',o,n),pg_temp.id('record',o,2),
    (case when questioned then 'challenged' else 'acknowledged' end)::public.dispatch_acknowledgement_state,
    case when questioned then 'Termin passt nicht' end,now()-case when questioned = (n=4) then interval '1 hour' else interval '2 hours' end,
    case when questioned then now() end from generate_series(4,5) n, unnest(array[true,false]) questioned;
  insert into public.jobs(id,organization_id,title,job_number,created_by,project_id,status,execution_state)
  select pg_temp.id('child',o,c),pg_temp.id('org',o,0),'Teil','EMC-'||c,pg_temp.id('user',o,0),pg_temp.id('project',o,3),
    (case when c<3 then 'fertig' else 'in_bearbeitung' end)::public.job_status,
    case when c<3 then 'execution_complete' else 'in_progress' end::public.work_execution_state from generate_series(1,3) c;
  -- Held until today+20 and today+10. A superseded one ended yesterday, and one has no end.
  insert into public.employee_capabilities(organization_id,employee_record_id,capability_id,capability_kind,valid_from,valid_until,superseded_at)
  select pg_temp.id('org',o,0),pg_temp.id('record',o,p),pg_temp.id('certification',o,1),'certification',today-100,
    case p when 1 then today+20 when 2 then today+10 when 3 then today-1 end,case p when 3 then now() end from run, generate_series(1,4) p;
  -- An Arbeitsnachweis sent back, a job finished before execution states existed, and a vacation approved long
  -- ago that was cancelled yesterday.
  insert into public.work_artifacts(id,organization_id,job_id,kind,status,current_revision_id,created_by)
  select pg_temp.id('artifact',o,4),pg_temp.id('org',o,0),pg_temp.id('job',o,3),'measurement','correction_requested',pg_temp.id('evidence',o,4),pg_temp.id('user',o,3);
  insert into public.jobs(id,organization_id,title,job_number,created_by,status,execution_state)
  select pg_temp.id('job',o,4),pg_temp.id('org',o,0),'Auftrag','EMA-4',pg_temp.id('user',o,0),'fertig',null;
  insert into public.vacation_requests(id,organization_id,employee_record_id,requested_by,start_date,end_date,status,decided_by,decided_at,cancelled_by,cancelled_at)
  select pg_temp.id('decision',o,4),pg_temp.id('org',o,0),pg_temp.id('record',o,2),pg_temp.id('user',o,2),today-404,today-404,'cancelled',
    pg_temp.id('user',o,0),now()-interval '200 days',pg_temp.id('user',o,2),now()-interval '1 day' from run;
  -- One Anfrage of an active and one of a suspended buero member, who also owns an open follow-up.
  insert into public.client_follow_ups(id,organization_id,client_id,title,owner_user_id,due_at,status,created_by,updated_by)
  select pg_temp.id('follow-up',o,5),pg_temp.id('org',o,0),pg_temp.id('client',o,1),'Nachfassen',pg_temp.id('user',o,5),now(),'open',pg_temp.id('user',o,0),pg_temp.id('user',o,0);
  insert into public.client_requests(id,organization_id,summary,assigned_to)
  select pg_temp.id('request',o,p),pg_temp.id('org',o,0),'Heizung kalt',pg_temp.id('user',o,p) from unnest(array[1,5]) p;
$$;
select pg_temp.seed(1,2), pg_temp.seed(1,3), pg_temp.seed(2,1), pg_temp.seed(2,2), pg_temp.seed(2,3), pg_temp.seed_more(2);

do $$ begin
  if has_function_privilege('authenticated', 'public.read_attention_first_sets(uuid,uuid,boolean,date,timestamptz,timestamptz,integer)', 'execute')
    or has_function_privilege('anon', 'public.read_attention_first_sets(uuid,uuid,boolean,date,timestamptz,timestamptz,integer)', 'execute')
    or not has_function_privilege('service_role', 'public.read_attention_first_sets(uuid,uuid,boolean,date,timestamptz,timestamptz,integer)', 'execute')
    then raise exception 'read_attention_first_sets is not service-role only'; end if;
end $$;
-- A later `create or replace` that leaves out a setting drops it without an error, and sequential scans or a plan
-- per call come back (migration 20271222120010 says why each is there). So a rewrite carries all three on.
do $$ declare
  losing constant text := (select string_agg(name, ', ') from unnest(array['read_attention_first_sets','read_office_attention_sets',
    'read_manager_attention_sets','read_open_absences','list_pending_dispatch_recipients']) name
    where (select bool_and(coalesce(proconfig,'{}') @> array['enable_seqscan=off','jit=off','plan_cache_mode=force_generic_plan'])
      from pg_proc where pronamespace = 'public'::regnamespace and proname = name) is not true);
begin
  if losing is not null then raise exception 'a rewrite dropped the plan settings of %', losing; end if;
end $$;

create function pg_temp.sets(o integer, p integer, p_office boolean, p_limit integer default 100) returns jsonb language sql stable as $$
  select public.read_attention_first_sets(pg_temp.id('org',1,0),pg_temp.id('user',o,p),p_office,today,now()-interval '60 days',now()+interval '90 days',p_limit) from run $$;
-- The answer with each list as the sorted ids of its rows, so an expectation names rows.
create function pg_temp.ids(p_sets jsonb) returns jsonb language sql immutable as $$
  select jsonb_object_agg(key, case when jsonb_typeof(value) = 'array' then (
    select coalesce(jsonb_agg(id order by id),'[]') from (
      select coalesce(item->>'id',item->>'dispatch_id',item->>'project_id',item->>'revision_id',item::text) id from jsonb_array_elements(value) item) row_ids
  ) else value end) from jsonb_each(p_sets) $$;
grant execute on all functions in schema pg_temp to service_role;
set local role service_role;

do $$ declare
  nobody constant jsonb := jsonb_build_object('dispatch_recipients','[]'::jsonb,'vacation_decisions','[]'::jsonb,'sickness_reports','[]'::jsonb,
    'artifacts','[]'::jsonb,'due_defects','[]'::jsonb,'approvals',null);
  no_approvals constant jsonb := '{"time_entries_wait":false,"time_corrections_wait":false,"vacations_wait":false,"handover_jobs":[],"handover_projects":[],"handover_candidates":[]}';
  no_office constant jsonb := '{"change_requests_wait":false,"join_requests_wait":false,"dispatch_challenges":[],"parking_reviews":[],"follow_ups":[],"certification_ends":[]}';
  actual jsonb;
begin
  -- Nothing waits in organization 1, whatever is closed there or waits in organization 2.
  actual := pg_temp.sets(1,2,false);
  if actual is distinct from nobody || jsonb_build_object('own_record_id',pg_temp.id('record',1,2))
    then raise exception 'a field worker without waiting work gets %', actual; end if;
  if pg_temp.sets(1,3,false)->'approvals' is distinct from no_approvals then raise exception 'a person an old configuration names gets no approvals'; end if;
  if pg_temp.sets(1,4,false)->'approvals' is distinct from no_approvals then raise exception 'a former substitute gets no approvals'; end if;
  actual := pg_temp.sets(1,1,true);
  if actual @> (nobody - 'approvals' || no_office || jsonb_build_object('approvals',no_approvals)) is distinct from true
    then raise exception 'the office without waiting work gets %', actual; end if;
  -- `@>` takes any array for an empty one, so the lists are checked by their length.
  if exists (select from jsonb_each(actual || (actual->'approvals')) where jsonb_typeof(value) = 'array' and key <> 'manager_user_ids' and value <> '[]')
    then raise exception 'the office gets a row while nothing waits: %', actual; end if;
  -- A person of another organization is nobody here.
  if pg_temp.sets(2,2,false) is distinct from nobody || '{"own_record_id":null}' then raise exception 'another organization''s person gets rows'; end if;
end $$;

reset role;
select pg_temp.seed(1,1), pg_temp.seed_more(1);
set local role service_role;

do $$ declare
  person constant jsonb := jsonb_build_object('own_record_id',pg_temp.id('record',1,2),
    'dispatch_recipients',(select jsonb_agg(id order by id) from unnest(array[pg_temp.id('dispatch',1,1),pg_temp.id('dispatch',1,4)]) id),
    'vacation_decisions',(select jsonb_agg(id order by id) from unnest(array[pg_temp.id('decision',1,1),pg_temp.id('decision',1,4)]) id),
    'sickness_reports',jsonb_build_array(pg_temp.id('sickness 2',1,1)),
    'artifacts',(select jsonb_agg(id order by id) from unnest(array[pg_temp.id('artifact',1,1),pg_temp.id('artifact',1,4)]) id),
    'due_defects',jsonb_build_array(pg_temp.id('evidence',1,1)),
    'approvals',null);
  approvals constant jsonb := jsonb_build_object('time_entries_wait',true,'time_corrections_wait',true,'vacations_wait',true,
    'handover_jobs',(select jsonb_agg(id order by id) from unnest(array[pg_temp.id('job',1,1),pg_temp.id('job',1,4),pg_temp.id('child',1,1),pg_temp.id('child',1,2)]) id),
    'handover_projects',jsonb_build_array(pg_temp.id('project',1,1)),
    'handover_candidates',jsonb_build_array(pg_temp.id('project',1,3)));
  office constant jsonb := jsonb_build_object('own_record_id',pg_temp.id('record',1,1),
    'dispatch_recipients','[]'::jsonb,'vacation_decisions','[]'::jsonb,
    'sickness_reports',(select jsonb_agg(id order by id) from unnest(array[pg_temp.id('sickness 2',1,1),pg_temp.id('sickness 3',1,1)]) id),
    'artifacts',person->'artifacts','due_defects',person->'due_defects',
    'change_requests_wait',true,'join_requests_wait',true,
    'dispatch_challenges',jsonb_build_array(pg_temp.id('challenge',1,1)),
    'parking_reviews',jsonb_build_array(pg_temp.id('parking',1,1)),
    'follow_ups',(select jsonb_agg(id order by id) from unnest(array[pg_temp.id('follow-up',1,1),pg_temp.id('follow-up',1,5)]) id));
  passed_on constant jsonb := public.read_office_attention_sets(pg_temp.id('org',1,0),pg_temp.id('user',1,1),100)
    || jsonb_build_object('open_absences',public.read_open_absences(pg_temp.id('org',1,0),(select today from run)));
  answer jsonb;
  actual jsonb;
begin
  actual := pg_temp.ids(pg_temp.sets(1,2,false));
  if actual is distinct from person then raise exception 'field worker: expected %, got %', person, actual; end if;
  actual := pg_temp.ids(pg_temp.sets(1,3,false)->'approvals');
  if actual is distinct from approvals then raise exception 'named person: expected %, got %', approvals, actual; end if;

  answer := pg_temp.sets(1,1,true);
  actual := pg_temp.ids(answer->'approvals');
  if actual is distinct from approvals then raise exception 'office approvals: expected %, got %', approvals, actual; end if;
  actual := pg_temp.ids(answer - 'approvals' - 'certification_ends' - 'manager_user_ids' - array(select jsonb_object_keys(passed_on)));
  if actual is distinct from office then raise exception 'office: expected %, got %', office, actual; end if;
  if (select jsonb_object_agg(key,answer->key) from jsonb_object_keys(passed_on) key) is distinct from passed_on
    then raise exception 'the office''s other sets are not those of their own functions'; end if;
  if pg_temp.ids(answer)->'field_sync_refusals' is distinct from jsonb_build_array(pg_temp.id('refusal',1,1))
    then raise exception 'the open refusals are %', answer->'field_sync_refusals'; end if;
  if (select array_agg(manager::uuid order by manager::uuid) from jsonb_array_elements_text(answer->'manager_user_ids') manager)
    is distinct from (select array_agg(id order by id) from unnest(array[pg_temp.id('user',1,0),pg_temp.id('user',1,1)]) id)
    then raise exception 'the managers are %', answer->'manager_user_ids'; end if;
  -- A suspended manager owns no Anfrage: nobody would call back.
  if (select jsonb_object_agg(request->>'id',request->'owner_is_manager') from jsonb_array_elements(answer->'requests') request)
    is distinct from jsonb_build_object(pg_temp.id('request',1,1),true,pg_temp.id('request',1,5),false)
    then raise exception 'the owners of the requests are %', answer->'requests'; end if;
  -- The earliest end anyone's current certification has.
  if answer->'certification_ends' is distinct from (select jsonb_build_array(jsonb_build_object('valid_until',today+10,'warning_days',30)) from run)
    then raise exception 'the certification ends are %', answer->'certification_ends'; end if;
  -- The facts the rules in TypeScript decide from: only completions of a project, and each state of its jobs once.
  if (select jsonb_agg(event->>'event_type') from jsonb_array_elements(answer#>'{approvals,handover_projects,0,work_execution_events}') event)
    is distinct from '["transitioned"]' then raise exception 'the completions are %', answer#>'{approvals,handover_projects,0}'; end if;
  if (select jsonb_agg(state->>'execution_state' order by state->>'execution_state') from jsonb_array_elements(answer#>'{approvals,handover_candidates,0,child_states}') state)
    is distinct from '["execution_complete","in_progress"]' then raise exception 'the child states are %', answer#>'{approvals,handover_candidates,0}'; end if;

  -- One row over the limit is still returned: a list that holds more must fail at its reader, never look complete.
  answer := pg_temp.sets(1,1,true,0);
  answer := answer || (answer->'approvals') || jsonb_build_object('dispatch_recipients',pg_temp.sets(1,2,false,0)->'dispatch_recipients',
    'vacation_decisions',pg_temp.sets(1,2,false,0)->'vacation_decisions');
  if exists (select from unnest(array['dispatch_recipients','vacation_decisions','sickness_reports','artifacts','due_defects','dispatch_challenges',
      'parking_reviews','follow_ups','handover_jobs','handover_projects','handover_candidates']) list
    where jsonb_array_length(answer->list) is distinct from 1) then raise exception 'a list over the limit does not hold one row more: %', answer; end if;
end $$;

-- A suspended manager's follow-up belongs to the others until that person is active again. The first sets say who
-- is a manager now and which follow-ups are open; selectFollowUpAttentionRows (lib/attention/resolution.ts) shows
-- each manager their own and those of owners who are none.
do $$ declare
  suspended constant uuid := pg_temp.id('user',1,5);
  follow_up constant jsonb := jsonb_build_array(jsonb_build_object('id',pg_temp.id('follow-up',1,5)));
  elsewhere constant jsonb := (select public.read_attention_first_sets(pg_temp.id('org',2,0),pg_temp.id('user',2,1),true,today,now(),now()+interval '90 days',100) from run);
begin
  if pg_temp.sets(1,1,true)->'manager_user_ids' ? suspended::text is distinct from false
    or pg_temp.sets(1,1,true)->'follow_ups' @> follow_up is distinct from true
    then raise exception 'a suspended owner''s follow-up does not reach the other managers'; end if;
  if pg_temp.sets(1,2,false) ? 'follow_ups' is distinct from false then raise exception 'a field worker gets follow-ups'; end if;
  if elsewhere->'follow_ups' @> follow_up is distinct from false or jsonb_array_length(elsewhere->'follow_ups') is distinct from 2
    then raise exception 'another organization''s manager gets the follow-ups %', elsewhere->'follow_ups'; end if;
end $$;
reset role;
update public.personnel_access_lifecycles set state = 'active' where employee_record_id = pg_temp.id('record',1,5);
set local role service_role;
do $$ begin
  if pg_temp.sets(1,1,true)->'manager_user_ids' ? pg_temp.id('user',1,5)::text is distinct from true
    then raise exception 'an owner who is active again is no manager'; end if;
end $$;

-- The one read that grows with a history: a person's own dispatches, never the company's. It may read one index
-- entry per own dispatch and per own answer, and of the dispatches themselves only those not settled.
reset role;
insert into public.planning_dispatches(id,organization_id,job_id,status,current_revision_id,created_by)
select pg_temp.id('old dispatch '||p,1,n),pg_temp.id('org',1,0),pg_temp.id('old job '||p,1,n),'active',pg_temp.id('old revision '||p,1,n),pg_temp.id('user',1,0)
from generate_series(2,4) p, generate_series(1,40) n;
insert into public.planning_dispatch_recipients(organization_id,dispatch_id,revision_id,employee_record_id)
select pg_temp.id('org',1,0),pg_temp.id('old dispatch '||p,1,n),pg_temp.id('old revision '||p,1,n),pg_temp.id('record',1,p) from generate_series(2,4) p, generate_series(1,40) n;
insert into public.planning_dispatch_acknowledgements(organization_id,dispatch_id,revision_id,employee_record_id,state)
select pg_temp.id('org',1,0),pg_temp.id('old dispatch '||p,1,n),pg_temp.id('old revision '||p,1,n),pg_temp.id('record',1,p),'acknowledged' from generate_series(2,4) p, generate_series(1,40) n;
create function pg_temp.dispatch_reads() returns jsonb language sql volatile as $$
  select jsonb_object_agg(c.relname, pg_stat_get_xact_tuples_returned(c.oid)
    + (select sum(pg_stat_get_xact_tuples_returned(i.indexrelid)) from pg_index i where i.indrelid = c.oid))
  from pg_class c where c.oid in ('public.planning_dispatches'::regclass,'public.planning_dispatch_recipients'::regclass,'public.planning_dispatch_acknowledgements'::regclass) $$;
grant execute on function pg_temp.dispatch_reads() to service_role;
set local role service_role;
do $$ declare
  before jsonb := pg_temp.dispatch_reads();
  after jsonb;
  actual jsonb;
begin
  if pg_temp.ids(pg_temp.sets(1,2,false))->'dispatch_recipients' is distinct from
    (select jsonb_agg(id order by id) from unnest(array[pg_temp.id('dispatch',1,1),pg_temp.id('dispatch',1,4)]) id)
    then raise exception 'a settled dispatch waits'; end if;
  after := pg_temp.dispatch_reads();
  select jsonb_object_agg(key,(after->>key)::bigint-(before->>key)::bigint) into actual from jsonb_object_keys(after) key;
  -- 45 own dispatches: 40 old ones, two closed by the seed, two answered twice, one never answered. Only the last
  -- three are looked up themselves. 46 own answers, and the four of those answered twice once more.
  if actual is distinct from '{"planning_dispatches":3,"planning_dispatch_recipients":45,"planning_dispatch_acknowledgements":50}'
    then raise exception 'the dispatch read is not bounded by the person''s own dispatches: %', actual; end if;
end $$;

-- A field worker's Arbeitsnachweise: the first sets name the waiting ones, and the person's own session says which
-- of those they may see (visibleWaitingArtifacts in lib/attention/work-tasks.ts). Row level security judges one row
-- per waiting id. A read by status instead judges every Arbeitsnachweis the organization ever had.
reset role;
insert into public.job_assignments(organization_id,job_id,user_id,assigned_by)
values (pg_temp.id('org',1,0),pg_temp.id('job',1,1),pg_temp.id('user',1,2),pg_temp.id('user',1,0));
insert into public.work_artifacts(id,organization_id,job_id,kind,status,current_revision_id,created_by)
select pg_temp.id('old artifact',1,n),pg_temp.id('org',1,0),pg_temp.id('job',1,1),'measurement','approved',pg_temp.id('old evidence',1,n),pg_temp.id('user',1,2)
from generate_series(1,200) n;
create function pg_temp.artifact_reads() returns bigint language sql volatile as $$
  select pg_stat_get_xact_tuples_returned('public.work_artifacts'::regclass)
    + sum(pg_stat_get_xact_tuples_returned(indexrelid))::bigint from pg_index where indrelid = 'public.work_artifacts'::regclass $$;
create temp table waiting as select array(select (item->>'id')::uuid from jsonb_array_elements(pg_temp.sets(1,2,false)->'artifacts') item) as ids,
  (select id from public.work_artifacts where id = pg_temp.id('artifact',2,1) and status = 'submitted') as foreign_id;
do $$ begin
  if (select foreign_id from waiting) is null then raise exception 'nothing waits in the other organization'; end if;
end $$;
grant select on waiting, run to authenticated;
grant execute on function pg_temp.artifact_reads(), pg_temp.id(text, integer, integer) to authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',pg_temp.id('user',1,2),'role','authenticated')::text,true);
-- A table this small is read whole where the planner may, which would say nothing about a large one.
set local enable_seqscan = off;
set local role authenticated;
do $$ declare
  ids constant uuid[] := (select waiting.ids from waiting);
  before constant bigint := pg_temp.artifact_reads();
  visible uuid[];
  touched bigint;
begin
  select array_agg(artifact.id) into visible from public.work_artifacts artifact where artifact.id = any(ids);
  touched := pg_temp.artifact_reads() - before;
  if cardinality(ids) is distinct from 2 or visible is distinct from array[pg_temp.id('artifact',1,1)]
    then raise exception 'of the waiting % the field worker sees %', ids, visible; end if;
  -- Each id once in the read and once in the policy, and none of the 200 approved ones.
  if touched is distinct from 4 then raise exception 'the read of 2 waiting Arbeitsnachweise touches % rows', touched; end if;
  -- Handed the waiting id of another organization, the read returns nothing: the ids are no permission.
  if exists (select 1 from public.work_artifacts artifact where artifact.id = (select foreign_id from waiting))
    then raise exception 'a field worker reads the Arbeitsnachweis of another organization'; end if;
end $$;
reset role;
-- A new detail arrives before its artifact points at it. Replacing the pointer
-- retires the old detail even when both revisions still say open.
set local session_replication_role = replica;
do $$
declare
  replacement uuid := pg_temp.id('replacement',1,1);
  org uuid := pg_temp.id('org',1,0);
begin
  if exists (select from unnest(array['app_private.open_defects','app_private.open_visit_reviews']) relation
    where has_table_privilege('authenticated',relation,'select,insert,update,delete')
      or has_table_privilege('anon',relation,'select,insert,update,delete')
      or has_table_privilege('service_role',relation,'insert,update,delete')) then
    raise exception 'only the service may read the open keys and no API role may change them';
  end if;
  insert into public.work_artifact_defect_details(revision_id,organization_id,description,severity,location,due_date,state)
  select replacement,org,'Tropft','high','Bad',today,'open' from run;
  update public.work_artifacts set current_revision_id=replacement where organization_id=org and id=pg_temp.id('artifact',1,1);
  if pg_temp.ids(pg_temp.sets(1,1,true))->'due_defects' is distinct from jsonb_build_array(replacement) then
    raise exception 'the due set must hold only the current defect revision';
  end if;
  update public.work_artifacts set status='voided',voided_at=now(),voided_by=pg_temp.id('user',1,1),void_reason='Doppelt'
  where organization_id=org and id=pg_temp.id('artifact',1,1);
  if pg_temp.sets(1,1,true)->'due_defects' is distinct from '[]'::jsonb then
    raise exception 'a voided defect still waits for review';
  end if;
end $$;
rollback;
