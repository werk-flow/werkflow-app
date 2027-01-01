-- Maintenance writes that span several tables apply completely or not at all.
-- A plan saved with its due work (migration
-- 20261004152000_save_maintenance_plans_with_due_work.sql) and a visit
-- scheduled with its due link (migration
-- 20261004152100_schedule_maintenance_visits_atomically.sql) leave nothing
-- behind when a later step refuses, refuse a foreign organization, replay
-- without duplicates, and only the service role executes them.
-- Changed retries of schedules, exceptions and service case links are refused
-- (20271222120216_refuse_changed_maintenance_retries.sql).
-- Runs inside one transaction against the local stack and rolls back.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('26104000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated',
 'authenticated', 'atomic-service-admin@example.test', '', now(), '{}',
 '{"first_name":"Atomic","last_name":"Admin"}', now(), now()),
('26104000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated',
 'authenticated', 'atomic-service-outsider@example.test', '', now(), '{}',
 '{"first_name":"Atomic","last_name":"Outsider"}', now(), now()),
('26104000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated',
 'authenticated', 'atomic-service-employee@example.test', '', now(), '{}',
 '{"first_name":"Atomic","last_name":"Employee"}', now(), now()),
('26104000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated',
 'authenticated', 'atomic-service-office@example.test', '', now(), '{}',
 '{"first_name":"Atomic","last_name":"Office"}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('26104000-0000-0000-0000-000000000010', 'Atomic service SQL', '26104000-0000-0000-0000-000000000001', 'ATOMSRVA'),
('26104000-0000-0000-0000-000000000011', 'Atomic outsider SQL', '26104000-0000-0000-0000-000000000002', 'ATOMSRVB');

insert into public.organization_members (organization_id, user_id, role) values
('26104000-0000-0000-0000-000000000010', '26104000-0000-0000-0000-000000000003', 'employee'),
('26104000-0000-0000-0000-000000000010', '26104000-0000-0000-0000-000000000004', 'buero');

insert into public.clients (id, organization_id, name) values
('26104000-0000-0000-0000-000000000020', '26104000-0000-0000-0000-000000000010', 'Atomic Kunde');
insert into public.client_sites (id, organization_id, client_id, name, is_primary, created_by) values
('26104000-0000-0000-0000-000000000021', '26104000-0000-0000-0000-000000000010',
 '26104000-0000-0000-0000-000000000020', 'Heizraum', true, '26104000-0000-0000-0000-000000000001');
insert into public.jobs (id, organization_id, created_by, client_id, site_id, job_number, title) values
('26104000-0000-0000-0000-000000000030', '26104000-0000-0000-0000-000000000010',
 '26104000-0000-0000-0000-000000000001', '26104000-0000-0000-0000-000000000020',
 '26104000-0000-0000-0000-000000000021', 'AUF-ATOM-1', 'Wartungsbesuch'),
('26104000-0000-0000-0000-000000000031', '26104000-0000-0000-0000-000000000010',
 '26104000-0000-0000-0000-000000000001', '26104000-0000-0000-0000-000000000020',
 '26104000-0000-0000-0000-000000000021', 'AUF-ATOM-2', 'Anderer Auftrag');

set local role service_role;

-- Runs one statement and expects it to fail with the named code.
create function pg_temp.expect_refusal(p_label text, p_statement text, p_code text)
returns void language plpgsql as $$
begin
  begin
    execute p_statement;
  exception when others then
    if position(p_code in sqlerrm) = 0 then
      raise exception '%: expected %, got %', p_label, p_code, sqlerrm;
    end if;
    return;
  end;
  raise exception '%: expected %, but the statement passed', p_label, p_code;
end;
$$;

create function pg_temp.berlin_today() returns date language sql as $$
  select (timezone('Europe/Berlin', now()))::date;
$$;

create temporary table world (version_id uuid, equipment_one uuid, equipment_two uuid);

create function pg_temp.plan_payload(p_plan_id uuid, p_revision_id uuid, p_equipment_id uuid, p_status text)
returns jsonb language sql as $$
  select jsonb_build_object(
    'planId', p_plan_id, 'revisionId', p_revision_id,
    'clientId', '26104000-0000-0000-0000-000000000020',
    'siteId', '26104000-0000-0000-0000-000000000021',
    'maintenanceCoverageId', null, 'status', p_status,
    'templateVersionId', (select version_id from pg_temp.world),
    'effectiveFromDate', pg_temp.berlin_today(), 'firstDueDate', pg_temp.berlin_today() + 30,
    'intervalMonths', 6, 'dueWindowBeforeDays', 7, 'dueWindowAfterDays', 7,
    'plannedDurationMinutes', 90, 'nextDueBasis', 'planned_due_date',
    'operationalInstructions', null, 'overlapReason', null, 'reason', 'Wartungsplan angelegt',
    'equipmentIds', jsonb_build_array(p_equipment_id)
  );
$$;

create function pg_temp.visit_occurrence(p_job_id uuid) returns jsonb language sql as $$
  select jsonb_build_object(
    'jobId', p_job_id, 'entryKind', 'job_visit', 'internalType', null, 'title', null,
    'description', null, 'location', null, 'timeKind', 'timed',
    'originalStartLocal', to_char(pg_temp.berlin_today() + 7, 'YYYY-MM-DD') || 'T09:00',
    'startAt', ((pg_temp.berlin_today() + 7) + time '09:00') at time zone 'Europe/Berlin',
    'endAt', ((pg_temp.berlin_today() + 7) + time '10:30') at time zone 'Europe/Berlin',
    'startDate', null, 'endDateExclusive', null, 'dstResolution', 'exact'
  );
$$;

do $$
declare
  v_template_id uuid;
  v_version_id uuid;
  v_equipment public.installed_equipment%rowtype;
  v_second public.installed_equipment%rowtype;
begin
  v_template_id := public.create_work_template(
    '26104000-0000-0000-0000-000000000010', 'job', 'Wartung atomar', '26104000-0000-0000-0000-000000000001'
  );
  perform public.save_work_template_draft(
    p_organization_id => '26104000-0000-0000-0000-000000000010', p_template_id => v_template_id,
    p_actor_id => '26104000-0000-0000-0000-000000000001', p_name => 'Wartung atomar',
    p_items => jsonb_build_array(jsonb_build_object(
      'id', '26104000-0000-0000-0000-000000000040', 'item_kind', 'checklist', 'content', 'Anlage warten',
      'requirement_state', 'required', 'group_label', null, 'notes', null, 'sort_order', 0))
  );
  v_version_id := public.publish_work_template(
    '26104000-0000-0000-0000-000000000010', v_template_id, '26104000-0000-0000-0000-000000000001'
  );
  v_equipment := public.create_installed_equipment(
    '26104000-0000-0000-0000-000000000010', '26104000-0000-0000-0000-000000000041',
    jsonb_build_object('clientId', '26104000-0000-0000-0000-000000000020',
      'siteId', '26104000-0000-0000-0000-000000000021', 'name', 'Kessel atomar',
      'category', 'heat_generation', 'state', 'active', 'identifiers', '[]'::jsonb),
    '26104000-0000-0000-0000-000000000001', '26104000-0000-0000-0000-000000000042'
  );
  v_second := public.create_installed_equipment(
    '26104000-0000-0000-0000-000000000010', '26104000-0000-0000-0000-000000000043',
    jsonb_build_object('clientId', '26104000-0000-0000-0000-000000000020',
      'siteId', '26104000-0000-0000-0000-000000000021', 'name', 'Speicher atomar',
      'category', 'heat_generation', 'state', 'active', 'identifiers', '[]'::jsonb),
    '26104000-0000-0000-0000-000000000001', '26104000-0000-0000-0000-000000000044'
  );
  insert into pg_temp.world values (v_version_id, v_equipment.id, v_second.id);
end;
$$;

-- An active plan whose generation is refused leaves no plan, revision,
-- equipment link, history or due work.
select pg_temp.expect_refusal('create with a refused generation', format($sql$
  select public.create_maintenance_plan_with_due_work(
    '26104000-0000-0000-0000-000000000010', '26104000-0000-0000-0000-000000000050',
    '26104000-0000-0000-0000-000000000051',
    pg_temp.plan_payload('26104000-0000-0000-0000-000000000050', '26104000-0000-0000-0000-000000000051',
      %L, 'active'),
    '26104000-0000-0000-0000-000000000001', '26104000-0000-0000-0000-000000000052',
    (pg_temp.berlin_today() + interval '24 months')::date)
$sql$, (select equipment_one from pg_temp.world)), 'maintenance_generation_horizon_invalid');

do $$
begin
  if exists (select 1 from public.maintenance_plans where id = '26104000-0000-0000-0000-000000000050')
    or exists (select 1 from public.maintenance_plan_revisions where id = '26104000-0000-0000-0000-000000000051')
    or exists (select 1 from public.maintenance_plan_revision_equipment
               where maintenance_plan_revision_id = '26104000-0000-0000-0000-000000000051')
    or exists (select 1 from public.maintenance_plan_events where maintenance_plan_id = '26104000-0000-0000-0000-000000000050')
    or exists (select 1 from public.maintenance_due_work where maintenance_plan_id = '26104000-0000-0000-0000-000000000050')
  then raise exception 'a refused generation left part of the plan'; end if;
end;
$$;

-- A foreign actor and a foreign organization are refused.
select pg_temp.expect_refusal('create by a foreign actor', format($sql$
  select public.create_maintenance_plan_with_due_work(
    '26104000-0000-0000-0000-000000000010', '26104000-0000-0000-0000-000000000050',
    '26104000-0000-0000-0000-000000000051',
    pg_temp.plan_payload('26104000-0000-0000-0000-000000000050', '26104000-0000-0000-0000-000000000051',
      %L, 'active'),
    '26104000-0000-0000-0000-000000000002', '26104000-0000-0000-0000-000000000052',
    (pg_temp.berlin_today() + interval '12 months')::date)
$sql$, (select equipment_one from pg_temp.world)), 'maintenance_not_authorized');

-- The clean create applies the plan and its due work together; a replay adds nothing.
do $$
declare
  v_equipment uuid := (select equipment_one from pg_temp.world);
  v_plan public.maintenance_plans%rowtype;
  v_replay public.maintenance_plans%rowtype;
  v_due_count integer;
begin
  v_plan := public.create_maintenance_plan_with_due_work(
    '26104000-0000-0000-0000-000000000010', '26104000-0000-0000-0000-000000000050',
    '26104000-0000-0000-0000-000000000051',
    pg_temp.plan_payload('26104000-0000-0000-0000-000000000050', '26104000-0000-0000-0000-000000000051',
      v_equipment, 'active'),
    '26104000-0000-0000-0000-000000000001', '26104000-0000-0000-0000-000000000052',
    (pg_temp.berlin_today() + interval '12 months')::date
  );
  select count(*) into v_due_count from public.maintenance_due_work
  where maintenance_plan_id = v_plan.id and status = 'open';
  if v_plan.status is distinct from 'active' or v_plan.generation_through_date is null or v_due_count < 2 then
    raise exception 'a clean create did not generate the due work (% items)', v_due_count;
  end if;
  if (select array_agg(event_type::text order by event_type::text) from public.maintenance_plan_events
      where maintenance_plan_id = v_plan.id) is distinct from array['created', 'horizon_extended'] then
    raise exception 'a clean create did not append created and horizon_extended';
  end if;
  if (select count(*) from public.maintenance_due_work_events event
      join public.maintenance_due_work due on due.id = event.maintenance_due_work_id
      where due.maintenance_plan_id = v_plan.id and event.event_type = 'generated') is distinct from v_due_count then
    raise exception 'a generated due item lacks its generated event';
  end if;

  v_replay := public.create_maintenance_plan_with_due_work(
    '26104000-0000-0000-0000-000000000010', '26104000-0000-0000-0000-000000000050',
    '26104000-0000-0000-0000-000000000051',
    pg_temp.plan_payload('26104000-0000-0000-0000-000000000050', '26104000-0000-0000-0000-000000000051',
      v_equipment, 'active'),
    '26104000-0000-0000-0000-000000000001', '26104000-0000-0000-0000-000000000052',
    (pg_temp.berlin_today() + interval '12 months')::date
  );
  if v_replay.version is distinct from v_plan.version
    or (select count(*) from public.maintenance_due_work where maintenance_plan_id = v_plan.id) is distinct from v_due_count
    or (select count(*) from public.maintenance_plan_events where maintenance_plan_id = v_plan.id) <> 2
  then raise exception 'a replayed create changed the plan'; end if;
end;
$$;

-- A revision whose regeneration is refused keeps the current revision and version.
select pg_temp.expect_refusal('revise with a refused generation', format($sql$
  select public.revise_maintenance_plan_with_due_work(
    '26104000-0000-0000-0000-000000000010', '26104000-0000-0000-0000-000000000050',
    '26104000-0000-0000-0000-000000000053',
    (select version from public.maintenance_plans where id = '26104000-0000-0000-0000-000000000050'),
    pg_temp.plan_payload('26104000-0000-0000-0000-000000000050', '26104000-0000-0000-0000-000000000053',
      %L, 'active') || '{"intervalMonths": 3}',
    'Intervall verkürzt', '26104000-0000-0000-0000-000000000001', '26104000-0000-0000-0000-000000000054',
    (pg_temp.berlin_today() + interval '24 months')::date)
$sql$, (select equipment_one from pg_temp.world)), 'maintenance_generation_horizon_invalid');
select pg_temp.expect_refusal('revise in a foreign organization', format($sql$
  select public.revise_maintenance_plan_with_due_work(
    '26104000-0000-0000-0000-000000000011', '26104000-0000-0000-0000-000000000050',
    '26104000-0000-0000-0000-000000000053', 2,
    pg_temp.plan_payload('26104000-0000-0000-0000-000000000050', '26104000-0000-0000-0000-000000000053',
      %L, 'active'),
    'Intervall verkürzt', '26104000-0000-0000-0000-000000000002', '26104000-0000-0000-0000-000000000054',
    (pg_temp.berlin_today() + interval '12 months')::date)
$sql$, (select equipment_one from pg_temp.world)), 'maintenance_plan_not_found');

do $$
declare
  v_plan public.maintenance_plans%rowtype;
  v_revised public.maintenance_plans%rowtype;
begin
  select * into v_plan from public.maintenance_plans where id = '26104000-0000-0000-0000-000000000050';
  if v_plan.current_revision_id is distinct from '26104000-0000-0000-0000-000000000051'
    or exists (select 1 from public.maintenance_plan_revisions where id = '26104000-0000-0000-0000-000000000053')
    or (select count(*) from public.maintenance_plan_events where maintenance_plan_id = v_plan.id) <> 2
  then raise exception 'a refused regeneration left the new revision'; end if;

  v_revised := public.revise_maintenance_plan_with_due_work(
    '26104000-0000-0000-0000-000000000010', v_plan.id, '26104000-0000-0000-0000-000000000053', v_plan.version,
    pg_temp.plan_payload(v_plan.id, '26104000-0000-0000-0000-000000000053',
      (select equipment_one from pg_temp.world), 'active') || '{"intervalMonths": 3}',
    'Intervall verkürzt', '26104000-0000-0000-0000-000000000001', '26104000-0000-0000-0000-000000000054',
    (pg_temp.berlin_today() + interval '12 months')::date
  );
  if v_revised.current_revision_id is distinct from '26104000-0000-0000-0000-000000000053'
    or v_revised.generation_through_date is null
    or not exists (select 1 from public.maintenance_due_work
                   where maintenance_plan_revision_id = '26104000-0000-0000-0000-000000000053')
  then raise exception 'a clean revision did not regenerate the due work'; end if;
end;
$$;

-- A draft has no due work; activating it is refused as a whole when the
-- generation is refused, and generates when it passes.
do $$
declare
  v_draft public.maintenance_plans%rowtype;
begin
  v_draft := public.create_maintenance_plan_with_due_work(
    '26104000-0000-0000-0000-000000000010', '26104000-0000-0000-0000-000000000060',
    '26104000-0000-0000-0000-000000000061',
    pg_temp.plan_payload('26104000-0000-0000-0000-000000000060', '26104000-0000-0000-0000-000000000061',
      (select equipment_two from pg_temp.world), 'draft'),
    '26104000-0000-0000-0000-000000000001', '26104000-0000-0000-0000-000000000062',
    (pg_temp.berlin_today() + interval '12 months')::date
  );
  if v_draft.status is distinct from 'draft'
    or exists (select 1 from public.maintenance_due_work where maintenance_plan_id = v_draft.id)
  then raise exception 'a draft plan received due work'; end if;
end;
$$;

select pg_temp.expect_refusal('activate with a refused generation', $sql$
  select public.transition_maintenance_plan_with_due_work(
    '26104000-0000-0000-0000-000000000010', '26104000-0000-0000-0000-000000000060',
    (select version from public.maintenance_plans where id = '26104000-0000-0000-0000-000000000060'),
    'active', 'Plan aktiviert', '26104000-0000-0000-0000-000000000001',
    '26104000-0000-0000-0000-000000000063', (pg_temp.berlin_today() + interval '24 months')::date)
$sql$, 'maintenance_generation_horizon_invalid');
select pg_temp.expect_refusal('activate in a foreign organization', $sql$
  select public.transition_maintenance_plan_with_due_work(
    '26104000-0000-0000-0000-000000000011', '26104000-0000-0000-0000-000000000060', 1,
    'active', 'Plan aktiviert', '26104000-0000-0000-0000-000000000002',
    '26104000-0000-0000-0000-000000000063', (pg_temp.berlin_today() + interval '12 months')::date)
$sql$, 'maintenance_plan_not_found');

do $$
declare
  v_plan public.maintenance_plans%rowtype;
  v_active public.maintenance_plans%rowtype;
begin
  select * into v_plan from public.maintenance_plans where id = '26104000-0000-0000-0000-000000000060';
  if v_plan.status is distinct from 'draft'
    or exists (select 1 from public.maintenance_due_work where maintenance_plan_id = v_plan.id)
    or exists (select 1 from public.maintenance_plan_events
               where maintenance_plan_id = v_plan.id and event_type::text = 'status_changed')
  then raise exception 'a refused activation changed the plan'; end if;

  v_active := public.transition_maintenance_plan_with_due_work(
    '26104000-0000-0000-0000-000000000010', v_plan.id, v_plan.version, 'active', 'Plan aktiviert',
    '26104000-0000-0000-0000-000000000001', '26104000-0000-0000-0000-000000000063',
    (pg_temp.berlin_today() + interval '12 months')::date
  );
  if v_active.status is distinct from 'active'
    or not exists (select 1 from public.maintenance_due_work where maintenance_plan_id = v_plan.id)
  then raise exception 'a clean activation did not generate the due work'; end if;
end;
$$;

-- Scheduling: link the first due item of the active plan to its visit job.
create temporary table schedule_world (linked_due uuid, open_due uuid);
do $$
declare
  v_linked uuid;
  v_open uuid;
begin
  select id into v_linked from public.maintenance_due_work
  where maintenance_plan_id = '26104000-0000-0000-0000-000000000050' and status = 'open'
  order by due_date, id limit 1;
  select id into v_open from public.maintenance_due_work
  where maintenance_plan_id = '26104000-0000-0000-0000-000000000060' and status = 'open'
  order by due_date, id limit 1;
  perform public.link_maintenance_due_visit(
    '26104000-0000-0000-0000-000000000010', array[v_linked], '26104000-0000-0000-0000-000000000030', null,
    array[(select version from public.maintenance_due_work where id = v_linked)],
    'Wartungsauftrag angelegt', '26104000-0000-0000-0000-000000000001', '26104000-0000-0000-0000-000000000070'
  );
  insert into pg_temp.schedule_world values (v_linked, v_open);
end;
$$;

-- Compare the saved answers and their history after repeats and refusals.
create function pg_temp.maintenance_rows(org uuid) returns jsonb language sql as $$
  select jsonb_build_array(
    (select jsonb_agg(j order by j.id) from public.jobs j where j.organization_id = org),
    (select jsonb_agg(d order by d.id) from public.maintenance_due_work d where d.organization_id = org),
    (select jsonb_agg(e order by e.id) from public.maintenance_due_work_events e where e.organization_id = org),
    (select jsonb_agg(l order by l.id) from public.maintenance_service_case_links l where l.organization_id = org),
    (select jsonb_agg(o order by o.id) from public.planning_occurrences o where o.organization_id = org),
    (select jsonb_agg(e order by e.id) from public.planning_events e where e.organization_id = org)
  );
$$;
grant execute on function pg_temp.maintenance_rows(uuid) to service_role;

-- Each refusal after the occurrence would exist leaves no occurrence, event or link.
select pg_temp.expect_refusal('schedule with a stale version', $sql$
  select public.schedule_maintenance_visit(
    '26104000-0000-0000-0000-000000000010', '26104000-0000-0000-0000-000000000001',
    (select linked_due from pg_temp.schedule_world),
    (select version - 1 from public.maintenance_due_work where id = (select linked_due from pg_temp.schedule_world)),
    pg_temp.visit_occurrence('26104000-0000-0000-0000-000000000030'), '[]'::jsonb,
    '26104000-0000-0000-0000-000000000071', '{}'::jsonb, 'capacity', '{}'::jsonb, 'qualification')
$sql$, 'maintenance_stale_version');
select pg_temp.expect_refusal('schedule a due item without its visit job', $sql$
  select public.schedule_maintenance_visit(
    '26104000-0000-0000-0000-000000000010', '26104000-0000-0000-0000-000000000001',
    (select open_due from pg_temp.schedule_world),
    (select version from public.maintenance_due_work where id = (select open_due from pg_temp.schedule_world)),
    pg_temp.visit_occurrence('26104000-0000-0000-0000-000000000030'), '[]'::jsonb,
    '26104000-0000-0000-0000-000000000071', '{}'::jsonb, 'capacity', '{}'::jsonb, 'qualification')
$sql$, 'maintenance_due_schedule_not_allowed');
select pg_temp.expect_refusal('schedule another job for the due item', $sql$
  select public.schedule_maintenance_visit(
    '26104000-0000-0000-0000-000000000010', '26104000-0000-0000-0000-000000000001',
    (select linked_due from pg_temp.schedule_world),
    (select version from public.maintenance_due_work where id = (select linked_due from pg_temp.schedule_world)),
    pg_temp.visit_occurrence('26104000-0000-0000-0000-000000000031'), '[]'::jsonb,
    '26104000-0000-0000-0000-000000000071', '{}'::jsonb, 'capacity', '{}'::jsonb, 'qualification')
$sql$, 'maintenance_due_job_mismatch');
select pg_temp.expect_refusal('schedule by a foreign actor', $sql$
  select public.schedule_maintenance_visit(
    '26104000-0000-0000-0000-000000000010', '26104000-0000-0000-0000-000000000002',
    (select linked_due from pg_temp.schedule_world),
    (select version from public.maintenance_due_work where id = (select linked_due from pg_temp.schedule_world)),
    pg_temp.visit_occurrence('26104000-0000-0000-0000-000000000030'), '[]'::jsonb,
    '26104000-0000-0000-0000-000000000071', '{}'::jsonb, 'capacity', '{}'::jsonb, 'qualification')
$sql$, 'maintenance_not_authorized');
select pg_temp.expect_refusal('schedule a due item of a foreign organization', $sql$
  select public.schedule_maintenance_visit(
    '26104000-0000-0000-0000-000000000011', '26104000-0000-0000-0000-000000000002',
    (select linked_due from pg_temp.schedule_world), 1,
    pg_temp.visit_occurrence('26104000-0000-0000-0000-000000000030'), '[]'::jsonb,
    '26104000-0000-0000-0000-000000000071', '{}'::jsonb, 'capacity', '{}'::jsonb, 'qualification')
$sql$, 'maintenance_due_not_found');

reset role;
do $$
begin
  if exists (select 1 from app_private.write_attempts
             where organization_id = '26104000-0000-0000-0000-000000000010'
               and attempt_key = '26104000-0000-0000-0000-000000000071')
  then raise exception 'a refused first schedule left a claim'; end if;
end;
$$;
set local role service_role;

do $$
declare
  v_linked uuid := (select linked_due from pg_temp.schedule_world);
  v_open uuid := (select open_due from pg_temp.schedule_world);
  v_version bigint := (select version from public.maintenance_due_work where id = v_linked);
  v_occurrence_id uuid;
  v_replay_id uuid;
begin
  if exists (select 1 from public.planning_occurrences
             where creation_request_id = '26104000-0000-0000-0000-000000000071')
    or exists (select 1 from public.planning_events event
               join public.planning_occurrences occurrence on occurrence.id = event.occurrence_id
               where occurrence.organization_id = '26104000-0000-0000-0000-000000000010')
    or exists (select 1 from public.maintenance_due_work
               where id in (v_linked, v_open) and planning_occurrence_id is not null)
    or exists (select 1 from public.maintenance_due_work_events
               where maintenance_due_work_id in (v_linked, v_open) and event_type::text = 'visit_rescheduled')
  then raise exception 'a refused schedule left an occurrence, an event or a link'; end if;

  v_occurrence_id := public.schedule_maintenance_visit(
    '26104000-0000-0000-0000-000000000010', '26104000-0000-0000-0000-000000000001', v_linked, v_version,
    pg_temp.visit_occurrence('26104000-0000-0000-0000-000000000030'), '[]'::jsonb,
    '26104000-0000-0000-0000-000000000071', '{}'::jsonb, 'capacity', '{}'::jsonb, 'qualification'
  );
  if (select planning_occurrence_id from public.maintenance_due_work where id = v_linked) is distinct from v_occurrence_id
    or (select job_id from public.planning_occurrences where id = v_occurrence_id)
       is distinct from '26104000-0000-0000-0000-000000000030'
    or not exists (select 1 from public.planning_events where occurrence_id = v_occurrence_id
                   and event_type::text = 'created')
    or not exists (select 1 from public.maintenance_due_work_events where maintenance_due_work_id = v_linked
                   and event_type::text = 'visit_rescheduled')
  then raise exception 'a clean schedule did not create and link the occurrence'; end if;

  v_replay_id := public.schedule_maintenance_visit(
    '26104000-0000-0000-0000-000000000010', '26104000-0000-0000-0000-000000000001', v_linked, v_version,
    pg_temp.visit_occurrence('26104000-0000-0000-0000-000000000030'), '[]'::jsonb,
    '26104000-0000-0000-0000-000000000071', '{}'::jsonb, 'capacity', '{}'::jsonb, 'qualification'
  );
  if v_replay_id is distinct from v_occurrence_id
    or (select count(*) from public.planning_occurrences
        where creation_request_id = '26104000-0000-0000-0000-000000000071') <> 1
    or (select version from public.maintenance_due_work where id = v_linked) is distinct from v_version + 1
  then raise exception 'a replayed schedule changed the visit'; end if;
end;
$$;

-- A fresh assessment and version still describe the saved appointment.
do $$
declare
  org constant uuid := '26104000-0000-0000-0000-000000000010';
  actor constant uuid := '26104000-0000-0000-0000-000000000001';
  attempt constant uuid := '26104000-0000-0000-0000-000000000071';
  visit constant jsonb := pg_temp.visit_occurrence('26104000-0000-0000-0000-000000000030');
  due public.maintenance_due_work;
  saved jsonb := pg_temp.maintenance_rows(org);
  changed record;
begin
  select * into strict due from public.maintenance_due_work where id = (select linked_due from pg_temp.schedule_world);
  if public.schedule_maintenance_visit(org, actor, due.id, due.version, visit,
       '[{"source":"team"}]', attempt, '{"updated":true}', 'new capacity', '{"updated":true}', 'new qualification')
     is distinct from due.planning_occurrence_id
  then raise exception 'a new assessment or version lost the scheduled visit'; end if;

  for changed in
    select * from (values
      ('local start', due.id, visit || jsonb_build_object('originalStartLocal', (pg_temp.berlin_today() + 7)::text || 'T08:00')),
      ('start', due.id, visit || jsonb_build_object('startAt', (visit->>'startAt')::timestamptz + interval '15 minutes')),
      ('duration', due.id, visit || jsonb_build_object('endAt', (visit->>'endAt')::timestamptz + interval '15 minutes')),
      ('job', due.id, pg_temp.visit_occurrence('26104000-0000-0000-0000-000000000031')),
      ('due item', (select open_due from pg_temp.schedule_world), visit)
    ) changes(field, due_id, occurrence)
  loop
    perform pg_temp.expect_refusal('changed schedule ' || changed.field, format(
      'select public.schedule_maintenance_visit(%L, %L, %L, %L, %L, %L, %L, %L, %L, %L, %L)',
      org, actor, changed.due_id, due.version, changed.occurrence, '[]', attempt, '{}', 'capacity', '{}', 'qualification'
    ), 'attempt_changed');
  end loop;
  perform pg_temp.expect_refusal('employee repeating a schedule', format(
    'select public.schedule_maintenance_visit(%L, %L, %L, %L, %L, %L, %L, %L, %L, %L, %L)',
    org, '26104000-0000-0000-0000-000000000003', due.id, due.version, visit, '[]', attempt, '{}', 'capacity', '{}', 'qualification'
  ), 'maintenance_not_authorized');
  if pg_temp.maintenance_rows(org) is distinct from saved
    or (select count(*) from public.maintenance_due_work_events
        where maintenance_due_work_id = due.id and event_type = 'visit_rescheduled') <> 1
    or (select count(*) from public.planning_events
        where occurrence_id = due.planning_occurrence_id and event_type = 'created') <> 1
  then raise exception 'a repeated schedule changed the visit or its history'; end if;
end;
$$;

-- An older appointment has no claim. The first repeat sets the comparison for later ones.
reset role;
create function pg_temp.forget_claim(attempt uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from app_private.write_attempts
  where organization_id = '26104000-0000-0000-0000-000000000010' and attempt_key = attempt;
  if not found then raise exception 'missing claim for a saved maintenance action'; end if;
end;
$$;
grant execute on function pg_temp.forget_claim(uuid) to service_role;
set local role service_role;
do $$
declare
  org constant uuid := '26104000-0000-0000-0000-000000000010';
  actor constant uuid := '26104000-0000-0000-0000-000000000001';
  attempt constant uuid := '26104000-0000-0000-0000-000000000071';
  visit constant jsonb := pg_temp.visit_occurrence('26104000-0000-0000-0000-000000000030');
  due public.maintenance_due_work;
  saved jsonb := pg_temp.maintenance_rows(org);
begin
  select * into strict due from public.maintenance_due_work where id = (select linked_due from pg_temp.schedule_world);
  perform pg_temp.forget_claim(attempt);
  if public.schedule_maintenance_visit(org, actor, due.id, due.version,
       visit || jsonb_build_object('endAt', (visit->>'endAt')::timestamptz + interval '30 minutes'),
       '[]', attempt, '{}', 'capacity', '{}', 'qualification') is distinct from due.planning_occurrence_id
  then raise exception 'a visit saved before claims did not return its appointment'; end if;
  perform pg_temp.expect_refusal('unclaimed visit after first repeat', format(
    'select public.schedule_maintenance_visit(%L, %L, %L, %L, %L, %L, %L, %L, %L, %L, %L)',
    org, actor, due.id, due.version, visit, '[]', attempt, '{}', 'capacity', '{}', 'qualification'
  ), 'attempt_changed');
  if pg_temp.maintenance_rows(org) is distinct from saved
  then raise exception 'a repeat changed an older appointment or its history'; end if;
end;
$$;

-- Each event already stores the reason and the choice the office made.
do $$
declare
  org constant uuid := '26104000-0000-0000-0000-000000000010';
  actor constant uuid := '26104000-0000-0000-0000-000000000001';
  other_due constant uuid := (select linked_due from pg_temp.schedule_world);
  link_key constant uuid := gen_random_uuid();
  skip_key constant uuid := gen_random_uuid();
  link_call constant text := 'select public.link_maintenance_service_case(%L, %L, %L, %L, %L, %L, %L, %L)';
  exception_call constant text := 'select public.set_maintenance_due_exception(%L, %L, %L, %L, %L, %L, %L)';
  reason constant text := 'Ersatzteil fehlt';
  due public.maintenance_due_work;
  service_case public.service_cases;
  first_link public.maintenance_service_case_links;
  skipped public.maintenance_due_work;
  saved jsonb;
  changed record;
  refused_actor uuid;
begin
  select * into strict due from public.maintenance_due_work where id = (select open_due from pg_temp.schedule_world);
  service_case := public.create_service_case(org, gen_random_uuid(), jsonb_build_object(
    'clientId', '26104000-0000-0000-0000-000000000020', 'siteId', '26104000-0000-0000-0000-000000000021',
    'originalStatement', 'Die Heizung bleibt kalt.', 'summary', 'Heizung ausgefallen',
    'chargeContext', 'unknown', 'equipmentIds', '[]'::jsonb), actor, gen_random_uuid());

  -- A refusal must leave the key free for a corrected request, including a different operation.
  perform pg_temp.expect_refusal('stale first link', format(link_call,
    org, due.maintenance_plan_id, due.id, service_case.id, due.version - 1, reason, actor, skip_key
  ), 'maintenance_stale_version');
  perform pg_temp.expect_refusal('invalid first exception status', format(exception_call,
    org, due.id, due.version, 'open', reason, actor, link_key
  ), 'maintenance_due_exception_status_invalid');
  perform pg_temp.expect_refusal('short first exception reason', format(exception_call,
    org, due.id, due.version, 'skipped', 'x', actor, link_key
  ), 'maintenance_reason_required');

  first_link := public.link_maintenance_service_case(
    org, due.maintenance_plan_id, due.id, service_case.id, due.version, reason, actor, link_key);
  saved := pg_temp.maintenance_rows(org);
  if public.link_maintenance_service_case(org, due.maintenance_plan_id, due.id, service_case.id,
       due.version + 1, ' ' || reason || ' ', actor, link_key) is distinct from first_link
  then raise exception 'a repeated service case link lost the first answer'; end if;
  -- A lost answer can leave either the original or the refreshed version in the dialog.
  for version_offset in 0..1 loop
    perform pg_temp.expect_refusal('exception after link', format(exception_call,
      org, due.id, due.version + version_offset, 'skipped', reason, actor, link_key
    ), 'attempt_changed');
  end loop;
  perform pg_temp.expect_refusal('another manager repeating a link', format(link_call,
    org, due.maintenance_plan_id, due.id, service_case.id, due.version + 1, reason,
    '26104000-0000-0000-0000-000000000004', link_key
  ), 'attempt_changed');
  perform pg_temp.expect_refusal('changed plan on a link', format(link_call,
    org, gen_random_uuid(), due.id, service_case.id, due.version + 1, reason, actor, link_key
  ), 'attempt_changed');
  -- Before claims, the event alone must reject a changed first retry.
  perform pg_temp.forget_claim(link_key);
  perform pg_temp.expect_refusal('changed reason on an older link', format(link_call,
    org, due.maintenance_plan_id, due.id, service_case.id, due.version + 1, 'changed', actor, link_key
  ), 'attempt_changed');
  if public.link_maintenance_service_case(org, due.maintenance_plan_id, due.id, service_case.id,
       due.version + 1, reason, actor, link_key) is distinct from first_link
  then raise exception 'a link saved before claims lost its first answer'; end if;
  for changed in
    select * from (values
      ('reason', due.id, service_case.id, 'Lieferung verschoben'),
      ('case', due.id, gen_random_uuid(), reason),
      ('due item', other_due, service_case.id, reason)
    ) changes(field, due_id, case_id, note)
  loop
    perform pg_temp.expect_refusal('changed service case link ' || changed.field, format(link_call,
      org, due.maintenance_plan_id, changed.due_id, changed.case_id, due.version, changed.note, actor, link_key
    ), 'attempt_changed');
  end loop;
  if pg_temp.maintenance_rows(org) is distinct from saved
    or first_link.reason is distinct from reason
    or (select count(*) from public.maintenance_service_case_links where maintenance_due_work_id = due.id) <> 1
    or (select count(*) from public.maintenance_due_work_events
        where maintenance_due_work_id = due.id and event_type = 'service_case_linked') <> 1
  then raise exception 'a repeated link changed the service case or its history'; end if;

  skipped := public.set_maintenance_due_exception(org, due.id, due.version + 1, 'skipped', reason, actor, skip_key);
  saved := pg_temp.maintenance_rows(org);
  if public.set_maintenance_due_exception(org, due.id, skipped.version, 'skipped', ' ' || reason || ' ', actor, skip_key)
     is distinct from skipped
  then raise exception 'a repeated exception lost the first answer'; end if;
  perform pg_temp.expect_refusal('schedule after exception', format(
    'select public.schedule_maintenance_visit(%L, %L, %L, %L, %L, %L, %L, %L, %L, %L, %L)',
    org, actor, due.id, skipped.version, pg_temp.visit_occurrence('26104000-0000-0000-0000-000000000030'),
    '[]', skip_key, '{}', 'capacity', '{}', 'qualification'
  ), 'attempt_changed');
  perform pg_temp.forget_claim(skip_key);
  perform pg_temp.expect_refusal('changed reason on an older exception', format(exception_call,
    org, due.id, skipped.version, 'skipped', 'changed', actor, skip_key
  ), 'attempt_changed');
  if public.set_maintenance_due_exception(org, due.id, skipped.version, 'skipped', reason, actor, skip_key)
     is distinct from skipped
  then raise exception 'an exception saved before claims lost its first answer'; end if;

  for changed in
    select * from (values
      ('reason', due.id, 'skipped', 'Lieferung verschoben'),
      ('status', due.id, 'cancelled', reason),
      ('due item', other_due, 'skipped', reason)
    ) changes(field, due_id, status, note)
  loop
    perform pg_temp.expect_refusal('changed exception ' || changed.field, format(exception_call,
      org, changed.due_id, skipped.version, changed.status, changed.note, actor, skip_key
    ), 'attempt_changed');
  end loop;

  foreach refused_actor in array array['26104000-0000-0000-0000-000000000002',
                                      '26104000-0000-0000-0000-000000000003']::uuid[]
  loop
    perform pg_temp.expect_refusal('unauthorized service case link', format(link_call,
      org, due.maintenance_plan_id, due.id, service_case.id, skipped.version, reason, refused_actor, link_key
    ), 'maintenance_not_authorized');
    perform pg_temp.expect_refusal('unauthorized exception', format(exception_call,
      org, due.id, skipped.version, 'skipped', reason, refused_actor, skip_key
    ), 'maintenance_not_authorized');
  end loop;
  if pg_temp.maintenance_rows(org) is distinct from saved
    or skipped.exception_reason is distinct from reason or skipped.status is distinct from 'skipped'
    or (select count(*) from public.maintenance_due_work_events
        where maintenance_due_work_id = due.id and event_type = 'skipped') <> 1
  then raise exception 'a repeated exception changed the due item or its history'; end if;
end;
$$;

reset role;

do $$
declare
  v_function text;
  v_role text;
begin
  foreach v_function in array array[
    'public.create_maintenance_plan_with_due_work(uuid, uuid, uuid, jsonb, uuid, uuid, date)',
    'public.revise_maintenance_plan_with_due_work(uuid, uuid, uuid, bigint, jsonb, text, uuid, uuid, date)',
    'public.transition_maintenance_plan_with_due_work(uuid, uuid, bigint, public.maintenance_plan_status, text, uuid, uuid, date)',
    'public.set_maintenance_due_exception(uuid, uuid, bigint, public.maintenance_due_status, text, uuid, uuid)',
    'public.link_maintenance_service_case(uuid, uuid, uuid, uuid, bigint, text, uuid, uuid)',
    'public.schedule_maintenance_visit(uuid, uuid, uuid, bigint, jsonb, jsonb, uuid, jsonb, text, jsonb, text)'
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
  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(v_role,
      'app_private.generate_due_work_for_active_plan(public.maintenance_plans, date, uuid, uuid)', 'execute')
    then raise exception 'the due work step is executable by %', v_role; end if;
  end loop;
end;
$$;

-- Plan revisions keep settled dates settled in both cadence modes. The
-- boundary cases include month end, leap day and a recent overdue date.
-- A settled return visit never settles a regular date on a later revision.
reset role;
set local session_replication_role = replica;
insert into public.work_artifacts (id, organization_id, job_id, kind, created_by, current_revision_id) values
('48100000-0000-4000-8000-000000000001', '26104000-0000-0000-0000-000000000010',
 '26104000-0000-0000-0000-000000000031', 'work_report', '26104000-0000-0000-0000-000000000001',
 '48100000-0000-4000-8000-000000000002');
insert into public.work_artifact_revisions (
  id, organization_id, artifact_id, kind, revision_number, title, visibility, captured_at, created_by
) values (
  '48100000-0000-4000-8000-000000000002', '26104000-0000-0000-0000-000000000010',
  '48100000-0000-4000-8000-000000000001', 'work_report', 1, 'Wartungsbericht', 'customer_facing', now(),
  '26104000-0000-0000-0000-000000000001'
);
set local session_replication_role = origin;
set local role service_role;

-- A missed visit reopens the item. Completing its replacement uses a new key.
do $$
declare
  org constant uuid := '26104000-0000-0000-0000-000000000010';
  actor constant uuid := '26104000-0000-0000-0000-000000000001';
  job constant uuid := '26104000-0000-0000-0000-000000000031';
  missed_key constant uuid := gen_random_uuid();
  done_key constant uuid := gen_random_uuid();
  today constant date := pg_temp.berlin_today();
  evidence constant uuid[] := array['48100000-0000-4000-8000-000000000002']::uuid[];
  payload constant jsonb := pg_temp.plan_payload(gen_random_uuid(), gen_random_uuid(),
    (select equipment_two from pg_temp.world), 'active') ||
    jsonb_build_object('firstDueDate', today, 'overlapReason', 'Getrennter Prüfauftrag');
  miss_call constant text := 'select public.record_maintenance_visit_missed(%L, %L, %L, ''other'', %L, %L, %L)';
  done_call constant text := 'select public.complete_maintenance_visit(%L, %L, %L, ''complete'', %L, %L, %L, null, null, null, null, null, %L, %L)';
  due public.maintenance_due_work;
  missed public.maintenance_due_work;
  completed public.maintenance_due_work;
  saved jsonb;
  refused_actor uuid;
begin
  perform public.create_maintenance_plan_with_due_work(
    org, (payload->>'planId')::uuid, (payload->>'revisionId')::uuid, payload, actor, gen_random_uuid(), today);
  select * into strict due from public.maintenance_due_work
  where organization_id = org and maintenance_plan_id = (payload->>'planId')::uuid and due_date = today;
  perform public.link_maintenance_due_visit(
    org, array[due.id], job, null, array[due.version], 'Besuch', actor, gen_random_uuid());
  missed := public.record_maintenance_visit_missed(
    org, due.id, due.version + 1, 'other', 'Kein Zugang', actor, missed_key);
  saved := pg_temp.maintenance_rows(org);
  if public.record_maintenance_visit_missed(
       org, due.id, missed.version, 'other', ' Kein Zugang ', actor, missed_key) is distinct from missed
  then raise exception 'a repeated miss lost the reopened item'; end if;
  perform pg_temp.expect_refusal('changed note on a miss', format(miss_call,
    org, due.id, missed.version, 'Kein Schlüssel', actor, missed_key), 'attempt_changed');
  if pg_temp.maintenance_rows(org) is distinct from saved
    or (select count(*) from public.maintenance_due_work_events
        where organization_id = org and idempotency_key = missed_key) <> 1
  then raise exception 'a repeated miss changed the item or its history'; end if;

  perform public.link_maintenance_due_visit(
    org, array[due.id], job, null, array[missed.version], 'Ersatztermin', actor, gen_random_uuid());
  perform pg_temp.expect_refusal('completion after miss with the same key', format(done_call,
    org, due.id, missed.version + 1, today, evidence, 'Erledigt', actor, missed_key), 'attempt_changed');
  completed := public.complete_maintenance_visit(org, due.id, missed.version + 1, 'complete', today,
    evidence, 'Erledigt', null, null, null, null, null, actor, done_key);
  saved := pg_temp.maintenance_rows(org);
  foreach refused_actor in array array['26104000-0000-0000-0000-000000000002',
                                      '26104000-0000-0000-0000-000000000003']::uuid[]
  loop
    perform pg_temp.expect_refusal('unauthorized miss', format(miss_call,
      org, due.id, missed.version, 'Kein Zugang', refused_actor, missed_key), 'maintenance_not_authorized');
    perform pg_temp.expect_refusal('unauthorized completion', format(done_call,
      org, due.id, completed.version, today, evidence, 'Erledigt', refused_actor, done_key), 'maintenance_not_authorized');
  end loop;

  -- Check a current save, then one whose event predates claims.
  for pass in 1..2 loop
    if pass = 2 then
      perform pg_temp.forget_claim(done_key);
      perform pg_temp.expect_refusal('changed day on an older completion', format(done_call,
        org, due.id, completed.version, today - 1, evidence, 'Erledigt', actor, done_key),
        'maintenance_idempotency_conflict');
    end if;
    perform pg_temp.expect_refusal('changed completion reason', format(done_call,
      org, due.id, completed.version, today, evidence, 'Geändert', actor, done_key), 'attempt_changed');
    if public.complete_maintenance_visit(org, due.id, completed.version, 'complete', today,
         evidence, ' Erledigt ', '{}', null, null, null, '', actor, done_key) is distinct from completed
    then raise exception 'a repeated completion lost the saved item'; end if;
  end loop;
  perform pg_temp.forget_claim(missed_key);
  perform pg_temp.expect_refusal('changed note on an older miss', format(miss_call,
    org, due.id, missed.version, 'Kein Schlüssel', actor, missed_key), 'maintenance_idempotency_conflict');
  if pg_temp.maintenance_rows(org) is distinct from saved
    or (select count(*) from public.maintenance_due_work_events
        where organization_id = org and idempotency_key = done_key and request_operation = 'due_complete') <> 1
  then raise exception 'a repeated completion changed the item or its history'; end if;
end;
$$;

do $$
declare
  v_org constant uuid := '26104000-0000-0000-0000-000000000010';
  v_actor constant uuid := '26104000-0000-0000-0000-000000000001';
  v_case record;
  v_plan public.maintenance_plans;
  v_due public.maintenance_due_work;
  v_settled jsonb;
  v_fresh public.maintenance_due_work;
  v_open jsonb;
  v_payload jsonb;
  v_revision uuid;
  v_failures text[] := '{}';
begin
  for v_case in
    select basis, status, first_due, is_return, moved
    from unnest(array['planned_due_date', 'actual_completion_date']) basis
    cross join unnest(array['completed', 'skipped', 'cancelled', 'superseded']) status
    cross join unnest(array[date '2024-01-31', date '2024-02-29', pg_temp.berlin_today() - 30]) first_due
    cross join unnest(array[false, true]) is_return
    cross join unnest(array[false, true]) moved
    where not is_return or not moved
  loop
    v_revision := gen_random_uuid();
    v_payload := pg_temp.plan_payload(gen_random_uuid(), v_revision,
      (select equipment_two from pg_temp.world), 'active') || jsonb_build_object(
        'firstDueDate', v_case.first_due, 'effectiveFromDate', v_case.first_due,
        'nextDueBasis', v_case.basis, 'intervalMonths', 12, 'overlapReason', 'Getrennter Prüfauftrag');
    v_plan := public.create_maintenance_plan_with_due_work(
      v_org, (v_payload->>'planId')::uuid, v_revision, v_payload, v_actor, gen_random_uuid(), pg_temp.berlin_today()
    );
    select * into strict v_due from public.maintenance_due_work
    where organization_id = v_org and maintenance_plan_id = v_plan.id and original_due_date = v_case.first_due;
    if v_case.is_return then
      perform public.link_maintenance_due_visit(
        v_org, array[v_due.id], '26104000-0000-0000-0000-000000000031', null,
        array[v_due.version], 'Wartungsbesuch', v_actor, gen_random_uuid()
      );
      perform public.complete_maintenance_visit(
        v_org, v_due.id, v_due.version + 1, 'partial', v_case.first_due,
        array['48100000-0000-4000-8000-000000000002']::uuid[], 'Rückkehr erforderlich',
        array['Brenner prüfen'], 'return_visit', v_actor, v_case.first_due + 15, null, v_actor, gen_random_uuid()
      );
      select * into strict v_due from public.maintenance_due_work
      where organization_id = v_org and maintenance_plan_id = v_plan.id and return_for_due_work_id = v_due.id;
      v_payload := v_payload || jsonb_build_object('firstDueDate', v_due.original_due_date);
    end if;
    if v_case.moved then
      -- Fixture a moved date while preserving the original obligation.
      perform set_config('app.maintenance_write', 'true', true);
      update public.maintenance_due_work
      set due_date = original_due_date + 15,
          window_start_date = original_due_date + 15,
          window_end_date = original_due_date + 15
      where organization_id = v_org and id = v_due.id
      returning * into strict v_due;
    end if;
    if v_case.status = 'completed' then
      perform public.link_maintenance_due_visit(
        v_org, array[v_due.id], '26104000-0000-0000-0000-000000000031', null,
        array[v_due.version], 'Wartungsbesuch', v_actor, gen_random_uuid()
      );
      v_due := public.complete_maintenance_due_work(
        v_org, v_due.id, v_due.version + 1, 'complete', v_due.due_date,
        array['48100000-0000-4000-8000-000000000002']::uuid[], 'Wartung erledigt', v_actor, gen_random_uuid()
      );
    else
      v_due := public.set_maintenance_due_exception(
        v_org, v_due.id, v_due.version, v_case.status::public.maintenance_due_status,
        'Wartung begründet ausgenommen', v_actor, gen_random_uuid()
      );
    end if;
    v_settled := to_jsonb(v_due);
    select to_jsonb(due_work) into v_open from public.maintenance_due_work due_work
    where due_work.organization_id = v_org and due_work.maintenance_plan_id = v_plan.id
      and due_work.status = 'open' order by due_work.original_due_date limit 1;

    v_revision := gen_random_uuid();
    v_plan := public.revise_maintenance_plan_with_due_work(
      v_org, v_plan.id, v_revision, v_plan.version, v_payload,
      'Anweisungen geändert', v_actor, gen_random_uuid(), (pg_temp.berlin_today() + interval '6 months')::date
    );
    if exists (select 1 from public.maintenance_due_work
      where organization_id = v_org and maintenance_plan_id = v_plan.id
        and maintenance_plan_revision_id = v_revision and original_due_date = v_due.original_due_date
        and return_for_due_work_id is null) is distinct from v_case.is_return
    then
      v_failures := array_append(v_failures, format('%s %s %s return=%s moved=%s', v_case.basis, v_case.status, v_case.first_due, v_case.is_return, v_case.moved));
    end if;
    if (select to_jsonb(due_work) from public.maintenance_due_work due_work
        where due_work.organization_id = v_org and due_work.id = v_due.id) is distinct from v_settled then
      raise exception 'a plan revision rewrote settled due work';
    end if;
    if v_open is not null and (select to_jsonb(due_work) from public.maintenance_due_work due_work
        where due_work.organization_id = v_org and due_work.id = (v_open->>'id')::uuid) is distinct from v_open then
      raise exception 'a plan revision lost or changed an outstanding due item';
    end if;

    -- An unsettled date must still generate, even when this plan has settled
    -- dates in older revisions. A second generation must remain idempotent.
    v_revision := gen_random_uuid();
    v_plan := public.revise_maintenance_plan_with_due_work(
      v_org, v_plan.id, v_revision, v_plan.version,
      v_payload || jsonb_build_object('firstDueDate', pg_temp.berlin_today() + 7),
      'Nächste Fälligkeit geändert', v_actor, gen_random_uuid(), (pg_temp.berlin_today() + interval '6 months')::date
    );
    -- STRICT requires exactly one fresh item in the revision save itself.
    select * into strict v_fresh from public.maintenance_due_work
    where organization_id = v_org and maintenance_plan_id = v_plan.id
      and maintenance_plan_revision_id = v_revision
      and original_due_date = pg_temp.berlin_today() + 7 and status = 'open';
    perform public.generate_maintenance_due_work(
      v_org, v_plan.id, v_plan.version, (pg_temp.berlin_today() + interval '6 months')::date, v_actor, gen_random_uuid()
    );
    if (select count(*) from public.maintenance_due_work
        where organization_id = v_org and maintenance_plan_id = v_plan.id
          and maintenance_plan_revision_id = v_revision
          and original_due_date = pg_temp.berlin_today() + 7 and status = 'open') is distinct from 1
      or (select to_jsonb(due_work) from public.maintenance_due_work due_work
          where due_work.organization_id = v_org and due_work.id = v_fresh.id) is distinct from to_jsonb(v_fresh) then
      raise exception 'a second generation must preserve exactly the open item created by the revision';
    end if;
  end loop;
  if cardinality(v_failures) > 0 then
    raise exception 'a plan revision must skip settled regular dates but generate dates settled only by a return visit: %', v_failures;
  end if;
end;
$$;

rollback;
