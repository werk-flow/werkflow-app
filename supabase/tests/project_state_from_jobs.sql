-- A project without its own state follows its jobs in every function that
-- decides by its state (werk-flow/werkflow-planning#1255): a change by hand,
-- parking, work that waits for the project, a material reservation, a purchase
-- order and a work template (werk-flow/werkflow-planning#1326), which also reads
-- a job's own state. A project with its own state and one without jobs keep
-- their behaviour. project_state_from_jobs_concurrency.sql holds the writers
-- against a job that changes at the same moment, and
-- work_handover_project_state.sql holds the rule itself,
-- app_private.resolve_project_execution_state.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('12550000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'project-state-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('12550000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'project-state-outsider@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code) values
('12550000-0000-4000-8000-000000000010', 'Projektstand SQL',
 '12550000-0000-4000-8000-000000000001', 'PRJSTATE'),
('12550000-0000-4000-8000-000000000011', 'Projektstand SQL Fremd',
 '12550000-0000-4000-8000-000000000002', 'PRJSTATEX');
insert into public.inventory_suppliers (id, organization_id, name) values
('12550000-0000-4000-8000-000000000060', '12550000-0000-4000-8000-000000000010', 'Großhandel Nordrohr'),
('12550000-0000-4000-8000-000000000061', '12550000-0000-4000-8000-000000000011', 'Fremdlieferant');
insert into public.inventory_items (id, organization_id, name, item_type, unit) values
('12550000-0000-4000-8000-000000000020', '12550000-0000-4000-8000-000000000010',
 'Pressfitting 15 mm', 'material', 'piece');
insert into public.inventory_locations (id, organization_id, name, location_type) values
('12550000-0000-4000-8000-000000000030', '12550000-0000-4000-8000-000000000010', 'Hauptlager', 'storage');
do $$ begin
  perform public.record_inventory_movement('12550000-0000-4000-8000-000000000010',
    '12550000-0000-4000-8000-000000000001', '12550000-0000-4000-8000-000000000020',
    '12550000-0000-4000-8000-000000000030', 'initial_count', 1000);
end $$;

-- A finished job from before the work states: only its old status says so.
insert into public.jobs (id, organization_id, title, job_number, created_by, status, execution_state) values
('12550000-0000-4000-8000-000000000050', '12550000-0000-4000-8000-000000000010',
 'Altauftrag', 'PS-ALT', '12550000-0000-4000-8000-000000000001', 'fertig', null);

-- A project with one job per given state and one planned line of its own. The
-- line carries the project's id, so the helpers below find it.
create function pg_temp.make_project(
  p_own_state text,
  p_old_status text,
  p_job_states text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_org constant uuid := '12550000-0000-4000-8000-000000000010';
  v_admin constant uuid := '12550000-0000-4000-8000-000000000001';
  v_project constant uuid := gen_random_uuid();
begin
  insert into public.projects (id, organization_id, name, created_by, execution_state_override, status_override)
  values (v_project, v_org, 'Heizungstausch', v_admin,
    p_own_state::public.work_execution_state, p_old_status::public.project_status);
  insert into public.jobs (organization_id, project_id, title, job_number, created_by, execution_state)
  select v_org, v_project, 'Montage ' || job.position,
    'PS-' || left(v_project::text, 8) || '-' || job.position, v_admin, job.state
  from unnest(p_job_states::public.work_execution_state[]) with ordinality job(state, position);
  insert into public.job_material_lines (id, organization_id, project_id, item_id, planned_quantity)
  values (v_project, v_org, v_project, '12550000-0000-4000-8000-000000000020', 10);
  return v_project;
end;
$$;

-- Each call uses the version of the moment, so a refusal is about the state and
-- nothing else.
create function pg_temp.change_state(p_org uuid, p_actor uuid, p_project uuid, p_to text) returns void
language sql as $$
  select from public.transition_work_execution(
    p_organization_id => p_org, p_actor_id => p_actor, p_target_type => 'project', p_target_id => p_project,
    p_expected_version => (select execution_version from public.projects where id = p_project),
    p_to_state => p_to::public.work_execution_state, p_reason => 'Absprache mit dem Kunden.',
    p_override_gates => p_to = 'execution_complete');
$$;

create function pg_temp.park(p_org uuid, p_actor uuid, p_project uuid) returns void
language sql as $$
  select from public.park_work_target(p_org, p_actor, 'project', p_project,
    (select execution_version from public.projects where id = p_project), 'material', null,
    (select id from public.employee_records where organization_id = p_org and user_id = p_actor),
    (now() at time zone 'Europe/Berlin')::date);
$$;

create function pg_temp.start_job(p_org uuid, p_actor uuid, p_job uuid) returns void
language sql as $$
  select from public.transition_work_execution(
    p_organization_id => p_org, p_actor_id => p_actor, p_target_type => 'job', p_target_id => p_job,
    p_expected_version => 0, p_to_state => 'in_progress');
$$;

create function pg_temp.reserve(p_org uuid, p_actor uuid, p_project uuid, p_quantity numeric) returns void
language sql as $$
  select public.set_job_material_reservation(p_org, p_actor, p_project,
    '12550000-0000-4000-8000-000000000020', '12550000-0000-4000-8000-000000000030', p_quantity);
$$;

create function pg_temp.place_order(p_org uuid, p_actor uuid, p_supplier uuid, p_project uuid) returns void
language sql as $$
  select public.create_purchase_order(p_org, p_actor, gen_random_uuid(), p_supplier, null, p_project, null,
    'bestellt', null, null, jsonb_build_array(jsonb_build_object(
      'itemId', '12550000-0000-4000-8000-000000000020', 'quantity', 2, 'unitText', 'Stück', 'unit', 'piece')));
$$;

-- A published template with one instruction; answers its version.
create function pg_temp.make_template(p_org uuid, p_actor uuid, p_target text) returns uuid
language plpgsql as $$
declare
  v_template constant uuid := public.create_work_template(p_org, p_target, 'Heizungswartung', p_actor);
begin
  perform public.save_work_template_draft(p_org, v_template, p_actor, 'Heizungswartung', null,
    jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'item_kind', 'task',
      'content', 'Anlage prüfen', 'requirement_state', 'required', 'sort_order', 0)));
  return public.publish_work_template(p_org, v_template, p_actor);
end;
$$;

create function pg_temp.apply_template(p_org uuid, p_actor uuid, p_version uuid, p_job uuid, p_project uuid)
returns void language sql as $$
  select public.apply_work_template(p_org, p_version, p_actor, gen_random_uuid()::text,
    p_job_id => p_job, p_project_id => p_project);
$$;

-- The refusal of one statement, or null when it went through.
create function pg_temp.refusal(p_statement text) returns text language plpgsql as $$
begin
  execute p_statement;
  return null;
exception when others then
  return sqlerrm;
end;
$$;

create function pg_temp.expect(p_label text, p_actual text, p_expected text) returns void
language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception '%: expected %, got %', p_label, coalesce(p_expected, 'nothing'), coalesce(p_actual, 'nothing');
  end if;
end;
$$;

grant execute on function
  pg_temp.make_project(text, text, text), pg_temp.change_state(uuid, uuid, uuid, text),
  pg_temp.park(uuid, uuid, uuid), pg_temp.start_job(uuid, uuid, uuid),
  pg_temp.reserve(uuid, uuid, uuid, numeric), pg_temp.place_order(uuid, uuid, uuid, uuid),
  pg_temp.make_template(uuid, uuid, text), pg_temp.apply_template(uuid, uuid, uuid, uuid, uuid),
  pg_temp.refusal(text), pg_temp.expect(text, text, text)
to service_role;
set local role service_role;

-- A change by hand. An accepted one gives the project its own state, and the
-- history names the state it had before. A refused one leaves no trace.
do $$
declare
  v_org constant uuid := '12550000-0000-4000-8000-000000000010';
  v_admin constant uuid := '12550000-0000-4000-8000-000000000001';
  v_case record;
  v_project uuid;
  v_history text;
begin
  for v_case in select * from (values
    -- The jobs decide.
    ('a running project interrupted', null, null, '{in_progress,not_started}', 'interrupted',
      null, 'in_progress > interrupted, override_set'),
    ('a running project completed', null, null, '{in_progress,execution_complete}', 'execution_complete',
      null, 'in_progress > execution_complete, override_set'),
    ('a running project cancelled', null, null, '{in_progress}', 'cancelled',
      null, 'in_progress > cancelled, cancelled'),
    ('an interrupted project continued', null, null, '{interrupted,not_started}', 'in_progress',
      null, 'interrupted > in_progress, override_set'),
    ('a complete project reopened', null, null, '{execution_complete,execution_complete}', 'in_progress',
      null, 'execution_complete > in_progress, reopened'),
    ('a cancelled project restored', null, null, '{cancelled,cancelled}', 'not_started',
      null, 'cancelled > not_started, restored'),
    ('a complete project cancelled', null, null, '{execution_complete,execution_complete}', 'cancelled',
      'work_transition_not_allowed', null),
    ('a complete project with a cancelled job cancelled', null, null, '{execution_complete,cancelled}', 'cancelled',
      'work_transition_not_allowed', null),
    ('a running project started', null, null, '{in_progress}', 'in_progress',
      'work_transition_same_state', null),
    ('an old finished status beside a running job cancelled', null, 'abgeschlossen', '{in_progress}', 'cancelled',
      null, 'in_progress > cancelled, cancelled'),
    -- Its own state decides, whatever the jobs say.
    ('own state not started, complete jobs, cancelled', 'not_started', null, '{execution_complete}', 'cancelled',
      null, 'not_started > cancelled, cancelled'),
    ('own state running, complete jobs, interrupted', 'in_progress', null, '{execution_complete}', 'interrupted',
      null, 'in_progress > interrupted, override_set'),
    ('own state complete, a running job, cancelled', 'execution_complete', null, '{in_progress}', 'cancelled',
      'work_transition_not_allowed', null),
    -- Without jobs the old status decides.
    ('no jobs, started', null, null, '{}', 'in_progress',
      null, 'not_started > in_progress, override_set'),
    ('no jobs, old status running, interrupted', null, 'in_bearbeitung', '{}', 'interrupted',
      null, 'in_progress > interrupted, override_set'),
    ('no jobs, old status finished, cancelled', null, 'abgeschlossen', '{}', 'cancelled',
      'work_transition_not_allowed', null)
  ) cases(label, own_state, old_status, job_states, to_state, refusal, history) loop
    v_project := pg_temp.make_project(v_case.own_state, v_case.old_status, v_case.job_states);
    perform pg_temp.expect(v_case.label,
      pg_temp.refusal(format('select pg_temp.change_state(%L, %L, %L, %L)', v_org, v_admin, v_project, v_case.to_state)),
      v_case.refusal);
    perform pg_temp.expect('own state after ' || v_case.label,
      (select execution_state_override::text from public.projects where id = v_project),
      case when v_case.refusal is null then v_case.to_state else v_case.own_state end);
    select string_agg(event.from_state || ' > ' || event.to_state || ', ' || event.event_type, '; ')
    into v_history from public.work_execution_events event where event.project_id = v_project;
    perform pg_temp.expect('history of ' || v_case.label, v_history, v_case.history);
  end loop;

  -- Handing the state back lets the jobs decide again.
  v_project := pg_temp.make_project(null, null, '{in_progress}');
  perform pg_temp.change_state(v_org, v_admin, v_project, 'interrupted');
  perform public.clear_project_execution_override(v_org, v_admin, v_project, 1, 'Die Aufträge entscheiden wieder.');
  perform pg_temp.expect('interrupting again after the jobs decide again',
    pg_temp.refusal(format('select pg_temp.change_state(%L, %L, %L, %L)', v_org, v_admin, v_project, 'interrupted')), null);
end;
$$;

-- Parking refuses finished work and leaves no parking on it.
do $$
declare
  v_org constant uuid := '12550000-0000-4000-8000-000000000010';
  v_admin constant uuid := '12550000-0000-4000-8000-000000000001';
  v_case record;
  v_project uuid;
begin
  for v_case in select * from (values
    ('every job complete', null, null, '{execution_complete,execution_complete}', false),
    ('every job cancelled', null, null, '{cancelled}', false),
    ('one job still running', null, null, '{execution_complete,in_progress}', true),
    ('an old finished status beside a running job', null, 'abgeschlossen', '{in_progress}', true),
    ('own state running, every job complete', 'in_progress', null, '{execution_complete}', true),
    ('own state complete, one job running', 'execution_complete', null, '{in_progress}', false),
    ('no jobs', null, null, '{}', true),
    ('no jobs, old status finished', null, 'abgeschlossen', '{}', false)
  ) cases(label, own_state, old_status, job_states, is_open) loop
    v_project := pg_temp.make_project(v_case.own_state, v_case.old_status, v_case.job_states);
    perform pg_temp.expect('parking with ' || v_case.label,
      pg_temp.refusal(format('select pg_temp.park(%L, %L, %L)', v_org, v_admin, v_project)),
      case when not v_case.is_open then 'work_parking_terminal_work' end);
    if exists (select 1 from public.work_blockers where project_id = v_project and kind = 'parking')
      is distinct from v_case.is_open
    then raise exception 'parking with %: the stored parking does not match the answer', v_case.label; end if;
  end loop;
end;
$$;

-- Work that waits for a project starts once the project is complete.
do $$
declare
  v_org constant uuid := '12550000-0000-4000-8000-000000000010';
  v_admin constant uuid := '12550000-0000-4000-8000-000000000001';
  v_case record;
  v_project uuid;
  v_waiting_project uuid;
  v_waiting uuid;
begin
  for v_case in select * from (values
    ('every job complete', null, null, '{execution_complete,handed_over}', true),
    ('one job still running', null, null, '{execution_complete,in_progress}', false),
    ('every job cancelled', null, null, '{cancelled}', false),
    ('an old finished status beside a running job', null, 'abgeschlossen', '{in_progress}', false),
    ('own state complete, one job running', 'execution_complete', null, '{in_progress}', true),
    ('own state running, every job complete', 'in_progress', null, '{execution_complete}', false),
    ('no jobs, old status finished', null, 'abgeschlossen', '{}', true),
    ('no jobs', null, null, '{}', false)
  ) cases(label, own_state, old_status, job_states, is_satisfied) loop
    v_project := pg_temp.make_project(v_case.own_state, v_case.old_status, v_case.job_states);
    v_waiting_project := pg_temp.make_project(null, null, '{not_started}');
    select id into v_waiting from public.jobs where project_id = v_waiting_project;
    perform public.upsert_work_dependency(
      p_organization_id => v_org, p_actor_id => v_admin, p_dependency_id => null, p_expected_version => 0,
      p_dependent_job_id => v_waiting, p_dependent_project_id => null, p_predecessor_job_id => null,
      p_predecessor_project_id => v_project, p_predecessor_instruction_item_id => null,
      p_declared_kind => null, p_description => null, p_effect => 'blocks_start');
    perform pg_temp.expect('starting the waiting job with ' || v_case.label,
      pg_temp.refusal(format('select pg_temp.start_job(%L, %L, %L)', v_org, v_admin, v_waiting)),
      case when not v_case.is_satisfied then 'work_transition_start_blocked' end);
  end loop;
end;
$$;

-- A cancelled project takes no reservation and no purchase order.
do $$
declare
  v_org constant uuid := '12550000-0000-4000-8000-000000000010';
  v_admin constant uuid := '12550000-0000-4000-8000-000000000001';
  v_supplier constant uuid := '12550000-0000-4000-8000-000000000060';
  v_case record;
  v_project uuid;
  v_expected text;
begin
  for v_case in select * from (values
    ('every job cancelled', null, '{cancelled,cancelled}', true),
    ('one job still open', null, '{cancelled,not_started}', false),
    ('every job complete', null, '{execution_complete}', false),
    ('own state cancelled, one job open', 'cancelled', '{not_started}', true),
    ('own state running, every job cancelled', 'in_progress', '{cancelled}', false),
    ('no jobs', null, '{}', false)
  ) cases(label, own_state, job_states, is_cancelled) loop
    v_project := pg_temp.make_project(v_case.own_state, null, v_case.job_states);
    v_expected := case when v_case.is_cancelled then 'work_cancelled' end;
    perform pg_temp.expect('a reservation with ' || v_case.label,
      pg_temp.refusal(format('select pg_temp.reserve(%L, %L, %L, 5)', v_org, v_admin, v_project)), v_expected);
    perform pg_temp.expect('an order with ' || v_case.label,
      pg_temp.refusal(format('select pg_temp.place_order(%L, %L, %L, %L)', v_org, v_admin, v_supplier, v_project)),
      v_expected);
    if exists (select 1 from public.inventory_reservations where job_material_line_id = v_project)
        is not distinct from v_case.is_cancelled
      or exists (select 1 from public.inventory_purchase_orders where project_id = v_project)
        is not distinct from v_case.is_cancelled
    then raise exception 'material with %: the stored rows do not match the answers', v_case.label; end if;
  end loop;

  -- Cancelling the last job releases nothing of the project's own lines, so what
  -- they hold can still be lowered and released, but not raised.
  v_project := pg_temp.make_project(null, null, '{not_started}');
  perform pg_temp.reserve(v_org, v_admin, v_project, 5);
  perform public.transition_work_execution(
    p_organization_id => v_org, p_actor_id => v_admin, p_target_type => 'job',
    p_target_id => (select id from public.jobs where project_id = v_project),
    p_expected_version => 0, p_to_state => 'cancelled', p_reason => 'Kunde hat abgesagt.');
  perform pg_temp.expect('raising a reservation after the last job was cancelled',
    pg_temp.refusal(format('select pg_temp.reserve(%L, %L, %L, 6)', v_org, v_admin, v_project)), 'work_cancelled');
  perform pg_temp.expect('lowering it',
    pg_temp.refusal(format('select pg_temp.reserve(%L, %L, %L, 2)', v_org, v_admin, v_project)), null);
  perform pg_temp.expect('releasing it',
    pg_temp.refusal(format('select pg_temp.reserve(%L, %L, %L, 0)', v_org, v_admin, v_project)), null);
  if exists (select 1 from public.inventory_reservations where job_material_line_id = v_project and quantity > 0)
  then raise exception 'a released reservation of a cancelled project still holds stock'; end if;
end;
$$;

-- Work that is complete, handed over or cancelled takes no work template.
do $$
declare
  v_org constant uuid := '12550000-0000-4000-8000-000000000010';
  v_admin constant uuid := '12550000-0000-4000-8000-000000000001';
  v_project_version constant uuid := pg_temp.make_template(v_org, v_admin, 'project');
  v_job_version constant uuid := pg_temp.make_template(v_org, v_admin, 'job');
  v_case record;
  v_project uuid;
  v_job uuid;
begin
  for v_case in select * from (values
    -- The jobs decide.
    ('an old finished status beside a running job', null, 'abgeschlossen', '{in_progress}', true),
    ('every job cancelled', null, null, '{cancelled,cancelled}', false),
    ('one job complete, one cancelled', null, null, '{execution_complete,cancelled}', false),
    ('every job complete', null, null, '{execution_complete,handed_over}', false),
    ('one job cancelled, one open', null, null, '{cancelled,not_started}', true),
    -- Its own state decides, whatever the jobs say.
    ('own state running, every job complete', 'in_progress', 'in_bearbeitung', '{execution_complete}', true),
    ('own state complete, one job running', 'execution_complete', 'abgeschlossen', '{in_progress}', false),
    ('own state handed over', 'handed_over', 'abgeschlossen', '{handed_over}', false),
    ('own state cancelled, one job open', 'cancelled', null, '{not_started}', false),
    -- Without jobs the old status decides.
    ('no jobs', null, null, '{}', true),
    ('no jobs, old status running', null, 'in_bearbeitung', '{}', true),
    ('no jobs, old status finished', null, 'abgeschlossen', '{}', false)
  ) cases(label, own_state, old_status, job_states, is_open) loop
    v_project := pg_temp.make_project(v_case.own_state, v_case.old_status, v_case.job_states);
    perform pg_temp.expect('a template with ' || v_case.label,
      pg_temp.refusal(format('select pg_temp.apply_template(%L, %L, %L, null, %L)',
        v_org, v_admin, v_project_version, v_project)),
      case when not v_case.is_open then 'work_template_target_not_incomplete' end);
    if exists (select 1 from public.job_instruction_items where project_id = v_project)
      is distinct from v_case.is_open
    then raise exception 'a template with %: the stored instruction does not match the answer', v_case.label; end if;
  end loop;

  for v_case in select * from (values
    ('not_started', true), ('in_progress', true), ('interrupted', true),
    ('execution_complete', false), ('handed_over', false), ('cancelled', false)
  ) cases(state, is_open) loop
    v_project := pg_temp.make_project(null, null, format('{%s}', v_case.state));
    select id into v_job from public.jobs where project_id = v_project;
    perform pg_temp.expect('a template on a job in ' || v_case.state,
      pg_temp.refusal(format('select pg_temp.apply_template(%L, %L, %L, %L, null)',
        v_org, v_admin, v_job_version, v_job)),
      case when not v_case.is_open then 'work_template_target_not_incomplete' end);
    if exists (select 1 from public.job_instruction_items where job_id = v_job) is distinct from v_case.is_open
    then raise exception 'a template on a job in %: the stored instruction does not match the answer', v_case.state; end if;
  end loop;
  perform pg_temp.expect('a template on a job with an old finished status',
    pg_temp.refusal(format('select pg_temp.apply_template(%L, %L, %L, %L, null)',
      v_org, v_admin, v_job_version, '12550000-0000-4000-8000-000000000050')),
    'work_template_target_not_incomplete');
end;
$$;

-- Another organization reaches none of it, neither with its own id nor with the owner's.
do $$
declare
  v_org constant uuid := '12550000-0000-4000-8000-000000000010';
  v_admin constant uuid := '12550000-0000-4000-8000-000000000001';
  v_foreign_org constant uuid := '12550000-0000-4000-8000-000000000011';
  v_outsider constant uuid := '12550000-0000-4000-8000-000000000002';
  v_foreign_supplier constant uuid := '12550000-0000-4000-8000-000000000061';
  v_project constant uuid := pg_temp.make_project(null, null, '{in_progress}');
  v_job constant uuid := (select id from public.jobs where project_id = v_project);
begin
  perform pg_temp.expect('foreign change', pg_temp.refusal(format(
    'select pg_temp.change_state(%L, %L, %L, %L)', v_foreign_org, v_outsider, v_project, 'interrupted')),
    'work_transition_target_not_found');
  perform pg_temp.expect('outsider change', pg_temp.refusal(format(
    'select pg_temp.change_state(%L, %L, %L, %L)', v_org, v_outsider, v_project, 'interrupted')),
    'work_transition_not_authorized');
  perform pg_temp.expect('foreign parking', pg_temp.refusal(format(
    'select pg_temp.park(%L, %L, %L)', v_foreign_org, v_outsider, v_project)), 'work_parking_target_not_found');
  perform pg_temp.expect('foreign reservation', pg_temp.refusal(format(
    'select pg_temp.reserve(%L, %L, %L, 1)', v_foreign_org, v_outsider, v_project)), 'line_not_found');
  perform pg_temp.expect('outsider reservation', pg_temp.refusal(format(
    'select pg_temp.reserve(%L, %L, %L, 1)', v_org, v_outsider, v_project)), 'not_authorized');
  perform pg_temp.expect('foreign order', pg_temp.refusal(format(
    'select pg_temp.place_order(%L, %L, %L, %L)', v_foreign_org, v_outsider, v_foreign_supplier, v_project)),
    'project_not_found');
  perform pg_temp.expect('foreign template on the project', pg_temp.refusal(format(
    'select pg_temp.apply_template(%L, %L, %L, null, %L)', v_foreign_org, v_outsider,
    pg_temp.make_template(v_foreign_org, v_outsider, 'project'), v_project)),
    'work_template_target_complete_or_missing');
  perform pg_temp.expect('foreign template on the job', pg_temp.refusal(format(
    'select pg_temp.apply_template(%L, %L, %L, %L, null)', v_foreign_org, v_outsider,
    pg_temp.make_template(v_foreign_org, v_outsider, 'job'), v_job)),
    'work_template_target_complete_or_missing');
  perform pg_temp.expect('outsider template', pg_temp.refusal(format(
    'select pg_temp.apply_template(%L, %L, %L, null, %L)', v_org, v_outsider,
    pg_temp.make_template(v_org, v_admin, 'project'), v_project)),
    'work_template_not_authorized');
  if exists (select 1 from public.job_instruction_items where project_id = v_project or job_id = v_job)
  then raise exception 'a foreign template reached the work'; end if;
  if exists (select 1 from public.projects where id = v_project
      and (execution_state_override is not null or status_override is not null))
  then raise exception 'a foreign call changed the project'; end if;
end;
$$;

rollback;
