\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
set local role postgres;

-- A job that recorded time names is not deleted (werk-flow/werkflow-planning#1210,
-- migration 20271222120022_keep_a_job_that_recorded_time_names.sql). None of the
-- jobs here has a work event, so only the time keeps it: an entry moved onto the
-- job, an approved Zeitkorrektur, also one a later correction replaced, and a
-- request that waits for its decision. Decided-against and withdrawn requests keep
-- nothing, and the whole organization can still be deleted. A correction cannot name
-- a job that is gone, unless the corrected time already named it, and never a job of
-- another organization. A step that was ever ticked keeps its job or project in the same way, and so does
-- a record that names it, such as a draft Übergabe.
insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select person.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  person.email, '', now(), '{}', jsonb_build_object('first_name', person.first_name, 'last_name', 'Musterfrau'),
  now(), now()
from (values
  ('12100000-0000-4000-8000-000000000001'::uuid, 'job-time-admin@example.test', 'Erika'),
  ('12100000-0000-4000-8000-000000000002'::uuid, 'job-time-employee@example.test', 'Lena'),
  ('12100000-0000-4000-8000-000000000003'::uuid, 'job-time-foreign@example.test', 'Fremda')
) as person(id, email, first_name);
insert into public.organizations (id, name, admin_id, unique_code) values
  ('12100000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Auftragszeiten',
   '12100000-0000-4000-8000-000000000001', 'JOBTIMEA'),
  ('12100000-0000-4000-8000-000000000011', 'Hausverwaltung Lindenhof Auftragszeiten',
   '12100000-0000-4000-8000-000000000003', 'JOBTIMEB');
insert into public.organization_members (organization_id, user_id, role)
values ('12100000-0000-4000-8000-000000000010', '12100000-0000-4000-8000-000000000002', 'employee');
update public.employee_records set entry_date = '2026-06-01'
where organization_id = '12100000-0000-4000-8000-000000000010';

create temporary table test_jobs (name text primary key, id uuid not null default gen_random_uuid()) on commit drop;
insert into test_jobs (name) values ('no time'), ('entry'), ('approved'), ('replaced'), ('replacing'),
  ('waiting'), ('without hyphens'), ('clarify'), ('revised'), ('rejected'), ('withdrawn'), ('gone'), ('ticked'), ('handover'), ('foreign');
insert into public.jobs (id, organization_id, title, created_by)
select id,
  case when name = 'foreign' then '12100000-0000-4000-8000-000000000011'::uuid
    else '12100000-0000-4000-8000-000000000010'::uuid end,
  name,
  case when name = 'foreign' then '12100000-0000-4000-8000-000000000003'::uuid
    else '12100000-0000-4000-8000-000000000001'::uuid end
from test_jobs;

create function pg_temp.job(p_name text) returns text language sql stable as $$
  select id::text from test_jobs where name = p_name;
$$;

create function pg_temp.fence() returns jsonb language sql stable as $$
  select jsonb_build_object('timelineRevision', coalesce((select revision from public.time_timeline_revisions
    where organization_id = '12100000-0000-4000-8000-000000000010'), 0));
$$;

-- Three hours of the employee's work on the job, on one day in July 2026. The job id is text, as in the JSON.
create function pg_temp.day(p_day integer, p_job text) returns jsonb language sql stable as $$
  select jsonb_build_object('schemaVersion', 1, 'facts', jsonb_agg(jsonb_build_object(
    'factId', gen_random_uuid(), 'employeeRecordId', employee.id, 'userId', employee.user_id,
    'entryType', fact.entry_type, 'timestamp', format('2026-07-%sT%s:00:00.000Z', p_day, fact.hour),
    'jobId', fact.job, 'isManual', true)))
  from public.employee_records employee,
    (values ('clock_in', '07', p_job), ('clock_out', '10', null)) fact(entry_type, hour, job)
  where employee.organization_id = '12100000-0000-4000-8000-000000000010'
    and employee.user_id = '12100000-0000-4000-8000-000000000002';
