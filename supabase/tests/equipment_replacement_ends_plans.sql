-- Replacing an Anlage ends its maintenance plans by default (migration
-- 20270815130000_end_a_replaced_devices_maintenance_plans.sql): an ended plan
-- becomes terminated with „Gerät getauscht“ in its history and every open and
-- visit-created due item closes as cancelled with that reason, in the same
-- call; the plan keeps its contract and the contract stays active; a carried
-- plan behaves as before; another organization and an employee are refused; a
-- correction with a reason of the full 1000 characters restores the ended plan
-- and its due items, opening an item whose visit job was cancelled and
-- reopened meanwhile; an archived ended plan refuses the correction; and only
-- the service role executes the new helpers.
-- Runs inside one transaction against the local stack and rolls back.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('46770000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated',
 'authenticated', 'ends-plans-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('46770000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated',
 'authenticated', 'ends-plans-outsider@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now()),
('46770000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated',
 'authenticated', 'ends-plans-employee@example.test', '', now(), '{}',
 '{"first_name":"Moritz","last_name":"Muster"}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code) values
('46770000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg SQL', '46770000-0000-4000-8000-000000000001', 'ENDPLNSA'),
('46770000-0000-4000-8000-000000000011', 'Fremdbetrieb SQL', '46770000-0000-4000-8000-000000000002', 'ENDPLNSB');
insert into public.organization_members (organization_id, user_id, role) values
('46770000-0000-4000-8000-000000000010', '46770000-0000-4000-8000-000000000003', 'employee');
insert into public.clients (id, organization_id, name) values
('46770000-0000-4000-8000-000000000020', '46770000-0000-4000-8000-000000000010', 'Hausverwaltung Lindenhof GmbH');
insert into public.client_sites (id, organization_id, client_id, name, is_primary, created_by) values
('46770000-0000-4000-8000-000000000021', '46770000-0000-4000-8000-000000000010',
 '46770000-0000-4000-8000-000000000020', 'Heizraum', true, '46770000-0000-4000-8000-000000000001');
-- Two visit jobs: the first is cancelled and reopened before replacement, the second afterwards.
insert into public.jobs (id, organization_id, created_by, client_id, site_id, job_number, title) values
('46770000-0000-4000-8000-000000000030', '46770000-0000-4000-8000-000000000010',
 '46770000-0000-4000-8000-000000000001', '46770000-0000-4000-8000-000000000020',
 '46770000-0000-4000-8000-000000000021', 'AUF-ENDS-1', 'Wartungsbesuch'),
('46770000-0000-4000-8000-000000000031', '46770000-0000-4000-8000-000000000010',
 '46770000-0000-4000-8000-000000000001', '46770000-0000-4000-8000-000000000020',
 '46770000-0000-4000-8000-000000000021', 'AUF-ENDS-2', 'Wartungsbesuch später');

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

-- One plan choice with the plan's current version.
create function pg_temp.plan_choice(p_plan_id uuid, p_action text, p_reason text default null)
returns jsonb language sql as $$
  select jsonb_build_object(
    'planId', p_plan_id,
    'expectedVersion', (select plan.version from public.maintenance_plans plan
      where plan.id = p_plan_id and plan.organization_id = '46770000-0000-4000-8000-000000000010'),
    'action', p_action, 'reason', p_reason
  );
$$;

-- The replacement of the predecessor 46770000-…-040 by p_successor_id.
create function pg_temp.replace(
  p_organization_id uuid, p_actor_id uuid, p_successor_id uuid, p_plans jsonb, p_key uuid
)
returns public.installed_equipment language sql as $$
  select public.replace_installed_equipment(
    p_organization_id, '46770000-0000-4000-8000-000000000040', p_successor_id,
    (select equipment.version from public.installed_equipment equipment
     where equipment.id = '46770000-0000-4000-8000-000000000040'
       and equipment.organization_id = '46770000-0000-4000-8000-000000000010'),
    jsonb_build_object('name', 'Wärmepumpe neu', 'category', 'heat_generation', 'state', 'active',
      'identifiers', '[]'::jsonb),
    now(), 'Kessel defekt, Wärmepumpe eingebaut', p_actor_id, p_key,
    jsonb_build_object('plans', p_plans, 'components', '[]'::jsonb)
  );
$$;

create function pg_temp.due_of(p_plan_id uuid)
returns setof public.maintenance_due_work language sql as $$
  select * from public.maintenance_due_work due_work
  where due_work.organization_id = '46770000-0000-4000-8000-000000000010'
    and due_work.maintenance_plan_id = p_plan_id
  order by due_work.original_due_date, due_work.id;
$$;

do $$
declare
  v_template_id uuid;
  v_version_id uuid;
  v_first_due date := pg_temp.berlin_today() - 30;
  v_due record;
  v_job uuid;
begin
  v_template_id := public.create_work_template(
    '46770000-0000-4000-8000-000000000010', 'job', 'Heizungswartung', '46770000-0000-4000-8000-000000000001'
  );
  perform public.save_work_template_draft(
    p_organization_id => '46770000-0000-4000-8000-000000000010', p_template_id => v_template_id,
    p_actor_id => '46770000-0000-4000-8000-000000000001', p_name => 'Heizungswartung',
    p_items => jsonb_build_array(jsonb_build_object(
      'id', '46770000-0000-4000-8000-000000000032', 'item_kind', 'checklist', 'content', 'Anlage warten',
      'requirement_state', 'required', 'group_label', null, 'notes', null, 'sort_order', 0))
  );
  v_version_id := public.publish_work_template(
    '46770000-0000-4000-8000-000000000010', v_template_id, '46770000-0000-4000-8000-000000000001'
  );
  perform public.create_installed_equipment(
    '46770000-0000-4000-8000-000000000010', '46770000-0000-4000-8000-000000000040',
    jsonb_build_object('clientId', '46770000-0000-4000-8000-000000000020',
      'siteId', '46770000-0000-4000-8000-000000000021', 'name', 'Gaskessel alt',
      'category', 'heat_generation', 'state', 'active', 'identifiers', '[]'::jsonb),
    '46770000-0000-4000-8000-000000000001', '46770000-0000-4000-8000-000000000041'
  );
  perform public.create_maintenance_coverage(
    '46770000-0000-4000-8000-000000000010', '46770000-0000-4000-8000-000000000044',
    jsonb_build_object('clientId', '46770000-0000-4000-8000-000000000020',
      'siteId', '46770000-0000-4000-8000-000000000021', 'reference', 'Wartungsvertrag 4711'),
    '46770000-0000-4000-8000-000000000001', '46770000-0000-4000-8000-000000000045'
  );
  -- The contract-bound plan ends; its first item is overdue, both get a visit.
  perform public.create_maintenance_plan_with_due_work(
    '46770000-0000-4000-8000-000000000010', '46770000-0000-4000-8000-000000000050',
    '46770000-0000-4000-8000-000000000051',
    jsonb_build_object(
      'clientId', '46770000-0000-4000-8000-000000000020', 'siteId', '46770000-0000-4000-8000-000000000021',
      'maintenanceCoverageId', '46770000-0000-4000-8000-000000000044', 'status', 'active',
      'templateVersionId', v_version_id, 'effectiveFromDate', v_first_due, 'firstDueDate', v_first_due,
      'intervalMonths', 12, 'dueWindowBeforeDays', 0, 'dueWindowAfterDays', 0,
      'plannedDurationMinutes', 90, 'nextDueBasis', 'planned_due_date', 'operationalInstructions', null,
      'overlapReason', null, 'reason', 'Wartungsplan angelegt',
      'equipmentIds', jsonb_build_array('46770000-0000-4000-8000-000000000040')),
    '46770000-0000-4000-8000-000000000001', '46770000-0000-4000-8000-000000000052',
    (pg_temp.berlin_today() + interval '18 months')::date
  );
  -- The second plan is carried as before.
  perform public.create_maintenance_plan_with_due_work(
    '46770000-0000-4000-8000-000000000010', '46770000-0000-4000-8000-000000000053',
    '46770000-0000-4000-8000-000000000054',
    jsonb_build_object(
      'clientId', '46770000-0000-4000-8000-000000000020', 'siteId', '46770000-0000-4000-8000-000000000021',
      'maintenanceCoverageId', null, 'status', 'active', 'templateVersionId', v_version_id,
      'effectiveFromDate', pg_temp.berlin_today(), 'firstDueDate', pg_temp.berlin_today() + 60,
      'intervalMonths', 12, 'dueWindowBeforeDays', 0, 'dueWindowAfterDays', 0,
      'plannedDurationMinutes', 60, 'nextDueBasis', 'planned_due_date', 'operationalInstructions', null,
      'overlapReason', 'Abgasmessung getrennt', 'reason', 'Abgasmessung angelegt',
      'equipmentIds', jsonb_build_array('46770000-0000-4000-8000-000000000040')),
    '46770000-0000-4000-8000-000000000001', '46770000-0000-4000-8000-000000000055',
    (pg_temp.berlin_today() + interval '6 months')::date
  );
  if (select count(*) from pg_temp.due_of('46770000-0000-4000-8000-000000000050')) is distinct from 2::bigint then
    raise exception 'fixture: expected two due items on the contract-bound plan';
  end if;
  for v_due in select * from pg_temp.due_of('46770000-0000-4000-8000-000000000050') loop
    v_job := case when v_due.original_due_date = v_first_due
      then '46770000-0000-4000-8000-000000000030'::uuid else '46770000-0000-4000-8000-000000000031'::uuid end;
    perform public.link_maintenance_due_visit(
      '46770000-0000-4000-8000-000000000010', array[v_due.id], v_job, null, array[v_due.version],
      'Besuch geplant', '46770000-0000-4000-8000-000000000001', gen_random_uuid()
    );
  end loop;
end $$;

-- Another organization and an employee are refused before anything changes.
select pg_temp.expect_refusal('foreign organization', $sql$
  select pg_temp.replace('46770000-0000-4000-8000-000000000011', '46770000-0000-4000-8000-000000000001',
    '46770000-0000-4000-8000-000000000060',
    jsonb_build_array(pg_temp.plan_choice('46770000-0000-4000-8000-000000000050', 'end'),
      pg_temp.plan_choice('46770000-0000-4000-8000-000000000053', 'carry')),
    '46770000-0000-4000-8000-000000000070')
$sql$, 'installed_equipment_not_authorized');
select pg_temp.expect_refusal('employee', $sql$
  select pg_temp.replace('46770000-0000-4000-8000-000000000010', '46770000-0000-4000-8000-000000000003',
    '46770000-0000-4000-8000-000000000060',
    jsonb_build_array(pg_temp.plan_choice('46770000-0000-4000-8000-000000000050', 'end'),
      pg_temp.plan_choice('46770000-0000-4000-8000-000000000053', 'carry')),
    '46770000-0000-4000-8000-000000000071')
$sql$, 'installed_equipment_not_authorized');
select pg_temp.expect_refusal('unknown plan action', $sql$
  select pg_temp.replace('46770000-0000-4000-8000-000000000010', '46770000-0000-4000-8000-000000000001',
    '46770000-0000-4000-8000-000000000060',
    jsonb_build_array(pg_temp.plan_choice('46770000-0000-4000-8000-000000000050', 'archive'),
      pg_temp.plan_choice('46770000-0000-4000-8000-000000000053', 'carry')),
    '46770000-0000-4000-8000-000000000072')
$sql$, 'installed_equipment_stale_version');

do $$ begin
  if exists (
    select 1 from public.maintenance_plans plan
    where plan.organization_id = '46770000-0000-4000-8000-000000000010'
      and plan.id = '46770000-0000-4000-8000-000000000050' and plan.status <> 'active'
  ) or exists (
    select 1 from pg_temp.due_of('46770000-0000-4000-8000-000000000050') due_work
    where due_work.status <> 'visit_created'
  ) or exists (
    select 1 from public.installed_equipment equipment
    where equipment.organization_id = '46770000-0000-4000-8000-000000000010'
      and equipment.id = '46770000-0000-4000-8000-000000000060'
  ) then
    raise exception 'a refused replacement ended a plan, closed due work or left a successor';
  end if;
end $$;

-- An earlier cancellation must not detach the retained visit on correction.
reset role;
set local session_replication_role = replica;
insert into public.work_execution_events (
  organization_id, job_id, event_type, from_state, to_state, previous_version, resulting_version,
  gate_fingerprint, created_by
) values
('46770000-0000-4000-8000-000000000010', '46770000-0000-4000-8000-000000000030', 'cancelled',
 'not_started', 'cancelled', 1, 2, repeat('0', 64), '46770000-0000-4000-8000-000000000001'),
('46770000-0000-4000-8000-000000000010', '46770000-0000-4000-8000-000000000030', 'restored',
 'cancelled', 'not_started', 2, 3, repeat('0', 64), '46770000-0000-4000-8000-000000000001');
update public.jobs set execution_version = 3
where organization_id = '46770000-0000-4000-8000-000000000010'
  and id = '46770000-0000-4000-8000-000000000030';
set local session_replication_role = origin;
set local role service_role;

-- The replacement ends the first plan and carries the second.
select pg_temp.replace('46770000-0000-4000-8000-000000000010', '46770000-0000-4000-8000-000000000001',
  '46770000-0000-4000-8000-000000000060',
  jsonb_build_array(pg_temp.plan_choice('46770000-0000-4000-8000-000000000050', 'end'),
    pg_temp.plan_choice('46770000-0000-4000-8000-000000000053', 'carry')),
  '46770000-0000-4000-8000-000000000073');

do $$
declare
  v_plan public.maintenance_plans%rowtype;
begin
  select * into v_plan from public.maintenance_plans plan
  where plan.organization_id = '46770000-0000-4000-8000-000000000010'
    and plan.id = '46770000-0000-4000-8000-000000000050';
  if v_plan.status is distinct from 'terminated' then
    raise exception 'the replacement did not end the plan of the replaced device';
  end if;
  if v_plan.maintenance_coverage_id is distinct from '46770000-0000-4000-8000-000000000044'::uuid
     or (
       select coverage.status from public.maintenance_coverages coverage
       where coverage.organization_id = '46770000-0000-4000-8000-000000000010'
         and coverage.id = '46770000-0000-4000-8000-000000000044'
     ) is distinct from 'active' then
    raise exception 'an ended plan must keep its contract, and the contract stays active';
  end if;
  if not exists (
    select 1 from public.maintenance_plan_events event
    where event.organization_id = '46770000-0000-4000-8000-000000000010'
      and event.maintenance_plan_id = v_plan.id
      and event.event_type = 'status_changed'
      and event.request_operation = 'equipment_replace'
      and event.reason = 'Gerät getauscht'
      and event.before_snapshot->>'status' = 'active'
      and event.after_snapshot->>'status' = 'terminated'
  ) then
    raise exception 'the ended plan has no history event with the reason „Gerät getauscht“';
  end if;
  if exists (
    select 1 from pg_temp.due_of(v_plan.id) due_work
    where due_work.status is distinct from 'cancelled'
      or due_work.exception_reason is distinct from 'Gerät getauscht'
  ) or (select count(*) from pg_temp.due_of(v_plan.id)) is distinct from 2::bigint then
    raise exception 'the ended plan''s open due work did not close as cancelled with „Gerät getauscht“';
  end if;
  if exists (
    select 1 from pg_temp.due_of(v_plan.id) due_work
    where (
      select count(*) from public.maintenance_due_work_events event
      where event.organization_id = due_work.organization_id
        and event.maintenance_due_work_id = due_work.id
        and event.event_type = 'cancelled'
        and event.request_operation = 'equipment_replace'
        and event.reason = 'Gerät getauscht'
        and event.before_snapshot->>'status' = 'visit_created'
        and event.after_snapshot->>'status' = 'cancelled'
    ) is distinct from 1::bigint
  ) then
    raise exception 'each closed due item needs exactly one history event from visit_created to cancelled';
  end if;
  if not exists (
    select 1 from public.installed_equipment_events event
    where event.organization_id = '46770000-0000-4000-8000-000000000010'
      and event.equipment_id = '46770000-0000-4000-8000-000000000040'
      and event.event_type = 'maintenance_plan_ended'
      and event.after_snapshot->'subject'->>'maintenancePlanId' = '46770000-0000-4000-8000-000000000050'
  ) then
    raise exception 'the predecessor''s history does not name the ended plan';
  end if;

  -- The carried plan behaves as before: bound to the successor alone, its
  -- open item moved with its date, still running.
  select * into v_plan from public.maintenance_plans plan
  where plan.organization_id = '46770000-0000-4000-8000-000000000010'
    and plan.id = '46770000-0000-4000-8000-000000000053';
  if v_plan.status is distinct from 'active' or (
    select array_agg(link.equipment_id) from public.maintenance_plan_revision_equipment link
    where link.organization_id = '46770000-0000-4000-8000-000000000010'
      and link.maintenance_plan_revision_id = v_plan.current_revision_id
  ) is distinct from array['46770000-0000-4000-8000-000000000060'::uuid] then
    raise exception 'the carried plan is not running on the successor alone';
  end if;
  if exists (
    select 1 from pg_temp.due_of(v_plan.id) due_work
    where due_work.status <> 'open' or due_work.maintenance_plan_revision_id <> v_plan.current_revision_id
  ) or not exists (select 1 from pg_temp.due_of(v_plan.id)) then
    raise exception 'the carried plan''s open due work did not move to its new revision';
  end if;
end $$;

-- The second visit job is cancelled and reopened before the correction; its
-- history keeps the cancellation.
reset role;
set local session_replication_role = replica;
insert into public.work_execution_events (
  organization_id, job_id, event_type, from_state, to_state, previous_version, resulting_version,
  gate_fingerprint, created_by
) values
('46770000-0000-4000-8000-000000000010', '46770000-0000-4000-8000-000000000031', 'cancelled',
 'not_started', 'cancelled', 1, 2, repeat('0', 64), '46770000-0000-4000-8000-000000000001'),
('46770000-0000-4000-8000-000000000010', '46770000-0000-4000-8000-000000000031', 'restored',
 'cancelled', 'not_started', 2, 3, repeat('0', 64), '46770000-0000-4000-8000-000000000001');
set local session_replication_role = origin;
set local role service_role;

-- Correcting the replacement, with a reason of the full 1000 characters,
-- restores the ended plan and its due work.
select public.correct_installed_equipment_terminal_action(
  '46770000-0000-4000-8000-000000000010', '46770000-0000-4000-8000-000000000040',
  (select equipment.version from public.installed_equipment equipment
   where equipment.organization_id = '46770000-0000-4000-8000-000000000010'
     and equipment.id = '46770000-0000-4000-8000-000000000040'),
  (select event.id from public.installed_equipment_events event
   where event.organization_id = '46770000-0000-4000-8000-000000000010'
     and event.equipment_id = '46770000-0000-4000-8000-000000000040' and event.event_type = 'replaced'),
  now(), 'Falsche Anlage ersetzt ' || repeat('x', 977), '46770000-0000-4000-8000-000000000001',
  '46770000-0000-4000-8000-000000000074'
);

do $$
declare
  v_first public.maintenance_due_work%rowtype;
  v_second public.maintenance_due_work%rowtype;
begin
  if (
    select plan.status from public.maintenance_plans plan
    where plan.organization_id = '46770000-0000-4000-8000-000000000010'
      and plan.id = '46770000-0000-4000-8000-000000000050'
  ) is distinct from 'active' then
    raise exception 'the correction did not restore the ended plan to its earlier status';
  end if;
  if not exists (
    select 1 from public.maintenance_plan_events event
    where event.organization_id = '46770000-0000-4000-8000-000000000010'
      and event.maintenance_plan_id = '46770000-0000-4000-8000-000000000050'
      and event.event_type = 'status_changed'
      and event.request_operation = 'equipment_replace_correct'
      and event.after_snapshot->>'status' = 'active'
      and event.request_payload ? 'restoresEventId'
  ) then
    raise exception 'the restored plan has no history event naming the ending it undoes';
  end if;
  select * into v_first from pg_temp.due_of('46770000-0000-4000-8000-000000000050') limit 1;
  select * into v_second from pg_temp.due_of('46770000-0000-4000-8000-000000000050') offset 1 limit 1;
  if v_first.status is distinct from 'visit_created'
     or v_first.job_id is distinct from '46770000-0000-4000-8000-000000000030'::uuid
     or v_first.exception_reason is not null then
    raise exception 'the correction did not restore the overdue item to its visit';
  end if;
  if v_second.status is distinct from 'open' or v_second.job_id is not null then
    raise exception 'an item whose visit job was cancelled since the replacement must open again without the job';
  end if;
  if exists (
    select 1 from pg_temp.due_of('46770000-0000-4000-8000-000000000050') due_work
    where (
      select count(*) from public.maintenance_due_work_events event
      where event.organization_id = due_work.organization_id
        and event.maintenance_due_work_id = due_work.id
        and event.event_type = 'equipment_replaced'
        and event.request_operation = 'equipment_replace_correct'
        and event.before_snapshot->>'status' = 'cancelled'
        and event.after_snapshot->>'status' = due_work.status::text
    ) is distinct from 1::bigint
  ) then
    raise exception 'each restored due item needs exactly one history event from cancelled to its restored status';
  end if;
  if (
    select array_agg(link.equipment_id) from public.maintenance_plans plan
    join public.maintenance_plan_revision_equipment link
      on link.maintenance_plan_revision_id = plan.current_revision_id
     and link.organization_id = plan.organization_id
    where plan.organization_id = '46770000-0000-4000-8000-000000000010'
      and plan.id = '46770000-0000-4000-8000-000000000053'
  ) is distinct from array['46770000-0000-4000-8000-000000000040'::uuid] then
    raise exception 'the correction did not carry the carried plan back to the predecessor';
  end if;
end $$;

-- A second replacement ends the plan again; once the office archived the
-- ended plan, the correction is refused instead of reviving an archived plan.
select pg_temp.replace('46770000-0000-4000-8000-000000000010', '46770000-0000-4000-8000-000000000001',
  '46770000-0000-4000-8000-000000000061',
  jsonb_build_array(pg_temp.plan_choice('46770000-0000-4000-8000-000000000050', 'end'),
    pg_temp.plan_choice('46770000-0000-4000-8000-000000000053', 'leave', 'Abgasmessung bleibt am Altgerät')),
  '46770000-0000-4000-8000-000000000075');
do $$
declare
  v_reopened public.maintenance_due_work%rowtype;
begin
  select * into v_reopened from pg_temp.due_of('46770000-0000-4000-8000-000000000050') offset 1 limit 1;
  if v_reopened.status is distinct from 'cancelled'
     or v_reopened.exception_reason is distinct from 'Gerät getauscht' then
    raise exception 'the second replacement must cancel the due item reopened by correction';
  end if;
  if (
    select count(*) from public.maintenance_due_work_events event
    where event.organization_id = '46770000-0000-4000-8000-000000000010'
      and event.maintenance_due_work_id = v_reopened.id
      and event.idempotency_key = md5('46770000-0000-4000-8000-000000000075:' || v_reopened.id::text)::uuid
      and event.event_type = 'cancelled'
      and event.request_operation = 'equipment_replace'
      and event.reason = 'Gerät getauscht'
      and event.before_snapshot->>'status' = 'open'
      and event.after_snapshot->>'status' = 'cancelled'
  ) is distinct from 1::bigint then
    raise exception 'the reopened due item needs its own second-replacement event from open to cancelled';
  end if;
end $$;
select public.set_maintenance_plan_archived(
  '46770000-0000-4000-8000-000000000010', '46770000-0000-4000-8000-000000000050',
  (select plan.version from public.maintenance_plans plan
   where plan.organization_id = '46770000-0000-4000-8000-000000000010'
     and plan.id = '46770000-0000-4000-8000-000000000050'),
  true, 'Plan abgelegt', '46770000-0000-4000-8000-000000000001', '46770000-0000-4000-8000-000000000076'
);
select pg_temp.expect_refusal('correction of an archived ended plan', $sql$
  select public.correct_installed_equipment_terminal_action(
    '46770000-0000-4000-8000-000000000010', '46770000-0000-4000-8000-000000000040',
    (select equipment.version from public.installed_equipment equipment
     where equipment.organization_id = '46770000-0000-4000-8000-000000000010'
       and equipment.id = '46770000-0000-4000-8000-000000000040'),
    (select event.id from public.installed_equipment_events event
     where event.organization_id = '46770000-0000-4000-8000-000000000010'
       and event.equipment_id = '46770000-0000-4000-8000-000000000040' and event.event_type = 'replaced'
       and event.idempotency_key = '46770000-0000-4000-8000-000000000075'),
    now(), 'Wieder falsch', '46770000-0000-4000-8000-000000000001', '46770000-0000-4000-8000-000000000077')
$sql$, 'installed_equipment_correction_plan_archived');

-- Check function grants by OID, independently of schema access.
reset role;
do $$
declare
  v_function oid;
  v_role text;
begin
  foreach v_function in array array[
    'app_private.end_maintenance_plan_with_equipment(public.maintenance_plans,bigint,uuid,uuid,uuid)'::regprocedure::oid,
    'app_private.restore_maintenance_plan_ended_with_equipment(uuid,uuid,bigint,uuid,text,uuid,uuid)'::regprocedure::oid
  ] loop
    if has_function_privilege('service_role', v_function, 'EXECUTE') is distinct from true then
      raise exception 'service_role must have EXECUTE on %', v_function::regprocedure;
    end if;
    foreach v_role in array array['anon', 'authenticated'] loop
      if has_function_privilege(v_role, v_function, 'EXECUTE') is distinct from false then
        raise exception '% must not have EXECUTE on %', v_role, v_function::regprocedure;
      end if;
    end loop;
  end loop;
end $$;

-- Browser roles cannot execute the new helpers.
reset role;
set local role authenticated;
select pg_temp.expect_refusal('authenticated restores an ended plan', $sql$
  select app_private.restore_maintenance_plan_ended_with_equipment(
    '46770000-0000-4000-8000-000000000010', '46770000-0000-4000-8000-000000000050', 1::bigint,
    '46770000-0000-4000-8000-000000000075', 'Fremder Versuch',
    '46770000-0000-4000-8000-000000000001', gen_random_uuid())
$sql$, 'permission denied');
reset role;
set local role anon;
select pg_temp.expect_refusal('anon restores an ended plan', $sql$
  select app_private.restore_maintenance_plan_ended_with_equipment(
    '46770000-0000-4000-8000-000000000010', '46770000-0000-4000-8000-000000000050', 1::bigint,
    '46770000-0000-4000-8000-000000000075', 'Fremder Versuch',
    '46770000-0000-4000-8000-000000000001', gen_random_uuid())
$sql$, 'permission denied');
reset role;
rollback;
