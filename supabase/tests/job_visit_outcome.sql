begin;

-- A visit reported from the phone (werk-flow/werkflow-planning#722).
-- public.record_job_visit_outcome records a field worker's erledigt,
-- teilweise or nicht möglich on a job they are assigned to, with its
-- lifecycle step in the same call: teilweise and nicht möglich interrupt work
-- in progress, erledigt completes it when the gates pass and otherwise names
-- them and writes nothing. One operation id answers one report. An
-- unassigned worker, another organization's job, a removed member, a job
-- closed before the report and a teilweise without what is left are refused;
-- a job the office closed or opened again after the report is the office's change.
-- read_manager_attention_sets holds one „Besuch prüfen“ entry per visit until
-- the work moved on, and on a maintenance visit until E11's outcome is
-- recorded. Admin, Büro and the reporter hear of a report; a coworker and
-- another organization do not.
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('72200000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'visit-outcome-admin@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Admin","last_name":"Wiesental"}'::jsonb, now(), now()),
('72200000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'visit-outcome-worker@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Mara","last_name":"Monteurin"}'::jsonb, now(), now()),
('72200000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'visit-outcome-coworker@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Kai","last_name":"Kollege"}'::jsonb, now(), now()),
('72200000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'visit-outcome-foreign@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Fremd","last_name":"Nordbau"}'::jsonb, now(), now()),
('72200000-0000-4000-8000-000000000005', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'visit-outcome-leaver@example.test', '', now(),
 '{}'::jsonb, '{"first_name":"Lea","last_name":"Weg"}'::jsonb, now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('72200000-0000-4000-8000-000000000010', 'Haustechnik Wiesental GmbH',
 '72200000-0000-4000-8000-000000000001', 'VISITOA1'),
('72200000-0000-4000-8000-000000000011', 'Nordbau Fremdfirma',
 '72200000-0000-4000-8000-000000000004', 'VISITOA2');

insert into public.organization_members (organization_id, user_id, role) values
('72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000002', 'employee'),
('72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000003', 'employee'),
('72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000005', 'employee');

-- 20: in progress, visit today (worker and coworker); 21: not started, no visit;
-- 22: interrupted with a required instruction; 23: worker not assigned;
-- 24: cancelled; 25: in progress, the office finishes it; 26: maintenance visit;
-- 27: in progress, for the leaver; 28: another organization's.
insert into public.jobs (id, organization_id, title, job_number, created_by) values
('72200000-0000-4000-8000-000000000020', '72200000-0000-4000-8000-000000000010',
 'Heizkörper tauschen', 'AUF-VO-1', '72200000-0000-4000-8000-000000000001'),
('72200000-0000-4000-8000-000000000021', '72200000-0000-4000-8000-000000000010',
 'Zähler ablesen', 'AUF-VO-2', '72200000-0000-4000-8000-000000000001'),
('72200000-0000-4000-8000-000000000022', '72200000-0000-4000-8000-000000000010',
 'Ventil einbauen', 'AUF-VO-3', '72200000-0000-4000-8000-000000000001'),
('72200000-0000-4000-8000-000000000023', '72200000-0000-4000-8000-000000000010',
 'Fremde Baustelle', 'AUF-VO-4', '72200000-0000-4000-8000-000000000001'),
('72200000-0000-4000-8000-000000000024', '72200000-0000-4000-8000-000000000010',
 'Abgesagt', 'AUF-VO-5', '72200000-0000-4000-8000-000000000001'),
('72200000-0000-4000-8000-000000000025', '72200000-0000-4000-8000-000000000010',
 'Vom Büro abgeschlossen', 'AUF-VO-6', '72200000-0000-4000-8000-000000000001'),
('72200000-0000-4000-8000-000000000026', '72200000-0000-4000-8000-000000000010',
 'Wartung Therme', 'AUF-VO-7', '72200000-0000-4000-8000-000000000001'),
('72200000-0000-4000-8000-000000000027', '72200000-0000-4000-8000-000000000010',
 'Ausscheiden', 'AUF-VO-8', '72200000-0000-4000-8000-000000000001'),
('72200000-0000-4000-8000-000000000028', '72200000-0000-4000-8000-000000000011',
 'Nordbau Auftrag', 'AUF-NB-1', '72200000-0000-4000-8000-000000000004');

insert into public.job_assignments (organization_id, job_id, user_id, assigned_by)
select '72200000-0000-4000-8000-000000000010', job_id::uuid, user_id::uuid, '72200000-0000-4000-8000-000000000001'
from (values
  ('72200000-0000-4000-8000-000000000020', '72200000-0000-4000-8000-000000000002'),
  ('72200000-0000-4000-8000-000000000020', '72200000-0000-4000-8000-000000000003'),
  ('72200000-0000-4000-8000-000000000021', '72200000-0000-4000-8000-000000000002'),
  ('72200000-0000-4000-8000-000000000022', '72200000-0000-4000-8000-000000000002'),
  ('72200000-0000-4000-8000-000000000024', '72200000-0000-4000-8000-000000000002'),
  ('72200000-0000-4000-8000-000000000025', '72200000-0000-4000-8000-000000000002'),
  ('72200000-0000-4000-8000-000000000026', '72200000-0000-4000-8000-000000000002'),
  ('72200000-0000-4000-8000-000000000027', '72200000-0000-4000-8000-000000000005')
) as assignment(job_id, user_id);

insert into public.job_instruction_items (id, organization_id, job_id, content, sort_order, created_by) values
('72200000-0000-4000-8000-000000000030', '72200000-0000-4000-8000-000000000010',
 '72200000-0000-4000-8000-000000000022', 'Dichtheit prüfen', 0, '72200000-0000-4000-8000-000000000001');

-- Today's visit of job 20, running now, and one of the other organization.
insert into public.planning_occurrences (id, organization_id, job_id, entry_kind, time_kind, status, start_at, end_at) values
('72200000-0000-4000-8000-000000000040', '72200000-0000-4000-8000-000000000010',
 '72200000-0000-4000-8000-000000000020', 'job_visit', 'timed', 'scheduled',
 now() - interval '1 hour', now() + interval '1 hour'),
('72200000-0000-4000-8000-000000000041', '72200000-0000-4000-8000-000000000011',
 '72200000-0000-4000-8000-000000000028', 'job_visit', 'timed', 'scheduled',
 now() + interval '1 day', now() + interval '1 day 1 hour');

-- Job 26 is the visit job of a due maintenance item. Maintenance rows are
-- written only through their functions; the seed bypasses their guards.
set local session_replication_role = replica;
insert into public.maintenance_plans (id, organization_id, plan_number, client_id, site_id, status,
  current_revision_id, created_by, updated_by) values
('72200000-0000-4000-8000-000000000050', '72200000-0000-4000-8000-000000000010', 'WPL-VO-1',
 '72200000-0000-4000-8000-000000000051', '72200000-0000-4000-8000-000000000052', 'active',
 '72200000-0000-4000-8000-000000000053', '72200000-0000-4000-8000-000000000001',
 '72200000-0000-4000-8000-000000000001');
insert into public.maintenance_due_work (id, organization_id, maintenance_plan_id, maintenance_plan_revision_id,
  original_due_date, due_date, window_start_date, window_end_date, status, job_id, created_by, updated_by) values
('72200000-0000-4000-8000-000000000054', '72200000-0000-4000-8000-000000000010',
 '72200000-0000-4000-8000-000000000050', '72200000-0000-4000-8000-000000000053',
 current_date, current_date, current_date - 10, current_date + 10, 'visit_created',
 '72200000-0000-4000-8000-000000000026', '72200000-0000-4000-8000-000000000001',
 '72200000-0000-4000-8000-000000000001');
set local session_replication_role = origin;

-- The public function runs as its caller, claims first and is the server's
-- only; the step behind it holds the definer rights and is no client's either.
do $$
declare
  v_signature text;
begin
  foreach v_signature in array array[
    'public.record_job_visit_outcome(uuid, uuid, uuid, uuid, text, text, text, text, timestamptz)',
    'app_private.record_job_visit_outcome(uuid, uuid, uuid, uuid, text, text, text, text, timestamptz)',
    'public.read_manager_attention_sets(uuid, integer)'
  ] loop
    if has_function_privilege('anon', v_signature, 'EXECUTE')
      or has_function_privilege('authenticated', v_signature, 'EXECUTE')
      or not has_function_privilege('service_role', v_signature, 'EXECUTE')
    then
      raise exception '% must be executable by service_role only', v_signature;
    end if;
  end loop;
  if (select prosecdef from pg_proc
      where oid = 'public.record_job_visit_outcome(uuid, uuid, uuid, uuid, text, text, text, text, timestamptz)'::regprocedure)
  then
    raise exception 'the public visit outcome must run as its caller, so its claim runs before the definer step';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.job_visit_reports'::regclass)
    or has_table_privilege('anon', 'public.job_visit_reports', 'SELECT')
    or has_column_privilege('authenticated', 'public.job_visit_reports', 'open_point', 'SELECT')
    or has_column_privilege('authenticated', 'public.job_visit_reports', 'note', 'SELECT')
    or not has_column_privilege('authenticated', 'public.job_visit_reports', 'job_id', 'SELECT')
    or has_table_privilege('service_role', 'public.job_visit_reports', 'UPDATE')
    or has_table_privilege('service_role', 'public.job_visit_reports', 'DELETE')
    or has_table_privilege('service_role', 'public.job_visit_reports', 'INSERT')
  then
    raise exception 'job_visit_reports must be RLS-protected, history only, and tell a session no more than its job';
  end if;
  if not exists (select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'job_visit_reports')
  then
    raise exception 'job_visit_reports must reach every session through Realtime';
  end if;
end $$;

create function pg_temp.expect_refusal(p_label text, p_statement text, p_expected text)
returns void language plpgsql as $$
begin
  execute p_statement;
  raise exception '% must be refused with %, but it passed', p_label, p_expected;
exception when raise_exception then
  if sqlerrm is distinct from p_expected then
    raise exception '% must be refused with %, got %', p_label, p_expected, sqlerrm;
  end if;
end;
$$;
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role;

set local role service_role;

-- 1. Teilweise interrupts work in progress with what is left as the reason,
--    on today's visit; a resend answers the stored report, other content
--    under the id is refused, and a teilweise without what is left is invalid.
do $$
declare
  v_org constant uuid := '72200000-0000-4000-8000-000000000010';
  v_worker constant uuid := '72200000-0000-4000-8000-000000000002';
  v_job constant uuid := '72200000-0000-4000-8000-000000000020';
  v_key constant uuid := '72200000-0000-4000-8000-0000000000a1';
  v_first jsonb;
  v_repeat jsonb;
  v_report public.job_visit_reports%rowtype;
  v_job_row public.jobs%rowtype;
begin
  perform public.transition_work_execution(
    p_organization_id => v_org, p_actor_id => v_worker, p_target_type => 'job', p_target_id => v_job,
    p_expected_version => 0, p_to_state => 'in_progress');
  v_first := public.record_job_visit_outcome(
    v_org, v_worker, v_key, v_job, 'partial', 'Zweiter Heizkörper fehlt noch', null, null, now());
  v_repeat := public.record_job_visit_outcome(
    v_org, v_worker, v_key, v_job, 'partial', 'Zweiter Heizkörper fehlt noch', null, null, now());
  select * into v_report from public.job_visit_reports where operation_id = v_key;
  select * into v_job_row from public.jobs where id = v_job;
  if v_job_row.execution_state is distinct from 'interrupted' or v_job_row.execution_version is distinct from 2
    or v_report.visit_id is distinct from '72200000-0000-4000-8000-000000000040'::uuid
    or v_report.reported_by is distinct from v_worker or v_report.execution_version is distinct from 2
    or v_report.maintenance_visit
    or (v_first ->> 'replayed')::boolean is distinct from false
    or (v_repeat ->> 'replayed')::boolean is distinct from true
    or v_repeat ->> 'reportId' is distinct from v_report.id::text
    or (select count(*) from public.job_visit_reports where job_id = v_job) <> 1
    or (select reason from public.work_execution_events
        where job_id = v_job and to_state = 'interrupted') is distinct from 'Zweiter Heizkörper fehlt noch'
  then
    raise exception 'a teilweise must interrupt work in progress once with what is left, got state %, report %, answers % and %',
      v_job_row.execution_state, to_jsonb(v_report), v_first, v_repeat;
  end if;

  perform pg_temp.expect_refusal('other content under the report''s id',
    format($q$select public.record_job_visit_outcome(%L, %L, %L, %L, 'partial', 'Etwas anderes fehlt', null, null, now())$q$,
      v_org, v_worker, v_key, v_job),
    'attempt_changed');
  perform pg_temp.expect_refusal('a teilweise without what is left',
    format($q$select public.record_job_visit_outcome(%L, %L, gen_random_uuid(), %L, 'partial', null, null, null, now())$q$,
      v_org, v_worker, v_job),
    'job_visit_invalid_input');
  perform pg_temp.expect_refusal('a teilweise with only blanks left',
    format($q$select public.record_job_visit_outcome(%L, %L, gen_random_uuid(), %L, 'partial', '  ', null, null, now())$q$,
      v_org, v_worker, v_job),
    'job_visit_invalid_input');
  perform pg_temp.expect_refusal('another reason without its note',
    format($q$select public.record_job_visit_outcome(%L, %L, gen_random_uuid(), %L, 'not_possible', null, 'other', null, now())$q$,
      v_org, v_worker, v_job),
    'job_visit_invalid_input');
  if (select count(*) from public.job_visit_reports where job_id = v_job) <> 1 then
    raise exception 'a refused report must write nothing';
  end if;
end $$;

-- 2. Nicht möglich on unstarted work records the report and leaves the state;
--    the unscheduled job is its own visit.
do $$
declare
  v_org constant uuid := '72200000-0000-4000-8000-000000000010';
  v_worker constant uuid := '72200000-0000-4000-8000-000000000002';
  v_job constant uuid := '72200000-0000-4000-8000-000000000021';
  v_report public.job_visit_reports%rowtype;
begin
  perform public.record_job_visit_outcome(
    v_org, v_worker, '72200000-0000-4000-8000-0000000000a2', v_job, 'not_possible', null, 'customer_absent',
    'Zweimal geklingelt', now());
  select * into v_report from public.job_visit_reports where job_id = v_job;
  if (select execution_version from public.jobs where id = v_job) is distinct from 0
    or v_report.visit_id is not null or v_report.not_possible_reason is distinct from 'customer_absent'
    or v_report.execution_version is distinct from 0
  then
    raise exception 'a nicht möglich on unstarted work must record the report and leave the state, got %', to_jsonb(v_report);
  end if;
end $$;

-- 3. Erledigt names the failing gates and writes nothing; once the worker
--    ticked the instruction, the same operation resumes and completes.
--    Running work names no open start dependency: it blocks only a start.
do $$
begin
  perform public.transition_work_execution(
    p_organization_id => '72200000-0000-4000-8000-000000000010', p_actor_id => '72200000-0000-4000-8000-000000000002',
    p_target_type => 'job', p_target_id => '72200000-0000-4000-8000-000000000022',
    p_expected_version => 0, p_to_state => 'in_progress');
end $$;

reset role;
set local session_replication_role = replica;
insert into public.work_dependencies (id, organization_id, dependent_job_id, predecessor_job_id, effect) values
('72200000-0000-4000-8000-000000000060', '72200000-0000-4000-8000-000000000010',
 '72200000-0000-4000-8000-000000000022', '72200000-0000-4000-8000-000000000023', 'blocks_start');
set local session_replication_role = origin;
set local role service_role;

do $$
declare
  v_detail text;
begin
  perform public.record_job_visit_outcome('72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000002',
    '72200000-0000-4000-8000-0000000000a3', '72200000-0000-4000-8000-000000000022', 'done', null, null, null, now());
  raise exception 'an erledigt on running work with an open required instruction must be refused';
exception when raise_exception then
  get stacked diagnostics v_detail = pg_exception_detail;
  if sqlerrm <> 'job_visit_completion_blocked' or v_detail is distinct from 'incompleteRequiredInstructions' then
    raise exception 'an erledigt on running work must name only the gates of completion, got % (%)', sqlerrm, v_detail;
  end if;
end $$;

reset role;
delete from public.work_dependencies where id = '72200000-0000-4000-8000-000000000060';
set local role service_role;

do $$
declare
  v_org constant uuid := '72200000-0000-4000-8000-000000000010';
  v_worker constant uuid := '72200000-0000-4000-8000-000000000002';
  v_job constant uuid := '72200000-0000-4000-8000-000000000022';
  v_key constant uuid := '72200000-0000-4000-8000-0000000000a3';
  v_detail text;
  v_answer jsonb;
begin
  perform public.transition_work_execution(
    p_organization_id => v_org, p_actor_id => v_worker, p_target_type => 'job', p_target_id => v_job,
    p_expected_version => 1, p_to_state => 'interrupted', p_reason => 'Material fehlt');
  begin
    perform public.record_job_visit_outcome(v_org, v_worker, v_key, v_job, 'done', null, null, null, now());
    raise exception 'an erledigt with an open required instruction must be refused';
  exception when raise_exception then
    get stacked diagnostics v_detail = pg_exception_detail;
    if sqlerrm <> 'job_visit_completion_blocked' or v_detail is distinct from 'incompleteRequiredInstructions' then
      raise exception 'an erledigt with an open required instruction must name that gate, got % (%)', sqlerrm, v_detail;
    end if;
  end;
  if (select execution_state from public.jobs where id = v_job) is distinct from 'interrupted'
    or exists (select 1 from public.job_visit_reports where job_id = v_job)
  then
    raise exception 'a blocked erledigt must leave the job and write no report';
  end if;

  perform public.set_instruction_item_completion(v_org, v_worker, '72200000-0000-4000-8000-000000000030', 0, true);
  v_answer := public.record_job_visit_outcome(v_org, v_worker, v_key, v_job, 'done', null, null, null, now());
  if (select execution_state from public.jobs where id = v_job) is distinct from 'execution_complete'
    or (v_answer ->> 'replayed')::boolean is distinct from false
    or (select count(*) from public.work_execution_events where job_id = v_job) <> 4
    or (select outcome from public.job_visit_reports where job_id = v_job) is distinct from 'done'
  then
    raise exception 'an erledigt after the gate was fixed must resume and complete under the same id, got %', v_answer;
  end if;
end $$;

-- 4. Refusals write nothing: an unassigned worker, another organization's
--    job, a foreign member, a job cancelled before the report, a job the
--    office finished after it, and a removed member.
do $$
declare
  v_org constant uuid := '72200000-0000-4000-8000-000000000010';
  v_admin constant uuid := '72200000-0000-4000-8000-000000000001';
  v_worker constant uuid := '72200000-0000-4000-8000-000000000002';
  v_foreign_admin constant uuid := '72200000-0000-4000-8000-000000000004';
  v_finished_job constant uuid := '72200000-0000-4000-8000-000000000025';
  v_reports integer;
begin
  perform public.transition_work_execution(
    p_organization_id => v_org, p_actor_id => v_admin, p_target_type => 'job',
    p_target_id => '72200000-0000-4000-8000-000000000024',
    p_expected_version => 0, p_to_state => 'cancelled', p_reason => 'Kunde hat abgesagt.');
  perform public.transition_work_execution(
    p_organization_id => v_org, p_actor_id => v_worker, p_target_type => 'job', p_target_id => v_finished_job,
    p_expected_version => 0, p_to_state => 'in_progress');
  perform public.transition_work_execution(
    p_organization_id => v_org, p_actor_id => v_admin, p_target_type => 'job', p_target_id => v_finished_job,
    p_expected_version => 1, p_to_state => 'execution_complete');
  select count(*) into v_reports from public.job_visit_reports where organization_id = v_org;

  perform pg_temp.expect_refusal('an unassigned worker',
    format($q$select public.record_job_visit_outcome(%L, %L, gen_random_uuid(), %L, 'partial', 'Rest offen', null, null, now())$q$,
      v_org, v_worker, '72200000-0000-4000-8000-000000000023'),
    'job_visit_not_authorized');
  perform pg_temp.expect_refusal('another organization''s job',
    format($q$select public.record_job_visit_outcome(%L, %L, gen_random_uuid(), %L, 'partial', 'Rest offen', null, null, now())$q$,
      v_org, v_worker, '72200000-0000-4000-8000-000000000028'),
    'job_visit_job_not_found');
  perform pg_temp.expect_refusal('a member of another organization',
    format($q$select public.record_job_visit_outcome(%L, %L, gen_random_uuid(), %L, 'partial', 'Rest offen', null, null, now())$q$,
      v_org, v_foreign_admin, '72200000-0000-4000-8000-000000000020'),
    'job_visit_not_authorized');
  perform pg_temp.expect_refusal('a job cancelled before the report',
    format($q$select public.record_job_visit_outcome(%L, %L, gen_random_uuid(), %L, 'not_possible', null, 'no_access', null, clock_timestamp())$q$,
      v_org, v_worker, '72200000-0000-4000-8000-000000000024'),
    'job_visit_job_closed');
  perform pg_temp.expect_refusal('a job the office finished after the report',
    format($q$select public.record_job_visit_outcome(%L, %L, gen_random_uuid(), %L, 'done', null, null, null, now() - interval '1 hour')$q$,
      v_org, v_worker, v_finished_job),
    'job_visit_office_changed');
  if (select count(*) from public.job_visit_reports where organization_id = v_org) is distinct from v_reports
    or (select execution_state from public.jobs where id = v_finished_job) is distinct from 'execution_complete'
  then
    raise exception 'a refused report must write nothing';
  end if;
end $$;

-- A job completed before the report and handed over after it was closed when
-- the worker reported: no change of the office.
reset role;
set local session_replication_role = replica;
insert into public.work_execution_events (
  organization_id, job_id, event_type, from_state, to_state, previous_version, resulting_version,
  gate_fingerprint, created_by, created_at
) values
('72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000025', 'handed_over',
 'execution_complete', 'handed_over', 2, 3, repeat('0', 64), '72200000-0000-4000-8000-000000000001',
 now() + interval '1 hour');
update public.jobs set execution_state = 'handed_over', execution_version = 3
where id = '72200000-0000-4000-8000-000000000025';
set local session_replication_role = origin;
set local role service_role;
select pg_temp.expect_refusal('a job completed before the report and handed over after it',
  $q$select public.record_job_visit_outcome('72200000-0000-4000-8000-000000000010',
    '72200000-0000-4000-8000-000000000002', gen_random_uuid(), '72200000-0000-4000-8000-000000000025',
    'done', null, null, null, clock_timestamp())$q$,
  'job_visit_job_closed');

reset role;
delete from public.organization_members
where organization_id = '72200000-0000-4000-8000-000000000010' and user_id = '72200000-0000-4000-8000-000000000005';
set local role service_role;
select pg_temp.expect_refusal('a removed member',
  $q$select public.record_job_visit_outcome('72200000-0000-4000-8000-000000000010',
    '72200000-0000-4000-8000-000000000005', gen_random_uuid(), '72200000-0000-4000-8000-000000000027',
    'partial', 'Rest offen', null, null, now())$q$,
  'job_visit_not_authorized');

-- 5. The maintenance visit: teilweise records a maintenance report.
do $$
declare
  v_org constant uuid := '72200000-0000-4000-8000-000000000010';
  v_worker constant uuid := '72200000-0000-4000-8000-000000000002';
  v_job constant uuid := '72200000-0000-4000-8000-000000000026';
begin
  perform public.transition_work_execution(
    p_organization_id => v_org, p_actor_id => v_worker, p_target_type => 'job', p_target_id => v_job,
    p_expected_version => 0, p_to_state => 'in_progress');
  perform public.record_job_visit_outcome(
    v_org, v_worker, '72200000-0000-4000-8000-0000000000a5', v_job, 'partial', 'Ersatzteil bestellt', null, null, now());
  if not (select maintenance_visit from public.job_visit_reports where job_id = v_job) then
    raise exception 'a report on a maintenance visit job must know it';
  end if;
end $$;

-- A report is history: nothing rewrites or erases it, also as the owner.
reset role;
do $$
begin
  perform pg_temp.expect_refusal('rewriting a report',
    $q$update public.job_visit_reports set open_point = 'Neuer Inhalt'
      where organization_id = '72200000-0000-4000-8000-000000000010' and outcome = 'partial'$q$,
    'event_ledger_history_immutable');
  perform pg_temp.expect_refusal('erasing a report',
    $q$delete from public.job_visit_reports where organization_id = '72200000-0000-4000-8000-000000000010'$q$, 'event_ledger_history_immutable');
  -- A visit of another organization never stands on a report.
  perform pg_temp.expect_refusal('a report on another organization''s visit',
    $q$insert into public.job_visit_reports (organization_id, job_id, visit_id, operation_id, outcome,
      open_point, captured_at, execution_version, maintenance_visit)
    values ('72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000020',
      '72200000-0000-4000-8000-000000000041', gen_random_uuid(), 'partial', 'Fremder Besuch', now(), 0, false)$q$,
    'job_visit_report_visit_mismatch');
end $$;

-- The reports were sent an hour ago: a plan or step the office makes after
-- it received them settles them.
set local session_replication_role = replica;
update public.job_visit_reports set created_at = created_at - interval '1 hour'
where organization_id = '72200000-0000-4000-8000-000000000010';
insert into public.work_blockers (id, organization_id, job_id, kind, state, is_legacy, created_at) values
('72200000-0000-4000-8000-000000000061', '72200000-0000-4000-8000-000000000010',
 '72200000-0000-4000-8000-000000000021', 'parking', 'open', true, now() - interval '2 hours');
set local session_replication_role = origin;
update public.planning_occurrences set created_at = created_at - interval '2 hours'
where id = '72200000-0000-4000-8000-000000000040';
set constraints public.refresh_visit_reviews immediate;
set local role service_role;

-- 6. Aufgaben: one entry per visit, the visit's latest report by capture. A
--    coworker's second teilweise on the same visit replaces the first, and an
--    older capture sent later does not; the unscheduled job and the
--    maintenance visit have their own; erledigt has none. Job 21 was parked
--    before its report, which keeps the entry.
do $$
declare
  v_org constant uuid := '72200000-0000-4000-8000-000000000010';
  v_coworker constant uuid := '72200000-0000-4000-8000-000000000003';
  v_sets jsonb;
  v_entries jsonb;
begin
  perform public.record_job_visit_outcome(
    v_org, v_coworker, '72200000-0000-4000-8000-0000000000a6', '72200000-0000-4000-8000-000000000020',
    'partial', 'Ventil am zweiten Heizkörper fehlt', null, null, now());
  -- A report captured before Kai's but sent after it never replaces his.
  perform public.record_job_visit_outcome(
    v_org, '72200000-0000-4000-8000-000000000002', '72200000-0000-4000-8000-0000000000a7',
    '72200000-0000-4000-8000-000000000020', 'partial', 'Alte Meldung ohne Ventil', null, null,
    now() - interval '1 microsecond');
  v_sets := public.read_manager_attention_sets(v_org, 50);
  v_entries := v_sets -> 'visit_reports';
  if jsonb_array_length(v_entries) is distinct from 3
    or (select count(*) from jsonb_array_elements(v_entries) entry
        where entry ->> 'job_id' = '72200000-0000-4000-8000-000000000020') <> 1
    or (select entry ->> 'open_point' from jsonb_array_elements(v_entries) entry
        where entry ->> 'job_id' = '72200000-0000-4000-8000-000000000020') is distinct from 'Ventil am zweiten Heizkörper fehlt'
    or (select entry ->> 'reporter_first_name' from jsonb_array_elements(v_entries) entry
        where entry ->> 'job_id' = '72200000-0000-4000-8000-000000000020') is distinct from 'Kai'
    or (select entry ->> 'plan_number' from jsonb_array_elements(v_entries) entry
        where entry ->> 'job_id' = '72200000-0000-4000-8000-000000000026') is distinct from 'WPL-VO-1'
    or (select entry ->> 'not_possible_reason' from jsonb_array_elements(v_entries) entry
        where entry ->> 'job_id' = '72200000-0000-4000-8000-000000000021') is distinct from 'customer_absent'
    or exists (select 1 from jsonb_array_elements(v_entries) entry
        where entry ->> 'job_id' = '72200000-0000-4000-8000-000000000022')
  then
    raise exception 'Aufgaben must hold one entry per visit with its latest report, got %', v_entries;
  end if;
  -- The sets main held stay beside the new one.
  if not (v_sets ?& array['maintenance_lookahead_days', 'requests', 'access_proposals', 'overdue_jobs',
      'due_maintenance', 'configured_due_maintenance', 'order_extras', 'visit_reports'])
    or not (public.read_office_attention_sets(v_org, '72200000-0000-4000-8000-000000000001', 50)
      ?& array['ai_approvals', 'ai_memory_proposals', 'order_extras', 'visit_reports'])
  then
    raise exception 'the office''s attention sets must keep every set, got keys %', (select array_agg(key) from jsonb_object_keys(v_sets) key);
  end if;
  if jsonb_array_length(public.read_manager_attention_sets('72200000-0000-4000-8000-000000000011', 50) -> 'visit_reports') is distinct from 0 then
    raise exception 'another organization must see none of these visits';
  end if;
end $$;

-- 7. A report after the office cancelled the day's visit still belongs to it:
--    one review per visit.
reset role;
set local session_replication_role = replica;
update public.planning_occurrences set status = 'cancelled' where id = '72200000-0000-4000-8000-000000000040';
set local session_replication_role = origin;
set local role service_role;
do $$
declare
  v_entries jsonb;
begin
  perform public.record_job_visit_outcome('72200000-0000-4000-8000-000000000010',
    '72200000-0000-4000-8000-000000000002', '72200000-0000-4000-8000-0000000000a9',
    '72200000-0000-4000-8000-000000000020', 'partial', 'Ventil fehlt noch', null, null, now());
  if (select visit_id from public.job_visit_reports where operation_id = '72200000-0000-4000-8000-0000000000a9')
    is distinct from '72200000-0000-4000-8000-000000000040'
  then
    raise exception 'a report must find the day''s visit the office cancelled since';
  end if;
  v_entries := public.read_manager_attention_sets('72200000-0000-4000-8000-000000000010', 50) -> 'visit_reports';
  if (select count(*) from jsonb_array_elements(v_entries) entry
      where entry ->> 'job_id' = '72200000-0000-4000-8000-000000000020') <> 1
  then
    raise exception 'two reports of one visit must stay one review, got %', v_entries;
  end if;
end $$;

-- 8. Settled when the office moves the job on after it received the report:
--    moving a visit of job 20 (not only changing its people), parking job 21,
--    which shows again once unparked, and a newly planned visit of job 21.
--    Resuming the maintenance visit settles nothing until E11's outcome is
--    recorded on its due item.
do $$
begin
  perform public.transition_work_execution(
    p_organization_id => '72200000-0000-4000-8000-000000000010', p_actor_id => '72200000-0000-4000-8000-000000000002',
    p_target_type => 'job', p_target_id => '72200000-0000-4000-8000-000000000026',
    p_expected_version => 2, p_to_state => 'in_progress');
end $$;

reset role;
set local session_replication_role = replica;
insert into public.planning_occurrences (id, organization_id, job_id, entry_kind, time_kind, status, start_at, end_at, created_at) values
('72200000-0000-4000-8000-000000000042', '72200000-0000-4000-8000-000000000010',
 '72200000-0000-4000-8000-000000000020', 'job_visit', 'timed', 'scheduled',
 now() + interval '2 days', now() + interval '2 days 1 hour', now() - interval '3 hours');
insert into public.planning_events (organization_id, occurrence_id, event_type, mutation_scope, before_state, after_state, created_at) values
('72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000042', 'edited', 'one',
 jsonb_build_object('start_at', now() + interval '2 days', 'end_at', now() + interval '2 days 1 hour'),
 jsonb_build_object('start_at', now() + interval '2 days', 'end_at', now() + interval '2 days 1 hour'),
 now() + interval '1 minute');
set local session_replication_role = origin;
set local role service_role;
do $$
begin
  if (select count(*) from jsonb_array_elements(
      public.read_manager_attention_sets('72200000-0000-4000-8000-000000000010', 50) -> 'visit_reports') entry
      where entry ->> 'job_id' = '72200000-0000-4000-8000-000000000020') <> 1
  then
    raise exception 'changing only the people of a visit must settle nothing';
  end if;
end $$;

reset role;
set local session_replication_role = replica;
insert into public.planning_events (organization_id, occurrence_id, event_type, mutation_scope, before_state, after_state, created_at) values
('72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000042', 'edited', 'one',
 jsonb_build_object('start_at', now() + interval '2 days', 'end_at', now() + interval '2 days 1 hour'),
 jsonb_build_object('start_at', now() + interval '1 day', 'end_at', now() + interval '1 day 1 hour'),
 now() + interval '1 minute');
-- A job holds one open parking: the office unparks job 21, then parks it again.
update public.work_blockers set state = 'resolved' where id = '72200000-0000-4000-8000-000000000061';
insert into public.work_blockers (id, organization_id, job_id, kind, state, is_legacy) values
('72200000-0000-4000-8000-000000000062', '72200000-0000-4000-8000-000000000010',
 '72200000-0000-4000-8000-000000000021', 'parking', 'open', true);
set local session_replication_role = origin;
set local role service_role;

do $$
declare
  v_entries jsonb := public.read_manager_attention_sets('72200000-0000-4000-8000-000000000010', 50) -> 'visit_reports';
begin
  if jsonb_array_length(v_entries) is distinct from 1
    or v_entries -> 0 ->> 'job_id' is distinct from '72200000-0000-4000-8000-000000000026'
  then
    raise exception 'a moved visit and a job parked after its report must settle their entries, the maintenance visit stays, got %', v_entries;
  end if;
end $$;

reset role;
set local session_replication_role = replica;
update public.work_blockers set state = 'resolved' where id = '72200000-0000-4000-8000-000000000062';
set local session_replication_role = origin;
set local role service_role;

do $$
declare
  v_org constant uuid := '72200000-0000-4000-8000-000000000010';
  v_entries jsonb;
begin
  if jsonb_array_length(public.read_manager_attention_sets(v_org, 50) -> 'visit_reports') is distinct from 2 then
    raise exception 'an unparked job''s report must show again until a new visit settles it';
  end if;
  insert into public.planning_occurrences (organization_id, job_id, entry_kind, time_kind, status, start_at, end_at)
  values (v_org, '72200000-0000-4000-8000-000000000021', 'job_visit', 'timed', 'scheduled',
    now() + interval '1 day', now() + interval '1 day 1 hour');
  v_entries := public.read_manager_attention_sets(v_org, 50) -> 'visit_reports';
  if jsonb_array_length(v_entries) is distinct from 1
    or v_entries -> 0 ->> 'job_id' is distinct from '72200000-0000-4000-8000-000000000026'
  then
    raise exception 'a newly planned visit must settle its job''s entry, the maintenance visit stays, got %', v_entries;
  end if;
end $$;

reset role;
set local session_replication_role = replica;
update public.maintenance_due_work set status = 'completed', scope_outcome = 'partial', completed_on = current_date
where id = '72200000-0000-4000-8000-000000000054';
set local session_replication_role = origin;
set local role service_role;
do $$
begin
  if jsonb_array_length(public.read_manager_attention_sets('72200000-0000-4000-8000-000000000010', 50) -> 'visit_reports') is distinct from 0 then
    raise exception 'E11''s outcome on the due item must settle the maintenance visit''s entry';
  end if;
end $$;

-- 9. A session hears of a report only as Admin or Büro of its organization:
--    never an employee, not even its reporter, never another organization.
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '72200000-0000-4000-8000-000000000001', true);
do $$
begin
  if (select count(*) from public.job_visit_reports) <> 7 then
    raise exception 'Admin must hear of every report of the organization';
  end if;
end $$;
select set_config('request.jwt.claim.sub', '72200000-0000-4000-8000-000000000003', true);
do $$
begin
  if exists (select 1 from public.job_visit_reports) then
    raise exception 'an employee must hear of no report, not even their own';
  end if;
end $$;
select set_config('request.jwt.claim.sub', '72200000-0000-4000-8000-000000000004', true);
do $$
begin
  if exists (select 1 from public.job_visit_reports) then
    raise exception 'another organization''s admin must hear of no report';
  end if;
end $$;
select set_config('request.jwt.claim.sub', '72200000-0000-4000-8000-000000000002', true);
do $$
begin
  perform note from public.job_visit_reports;
  raise exception 'a session must not read what a report says';
exception when insufficient_privilege then
  null;
end $$;
reset role;

-- A report leaves only with its job: a job without history that the office
-- deletes after a nicht möglich leaves a resend that finds no job.
insert into public.jobs (id, organization_id, title, job_number, created_by) values
('72200000-0000-4000-8000-000000000029', '72200000-0000-4000-8000-000000000010',
 'Gelöscht', 'AUF-VO-9', '72200000-0000-4000-8000-000000000001');
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
('72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000029',
 '72200000-0000-4000-8000-000000000002', '72200000-0000-4000-8000-000000000001');
set local role service_role;
select public.record_job_visit_outcome('72200000-0000-4000-8000-000000000010',
  '72200000-0000-4000-8000-000000000002', '72200000-0000-4000-8000-0000000000a8',
  '72200000-0000-4000-8000-000000000029', 'not_possible', null, 'no_access', null, now());
reset role;
-- A replay is a fresh request: a worker taken off the job hears no receipt.
delete from public.job_assignments
where job_id = '72200000-0000-4000-8000-000000000029' and user_id = '72200000-0000-4000-8000-000000000002';
set local role service_role;
select pg_temp.expect_refusal('the resend of a worker taken off the job',
  $q$select public.record_job_visit_outcome('72200000-0000-4000-8000-000000000010',
    '72200000-0000-4000-8000-000000000002', '72200000-0000-4000-8000-0000000000a8',
    '72200000-0000-4000-8000-000000000029', 'not_possible', null, 'no_access', null, now())$q$,
  'job_visit_not_authorized');
reset role;
delete from public.jobs where id = '72200000-0000-4000-8000-000000000029';
set local role service_role;
select pg_temp.expect_refusal('the resend of a deleted job''s report',
  $q$select public.record_job_visit_outcome('72200000-0000-4000-8000-000000000010',
    '72200000-0000-4000-8000-000000000002', '72200000-0000-4000-8000-0000000000a8',
    '72200000-0000-4000-8000-000000000029', 'not_possible', null, 'no_access', null, now())$q$,
  'job_visit_job_not_found');
reset role;

-- A step of the job's execution after the report settles it.
insert into public.jobs (id, organization_id, title, job_number, created_by) values
('72200000-0000-4000-8000-000000000030', '72200000-0000-4000-8000-000000000010',
 'Gestartet', 'AUF-VO-10', '72200000-0000-4000-8000-000000000001');
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
('72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000030',
 '72200000-0000-4000-8000-000000000002', '72200000-0000-4000-8000-000000000001');
set local role service_role;
do $$
declare
  v_open integer;
begin
  perform public.record_job_visit_outcome('72200000-0000-4000-8000-000000000010',
    '72200000-0000-4000-8000-000000000002', '72200000-0000-4000-8000-0000000000b0',
    '72200000-0000-4000-8000-000000000030', 'not_possible', null, 'customer_declined', null, now());
  select count(*) into v_open from jsonb_array_elements(
    public.read_manager_attention_sets('72200000-0000-4000-8000-000000000010', 50) -> 'visit_reports') entry
  where entry ->> 'job_id' = '72200000-0000-4000-8000-000000000030';
  if v_open is distinct from 1 then raise exception 'a nicht möglich must ask the office to check the visit'; end if;
  perform public.transition_work_execution(
    p_organization_id => '72200000-0000-4000-8000-000000000010', p_actor_id => '72200000-0000-4000-8000-000000000002',
    p_target_type => 'job', p_target_id => '72200000-0000-4000-8000-000000000030',
    p_expected_version => 0, p_to_state => 'in_progress');
  if exists (select 1 from jsonb_array_elements(
      public.read_manager_attention_sets('72200000-0000-4000-8000-000000000010', 50) -> 'visit_reports') entry
    where entry ->> 'job_id' = '72200000-0000-4000-8000-000000000030')
  then
    raise exception 'a step of the job''s execution after the report must settle its entry';
  end if;
end $$;
reset role;

-- A batch reschedule (camelCase states) and the job form (legacy_synced) move
-- a visit too: each settles the review of a report received before it.
insert into public.jobs (id, organization_id, title, job_number, created_by) values
('72200000-0000-4000-8000-000000000031', '72200000-0000-4000-8000-000000000010',
 'Sammelverschiebung', 'AUF-VO-11', '72200000-0000-4000-8000-000000000001'),
('72200000-0000-4000-8000-000000000032', '72200000-0000-4000-8000-000000000010',
 'Auftragsformular', 'AUF-VO-12', '72200000-0000-4000-8000-000000000001'),
('72200000-0000-4000-8000-000000000033', '72200000-0000-4000-8000-000000000010',
 'Spät gesendet', 'AUF-VO-13', '72200000-0000-4000-8000-000000000001');
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by)
select '72200000-0000-4000-8000-000000000010', job_id::uuid, '72200000-0000-4000-8000-000000000002',
  '72200000-0000-4000-8000-000000000001'
from (values ('72200000-0000-4000-8000-000000000031'), ('72200000-0000-4000-8000-000000000032'),
  ('72200000-0000-4000-8000-000000000033')) as assigned(job_id);
set local session_replication_role = replica;
insert into public.planning_occurrences (id, organization_id, job_id, entry_kind, time_kind, status, start_at, end_at, created_at) values
('72200000-0000-4000-8000-000000000043', '72200000-0000-4000-8000-000000000010',
 '72200000-0000-4000-8000-000000000031', 'job_visit', 'timed', 'scheduled',
 now() + interval '3 days', now() + interval '3 days 1 hour', now() - interval '3 hours'),
('72200000-0000-4000-8000-000000000044', '72200000-0000-4000-8000-000000000010',
 '72200000-0000-4000-8000-000000000032', 'job_visit', 'timed', 'scheduled',
 now() + interval '3 days', now() + interval '3 days 1 hour', now() - interval '3 hours');
set local session_replication_role = origin;
set local role service_role;
do $$
begin
  perform public.record_job_visit_outcome('72200000-0000-4000-8000-000000000010',
    '72200000-0000-4000-8000-000000000002', gen_random_uuid(), job_id, 'partial', 'Rest offen', null, null, now())
  from unnest(array['72200000-0000-4000-8000-000000000031', '72200000-0000-4000-8000-000000000032']::uuid[]) job_id;
end $$;
reset role;
set local session_replication_role = replica;
insert into public.planning_events (organization_id, occurrence_id, event_type, mutation_scope, before_state, after_state, created_at) values
('72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000043', 'batch_rescheduled', 'one',
 jsonb_build_object('startAt', now() + interval '3 days', 'endAt', now() + interval '3 days 1 hour'),
 jsonb_build_object('startAt', now() + interval '4 days', 'endAt', now() + interval '4 days 1 hour'),
 now() + interval '1 minute'),
('72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000044', 'legacy_synced', 'system',
 null, jsonb_build_object('planned_date', ((now() + interval '4 days') at time zone 'Europe/Berlin')::date, 'planned_time', '08:00', 'estimated_duration_minutes', 60),
 now() + interval '1 minute');
set local session_replication_role = origin;
set local role service_role;
do $$
begin
  if exists (select 1 from jsonb_array_elements(
      public.read_manager_attention_sets('72200000-0000-4000-8000-000000000010', 50) -> 'visit_reports') entry
    where entry ->> 'job_id' in ('72200000-0000-4000-8000-000000000031', '72200000-0000-4000-8000-000000000032'))
  then
    raise exception 'a visit moved by a batch or the job form after the report must settle its review';
  end if;
end $$;

-- A report captured earlier but sent after the office moved on from a newer
-- one of the same visit interrupts the work again: the review opens again and
-- shows the newer.
reset role;
set local session_replication_role = replica;
insert into public.planning_occurrences (id, organization_id, job_id, entry_kind, time_kind, status, start_at, end_at, created_at) values
('72200000-0000-4000-8000-000000000047', '72200000-0000-4000-8000-000000000010',
 '72200000-0000-4000-8000-000000000033', 'job_visit', 'timed', 'scheduled',
 now() - interval '1 hour', now() + interval '1 hour', now() - interval '3 hours');
set local session_replication_role = origin;
set local role service_role;
do $$
declare
  v_org constant uuid := '72200000-0000-4000-8000-000000000010';
  v_worker constant uuid := '72200000-0000-4000-8000-000000000002';
  v_job constant uuid := '72200000-0000-4000-8000-000000000033';
  v_entries jsonb;
begin
  perform public.transition_work_execution(
    p_organization_id => v_org, p_actor_id => v_worker, p_target_type => 'job', p_target_id => v_job,
    p_expected_version => 0, p_to_state => 'in_progress');
  perform public.record_job_visit_outcome(v_org, v_worker, gen_random_uuid(), v_job, 'partial', 'Neuere Meldung',
    null, null, now());
  perform public.transition_work_execution(
    p_organization_id => v_org, p_actor_id => v_worker, p_target_type => 'job', p_target_id => v_job,
    p_expected_version => 2, p_to_state => 'in_progress');
  perform public.record_job_visit_outcome(v_org, v_worker, gen_random_uuid(), v_job, 'partial', 'Ältere Meldung',
    null, null, now() - interval '10 minutes');
  v_entries := public.read_manager_attention_sets(v_org, 50) -> 'visit_reports';
  if (select execution_state from public.jobs where id = v_job) is distinct from 'interrupted'
    or (select count(*) from jsonb_array_elements(v_entries) entry where entry ->> 'job_id' = v_job::text) <> 1
    or (select entry ->> 'open_point' from jsonb_array_elements(v_entries) entry where entry ->> 'job_id' = v_job::text)
      is distinct from 'Neuere Meldung'
    -- The entry carries when the worker captured the report, which the task shows.
    or (select (entry ->> 'captured_at')::timestamptz from jsonb_array_elements(v_entries) entry
      where entry ->> 'job_id' = v_job::text)
      is distinct from (select captured_at from public.job_visit_reports
        where organization_id = v_org and job_id = v_job and open_point = 'Neuere Meldung')
  then
    raise exception 'a late report that interrupts again must reopen the review with the newer report, got %', v_entries;
  end if;
end $$;
reset role;

-- A report captured on its visit's day finds that visit after the office moved
-- it away before the upload: by the window the calendar's move kept (job 34),
-- or, after a move that kept none, as the job form's once did, by an earlier upload of the same day (job 35).
insert into public.jobs (id, organization_id, title, job_number, created_by) values
('72200000-0000-4000-8000-000000000034', '72200000-0000-4000-8000-000000000010',
 'Kalender verschoben', 'AUF-VO-14', '72200000-0000-4000-8000-000000000001'),
('72200000-0000-4000-8000-000000000035', '72200000-0000-4000-8000-000000000010',
 'Formular verschoben', 'AUF-VO-15', '72200000-0000-4000-8000-000000000001');
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by)
select '72200000-0000-4000-8000-000000000010', job_id::uuid, '72200000-0000-4000-8000-000000000002',
  '72200000-0000-4000-8000-000000000001'
from (values ('72200000-0000-4000-8000-000000000034'), ('72200000-0000-4000-8000-000000000035')) as assigned(job_id);
set local session_replication_role = replica;
-- Both visits ran yesterday from 12:00 to 13:00 Berlin and now lie in two days. Their times hang on
-- yesterday's Berlin midday, not on now(): near midnight an hour back from now() lies on the day before,
-- and the visit's day decides where a report stands.
insert into public.planning_occurrences (id, organization_id, job_id, entry_kind, time_kind, status, start_at, end_at, created_at) values
('72200000-0000-4000-8000-000000000045', '72200000-0000-4000-8000-000000000010',
 '72200000-0000-4000-8000-000000000034', 'job_visit', 'timed', 'scheduled',
 now() + interval '2 days', now() + interval '2 days 1 hour', now() - interval '3 hours'),
('72200000-0000-4000-8000-000000000046', '72200000-0000-4000-8000-000000000010',
 '72200000-0000-4000-8000-000000000035', 'job_visit', 'timed', 'scheduled',
 now() + interval '2 days', now() + interval '2 days 1 hour', now() - interval '3 hours');
insert into public.planning_events (organization_id, occurrence_id, event_type, mutation_scope, before_state, after_state, created_at) values
('72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000045', 'edited', 'one',
 jsonb_build_object('start_at', (((now() at time zone 'Europe/Berlin')::date - 1 + time '13:00') at time zone 'Europe/Berlin') - interval '1 hour', 'end_at', (((now() at time zone 'Europe/Berlin')::date - 1 + time '13:00') at time zone 'Europe/Berlin')),
 jsonb_build_object('start_at', now() + interval '2 days', 'end_at', now() + interval '2 days 1 hour'),
 now() - interval '10 minutes'),
('72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000046', 'legacy_synced', 'system',
 null, jsonb_build_object('planned_date', ((now() + interval '2 days') at time zone 'Europe/Berlin')::date, 'planned_time', '08:00', 'estimated_duration_minutes', 60),
 now() - interval '10 minutes');
-- Job 35's newer report of that day arrived before the move.
insert into public.job_visit_reports (id, organization_id, job_id, visit_id, reported_by, operation_id, outcome,
  open_point, captured_at, execution_version, maintenance_visit, created_at) values
('72200000-0000-4000-8000-000000000065', '72200000-0000-4000-8000-000000000010',
 '72200000-0000-4000-8000-000000000035', '72200000-0000-4000-8000-000000000046',
 '72200000-0000-4000-8000-000000000002', gen_random_uuid(), 'partial', 'Vor der Verschiebung',
 (((now() at time zone 'Europe/Berlin')::date - 1 + time '13:00') at time zone 'Europe/Berlin') - interval '30 minutes', 0, false, now() - interval '20 minutes');
set local session_replication_role = origin;
set local role service_role;
-- A report from another Berlin day stands on no visit: neither the moved visit's old day nor job 35's
-- earlier report of that day may carry it there.
do $$
declare
  v_org constant uuid := '72200000-0000-4000-8000-000000000010';
  v_worker constant uuid := '72200000-0000-4000-8000-000000000002';
  v_visit_end constant timestamptz := (((now() at time zone 'Europe/Berlin')::date - 1 + time '13:00') at time zone 'Europe/Berlin');
  v_moved constant uuid := '72200000-0000-4000-8000-0000000000b1';
  v_reported constant uuid := '72200000-0000-4000-8000-0000000000b2';
  v_moved_other_day constant uuid := '72200000-0000-4000-8000-0000000000b3';
  v_reported_other_day constant uuid := '72200000-0000-4000-8000-0000000000b4';
begin
  perform public.record_job_visit_outcome(v_org, v_worker, v_moved_other_day,
    '72200000-0000-4000-8000-000000000034', 'partial', 'Zwei Tage vorher', null, null, v_visit_end - interval '2 days');
  perform public.record_job_visit_outcome(v_org, v_worker, v_reported_other_day,
    '72200000-0000-4000-8000-000000000035', 'partial', 'Zwei Tage vorher', null, null, v_visit_end - interval '2 days');
  perform public.record_job_visit_outcome(v_org, v_worker, v_moved,
    '72200000-0000-4000-8000-000000000034', 'not_possible', null, 'customer_absent', null, v_visit_end - interval '50 minutes');
  perform public.record_job_visit_outcome(v_org, v_worker, v_reported,
    '72200000-0000-4000-8000-000000000035', 'partial', 'Nach der Verschiebung', null, null, v_visit_end - interval '50 minutes');
  if (select visit_id from public.job_visit_reports where operation_id = v_moved)
      is distinct from '72200000-0000-4000-8000-000000000045'::uuid
    or (select visit_id from public.job_visit_reports where operation_id = v_reported)
      is distinct from '72200000-0000-4000-8000-000000000046'::uuid
  then
    raise exception 'a report captured on its visit''s day must stand on that visit after the office moved it';
  end if;
  if (select count(*) from public.job_visit_reports
      where operation_id in (v_moved_other_day, v_reported_other_day) and visit_id is null) is distinct from 2::bigint
  then
    raise exception 'a report captured on another day must stand on no visit after the office moved it';
  end if;
end $$;
reset role;

-- The job form's own write keeps the window a visit had before (werk-flow/werkflow-planning#903), so
-- the first report of the old day, sent after the move, finds the visit: a timed one (job 37), an
-- all-day one (38), one that left the plan after the report and then got its new day (39) and an
-- all-day one whose duration changed first (3a). A visit that had left the plan before the report was
-- captured and came back later was due nowhere then (3b), and a report of a day no visit had stands on
-- none.
create temporary table form_moves (job_id uuid primary key, title text, number text, start_time time,
  first_save jsonb, first_saved_at timestamptz, second_save jsonb, found boolean not null) on commit drop;
grant select on form_moves to service_role;
insert into form_moves values
('72200000-0000-4000-8000-000000000037', 'Formular, Uhrzeit', 'AUF-VO-17', '12:00', null, null, '{}', true),
('72200000-0000-4000-8000-000000000038', 'Formular, ganztägig', 'AUF-VO-18', null, null, null, '{}', true),
('72200000-0000-4000-8000-000000000039', 'Formular, danach ohne Termin', 'AUF-VO-19', '12:00',
 '{"planned_date": null, "planned_time": null}', now() - interval '1 minute', '{"planned_time": "08:00"}', true),
('72200000-0000-4000-8000-00000000003a', 'Formular, erst die Dauer', 'AUF-VO-20', null,
 '{"estimated_duration_minutes": 90}', now() - interval '1 minute', '{}', true),
('72200000-0000-4000-8000-00000000003b', 'Formular, vorher ohne Termin', 'AUF-VO-21', '12:00',
 '{"planned_date": null, "planned_time": null}',
 ((now() at time zone 'Europe/Berlin')::date - 1 + time '10:00') at time zone 'Europe/Berlin',
 '{"planned_time": "08:00"}', false);
insert into public.jobs (id, organization_id, title, job_number, planned_date, planned_time,
  estimated_duration_minutes, created_by)
select job_id, '72200000-0000-4000-8000-000000000010', title, number,
  (now() at time zone 'Europe/Berlin')::date - 1, start_time, 60, '72200000-0000-4000-8000-000000000001'
from form_moves;
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by)
select '72200000-0000-4000-8000-000000000010', job_id, '72200000-0000-4000-8000-000000000002',
  '72200000-0000-4000-8000-000000000001'
from form_moves;
create function pg_temp.save_job_form(p_job_id uuid, p_changes jsonb) returns void language sql as $$
  select public.update_job_with_visit_assessment(
    '72200000-0000-4000-8000-000000000010', p_job_id, '72200000-0000-4000-8000-000000000001', p_changes,
    false, null, null, null, null, null, null, null, null, null, null);
$$;
grant execute on function pg_temp.save_job_form(uuid, jsonb) to service_role;
set local role service_role;
select pg_temp.save_job_form(job_id, first_save) from form_moves where first_save is not null;
-- Restore 3b to the capture day after the report, then move it away. Looking past
-- the restoration's empty before_state would assign the later move's window.
select pg_temp.save_job_form('72200000-0000-4000-8000-00000000003b',
  jsonb_build_object('planned_date', (now() at time zone 'Europe/Berlin')::date - 1, 'planned_time', '14:00'));
-- One transaction has one clock. Date the first saves and the restoration separately.
reset role;
set local session_replication_role = replica;
update public.planning_events event
set created_at = case when event.before_state is null then now() - interval '1 minute' else form.first_saved_at end
from public.planning_occurrences visit join form_moves form on form.job_id = visit.job_id
where visit.id = event.occurrence_id and form.first_saved_at is not null;
set local session_replication_role = origin;
set local role service_role;
select pg_temp.save_job_form(job_id,
  jsonb_build_object('planned_date', (now() at time zone 'Europe/Berlin')::date + 2) || second_save)
from form_moves;
do $$
declare
  v_captured constant timestamptz :=
    ((now() at time zone 'Europe/Berlin')::date - 1 + time '12:30') at time zone 'Europe/Berlin';
  v_form record;
  v_operation uuid;
  v_found uuid;
begin
  for v_form in
    select form.*, case when form.found then visit.id end as due_visit_id
    from form_moves form join public.planning_occurrences visit on visit.legacy_source_job_id = form.job_id
    order by form.number
  loop
    v_operation := gen_random_uuid();
    perform public.record_job_visit_outcome('72200000-0000-4000-8000-000000000010',
      '72200000-0000-4000-8000-000000000002', v_operation, v_form.job_id, 'partial', 'Zwei Tage vorher',
      null, null, v_captured - interval '2 days');
    select visit_id into v_found from public.job_visit_reports where operation_id = v_operation;
    if v_found is not null then
      raise exception '%: a report of a day the visit never had must stand on no visit', v_form.title;
    end if;
    v_operation := gen_random_uuid();
    perform public.record_job_visit_outcome('72200000-0000-4000-8000-000000000010',
      '72200000-0000-4000-8000-000000000002', v_operation, v_form.job_id, 'partial', 'Spät gesendet',
      null, null, v_captured);
    select visit_id into v_found from public.job_visit_reports where operation_id = v_operation;
    if v_found is distinct from v_form.due_visit_id then
      raise exception '%: the first report of the old day must stand on the visit exactly when it was due that day, got %',
        v_form.title, v_found;
    end if;
  end loop;
  if (select count(*) from public.job_visit_reports report join form_moves form on form.job_id = report.job_id)
    is distinct from 10::bigint
  then
    raise exception 'each job form move must be proven with two reports';
  end if;
end $$;
reset role;

-- A report captured before the visit starts reaches the server after the office moves it.
-- Each id order gets its own job so a previous report cannot supply the visit.
do $$
declare
  v_org constant uuid := '72200000-0000-4000-8000-000000000010';
  v_admin constant uuid := '72200000-0000-4000-8000-000000000001';
  v_worker constant uuid := '72200000-0000-4000-8000-000000000002';
  v_other_org constant uuid := '72200000-0000-4000-8000-000000000011';
  v_other_admin constant uuid := '72200000-0000-4000-8000-000000000004';
  v_day constant date := (now() at time zone 'Europe/Berlin')::date;
  -- Still on the capture day even when the test runs close to midnight.
  v_local constant timestamp := v_day + time '23:59:59.999999';
  v_start constant timestamptz := v_local at time zone 'Europe/Berlin';
  v_new_start constant timestamptz := (v_day + 2 + time '12:00') at time zone 'Europe/Berlin';
  v_move constant jsonb := jsonb_build_object('startAt', v_new_start, 'endAt', v_new_start + interval '1 hour');
  v_employee uuid;
  v_leaver uuid;
  v_case record;
  v_job uuid;
  v_visit uuid;
  v_series jsonb;
  v_crew jsonb;
  v_operation uuid;
  v_missed text[] := '{}';
begin
  select id into strict v_employee from public.employee_records where organization_id = v_org and user_id = v_worker;
  select id into strict v_leaver from public.employee_records
  where organization_id = v_org and user_id = '72200000-0000-4000-8000-000000000003';
  v_crew := jsonb_build_array(jsonb_build_object('employeeRecordId', v_employee));

  for v_case in
    select * from (values ('batch_rescheduled'), ('series_changed'), ('series_split'),
      ('reassigned'), ('calendar')) changes(kind)
    cross join (values (true), (false)) ids(edit_first)
    where kind <> 'calendar' or edit_first
  loop
    set local role service_role;
    insert into public.jobs (organization_id, job_number, title, created_by)
    values (v_org, concat('VO-', v_case.kind, '-', v_case.edit_first), 'Kalender verschoben', v_admin)
    returning id into v_job;

    if v_case.kind = 'reassigned' then
      -- The reporter already belongs to the job when the office hands over the visit.
      insert into public.job_assignments (organization_id, job_id, user_id, assigned_by)
      values (v_org, v_job, v_worker, v_admin);
    end if;
    v_series := case when v_case.kind in ('series_changed', 'series_split') then jsonb_build_object(
      'jobId', v_job, 'entryKind', 'job_visit', 'timeKind', 'timed', 'startsAtLocal', v_local,
      'segmentStartLocal', v_local, 'frequency', 'daily', 'interval', 1, 'durationMinutes', 60, 'occurrenceCount', 1)
    end;
    v_visit := (public.create_planning_entry_materialized(v_org, v_admin, v_series,
      jsonb_build_array(jsonb_build_object('jobId', v_job, 'entryKind', 'job_visit', 'timeKind', 'timed',
        'originalStartLocal', v_local, 'startAt', v_start, 'endAt', v_start + interval '1 hour')),
      jsonb_build_array(jsonb_build_object('occurrenceOriginalStartLocal', v_local,
        'employeeRecordId', case when v_case.kind = 'reassigned' then v_leaver else v_employee end)),
      gen_random_uuid(), '{}', 'capacity', '{}', 'qualification'))[1];

    if v_case.kind = 'batch_rescheduled' then
      perform public.batch_reschedule_planning_occurrences(v_org, v_admin, gen_random_uuid(), 'Kalender verschoben',
        jsonb_build_array(v_move || jsonb_build_object('occurrenceId', v_visit, 'expectedVersion', 1)),
        '{}', 'capacity', '{}', 'qualification');
    elsif v_series is not null then
      perform public.reschedule_planning_series(v_org, v_admin, v_visit, 1,
        case when v_case.kind = 'series_split' then 'future' else 'series' end,
        v_series || jsonb_build_object('startsAtLocal', v_new_start at time zone 'Europe/Berlin'),
        jsonb_build_array(v_move || jsonb_build_object('identityOriginalStartLocal', v_local)),
        v_crew, '{}', 'capacity', '{}', 'qualification');
    else
      if v_case.kind = 'reassigned' then
        perform public.hand_over_personnel_work(v_org, v_admin, v_leaver, v_day,
          jsonb_build_array(jsonb_build_object('jobId', v_job, 'targetEmployeeRecordId', v_employee)),
          jsonb_build_array(jsonb_build_object('jobId', v_job, 'capacityFingerprint', 'capacity',
            'qualificationFingerprint', 'qualification', 'visits', jsonb_build_array(jsonb_build_object(
              'occurrenceId', v_visit, 'version', 1, 'employeeRecordIds', jsonb_build_array(v_employee))))), null);
      end if;
      perform public.update_planning_occurrence(v_org, v_admin, v_visit,
        case when v_case.kind = 'reassigned' then 2 else 1 end, v_move, v_crew, '{}', 'capacity', '{}', 'qualification');
    end if;

    -- The transaction clock is fixed. Keep creation at capture, then the handover,
    -- then the move and its summary tied. Force the order by the first digit of each id.
    reset role;
    set local session_replication_role = replica;
    update public.planning_events
    set created_at = now() + case when event_type = 'reassigned'
          then interval '1 microsecond' else interval '2 microseconds' end,
        id = (case when (event_type = 'edited') = v_case.edit_first then '0' else 'f' end || substr(id::text, 2))::uuid
    where organization_id = v_org and occurrence_id = v_visit and event_type in ('edited', v_case.kind);
    set local session_replication_role = origin;
    if (select start_at from public.planning_occurrences where id = v_visit) is distinct from v_new_start then
      raise exception '% must move the visit off the capture day', v_case.kind;
    end if;
    if v_case.kind is distinct from 'calendar' and not exists (select 1 from public.planning_events
        where occurrence_id = v_visit and event_type = v_case.kind) then
      raise exception 'expected the office change to write %', v_case.kind;
    end if;

    set local role service_role;
    v_operation := gen_random_uuid();
    perform public.record_job_visit_outcome(v_org, v_worker, v_operation, v_job,
      'not_possible', null, 'customer_absent', null, now());
    if (select visit_id from public.job_visit_reports where operation_id = v_operation) is distinct from v_visit then
      v_missed := array_append(v_missed, concat(v_case.kind, ' (edit id first: ', v_case.edit_first, ')'));
    end if;
    reset role;
  end loop;

  -- Another organization's report for the same day has no visit of its own.
  set local role service_role;
  insert into public.jobs (organization_id, job_number, title, created_by)
  values (v_other_org, 'AUF-NB-2', 'Ohne Besuch', v_other_admin)
  returning id into v_job;
  insert into public.job_assignments (organization_id, job_id, user_id, assigned_by)
  values (v_other_org, v_job, v_other_admin, v_other_admin);
  v_operation := gen_random_uuid();
  perform public.record_job_visit_outcome(v_other_org, v_other_admin, v_operation, v_job,
    'not_possible', null, 'customer_absent', null, now());
  if not exists (select 1 from public.job_visit_reports where operation_id = v_operation
      and organization_id = v_other_org and job_id = v_job and visit_id is null) then
    raise exception 'another organization''s report must not pick up a moved visit on the same day';
  end if;
  reset role;

  if cardinality(v_missed) > 0 then
    raise exception 'a late report must retain the visit moved after capture regardless of event id order: %', v_missed;
  end if;
end $$;

-- Reports on no visit never group: two of job 36 are two reviews, and a
-- parking between them settles only the one received before it.
insert into public.jobs (id, organization_id, title, job_number, created_by) values
('72200000-0000-4000-8000-000000000036', '72200000-0000-4000-8000-000000000010',
 'Ohne Besuch', 'AUF-VO-16', '72200000-0000-4000-8000-000000000001');
set local session_replication_role = replica;
insert into public.job_visit_reports (id, organization_id, job_id, visit_id, reported_by, operation_id, outcome,
  open_point, captured_at, execution_version, maintenance_visit, created_at) values
('72200000-0000-4000-8000-000000000066', '72200000-0000-4000-8000-000000000010',
 '72200000-0000-4000-8000-000000000036', null, '72200000-0000-4000-8000-000000000002', gen_random_uuid(),
 'partial', 'Erste ohne Besuch', now() - interval '3 hours', 0, false, now() - interval '2 hours'),
('72200000-0000-4000-8000-000000000067', '72200000-0000-4000-8000-000000000010',
 '72200000-0000-4000-8000-000000000036', null, '72200000-0000-4000-8000-000000000002', gen_random_uuid(),
 'partial', 'Zweite ohne Besuch', now() - interval '4 hours', 0, false, now());
set local session_replication_role = origin;
set local role service_role;
do $$
begin
  if (select count(*) from jsonb_array_elements(
      public.read_manager_attention_sets('72200000-0000-4000-8000-000000000010', 50) -> 'visit_reports') entry
      where entry ->> 'job_id' = '72200000-0000-4000-8000-000000000036') is distinct from 2::bigint
  then
    raise exception 'two reports on no visit must be two reviews';
  end if;
end $$;
reset role;
set local session_replication_role = replica;
insert into public.work_blockers (organization_id, job_id, kind, state, is_legacy, created_at) values
('72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000036', 'parking', 'open', true,
 now() - interval '1 hour');
set local session_replication_role = origin;
set local role service_role;
do $$
declare
  v_entries jsonb := public.read_manager_attention_sets('72200000-0000-4000-8000-000000000010', 50) -> 'visit_reports';
begin
  if (select array_agg(entry ->> 'id') from jsonb_array_elements(v_entries) entry
      where entry ->> 'job_id' = '72200000-0000-4000-8000-000000000036')
      is distinct from array['72200000-0000-4000-8000-000000000067']
  then
    raise exception 'settling one report on no visit must leave the other open, got %', v_entries;
  end if;
end $$;
reset role;

-- One office read holds the waiting WerkFlow KI memory proposals beside the
-- open visit reviews: neither migration's set replaces the other's.
reset role;
set local session_replication_role = replica;
insert into public.ai_memory_proposals (id, organization_id, document, change, proposed_by, thread_id, call_key) values
('72200000-0000-4000-8000-000000000068', '72200000-0000-4000-8000-000000000010', 'regeln',
 jsonb_build_object('aktion', 'hinzufuegen', 'neu', 'Besuche vor 8 Uhr ankündigen'),
 '72200000-0000-4000-8000-000000000001', gen_random_uuid(), 'visit-outcome-test');
set local session_replication_role = origin;
set local role service_role;
do $$
declare
  v_sets jsonb := public.read_office_attention_sets(
    '72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000001', 50);
begin
  if not exists (select 1 from jsonb_array_elements(v_sets -> 'ai_memory_proposals') entry
      where entry ->> 'id' = '72200000-0000-4000-8000-000000000068')
    or not exists (select 1 from jsonb_array_elements(v_sets -> 'visit_reports') entry
      where entry ->> 'id' = '72200000-0000-4000-8000-000000000067')
  then
    raise exception 'the office read must hold the memory proposals and the visit reviews, got %', v_sets;
  end if;
end $$;
reset role;

-- A suspended member keeps their membership row, its role and their
-- assignment, and reports nothing: the coworker on job 20 is suspended.
reset role;
insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
select record.organization_id, record.id, 'suspended', now()
from public.employee_records record
where record.organization_id = '72200000-0000-4000-8000-000000000010'
  and record.user_id = '72200000-0000-4000-8000-000000000003';
set local role service_role;
do $$
begin
  begin
    perform public.record_job_visit_outcome('72200000-0000-4000-8000-000000000010',
      '72200000-0000-4000-8000-000000000003', gen_random_uuid(), '72200000-0000-4000-8000-000000000020',
      'partial', 'Gesperrt gemeldet', null, null, now());
    raise exception 'a suspended member must not report a visit';
  exception when others then
    if sqlerrm is distinct from 'job_visit_not_authorized' then raise; end if;
  end;
  if exists (select 1 from public.job_visit_reports
      where organization_id = '72200000-0000-4000-8000-000000000010' and open_point = 'Gesperrt gemeldet')
  then
    raise exception 'a suspended member''s report must write nothing';
  end if;
end $$;
reset role;

-- 10. A report from before the office closed the job and opened it again changes
--     nothing (werk-flow/werkflow-planning#1548). Every step of the office is dated now, so a
--     report captured an hour ago is older than all of them. Job 74 closed two hours ago.
insert into public.jobs (id, organization_id, title, job_number, created_by)
select ('72200000-0000-4000-8000-0000000000' || n)::uuid, '72200000-0000-4000-8000-000000000010',
  'Wieder geöffnet', 'AUF-VO-' || n, '72200000-0000-4000-8000-000000000001'
from generate_series(70, 77) n;
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by)
select '72200000-0000-4000-8000-000000000010', ('72200000-0000-4000-8000-0000000000' || n)::uuid,
  '72200000-0000-4000-8000-000000000002', '72200000-0000-4000-8000-000000000001'
from generate_series(70, 77) n;

create function pg_temp.move_job(p_part integer, p_states public.work_execution_state[]) returns void
language plpgsql as $$
declare
  v_job constant uuid := ('72200000-0000-4000-8000-0000000000' || p_part)::uuid;
  v_state public.work_execution_state;
begin
  foreach v_state in array p_states loop
    perform public.transition_work_execution(
      p_organization_id => '72200000-0000-4000-8000-000000000010',
      p_actor_id => '72200000-0000-4000-8000-000000000001', p_target_type => 'job', p_target_id => v_job,
      p_expected_version => (select execution_version from public.jobs where id = v_job),
      p_to_state => v_state, p_reason => 'Entscheidung des Büros');
  end loop;
end;
$$;
-- The answer to the worker's report, or its refusal, and the job after it.
create function pg_temp.report_on(
  p_part integer, p_outcome text, p_captured_at timestamptz, p_operation_id uuid default gen_random_uuid()
) returns text language plpgsql as $$
declare
  v_job constant uuid := ('72200000-0000-4000-8000-0000000000' || p_part)::uuid;
  v_answer text;
begin
  begin
    v_answer := case (public.record_job_visit_outcome(
      '72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000002', p_operation_id, v_job, p_outcome,
      case when p_outcome = 'partial' then 'Pumpe fehlt' end,
      case when p_outcome = 'not_possible' then 'no_access' end, null, p_captured_at
    ) ->> 'replayed')::boolean when true then 'replayed' else 'recorded' end;
  exception when raise_exception then v_answer := sqlerrm;
  end;
  return (select v_answer || ', ' || execution_state || ' ' || execution_version from public.jobs where id = v_job);
end;
$$;
create function pg_temp.expect(p_what text, p_actual text, p_expected text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected
  then raise exception '%: got %, expected %', p_what, coalesce(p_actual, 'nothing'), p_expected; end if;
end;
$$;
grant execute on function pg_temp.move_job(integer, public.work_execution_state[]),
  pg_temp.report_on(integer, text, timestamptz, uuid), pg_temp.expect(text, text, text) to service_role;

set local role service_role;
do $$
declare
  c_before constant timestamptz := now() - interval '1 hour';
  c_first constant uuid := '72200000-0000-4000-8000-000000001548';
begin
  -- The first report arrives in time, the others after the office closed and reopened the job.
  perform pg_temp.move_job(70, '{in_progress}');
  perform pg_temp.expect('a teilweise that arrives in time', pg_temp.report_on(70, 'partial', c_before, c_first),
    'recorded, interrupted 2');
  perform pg_temp.move_job(70, '{in_progress,execution_complete,in_progress}');
  perform pg_temp.expect('an erledigt from before the office closed and reopened the job',
    pg_temp.report_on(70, 'done', c_before), 'job_visit_office_changed, in_progress 5');
  perform pg_temp.expect('the resend of a report recorded before the office closed and reopened the job',
    pg_temp.report_on(70, 'partial', c_before, c_first), 'replayed, in_progress 5');
  perform pg_temp.move_job(76, '{in_progress,execution_complete,in_progress}');
  perform pg_temp.expect('a teilweise from before the office closed and reopened the job',
    pg_temp.report_on(76, 'partial', c_before), 'job_visit_office_changed, in_progress 3');
  perform pg_temp.move_job(77, '{in_progress,execution_complete,in_progress}');
  perform pg_temp.expect('a nicht möglich from before the office closed and reopened the job',
    pg_temp.report_on(77, 'not_possible', c_before), 'job_visit_office_changed, in_progress 3');
  if (select count(*) from public.job_visit_reports where job_id in ('72200000-0000-4000-8000-000000000070',
      '72200000-0000-4000-8000-000000000076', '72200000-0000-4000-8000-000000000077')) <> 1
  then raise exception 'a report from before the reopening must write nothing'; end if;

  perform pg_temp.move_job(71, '{in_progress,execution_complete,in_progress}');
  perform pg_temp.expect('an erledigt captured after the reopening',
    pg_temp.report_on(71, 'done', clock_timestamp()), 'recorded, execution_complete 4');

  -- The office interrupted the reopened job: the erledigt would resume and complete it.
  perform pg_temp.move_job(72, '{in_progress,execution_complete,in_progress,interrupted}');
  perform pg_temp.expect('an erledigt from before the office reopened and interrupted the job',
    pg_temp.report_on(72, 'done', c_before), 'job_visit_office_changed, interrupted 4');

  perform pg_temp.move_job(73, '{in_progress,execution_complete,in_progress,execution_complete}');
  perform pg_temp.expect('an erledigt from before a job was closed, reopened and closed again',
    pg_temp.report_on(73, 'done', c_before), 'job_visit_office_changed, execution_complete 4');
  perform pg_temp.expect('an erledigt captured after a job was closed again',
    pg_temp.report_on(73, 'done', clock_timestamp()), 'job_visit_job_closed, execution_complete 4');

  perform pg_temp.move_job(75, '{cancelled,not_started}');
  perform pg_temp.expect('an erledigt from before the office cancelled and restored the job',
    pg_temp.report_on(75, 'done', c_before), 'job_visit_office_changed, not_started 2');
  perform pg_temp.move_job(74, '{in_progress,execution_complete}');
end $$;

reset role;
set local session_replication_role = replica;
update public.work_execution_events set created_at = now() - interval '2 hours'
where job_id = '72200000-0000-4000-8000-000000000074';
set local session_replication_role = origin;
set local role service_role;
do $$
begin
  perform pg_temp.expect('an erledigt captured while the job was closed',
    pg_temp.report_on(74, 'done', now() - interval '1 hour'), 'job_visit_job_closed, execution_complete 2');
  perform pg_temp.move_job(74, '{in_progress}');
  perform pg_temp.expect('an erledigt captured while the job was closed, sent after the office reopened it',
    pg_temp.report_on(74, 'done', now() - interval '1 hour'), 'job_visit_office_changed, in_progress 3');
end $$;
reset role;

-- Older work closed by its legacy status, without an event, and handed over after the report:
-- it was closed when the worker reported.
insert into public.jobs (id, organization_id, title, job_number, status, created_by) values
('72200000-0000-4000-8000-000000000078', '72200000-0000-4000-8000-000000000010', 'Altbestand', 'AUF-VO-78', 'fertig',
 '72200000-0000-4000-8000-000000000001');
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
('72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000078',
 '72200000-0000-4000-8000-000000000002', '72200000-0000-4000-8000-000000000001');
set local session_replication_role = replica;
insert into public.work_execution_events (
  organization_id, job_id, event_type, from_state, to_state, previous_version, resulting_version,
  gate_fingerprint, created_by
) values
('72200000-0000-4000-8000-000000000010', '72200000-0000-4000-8000-000000000078', 'handed_over',
 'execution_complete', 'handed_over', 0, 1, repeat('0', 64), '72200000-0000-4000-8000-000000000001');
update public.jobs set execution_state = 'handed_over', execution_version = 1
where id = '72200000-0000-4000-8000-000000000078';
set local session_replication_role = origin;
set local role service_role;
select pg_temp.expect('an erledigt on older closed work that was handed over after it',
  pg_temp.report_on(78, 'done', now() - interval '1 hour'), 'job_visit_job_closed, handed_over 1');
reset role;

rollback;