$$;

-- The employee asks for that day, as an addition or as a change of an applied correction.
create function pg_temp.file(p_day integer, p_job text, p_replaces uuid default null) returns uuid
language sql as $$
  select (public.create_time_correction_request(
    '12100000-0000-4000-8000-000000000010', employee.id, employee.user_id, gen_random_uuid(),
    case when p_replaces is null then 'add' else 'edit' end, 'Nachgetragen',
    repeat(md5(gen_random_uuid()::text), 2), repeat(md5(gen_random_uuid()::text), 2),
    coalesce((select applied_snapshot from public.time_correction_applications where request_id = p_replaces),
      '{"schemaVersion":1,"facts":[]}'),
    pg_temp.day(p_day, p_job),
    coalesce((select jsonb_build_array(jsonb_build_object('kind', 'correction_application', 'id', id,
      'version', source_fingerprint)) from public.time_correction_applications where request_id = p_replaces), '[]'),
    pg_temp.fence()) ->> 'requestId')::uuid
  from public.employee_records employee
  where employee.organization_id = '12100000-0000-4000-8000-000000000010'
    and employee.user_id = '12100000-0000-4000-8000-000000000002';
$$;

create function pg_temp.decide(p_request uuid, p_decision text) returns uuid language sql as $$
  select (public.decide_time_correction(p_request, '12100000-0000-4000-8000-000000000001', gen_random_uuid(), 1,
    p_decision, case when p_decision <> 'approve' then 'Bitte prüfen' end, pg_temp.fence()) ->> 'requestId')::uuid;
$$;

create function pg_temp.expect_refusal(p_label text, p_statement text, p_refusal text) returns void
language plpgsql as $$
begin
  begin
    execute p_statement;
  exception when others then
    if sqlerrm is distinct from p_refusal then
      raise exception '% refused with % instead of %', p_label, sqlerrm, p_refusal;
    end if;
    return;
  end;
  raise exception '% was not refused', p_label;
end;
$$;

create function pg_temp.expect_kept(p_name text) returns void language plpgsql as $$
begin
  perform pg_temp.expect_refusal(format('deleting the job „%s“', p_name),
    format('delete from public.jobs where id = %L', pg_temp.job(p_name)), 'work_with_history_cannot_be_deleted');
end;
$$;

create function pg_temp.expect_deleted(p_name text) returns void language plpgsql as $$
begin
  delete from public.jobs where id = pg_temp.job(p_name)::uuid;
  if not found then raise exception 'the job „%“ was not there to delete', p_name; end if;
end;
$$;

grant select on test_jobs to service_role;
grant execute on all functions in schema pg_temp to service_role;
set local role service_role;

do $$
declare
  c_admin constant uuid := '12100000-0000-4000-8000-000000000001';
  c_org constant uuid := '12100000-0000-4000-8000-000000000010';
  c_employee constant uuid := '12100000-0000-4000-8000-000000000002';
  v_entry uuid;
  v_first uuid;
  v_request uuid;
