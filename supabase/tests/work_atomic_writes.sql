-- Editing a project, editing a job and changing an instruction list apply
-- completely or not at all (migration 20261004150000_apply_work_edits_atomically.sql).
-- A changed number is checked under the organization's number lock that the
-- creations take (migration 20261005100000_lock_work_number_edits.sql).
-- A refusal of the later step leaves the earlier step unwritten, a reference
-- of another organization is refused, and only the service role executes the
-- functions.
-- A job edit is saved only over the values its form showed
-- (migration 20271222120208_save_the_shown_job_values.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('26104150-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'work-atomic-admin@example.test', '', now(), '{}',
 '{"first_name":"Admin","last_name":"Atomic"}', now(), now()),
('26104150-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'work-atomic-employee@example.test', '', now(), '{}',
 '{"first_name":"Employee","last_name":"Atomic"}', now(), now()),
('26104150-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'work-atomic-office@example.test', '', now(), '{}',
 '{"first_name":"Office","last_name":"Atomic"}', now(), now()),
('26104150-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'work-atomic-foreign@example.test', '', now(), '{}',
 '{"first_name":"Foreign","last_name":"Atomic"}', now(), now()),
('26104150-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'work-atomic-suspended@example.test', '', now(), '{}', '{}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('26104150-0000-0000-0000-000000000010', 'Atomic work SQL',
  '26104150-0000-0000-0000-000000000001', 'ATOMWORK'),
('26104150-0000-0000-0000-000000000011', 'Foreign work SQL',
  '26104150-0000-0000-0000-000000000003', 'FOREWORK');
insert into public.organization_members (organization_id, user_id, role) values
('26104150-0000-0000-0000-000000000010', '26104150-0000-0000-0000-000000000002', 'employee'),
('26104150-0000-0000-0000-000000000010', '26104150-0000-0000-0000-000000000004', 'buero'),
('26104150-0000-0000-0000-000000000010', '26104150-0000-0000-0000-000000000005', 'buero');
insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
select organization_id, id, 'suspended', now() from public.employee_records
where organization_id = '26104150-0000-0000-0000-000000000010'
  and user_id = '26104150-0000-0000-0000-000000000005';

insert into public.clients (id, organization_id, name) values
('26104150-0000-0000-0000-000000000020', '26104150-0000-0000-0000-000000000010', 'Bestandskunde'),
('26104150-0000-0000-0000-000000000021', '26104150-0000-0000-0000-000000000010', 'Neukunde'),
('26104150-0000-0000-0000-000000000029', '26104150-0000-0000-0000-000000000011', 'Fremder Kunde');
insert into public.client_sites (id, organization_id, client_id, name) values
('26104150-0000-0000-0000-000000000030', '26104150-0000-0000-0000-000000000010',
  '26104150-0000-0000-0000-000000000020', 'Haus'),
('26104150-0000-0000-0000-000000000032', '26104150-0000-0000-0000-000000000010',
  '26104150-0000-0000-0000-000000000021', 'Neues Haus'),
('26104150-0000-0000-0000-000000000039', '26104150-0000-0000-0000-000000000011',
  '26104150-0000-0000-0000-000000000029', 'Fremdes Haus');
insert into public.client_contacts (id, organization_id, client_id, name) values
('26104150-0000-0000-0000-000000000031', '26104150-0000-0000-0000-000000000010',
  '26104150-0000-0000-0000-000000000020', 'Frau Bestand');

insert into public.projects (id, organization_id, client_id, site_id, contact_id, name, project_number, created_by)
values
('26104150-0000-0000-0000-000000000040', '26104150-0000-0000-0000-000000000010',
  '26104150-0000-0000-0000-000000000020', '26104150-0000-0000-0000-000000000030',
  '26104150-0000-0000-0000-000000000031', 'Badsanierung', 'ATOM-P-1',
  '26104150-0000-0000-0000-000000000001'),
('26104150-0000-0000-0000-000000000041', '26104150-0000-0000-0000-000000000010',
  null, null, null, 'Heizung', 'ATOM-P-2', '26104150-0000-0000-0000-000000000001'),
('26104150-0000-0000-0000-000000000049', '26104150-0000-0000-0000-000000000011',
  null, null, null, 'Fremdes Projekt', 'ATOM-P-9', '26104150-0000-0000-0000-000000000003');

insert into public.jobs (id, organization_id, project_id, client_id, site_id, job_number, title, created_by)
values
('26104150-0000-0000-0000-000000000050', '26104150-0000-0000-0000-000000000010',
  '26104150-0000-0000-0000-000000000040', '26104150-0000-0000-0000-000000000020',
  '26104150-0000-0000-0000-000000000030', 'ATOM-J-1', 'Rohinstallation',
  '26104150-0000-0000-0000-000000000001'),
('26104150-0000-0000-0000-000000000051', '26104150-0000-0000-0000-000000000010',
  null, null, null, 'ATOM-J-2', 'Wartung', '26104150-0000-0000-0000-000000000001'),
('26104150-0000-0000-0000-000000000059', '26104150-0000-0000-0000-000000000011',
  null, null, null, 'ATOM-J-9', 'Fremder Auftrag', '26104150-0000-0000-0000-000000000003');

insert into public.job_instruction_items (id, organization_id, job_id, project_id, content, sort_order, created_by)
values
('26104150-0000-0000-0000-000000000060', '26104150-0000-0000-0000-000000000010',
  '26104150-0000-0000-0000-000000000051', null, 'Erster Schritt', 0, '26104150-0000-0000-0000-000000000001'),
('26104150-0000-0000-0000-000000000061', '26104150-0000-0000-0000-000000000010',
  '26104150-0000-0000-0000-000000000051', null, 'Zweiter Schritt', 1, '26104150-0000-0000-0000-000000000001'),
('26104150-0000-0000-0000-000000000062', '26104150-0000-0000-0000-000000000010',
  '26104150-0000-0000-0000-000000000051', null, 'Dritter Schritt', 2, '26104150-0000-0000-0000-000000000001'),
('26104150-0000-0000-0000-000000000063', '26104150-0000-0000-0000-000000000010',
  null, '26104150-0000-0000-0000-000000000040', 'Projektschritt A', 0, '26104150-0000-0000-0000-000000000001'),
('26104150-0000-0000-0000-000000000064', '26104150-0000-0000-0000-000000000010',
  null, '26104150-0000-0000-0000-000000000040', 'Projektschritt B', 1, '26104150-0000-0000-0000-000000000001'),
('26104150-0000-0000-0000-000000000069', '26104150-0000-0000-0000-000000000011',
  '26104150-0000-0000-0000-000000000059', null, 'Fremder Schritt', 0, '26104150-0000-0000-0000-000000000003');

-- A later step that the database refuses: while wf_test.refuse names a table,
-- every update of that table fails, as a constraint or a trigger would.
create function public.wf_test_refuse_write() returns trigger
language plpgsql as $$
begin
  if current_setting('wf_test.refuse', true) = tg_table_name then
    raise exception 'wf_test_refused';
  end if;
  return new;
end;
$$;
create trigger wf_test_refuse_write before update on public.jobs
  for each row execute function public.wf_test_refuse_write();
create trigger wf_test_refuse_write before update on public.job_instruction_items
  for each row execute function public.wf_test_refuse_write();

-- Runs one statement and requires the named refusal.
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
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role;

-- The rows the refusals must leave untouched.
create temporary table work_before on commit drop as
select 'project' as kind, to_jsonb(project) - 'updated_at' as row_data from public.projects project
where project.organization_id = '26104150-0000-0000-0000-000000000010'
union all
select 'job', to_jsonb(job) - 'updated_at' from public.jobs job
where job.organization_id = '26104150-0000-0000-0000-000000000010'
union all
select 'item', to_jsonb(item) - 'updated_at' from public.job_instruction_items item
where item.organization_id = '26104150-0000-0000-0000-000000000010'
union all
select 'assignment', to_jsonb(assignment) - 'assigned_at' from public.job_assignments assignment
where assignment.organization_id = '26104150-0000-0000-0000-000000000010';
grant select on work_before to service_role;

create function pg_temp.assert_work_unchanged(p_label text) returns void
language plpgsql as $$
begin
  if exists (
    (select kind, row_data from work_before)
    except
    (select 'project', to_jsonb(project) - 'updated_at' from public.projects project
     where project.organization_id = '26104150-0000-0000-0000-000000000010'
     union all
     select 'job', to_jsonb(job) - 'updated_at' from public.jobs job
     where job.organization_id = '26104150-0000-0000-0000-000000000010'
     union all
     select 'item', to_jsonb(item) - 'updated_at' from public.job_instruction_items item
     where item.organization_id = '26104150-0000-0000-0000-000000000010'
     union all
     select 'assignment', to_jsonb(assignment) - 'assigned_at' from public.job_assignments assignment
     where assignment.organization_id = '26104150-0000-0000-0000-000000000010')
  ) or (select count(*) from work_before) is distinct from (
    (select count(*) from public.projects where organization_id = '26104150-0000-0000-0000-000000000010')
    + (select count(*) from public.jobs where organization_id = '26104150-0000-0000-0000-000000000010')
    + (select count(*) from public.job_instruction_items
       where organization_id = '26104150-0000-0000-0000-000000000010')
    + (select count(*) from public.job_assignments
       where organization_id = '26104150-0000-0000-0000-000000000010')
  ) then
    raise exception '% changed the work rows', p_label;
  end if;
end;
$$;
grant execute on function pg_temp.assert_work_unchanged(text) to service_role;

set local role service_role;

-- A refused first save releases its key. A repeat never writes the list again.
savepoint before_step;
do $$
declare
  org uuid := '26104150-0000-0000-0000-000000000010';
  admin_id uuid := '26104150-0000-0000-0000-000000000001';
  office uuid := '26104150-0000-0000-0000-000000000004';
  job uuid := '26104150-0000-0000-0000-000000000051';
  project uuid := '26104150-0000-0000-0000-000000000040';
  anchor_id uuid := '26104150-0000-0000-0000-000000000060';
  job_key uuid := gen_random_uuid();
  project_key uuid := gen_random_uuid();
  call_sql text := 'select public.create_instruction_item_once(%L, %L, %L, %L, %L, %L, %L)';
  job_order uuid[] := array[anchor_id, job_key, '26104150-0000-0000-0000-000000000061',
    '26104150-0000-0000-0000-000000000062'];
  project_order uuid[] := array['26104150-0000-0000-0000-000000000063',
    '26104150-0000-0000-0000-000000000064', project_key];
begin
  perform pg_temp.expect_refusal('no key',
    format(call_sql, org, office, null, job, null, 'Step', null), 'invalid_input');
  perform pg_temp.expect_refusal('two lists',
    format(call_sql, org, office, job_key, job, project, 'Step', null), 'invalid_input');
  perform pg_temp.expect_refusal('no list',
    format(call_sql, org, office, job_key, null, null, 'Step', null), 'invalid_input');
  perform pg_temp.expect_refusal('employee adding a step',
    format(call_sql, org, '26104150-0000-0000-0000-000000000002', job_key, job, null, 'Step', null), 'not_authorized');
  perform pg_temp.expect_refusal('foreign manager adding a step',
    format(call_sql, org, '26104150-0000-0000-0000-000000000003', job_key, job, null, 'Step', null), 'not_authorized');
  perform pg_temp.expect_refusal('foreign job',
    format(call_sql, org, office, job_key, '26104150-0000-0000-0000-000000000059', null, 'Step', null), 'job_not_found');
  perform pg_temp.expect_refusal('foreign project',
    format(call_sql, org, office, job_key, null, '26104150-0000-0000-0000-000000000049', 'Step', null), 'project_not_found');
  perform pg_temp.expect_refusal('foreign anchor',
    format(call_sql, org, office, job_key, job, null, 'Step', '26104150-0000-0000-0000-000000000069'), 'item_not_found');
  perform pg_temp.expect_refusal('blank project step',
    format(call_sql, org, admin_id, project_key, null, project, '  ', null), 'content_required');

  for attempt in 1..2 loop
    if public.create_instruction_item_once(org, office, job_key, job, null, 'Step', anchor_id)
        is distinct from job_key then raise exception 'job save % returned the wrong id', attempt; end if;
    if public.create_instruction_item_once(org, admin_id, project_key, null, project, 'Append', null)
        is distinct from project_key then raise exception 'project save % returned the wrong id', attempt; end if;
    if (select array_agg(id order by sort_order) from public.job_instruction_items where job_id = job)
        is distinct from job_order
      or (select array_agg(sort_order order by sort_order) from public.job_instruction_items where job_id = job)
        is distinct from array[0, 1, 2, 3]
    then raise exception 'job save % did not insert the step once after its anchor', attempt; end if;
    if (select array_agg(id order by sort_order) from public.job_instruction_items where project_id = project)
        is distinct from project_order
      or (select array_agg(sort_order order by sort_order) from public.job_instruction_items where project_id = project)
        is distinct from array[0, 1, 2]
    then raise exception 'project save % did not append the step once', attempt; end if;
    perform set_config('wf_test.refuse', 'job_instruction_items', true);
  end loop;
  perform set_config('wf_test.refuse', '', true);

  perform pg_temp.expect_refusal('changed text',
    format(call_sql, org, office, job_key, job, null, 'Other', anchor_id), 'attempt_changed');
  perform pg_temp.expect_refusal('changed anchor',
    format(call_sql, org, office, job_key, job, null, 'Step', null), 'attempt_changed');
  perform pg_temp.expect_refusal('changed job',
    format(call_sql, org, office, job_key, '26104150-0000-0000-0000-000000000050', null, 'Step', anchor_id), 'attempt_changed');
  perform pg_temp.expect_refusal('changed project',
    format(call_sql, org, admin_id, project_key, null, '26104150-0000-0000-0000-000000000041', 'Append', null), 'attempt_changed');
  perform pg_temp.expect_refusal('changed author',
    format(call_sql, org, admin_id, job_key, job, null, 'Step', anchor_id), 'attempt_changed');

  update public.job_instruction_items set content = 'Edited' where id = job_key;
  perform public.reorder_instruction_items(org, job, null, array[job_key, anchor_id] || job_order[3:]);
  if public.create_instruction_item_once(org, office, job_key, job, null, 'Step', anchor_id) is distinct from job_key
  then raise exception 'the moved step lost its id'; end if;
  if not exists (select 1 from public.job_instruction_items where id = job_key and content = 'Edited' and sort_order = 0)
  then raise exception 'the retry undid a later edit or move'; end if;

  perform public.delete_instruction_item(org, job_key);
  perform pg_temp.expect_refusal('repeat after deletion',
    format(call_sql, org, office, job_key, job, null, 'Step', anchor_id), 'item_not_found');
  if (select count(*) from public.job_instruction_items where job_id = job) is distinct from 3
  then raise exception 'the retry recreated a deleted step'; end if;
end;
$$;
rollback to before_step;

-- A project customer change whose job step is refused leaves the project unchanged.
set local wf_test.refuse = 'jobs';
select pg_temp.expect_refusal('project customer change with a refused job step', $sql$
  select public.update_project_with_jobs('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000040',
    '{"client_id": "26104150-0000-0000-0000-000000000021", "site_id": null, "contact_id": null}')
$sql$, 'wf_test_refused');
select pg_temp.assert_work_unchanged('the refused project edit');

-- A job edit whose assignment step is refused leaves the job unchanged.
set local wf_test.refuse = '';
select pg_temp.expect_refusal('job edit with a foreign assignee', $sql$
  select public.update_job_with_assignments('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000051', '26104150-0000-0000-0000-000000000001',
    '{"title": "Wartung neu", "planned_date": "2026-11-02"}', true,
    array['26104150-0000-0000-0000-000000000003'::uuid], '2026-11-02', '{}', '[]', '{}', 'fingerprint',
    null, null, false)
$sql$, 'assignment user is not an organization member');
select pg_temp.assert_work_unchanged('the refused job edit');

-- A list change whose renumbering is refused leaves the list unchanged.
set local wf_test.refuse = 'job_instruction_items';
select pg_temp.expect_refusal('reorder with a refused update', $sql$
  select public.reorder_instruction_items('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000051', null, array[
      '26104150-0000-0000-0000-000000000062', '26104150-0000-0000-0000-000000000060',
      '26104150-0000-0000-0000-000000000061']::uuid[])
$sql$, 'wf_test_refused');
select pg_temp.expect_refusal('create with a refused renumbering', $sql$
  select public.create_job_instruction_item('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000051', '26104150-0000-0000-0000-000000000001', 'Neuer Schritt',
    '26104150-0000-0000-0000-000000000060')
$sql$, 'wf_test_refused');
select pg_temp.expect_refusal('delete with a refused renumbering', $sql$
  select public.delete_instruction_item('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000060')
$sql$, 'wf_test_refused');
select pg_temp.assert_work_unchanged('the refused list changes');
set local wf_test.refuse = '';

-- Precise refusals, each before anything is written.
select pg_temp.expect_refusal('project of another organization', $sql$
  select public.update_project_with_jobs('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000049', '{"name": "Übernommen"}')
$sql$, 'project_not_found');
select pg_temp.expect_refusal('customer of another organization', $sql$
  select public.update_project_with_jobs('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000041', '{"client_id": "26104150-0000-0000-0000-000000000029"}')
$sql$, 'client_not_found');
select pg_temp.expect_refusal('site of another customer', $sql$
  select public.update_project_with_jobs('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000041',
    '{"client_id": "26104150-0000-0000-0000-000000000021", "site_id": "26104150-0000-0000-0000-000000000030"}')
$sql$, 'site_client_mismatch');
select pg_temp.expect_refusal('taken project number', $sql$
  select public.update_project_with_jobs('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000041', '{"project_number": "ATOM-P-1"}')
$sql$, 'project_number_taken');
select pg_temp.expect_refusal('blank project', $sql$
  select public.update_project_with_jobs('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000041', '{"name": " ", "description": null}')
$sql$, 'name_or_description_required');
select pg_temp.expect_refusal('project column outside the edit', $sql$
  select public.update_project_with_jobs('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000041', '{"organization_id": "26104150-0000-0000-0000-000000000011"}')
$sql$, 'invalid_input');
select pg_temp.expect_refusal('job of another organization', $sql$
  select public.update_job_with_assignments('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000059', '26104150-0000-0000-0000-000000000001',
    '{"title": "Übernommen"}', false, null, null, null, null, null, null, null, null, null)
$sql$, 'job_not_found');
select pg_temp.expect_refusal('job into a project of another organization', $sql$
  select public.update_job_with_assignments('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000051', '26104150-0000-0000-0000-000000000001',
    '{"project_id": "26104150-0000-0000-0000-000000000049", "client_id": null}',
    false, null, null, null, null, null, null, null, null, null)
$sql$, 'project_not_found');
select pg_temp.expect_refusal('job site of another organization', $sql$
  select public.update_job_with_assignments('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000051', '26104150-0000-0000-0000-000000000001',
    '{"client_id": "26104150-0000-0000-0000-000000000020", "site_id": "26104150-0000-0000-0000-000000000039"}',
    false, null, null, null, null, null, null, null, null, null)
$sql$, 'site_not_found');
select pg_temp.expect_refusal('taken job number', $sql$
  select public.update_job_with_assignments('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000051', '26104150-0000-0000-0000-000000000001',
    '{"job_number": "ATOM-J-1"}', false, null, null, null, null, null, null, null, null, null)
$sql$, 'job_number_taken');
select pg_temp.expect_refusal('job status change outside unparking', $sql$
  select public.update_job_with_assignments('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000051', '26104150-0000-0000-0000-000000000001',
    '{"status": "abgeschlossen"}', false, null, null, null, null, null, null, null, null, null)
$sql$, 'invalid_input');
select pg_temp.expect_refusal('reorder with a missing item', $sql$
  select public.reorder_instruction_items('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000051', null, array[
      '26104150-0000-0000-0000-000000000060', '26104150-0000-0000-0000-000000000061']::uuid[])
$sql$, 'invalid_reorder');
select pg_temp.expect_refusal('reorder with a foreign item', $sql$
  select public.reorder_instruction_items('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000051', null, array[
      '26104150-0000-0000-0000-000000000060', '26104150-0000-0000-0000-000000000061',
      '26104150-0000-0000-0000-000000000069']::uuid[])
$sql$, 'invalid_reorder');
select pg_temp.expect_refusal('reorder of a foreign job', $sql$
  select public.reorder_instruction_items('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000059', null, array['26104150-0000-0000-0000-000000000069']::uuid[])
$sql$, 'job_not_found');
select pg_temp.expect_refusal('create after an item of another list', $sql$
  select public.create_job_instruction_item('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000051', '26104150-0000-0000-0000-000000000001', 'Neu',
    '26104150-0000-0000-0000-000000000063')
$sql$, 'item_not_found');
select pg_temp.expect_refusal('delete of a foreign item', $sql$
  select public.delete_instruction_item('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000069')
$sql$, 'item_not_found');
select pg_temp.assert_work_unchanged('the refused calls');

-- A step somebody ticked once, or one an Arbeitsnachweis or a Voraussetzung names, stays, and the refusal says which.
create function pg_temp.expect_step_kept(p_label text, p_item_id uuid, p_refusal text) returns void
language plpgsql as $$
declare
  org constant uuid := '26104150-0000-0000-0000-000000000010';
  v_before jsonb := (select jsonb_agg(to_jsonb(item) order by item.id)
    from public.job_instruction_items item where item.organization_id = org);
begin
  perform pg_temp.expect_refusal(p_label,
    format('select public.delete_instruction_item(%L, %L)', org, p_item_id), p_refusal);
  if (select jsonb_agg(to_jsonb(item) order by item.id)
      from public.job_instruction_items item where item.organization_id = org) is distinct from v_before
  then raise exception '% changed the steps', p_label; end if;
end;
$$;
grant execute on function pg_temp.expect_step_kept(text, uuid, text) to service_role;

savepoint before_step;
do $$
declare
  org constant uuid := '26104150-0000-0000-0000-000000000010';
  office constant uuid := '26104150-0000-0000-0000-000000000004';
  list record;
  noted_id uuid;
  plain_id uuid;
  dependency public.work_dependencies;
  kept uuid[];
begin
  for list in select * from (values
    ('Auftrag', '26104150-0000-0000-0000-000000000051'::uuid, null::uuid,
      '26104150-0000-0000-0000-000000000060'::uuid, '26104150-0000-0000-0000-000000000061'::uuid),
    ('Projekt', null, '26104150-0000-0000-0000-000000000040',
      '26104150-0000-0000-0000-000000000063', '26104150-0000-0000-0000-000000000064')
  ) entry(owner, job_id, project_id, ticked_id, required_id)
  loop
    perform public.set_instruction_item_completion(org, office, list.ticked_id, 0, true);
    perform pg_temp.expect_step_kept(list.owner || ': a ticked step', list.ticked_id,
      'instruction_item_was_completed');
    perform public.set_instruction_item_completion(org, office, list.ticked_id, 1, false);
    perform pg_temp.expect_step_kept(list.owner || ': a step whose tick was taken back', list.ticked_id,
      'instruction_item_was_completed');

    dependency := public.upsert_work_dependency(org, office, null, null, list.job_id, list.project_id,
      null, null, list.required_id, null, null, 'warning');
    perform pg_temp.expect_step_kept(list.owner || ': a step named by a Voraussetzung', list.required_id,
      'instruction_item_is_referenced');
    perform public.remove_work_dependency(org, office, dependency.id, dependency.version, 'No longer needed');
    perform pg_temp.expect_step_kept(list.owner || ': a step named by a removed Voraussetzung', list.required_id,
      'instruction_item_is_referenced');

    noted_id := public.create_instruction_item_once(org, office, gen_random_uuid(), list.job_id,
      list.project_id, 'Noted', null);
    perform public.create_work_artifact_revision(
      p_organization_id => org, p_actor_id => office, p_artifact_id => gen_random_uuid(),
      p_revision_id => gen_random_uuid(), p_expected_version => null, p_job_id => list.job_id,
      p_project_id => list.project_id, p_kind => 'work_report', p_visibility => 'internal_only',
      p_captured_at => now(), p_title => 'Report',
      p_content => jsonb_build_object('performedWork', 'Done', 'instructionItemId', noted_id),
      p_corrects_revision_id => null, p_correction_reason => null, p_submit => false,
      p_submit_action_id => null);
    perform pg_temp.expect_step_kept(list.owner || ': a step named by an Arbeitsnachweis', noted_id,
      'instruction_item_is_referenced');
    perform public.set_instruction_item_completion(org, office, noted_id, 0, true);
    perform pg_temp.expect_step_kept(list.owner || ': a ticked step named by an Arbeitsnachweis', noted_id,
      'instruction_item_was_completed');

    -- Beside them, a step nobody ticked and nothing names goes, and the rest is numbered again.
    kept := (select array_agg(item.id order by item.sort_order) from public.job_instruction_items item
      where item.job_id = list.job_id or item.project_id = list.project_id);
    plain_id := public.create_instruction_item_once(org, office, gen_random_uuid(), list.job_id,
      list.project_id, 'Plain', list.ticked_id);
    perform public.delete_instruction_item(org, plain_id);
    if (select array_agg(item.id order by item.sort_order) from public.job_instruction_items item
        where item.job_id = list.job_id or item.project_id = list.project_id) is distinct from kept
      or (select array_agg(item.sort_order::bigint order by item.sort_order) from public.job_instruction_items item
        where item.job_id = list.job_id or item.project_id = list.project_id)
        is distinct from (select array_agg(place - 1 order by place) from generate_series(1::bigint, cardinality(kept)) place)
    then raise exception '%: the plain step did not go alone', list.owner; end if;
  end loop;
end;
$$;
rollback to before_step;

-- Project edits compare the fields the dialog opened with (20271222120228).
create function pg_temp.edit_project(p_changes jsonb, p_actor uuid default '26104150-0000-0000-0000-000000000001')
returns public.projects language sql as $$
  select public.update_shown_project('26104150-0000-0000-0000-000000000010', p_actor,
    '26104150-0000-0000-0000-000000000040', p_changes)
$$;
grant execute on function pg_temp.edit_project(jsonb, uuid) to service_role;

select pg_temp.expect_refusal(actor.kind || ' ' || edit.kind,
  format('select pg_temp.edit_project(%L, %L)', edit.changes, actor.id), 'not_authorized')
from (values
  ('employee', '26104150-0000-0000-0000-000000000002'),
  ('stranger', '26104150-0000-0000-0000-000000000003'),
  ('suspended office member', '26104150-0000-0000-0000-000000000005')
) actor(kind, id)
cross join (values
  ('project edit', '{"name":"North","_expected":{"name":"Badsanierung"}}'),
  ('repeated project edit', '{"name":"Badsanierung","_expected":{"name":"South"}}')
) edit(kind, changes);
select pg_temp.expect_refusal('an exact repeat for a foreign project', $sql$
  select public.update_shown_project('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000001', '26104150-0000-0000-0000-000000000049',
    '{"name":"Fremdes Projekt","_expected":{"name":"South"}}')
$sql$, 'project_not_found');

-- Even a write of the same values creates a new row version.
create function pg_temp.project_versions() returns tid[]
language sql as $$
  select array[project.ctid, job.ctid] from public.projects project
  join public.jobs job on job.project_id = project.id
  where project.id = '26104150-0000-0000-0000-000000000040'
    and job.id = '26104150-0000-0000-0000-000000000050'
$$;
grant execute on function pg_temp.project_versions() to service_role;

savepoint project_edit;
select pg_temp.expect_refusal('a repeated edit of a protected column', $sql$
  select pg_temp.edit_project('{"id":"26104150-0000-0000-0000-000000000040","_expected":{"id":null}}')
$sql$, 'invalid_input');
select pg_temp.expect_refusal('a customer change without the opened site and contact', $sql$
  select pg_temp.edit_project('{"client_id":"26104150-0000-0000-0000-000000000021",
    "site_id":null,"contact_id":null,"_expected":{"client_id":"26104150-0000-0000-0000-000000000020"}}')
$sql$, 'invalid_input');
select pg_temp.expect_refusal('a customer change alone without the opened site and contact', $sql$
  select pg_temp.edit_project('{"client_id":"26104150-0000-0000-0000-000000000021",
    "_expected":{"client_id":"26104150-0000-0000-0000-000000000020"}}')
$sql$, 'invalid_input');
select pg_temp.expect_refusal('clearing a stale name before the content check', $sql$
  select pg_temp.edit_project('{"name":"","_expected":{"name":"South"}}')
$sql$, 'project_changed');
select pg_temp.expect_refusal('a stale number before the uniqueness check', $sql$
  select pg_temp.edit_project('{"project_number":"ATOM-P-2","_expected":{"project_number":"P-0"}}')
$sql$, 'project_changed');
select pg_temp.expect_refusal('a customer change after a colleague chose a site', $sql$
  select pg_temp.edit_project('{"client_id":"26104150-0000-0000-0000-000000000021",
    "site_id":null,"contact_id":null,"_expected":{"client_id":"26104150-0000-0000-0000-000000000020",
    "site_id":null,"contact_id":"26104150-0000-0000-0000-000000000031"}}')
$sql$, 'project_changed');
select pg_temp.expect_refusal('a project edit with a list of opened values', $sql$
  select pg_temp.edit_project('{"name":"North","_expected":[]}')
$sql$, 'invalid_input');
select pg_temp.expect_refusal('a site edit without its opened site', $sql$
  select pg_temp.edit_project('{"site_id":null,"_expected":{"client_id":"26104150-0000-0000-0000-000000000020"}}')
$sql$, 'invalid_input');
select pg_temp.expect_refusal('a project edit with an unrelated opened value', $sql$
  select pg_temp.edit_project('{"name":"North","_expected":{"name":"Badsanierung","description":null}}')
$sql$, 'invalid_input');
select pg_temp.assert_work_unchanged('a refused project edit with opened values');

do $$
declare
  v_project public.projects;
  v_versions tid[];
  v_name constant jsonb := '{"name":"North","_expected":{"name":"Badsanierung"}}';
  v_customer constant jsonb := '{"client_id":"26104150-0000-0000-0000-000000000021",
    "site_id":null,"contact_id":null,"_expected":{"client_id":"26104150-0000-0000-0000-000000000020",
    "site_id":null,"contact_id":"26104150-0000-0000-0000-000000000031"}}';
begin
  -- A colleague clears the site without sending opening values.
  perform pg_temp.edit_project('{"site_id":null}');
  v_project := pg_temp.edit_project(v_name);
  if v_project.name is distinct from 'North' or v_project.site_id is not null then
    raise exception 'the project name did not save or restored the cleared site';
  end if;
  v_versions := pg_temp.project_versions();
  if pg_temp.edit_project(v_name) is distinct from v_project then
    raise exception 'a repeated name edit did not return the saved project';
  end if;
  if v_versions is null or pg_temp.project_versions() is distinct from v_versions then
    raise exception 'a repeated name edit wrote the project or its job';
  end if;

  perform pg_temp.expect_refusal('a stale name together with a customer change', $sql$
    select pg_temp.edit_project('{"name":"South","client_id":"26104150-0000-0000-0000-000000000021",
      "site_id":null,"contact_id":null,"_expected":{"name":"Badsanierung",
      "client_id":"26104150-0000-0000-0000-000000000020","site_id":null,
      "contact_id":"26104150-0000-0000-0000-000000000031"}}')
  $sql$, 'project_changed');
  if pg_temp.project_versions() is distinct from v_versions then
    raise exception 'a stale name changed the project or its job';
  end if;

  v_project := pg_temp.edit_project('{"name":" North ","_expected":{"name":"North"}}');
  if v_project.name is distinct from ' North ' then
    raise exception 'a name edit of only outer blanks was mistaken for a repeated save';
  end if;
  v_project := pg_temp.edit_project(v_customer);
  if v_project.client_id is distinct from '26104150-0000-0000-0000-000000000021'
    or v_project.site_id is not null or v_project.contact_id is not null then
    raise exception 'the project customer edit with opened values did not save';
  end if;
  v_versions := pg_temp.project_versions();
  if pg_temp.edit_project(v_customer) is distinct from v_project then
    raise exception 'a repeated customer edit did not return the saved project';
  end if;
  if v_versions is null or pg_temp.project_versions() is distinct from v_versions then
    raise exception 'a repeated customer edit wrote the project or its job';
  end if;
  -- A colleague chooses a site of the new customer. The same edit now differs from what is stored.
  perform pg_temp.edit_project('{"site_id":"26104150-0000-0000-0000-000000000032"}');
  v_versions := pg_temp.project_versions();
  perform pg_temp.expect_refusal('a customer edit without a site after a colleague chose one',
    format('select pg_temp.edit_project(%L)', v_customer), 'project_changed');
  perform pg_temp.expect_refusal('an unassigned customer without opened values after a colleague chose a site',
    'select pg_temp.edit_project(''{"client_id":null}'')', 'site_requires_client');
  if v_versions is null or pg_temp.project_versions() is distinct from v_versions then
    raise exception 'a refused customer edit removed the site chosen since';
  end if;
  -- A colleague restores the previous customer without its contact. The repeat is no longer one.
  perform pg_temp.edit_project(
    '{"client_id":"26104150-0000-0000-0000-000000000020","site_id":null,"contact_id":null}');
  perform pg_temp.expect_refusal('a repeated customer edit after a colleague restored the previous customer',
    format('select pg_temp.edit_project(%L)', v_customer), 'project_changed');
  perform pg_temp.edit_project('{"client_id":"26104150-0000-0000-0000-000000000021"}');
end;
$$;
select pg_temp.expect_refusal('a site edit after the project customer changed', $sql$
  select pg_temp.edit_project('{"site_id":"26104150-0000-0000-0000-000000000030",
    "_expected":{"site_id":null,"client_id":"26104150-0000-0000-0000-000000000020"}}')
$sql$, 'project_changed');
rollback to savepoint project_edit;

-- The success paths.
do $$
declare
  v_project public.projects;
  v_job public.jobs;
  v_item_id uuid;
begin
  v_project := public.update_project_with_jobs('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000040',
    '{"client_id": "26104150-0000-0000-0000-000000000021", "site_id": null, "contact_id": null}');
  if v_project.client_id is distinct from '26104150-0000-0000-0000-000000000021' or v_project.site_id is not null then
    raise exception 'the project customer change did not apply';
  end if;
  if exists (
    select 1 from public.jobs job
    where job.project_id = '26104150-0000-0000-0000-000000000040'
      and (job.client_id <> '26104150-0000-0000-0000-000000000021' or job.site_id is not null)
  ) then
    raise exception 'the project jobs kept the previous customer';
  end if;

  v_job := public.update_job_with_assignments('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000051', '26104150-0000-0000-0000-000000000001',
    '{"title": "Wartung neu", "planned_date": "2026-11-02"}', true,
    array['26104150-0000-0000-0000-000000000002'::uuid], '2026-11-02', '{}', '[]', '{}', 'fingerprint',
    null, null, true);
  if v_job.title is distinct from 'Wartung neu' or v_job.planned_date is distinct from '2026-11-02' then
    raise exception 'the job edit did not apply';
  end if;
  if not exists (
    select 1 from public.job_assignments assignment
    where assignment.job_id = '26104150-0000-0000-0000-000000000051'
      and assignment.user_id = '26104150-0000-0000-0000-000000000002'
  ) or not exists (
    select 1 from public.job_qualification_assessments assessment
    where assessment.job_id = '26104150-0000-0000-0000-000000000051'
  ) then
    raise exception 'the job edit did not replace the assignments with their assessment';
  end if;
  if not exists (
    select 1 from public.planning_occurrences occurrence
    where occurrence.legacy_source_job_id = '26104150-0000-0000-0000-000000000051'
  ) then
    raise exception 'the job edit did not reach the planning projection';
  end if;

  perform public.reorder_instruction_items('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000051', null, array[
      '26104150-0000-0000-0000-000000000062', '26104150-0000-0000-0000-000000000060',
      '26104150-0000-0000-0000-000000000061']::uuid[]);
  v_item_id := public.create_job_instruction_item('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000051', '26104150-0000-0000-0000-000000000001', 'Neuer Schritt',
    '26104150-0000-0000-0000-000000000062');
  perform public.delete_instruction_item('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000060');
  if (
    select array_agg(item.id order by item.sort_order) from public.job_instruction_items item
    where item.job_id = '26104150-0000-0000-0000-000000000051'
  ) is distinct from array['26104150-0000-0000-0000-000000000062'::uuid, v_item_id,
      '26104150-0000-0000-0000-000000000061'::uuid]
    or (
      select array_agg(item.sort_order order by item.sort_order) from public.job_instruction_items item
      where item.job_id = '26104150-0000-0000-0000-000000000051'
    ) is distinct from array[0, 1, 2]
  then
    raise exception 'the list changes did not leave a numbered list in the expected order';
  end if;
  if not exists (
    select 1 from public.realtime_deletions deletion
    where deletion.row_id = '26104150-0000-0000-0000-000000000060'
  ) then
    raise exception 'the item deletion was not signalled';
  end if;

  perform public.reorder_instruction_items('26104150-0000-0000-0000-000000000010', null,
    '26104150-0000-0000-0000-000000000040', array[
      '26104150-0000-0000-0000-000000000064', '26104150-0000-0000-0000-000000000063']::uuid[]);
  if (
    select sort_order from public.job_instruction_items where id = '26104150-0000-0000-0000-000000000064'
  ) is distinct from 0 then
    raise exception 'the project list was not reordered';
  end if;
  if (select sort_order from public.job_instruction_items where id = '26104150-0000-0000-0000-000000000069') is distinct from 0
  then
    raise exception 'a list change reached another organization';
  end if;
end;
$$;

-- An edit that names a new number holds the organization's number lock, which
-- the creations take before their check; an unchanged number takes no lock.
create function pg_temp.holds_number_lock(p_kind text) returns boolean
language sql as $$
  select exists (
    select 1 from pg_catalog.pg_locks lock
    cross join lateral (
      select hashtextextended(p_kind || ':26104150-0000-0000-0000-000000000010', 0) as key
    ) number_lock
    where lock.locktype = 'advisory' and lock.pid = pg_backend_pid() and lock.objsubid = 1
      and lock.classid = ((number_lock.key >> 32) & 4294967295)::oid
      and lock.objid = (number_lock.key & 4294967295)::oid
  )
$$;
grant execute on function pg_temp.holds_number_lock(text) to service_role;

savepoint number_lock;
select public.update_job_with_assignments('26104150-0000-0000-0000-000000000010',
  '26104150-0000-0000-0000-000000000051', '26104150-0000-0000-0000-000000000001',
  '{"job_number": "ATOM-J-2", "title": "Wartung gleich"}', false,
  null, null, null, null, null, null, null, null, null);
select public.update_project_with_jobs('26104150-0000-0000-0000-000000000010',
  '26104150-0000-0000-0000-000000000041', '{"project_number": "ATOM-P-2", "name": "Heizung gleich"}');
do $$
begin
  if pg_temp.holds_number_lock('job_number') or pg_temp.holds_number_lock('project_number') then
    raise exception 'an edit with an unchanged number took the number lock';
  end if;
end;
$$;
select public.update_job_with_assignments('26104150-0000-0000-0000-000000000010',
  '26104150-0000-0000-0000-000000000051', '26104150-0000-0000-0000-000000000001',
  '{"job_number": "ATOM-J-3"}', false, null, null, null, null, null, null, null, null, null);
select public.update_project_with_jobs('26104150-0000-0000-0000-000000000010',
  '26104150-0000-0000-0000-000000000041', '{"project_number": "ATOM-P-3"}');
do $$
begin
  if not pg_temp.holds_number_lock('job_number') then
    raise exception 'a job number change did not take the job number lock';
  end if;
  if not pg_temp.holds_number_lock('project_number') then
    raise exception 'a project number change did not take the project number lock';
  end if;
end;
$$;
rollback to savepoint number_lock;

-- An edit carries the values its form opened with (20271222120208): a colleague's change of
-- another field stays, a change of the same field refuses the whole edit, and the same save
-- sent again writes nothing.
insert into public.jobs (id, organization_id, job_number, title, description, location, planned_time, created_by)
values ('26104150-0000-0000-0000-000000000052', '26104150-0000-0000-0000-000000000010', 'ATOM-J-4',
  'Therme tauschen', 'Schlüssel beim Nachbarn', ' Hof ', '08:00:30', '26104150-0000-0000-0000-000000000001');
-- p_team null keeps the team.
create function pg_temp.edit_job(p_changes jsonb, p_team uuid[] default null) returns public.jobs
language sql as $$
  select public.update_job_with_assignments('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000052', '26104150-0000-0000-0000-000000000001', p_changes,
    p_team is not null, p_team, current_date, '{}', '[]', '{}', 'fingerprint', null, null, true);
$$;
create function pg_temp.edited_team() returns uuid[] language sql as $$
  select coalesce(array_agg(user_id order by user_id), '{}') from public.job_assignments
  where job_id = '26104150-0000-0000-0000-000000000052';
$$;
do $$
declare
  v_job public.jobs;
begin
  -- A colleague adds a warning while the form is open.
  perform pg_temp.edit_job('{"description": "Achtung, Hund im Hof"}');
  v_job := pg_temp.edit_job('{"title": "Therme erneuern", "_expected": {"title": "Therme tauschen"}}');
  if v_job.title is distinct from 'Therme erneuern' or v_job.description is distinct from 'Achtung, Hund im Hof'
  then raise exception 'a title edit did not save, or took back a colleague''s warning: %', v_job; end if;

  -- The answer was lost: the same save again finds its own values. Any write of the job would fail here.
  perform set_config('wf_test.refuse', 'jobs', true);
  if pg_temp.edit_job('{"title": "Therme erneuern", "_expected": {"title": "Therme tauschen"}}')
    is distinct from v_job
  then raise exception 'the same save sent again did not answer with the saved job'; end if;
  perform set_config('wf_test.refuse', '', true);

  -- The same field changed meanwhile: nothing of the edit is written, its other fields included.
  begin
    perform pg_temp.edit_job('{"description": "Schlüssel im Büro", "priority": "hoch",
      "_expected": {"description": "Schlüssel beim Nachbarn", "priority": "mittel"}}');
    raise exception 'a description edit over a colleague''s warning was accepted';
  exception when raise_exception then
    if sqlerrm <> 'job_changed' then raise; end if;
  end;
  if (select job from public.jobs job where job.id = v_job.id) is distinct from v_job
  then raise exception 'a refused edit changed the job'; end if;

  -- How a value is stored refuses no edit: blanks do not count, and a form shows a time to the minute.
  v_job := pg_temp.edit_job('{"location": "Keller", "source_number": "ALT-7", "planned_time": "09:00",
    "_expected": {"location": "Hof", "source_number": "", "planned_time": "08:00"}}');
  if v_job.location is distinct from 'Keller' or v_job.planned_time is distinct from '09:00'
  then raise exception 'an edit was not saved over an untrimmed text, an empty one and a time with seconds: %', v_job; end if;
end;
$$;

-- The team is one value without an order.
do $$
declare
  v_admin constant uuid := '26104150-0000-0000-0000-000000000001';
  v_employee constant uuid := '26104150-0000-0000-0000-000000000002';
  v_assessments integer;
  v_date constant text := current_date + 30;
begin
  perform pg_temp.edit_job('{"_expected": {"selected_user_ids": []}}', array[v_employee]);
  if pg_temp.edited_team() is distinct from array[v_employee]
  then raise exception 'a team edit did not save: %', pg_temp.edited_team(); end if;
  select count(*) into v_assessments from public.job_qualification_assessments
  where job_id = '26104150-0000-0000-0000-000000000052';
  perform pg_temp.edit_job('{"_expected": {"selected_user_ids": []}}', array[v_employee]);
  if (select count(*) from public.job_qualification_assessments
      where job_id = '26104150-0000-0000-0000-000000000052') is distinct from v_assessments
  then raise exception 'the same team sent again recorded a second assessment'; end if;

  -- A colleague assigns the Admin while the form is open.
  perform pg_temp.edit_job('{}', array[v_employee, v_admin]);
  begin
    perform pg_temp.edit_job(jsonb_build_object('_expected',
      jsonb_build_object('selected_user_ids', array[v_employee])), '{}');
    raise exception 'a team edit over a colleague''s assignment was accepted';
  exception when raise_exception then
    if sqlerrm <> 'job_changed' then raise; end if;
  end;
  -- A new date names the team the server read: somebody assigned since then stays on the job.
  begin
    perform pg_temp.edit_job(jsonb_build_object('planned_date', v_date, '_expected',
      jsonb_build_object('planned_date', null, 'selected_user_ids', array[v_employee])), array[v_employee]);
    raise exception 'a date edit over a colleague''s assignment was accepted';
  exception when raise_exception then
    if sqlerrm <> 'job_changed' then raise; end if;
  end;
  if pg_temp.edited_team() is distinct from array[v_admin, v_employee]
  then raise exception 'a refused edit changed the team: %', pg_temp.edited_team(); end if;
  if (pg_temp.edit_job(jsonb_build_object('planned_date', v_date, '_expected',
      jsonb_build_object('planned_date', null, 'selected_user_ids', array[v_employee, v_admin])),
      array[v_admin])).planned_date is distinct from v_date::date
    or pg_temp.edited_team() is distinct from array[v_admin]
  then raise exception 'an edit of the date and the team did not save: %', pg_temp.edited_team(); end if;
end;
$$;

-- What the server derives needs no opened value: a changed customer clears the Einsatzort.
do $$
declare
  v_job public.jobs;
begin
  perform pg_temp.edit_job('{"client_id": "26104150-0000-0000-0000-000000000020",
    "site_id": "26104150-0000-0000-0000-000000000030"}');
  v_job := pg_temp.edit_job('{"client_id": "26104150-0000-0000-0000-000000000021", "site_id": null,
    "contact_id": null, "status": "nicht_bearbeitet",
    "_expected": {"client_id": "26104150-0000-0000-0000-000000000020"}}');
  if v_job.client_id is distinct from '26104150-0000-0000-0000-000000000021' or v_job.site_id is not null
  then raise exception 'a customer edit did not save, or kept the previous Einsatzort: %', v_job; end if;
end;
$$;

-- An edit of the customer or the project also names the other one: both saved at the same moment do not both pass.
select pg_temp.expect_refusal('a project edit over a customer somebody chose meanwhile', $sql$
  select pg_temp.edit_job('{"project_id": "26104150-0000-0000-0000-000000000041", "_expected":
    {"project_id": null, "client_id": "26104150-0000-0000-0000-000000000020"}}')
$sql$, 'job_changed');
do $$
declare
  v_job public.jobs;
begin
  v_job := pg_temp.edit_job('{"client_id": null, "site_id": null, "contact_id": null, "_expected":
    {"client_id": "26104150-0000-0000-0000-000000000021", "project_id": null}}');
  if v_job.client_id is not null then raise exception 'the customer stayed on the job: %', v_job; end if;
  v_job := pg_temp.edit_job('{"project_id": "26104150-0000-0000-0000-000000000041", "_expected":
    {"project_id": null, "client_id": null}}');
  if v_job.project_id is distinct from '26104150-0000-0000-0000-000000000041' then
    raise exception 'the job did not move into the project: %', v_job;
  end if;
end;
$$;
select pg_temp.expect_refusal('a customer edit over a project somebody chose meanwhile', $sql$
  select pg_temp.edit_job('{"client_id": "26104150-0000-0000-0000-000000000020", "_expected":
    {"client_id": null, "project_id": null}}')
$sql$, 'job_changed');

select pg_temp.expect_refusal('an edit that names no opened value for a changed field', $sql$
  select pg_temp.edit_job('{"title": "Neu", "location": "Dach", "_expected": {"title": "Therme erneuern"}}')
$sql$, 'invalid_input');
select pg_temp.expect_refusal('a team edit that names no opened team', $sql$
  select pg_temp.edit_job('{"_expected": {}}', '{}')
$sql$, 'invalid_input');
select pg_temp.expect_refusal('an edit of another organization''s job with its opened value', $sql$
  select public.update_job_with_assignments('26104150-0000-0000-0000-000000000010',
    '26104150-0000-0000-0000-000000000059', '26104150-0000-0000-0000-000000000001',
    '{"title": "Übernommen", "_expected": {"title": "Fremder Auftrag"}}',
    false, null, null, null, null, null, null, null, null, null)
$sql$, 'job_not_found');

reset role;

-- Only the service role executes the functions; nobody executes the steps.
do $$
declare
  v_function text;
  v_role text;
begin
  foreach v_function in array array[
    'public.update_project_with_jobs(uuid, uuid, jsonb)',
    'public.update_shown_project(uuid, uuid, uuid, jsonb)',
    'public.update_job_with_assignments(uuid, uuid, uuid, jsonb, boolean, uuid[], date, uuid[], jsonb, jsonb, text, text, uuid, boolean)',
    'public.reorder_instruction_items(uuid, uuid, uuid, uuid[])',
    'public.create_job_instruction_item(uuid, uuid, uuid, text, uuid)',
    'public.create_instruction_item_once(uuid, uuid, uuid, uuid, uuid, text, uuid)',
    'public.delete_instruction_item(uuid, uuid)'
  ] loop
    if not has_function_privilege('service_role', v_function, 'execute') then
      raise exception '% lost its service_role grant', v_function;
    end if;
    foreach v_role in array array['anon', 'authenticated'] loop
      if has_function_privilege(v_role, v_function, 'execute') then
        raise exception '% is executable by %', v_function, v_role;
      end if;
    end loop;
  end loop;
  foreach v_function in array array[
    'app_private.assert_work_customer_references(uuid, uuid, uuid, uuid)',
    'app_private.work_edit_assignments(jsonb, text[])',
    'app_private.lock_instruction_list(uuid, uuid, uuid)',
    'app_private.write_instruction_order(uuid, uuid[])'
  ] loop
    foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
      if has_function_privilege(v_role, v_function, 'execute') then
        raise exception '% is executable by %', v_function, v_role;
      end if;
    end loop;
  end loop;
end;
$$;

rollback;

-- Two sessions submit the same draft before either has a reply. Only the setup
-- and the two saves commit. Clean up the synthetic owner even after an interrupted run.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('step_first', 'dbname=postgres user=postgres');
select dblink_connect('step_second', 'dbname=postgres user=postgres');
create temporary table step_cleanup (statement text) on commit drop;
insert into step_cleanup values ($clean$
  delete from public.organizations where id = '15450000-0000-0000-0000-000000000010';
  delete from auth.users where id = '15450000-0000-0000-0000-000000000001';
$clean$);
select dblink_exec('step_first', statement) from step_cleanup;
select dblink_exec('step_first', $setup$
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('15450000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'step-race@example.test', '', now(), '{}',
    '{"first_name":"Step","last_name":"Race"}', now(), now());
  insert into public.organizations (id, name, admin_id, unique_code)
  values ('15450000-0000-0000-0000-000000000010', 'Step race', '15450000-0000-0000-0000-000000000001', 'STEPRACE');
  insert into public.jobs (id, organization_id, job_number, title, created_by)
  values ('15450000-0000-0000-0000-000000000050', '15450000-0000-0000-0000-000000000010',
    'RACE-J-1', 'Step race', '15450000-0000-0000-0000-000000000001');
$setup$);

do $$
declare
  save_step text := $save$
    select public.create_instruction_item_once('15450000-0000-0000-0000-000000000010',
      '15450000-0000-0000-0000-000000000001', '15450000-0000-0000-0000-000000000060',
      '15450000-0000-0000-0000-000000000050', null, 'Step', null)
  $save$;
  second_pid integer;
  first_id uuid;
  second_id uuid;
begin
  perform dblink_exec('step_first', 'begin; set local role service_role');
  select id into first_id from dblink('step_first', save_step) as result(id uuid);
  select pid into second_pid from dblink('step_second', 'select pg_backend_pid()') as second(pid integer);
  perform dblink_exec('step_second', 'set role service_role');
  perform dblink_send_query('step_second', save_step);
  while cardinality(pg_blocking_pids(second_pid)) = 0 and dblink_is_busy('step_second') = 1 loop
  end loop;
  if cardinality(pg_blocking_pids(second_pid)) = 0 then
    raise exception 'the second create never waited for the first';
  end if;
  perform dblink_exec('step_first', 'commit');
  select id into second_id from dblink_get_result('step_second') as result(id uuid);
  if first_id is distinct from '15450000-0000-0000-0000-000000000060'::uuid
    or second_id is distinct from first_id
    or (select array_agg(id) from public.job_instruction_items
      where job_id = '15450000-0000-0000-0000-000000000050') is distinct from array[first_id]
  then raise exception 'concurrent saves did not return one id and leave one step'; end if;
end;
$$;
select dblink_exec('step_first', statement) from step_cleanup;
select dblink_disconnect('step_second');
select dblink_disconnect('step_first');
rollback;