begin
  -- A manual entry without a job, then moved onto one.
  insert into public.time_entries (user_id, organization_id, entry_type, timestamp, is_manual, status)
  values (c_employee, c_org, 'clock_in', '2026-07-01T07:00:00Z', true, 'approved') returning id into v_entry;
  insert into public.time_entries (user_id, organization_id, entry_type, timestamp, is_manual, status)
  values (c_employee, c_org, 'clock_out', '2026-07-01T10:00:00Z', true, 'approved');
  perform public.save_time_entry_block(c_admin, c_org, c_employee, (pg_temp.fence() ->> 'timelineRevision')::bigint,
    (select jsonb_build_array(jsonb_build_object('id', id, 'updated_at', updated_at))
      from public.time_entries where id = v_entry),
    jsonb_build_array(jsonb_build_object('id', v_entry, 'job_id', pg_temp.job('entry'))), '[]', '{}');
  if (select job_id from public.time_entries where id = v_entry) is distinct from pg_temp.job('entry')::uuid
  then raise exception 'the entry was not moved onto the job'; end if;

  perform pg_temp.decide(pg_temp.file(10, pg_temp.job('approved')), 'approve');

  -- The second correction moves the day to another job. Both stay named by an approved correction.
  v_first := pg_temp.decide(pg_temp.file(13, pg_temp.job('replaced')), 'approve');
  v_request := pg_temp.decide(pg_temp.file(13, pg_temp.job('replacing'), v_first), 'approve');
  if not exists (
    select 1 from public.time_correction_applications replacing
    join public.time_correction_applications replaced on replaced.id = replacing.previous_application_id
    where replacing.request_id = v_request and replaced.request_id = v_first
  ) then raise exception 'the second correction did not replace the first'; end if;

  perform pg_temp.file(14, pg_temp.job('waiting'));
  -- The same id in another spelling a uuid allows names the same job.
  perform pg_temp.file(18, upper(replace(pg_temp.job('without hyphens'), '-', '')));

  -- Sent back, then sent again with another job: only the current revision counts.
  v_request := pg_temp.decide(pg_temp.file(15, pg_temp.job('clarify')), 'clarify');
  perform pg_temp.expect_kept('clarify');
  perform public.revise_time_correction_request(v_request, c_employee, gen_random_uuid(), 1, 'Anderer Auftrag',
    repeat(md5(gen_random_uuid()::text), 2), repeat(md5(gen_random_uuid()::text), 2),
    '{"schemaVersion":1,"facts":[]}', pg_temp.day(15, pg_temp.job('revised')), '[]');

  perform pg_temp.decide(pg_temp.file(16, pg_temp.job('rejected')), 'reject');
  perform public.withdraw_time_correction(pg_temp.file(17, pg_temp.job('withdrawn')), c_employee, gen_random_uuid());

  if exists (select 1 from public.work_execution_events event join test_jobs on test_jobs.id = event.job_id)
  then raise exception 'a job has a work event, so its time alone does not keep it'; end if;
end;
$$;

select pg_temp.expect_kept(name)
from unnest(array['entry', 'approved', 'replaced', 'replacing', 'waiting', 'without hyphens', 'revised']) name;
select pg_temp.expect_deleted(name) from unnest(array['no time', 'clarify', 'rejected', 'withdrawn']) name;

-- Taking the tick back keeps its history. The delete actions read this message
-- (isWorkHistoryRefusal in lib/jobs/write-refusals.ts).
do $$
declare
  c_admin constant uuid := '12100000-0000-4000-8000-000000000001';
  c_org constant uuid := '12100000-0000-4000-8000-000000000010';
  v_project uuid;
  v_step uuid;
begin
  insert into public.projects (organization_id, project_number, name, created_by)
  values (c_org, 'P-2026-901', 'Projekt mit erledigtem Schritt', c_admin) returning id into v_project;
  insert into public.job_instruction_items (organization_id, job_id, content, created_by)
  values (c_org, pg_temp.job('ticked')::uuid, 'Ventil prüfen', c_admin) returning id into v_step;
  perform public.set_instruction_item_completion(c_org, c_admin, v_step, 0, true);
  perform public.set_instruction_item_completion(c_org, c_admin, v_step, 1, false);
  insert into public.job_instruction_items (organization_id, project_id, content, created_by)
  values (c_org, v_project, 'Ventil prüfen', c_admin) returning id into v_step;
  perform public.set_instruction_item_completion(c_org, c_admin, v_step, 0, true);
  perform pg_temp.expect_refusal('deleting a job with a ticked step',
    format('delete from public.jobs where id = %L', pg_temp.job('ticked')), 'planning history is append-only');
  perform pg_temp.expect_refusal('deleting a project with a ticked step',
    format('delete from public.projects where id = %L', v_project), 'planning history is append-only');
end;
$$;

-- Nothing but a draft Übergabe names this work. The delete actions read how the message begins.
do $$
declare
  c_admin constant uuid := '12100000-0000-4000-8000-000000000001';
  c_org constant uuid := '12100000-0000-4000-8000-000000000010';
  v_project uuid;
begin
  insert into public.projects (organization_id, project_number, name, created_by)
  values (c_org, 'P-2026-902', 'Projekt mit Übergabe', c_admin) returning id into v_project;
  perform set_config('app.work_handover_write', 'true', true);
  insert into public.work_handover_packages (id, organization_id, job_id, project_id, created_by, updated_by)
  values (gen_random_uuid(), c_org, pg_temp.job('handover')::uuid, null, c_admin, c_admin),
    (gen_random_uuid(), c_org, null, v_project, c_admin, c_admin);
  perform set_config('app.work_handover_write', '', true);
  perform pg_temp.expect_refusal('deleting a job with a draft Übergabe',
    format('delete from public.jobs where id = %L', pg_temp.job('handover')),
    'update or delete on table "jobs" violates foreign key constraint "work_handover_packages_job_id_fkey" on table "work_handover_packages"');
  perform pg_temp.expect_refusal('deleting a project with a draft Übergabe',
    format('delete from public.projects where id = %L', v_project),
    'update or delete on table "projects" violates foreign key constraint "work_handover_packages_project_id_fkey" on table "work_handover_packages"');
end;
$$;

select pg_temp.expect_refusal('a correction for a deleted job',
  'select pg_temp.file(20, pg_temp.job(''no time''))', 'time_correction_stale_source');
select pg_temp.expect_refusal('a correction for another organization''s job',
  'select pg_temp.file(20, pg_temp.job(''foreign''))', 'time_correction_stale_source');

-- An approved correction names a job that first belongs to another organization and then is gone, as
-- deletions left it before this rule. The same change of that time is refused, then accepted.
create temporary table gone_correction on commit drop as
select pg_temp.decide(pg_temp.file(21, pg_temp.job('gone')), 'approve') as id;
reset role;
set local session_replication_role = replica;
update public.jobs set organization_id = '12100000-0000-4000-8000-000000000011'
where id = pg_temp.job('gone')::uuid;
set local session_replication_role = origin;
set local role service_role;
select pg_temp.expect_refusal('another organization''s job that the corrected time names',
  format('select pg_temp.file(21, pg_temp.job(''gone''), %L)', id), 'time_correction_stale_source')
from gone_correction;
reset role;
set local session_replication_role = replica;
delete from public.jobs where id = pg_temp.job('gone')::uuid;
set local session_replication_role = origin;
set local role service_role;
do $$
declare
  v_correction uuid := (select id from gone_correction);
begin
  if exists (select 1 from public.jobs where id = pg_temp.job('gone')::uuid)
  then raise exception 'the fixture did not remove the job'; end if;
  perform pg_temp.expect_refusal('a correction that names another deleted job',
    format('select pg_temp.file(21, pg_temp.job(''no time''), %L)', v_correction), 'time_correction_stale_source');
  if pg_temp.file(21, pg_temp.job('gone'), v_correction) is null
  then raise exception 'time of a job that is gone can no longer be corrected'; end if;
end;
$$;

-- The organization goes with its jobs and their corrections. Time entries hold it, so they go first.
reset role;
delete from public.time_entries where organization_id = '12100000-0000-4000-8000-000000000010';
delete from public.organizations where id = '12100000-0000-4000-8000-000000000010';
do $$
begin
  if exists (select 1 from public.jobs where organization_id = '12100000-0000-4000-8000-000000000010')
    or exists (select 1 from public.time_correction_requests
      where organization_id = '12100000-0000-4000-8000-000000000010')
  then raise exception 'the deleted organization left jobs or corrections'; end if;
  if not exists (select 1 from public.jobs where id = pg_temp.job('foreign')::uuid)
  then raise exception 'another organization''s job was deleted'; end if;
end;
$$;
rollback;
