-- A schedule write must never take a job out of parking.
begin;
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
('15500000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'parked-job@example.test', '', now(), '{}',
 '{"first_name":"Office","last_name":"Fixture"}', now(), now());

create function pg_temp.plan_visit(org uuid, actor uuid, series jsonb, visit jsonb, request uuid)
returns uuid[] language sql as $$
  select public.create_planning_entry_materialized(org, actor, series, jsonb_build_array(visit), '[]',
    request, '{}', 'capacity', '{}', 'qualification');
$$;
grant execute on function pg_temp.plan_visit(uuid, uuid, jsonb, jsonb, uuid) to service_role;
set local role service_role;
do $$
declare
  actor constant uuid := '15500000-0000-4000-8000-000000000001';
  org constant uuid := gen_random_uuid();
  target constant uuid := gen_random_uuid();
  legacy constant uuid := gen_random_uuid();
  client constant uuid := gen_random_uuid();
  site constant uuid := gen_random_uuid();
  equipment constant uuid := gen_random_uuid();
  plan constant uuid := gen_random_uuid();
  template uuid;
  due public.maintenance_due_work;
  day constant date := (clock_timestamp() at time zone 'Europe/Berlin')::date + 30;
  visit constant jsonb := jsonb_build_object('jobId', target, 'entryKind', 'job_visit',
    'timeKind', 'all_day', 'originalStartLocal', day::timestamp, 'startDate', day, 'endDateExclusive', day + 1);
  series constant jsonb := jsonb_build_object('jobId', target, 'entryKind', 'job_visit',
    'timeKind', 'all_day', 'startsAtLocal', day::timestamp, 'durationDays', 1, 'frequency', 'daily',
    'interval', 1, 'segmentStartLocal', day::timestamp, 'generatedThroughLocal', day::timestamp);
  more constant jsonb := jsonb_build_array(visit || jsonb_build_object(
    'originalStartLocal', (day + 1)::timestamp, 'startDate', day + 1, 'endDateExclusive', day + 2));
  request constant uuid := gen_random_uuid();
  series_request constant uuid := gen_random_uuid();
  saved uuid[];
  series_visits uuid[];
  segment uuid;
  scheduled uuid;
  moved_version integer;
  owner_id uuid;
begin
  insert into public.organizations (id, name, admin_id, unique_code) values (org, 'Parking', actor, 'PARKTEST');
  select id into strict owner_id from public.employee_records where organization_id = org and user_id = actor;
  insert into public.clients (id, organization_id, name) values (client, org, 'Customer');
  insert into public.client_sites (id, organization_id, client_id, name, is_primary, created_by)
  values (site, org, client, 'Site', true, actor);
  insert into public.jobs (id, organization_id, client_id, site_id, title, created_by, execution_state)
  values (target, org, client, site, 'Service', actor, 'in_progress'), (legacy, org, client, site, 'Legacy', actor, null);

  -- Give the job one due item so scheduling uses the complete maintenance write.
  template := public.create_work_template(org, 'job', 'Service', actor);
  perform public.save_work_template_draft(p_organization_id => org, p_template_id => template,
    p_actor_id => actor, p_name => 'Service', p_items => jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid(), 'item_kind', 'checklist', 'content', 'Inspect',
      'requirement_state', 'required', 'sort_order', 0)));
  perform public.create_installed_equipment(org, equipment, jsonb_build_object(
    'clientId', client, 'siteId', site, 'name', 'Boiler', 'category', 'heat_generation',
    'state', 'active', 'identifiers', '[]'::jsonb), actor, gen_random_uuid());
  perform public.create_maintenance_plan_with_due_work(org, plan, gen_random_uuid(), jsonb_build_object(
    'clientId', client, 'siteId', site, 'status', 'active',
    'templateVersionId', public.publish_work_template(org, template, actor),
    'effectiveFromDate', day - 30, 'firstDueDate', day, 'intervalMonths', 12,
    'dueWindowBeforeDays', 0, 'dueWindowAfterDays', 0, 'plannedDurationMinutes', 60,
    'nextDueBasis', 'planned_due_date', 'reason', 'Annual service', 'equipmentIds', jsonb_build_array(equipment)),
    actor, gen_random_uuid(), day);
  select * into strict due from public.maintenance_due_work where maintenance_plan_id = plan;
  perform public.link_maintenance_due_visit(org, array[due.id], target, null, array[due.version],
    'Service', actor, gen_random_uuid());
  select * into strict due from public.maintenance_due_work where maintenance_plan_id = plan;

  saved := pg_temp.plan_visit(org, actor, null, visit, request);
  series_visits := pg_temp.plan_visit(org, actor, series, visit, series_request);
  select series_id into strict segment from public.planning_occurrences where id = series_visits[1];
  if cardinality(saved) is distinct from 1 or cardinality(series_visits) is distinct from 1
    or (select count(*) from public.planning_occurrences where job_id = target and status = 'scheduled') <> 2
  then raise exception 'open job did not get a single visit and a series'; end if;

  perform public.park_work_target(org, actor, 'job', target, 0, 'material', null, owner_id, day);
  if pg_temp.plan_visit(org, actor, null, visit, request)
       is distinct from saved
    or pg_temp.plan_visit(org, actor, series, visit, series_request)
       is distinct from series_visits
  then raise exception 'parking changed the answer to an equal retry'; end if;

  begin
    perform pg_temp.plan_visit(org, actor, null, visit, gen_random_uuid());
    raise exception 'single visit saved on parked job';
  exception when raise_exception then if sqlerrm <> 'planning_job_parked' then raise; end if;
  end;
  begin
    perform pg_temp.plan_visit(org, actor, series, visit, gen_random_uuid());
    raise exception 'series saved on parked job';
  exception when raise_exception then if sqlerrm <> 'planning_job_parked' then raise; end if;
  end;
  begin
    perform public.extend_planning_series_materialization(org, actor, segment, day::timestamp, more, '[]',
      '{}', 'capacity', '{}', 'qualification');
    raise exception 'series extended on parked job';
  exception when raise_exception then if sqlerrm <> 'planning_job_parked' then raise; end if;
  end;
  begin
    perform public.schedule_maintenance_visit(org, actor, due.id, due.version, visit, '[]', gen_random_uuid(),
      '{}', 'capacity', '{}', 'qualification');
    raise exception 'maintenance visit saved on parked job';
  exception when raise_exception then if sqlerrm <> 'planning_job_parked' then raise; end if;
  end;
  begin
    perform public.update_job_with_visit_assessment(org, target, actor, jsonb_build_object('planned_date', day),
      false, '{}', day, '{}', '[]', '{}', 'coverage', null, null, false, null);
    raise exception 'job edit planned a parked job';
  exception when raise_exception then if sqlerrm <> 'planning_job_parked' then raise; end if;
  end;
  begin
    perform pg_temp.plan_visit(gen_random_uuid(), actor, null, visit, gen_random_uuid());
    raise exception 'foreign parked job accepted';
  exception when raise_exception then
    if sqlerrm <> 'planning occurrence job organization mismatch' then raise; end if;
  end;
  begin
    update public.planning_occurrences set status = 'scheduled' where id = saved[1];
    raise exception 'cancelled visit restored on parked job';
  exception when raise_exception then if sqlerrm <> 'planning_job_parked' then raise; end if;
  end;
  if (select count(*) from public.planning_occurrences where job_id = target) <> 2
    or exists (select 1 from public.planning_occurrences where job_id = target and status <> 'cancelled')
    or (select count(*) from public.planning_series where job_id = target) <> 1
    or (select generated_through_local from public.planning_series where id = segment) is distinct from day::timestamp
    or (select version from public.maintenance_due_work where id = due.id) is distinct from due.version
    or not exists (select 1 from public.jobs where id = target and status = 'geparkt' and planned_date is null)
  then raise exception 'a refused plan left changes on the parked job'; end if;

  -- The job form changes the status in the same save only for a legacy row.
  update public.jobs set status = 'geparkt' where id = legacy;
  perform public.update_job_with_visit_assessment(org, legacy, actor,
    jsonb_build_object('planned_date', day, 'status', 'nicht_bearbeitet'),
    false, '{}', day, '{}', '[]', '{}', 'coverage', null, null, false, null);
  select id into strict scheduled from public.planning_occurrences where job_id = legacy and status = 'scheduled';
  begin
    update public.planning_occurrences set job_id = target where id = scheduled;
    raise exception 'scheduled visit moved to a parked job';
  exception when raise_exception then if sqlerrm <> 'planning_job_parked' then raise; end if;
  end;

  -- Reproduce a visit left on a parked job before the guard existed.
  update public.jobs set status = 'geparkt' where id = legacy;
  moved_version := public.update_planning_occurrence(org, actor, scheduled, 1,
    jsonb_build_object('startDate', day + 1, 'endDateExclusive', day + 2),
    '[]', '{}', 'capacity', '{}', 'qualification');
  perform public.update_job_with_visit_assessment(org, legacy, actor, jsonb_build_object('planned_time', '10:00'),
    false, '{}', day, '{}', '[]', '{}', 'coverage', null, null, false, null);
  select version into strict moved_version from public.planning_occurrences
  where id = scheduled and status = 'scheduled'
    and start_at = (day + 1 + time '10:00') at time zone 'Europe/Berlin';
  perform public.set_planning_occurrence_status(org, actor, scheduled, moved_version, 'cancelled', 'No longer needed');
  if not exists (select 1 from public.planning_occurrences
    where id = scheduled and job_id = legacy and time_kind = 'timed' and status = 'cancelled')
  then raise exception 'could not move and cancel an old visit'; end if;

  perform public.transition_work_execution(org, actor, 'job', target, 0, 'interrupted', 'Waiting for parts');
  if not exists (select 1 from public.jobs
    where id = target and status = 'geparkt' and execution_state = 'interrupted')
  then raise exception 'interrupting a parked job did not keep it parked and interrupted'; end if;
  begin
    perform pg_temp.plan_visit(org, actor, null, visit, gen_random_uuid());
    raise exception 'visit saved on an interrupted parked job';
  exception when raise_exception then if sqlerrm <> 'planning_job_parked' then raise; end if;
  end;
  begin
    perform public.transition_work_execution(org, actor, 'job', target, 1, 'in_progress');
    raise exception 'interrupted job resumed while parked';
  exception when raise_exception then if sqlerrm <> 'work_transition_start_blocked' then raise; end if;
  end;

  perform public.unpark_job_into_schedule_with_visit_assessment(org, actor, target, 1, 'Ready for service',
    jsonb_build_object('planned_date', day), false, '{}', day, '{}', '[]', '{}', 'coverage', null, null, false, null);
  if not exists (select 1 from public.jobs
    where id = target and status = 'in_bearbeitung' and execution_state = 'interrupted')
  then raise exception 'unparking an interrupted job did not restore its working status'; end if;
  if not exists (select 1 from public.planning_occurrences where legacy_source_job_id = target and status = 'scheduled')
  then raise exception 'unpark did not schedule the job'; end if;
  perform public.update_job_with_visit_assessment(org, target, actor, jsonb_build_object('planned_date', day + 2),
    false, '{}', day + 2, '{}', '[]', '{}', 'coverage', null, null, false, null);
  if not exists (select 1 from public.planning_occurrences where legacy_source_job_id = target and start_date = day + 2)
  then raise exception 'job edit did not move the visit after unpark'; end if;
  if cardinality(public.extend_planning_series_materialization(org, actor, segment, day::timestamp, more, '[]',
      '{}', 'capacity', '{}', 'qualification'))
    is distinct from 1 then raise exception 'could not extend after unpark'; end if;
  scheduled := public.schedule_maintenance_visit(org, actor, due.id, due.version, visit, '[]', gen_random_uuid(),
    '{}', 'capacity', '{}', 'qualification');
  if (select planning_occurrence_id from public.maintenance_due_work where id = due.id) is distinct from scheduled
    or scheduled is null then raise exception 'could not schedule maintenance after unpark'; end if;

  perform public.transition_work_execution(org, actor, 'job', target, 1, 'in_progress');
  perform public.transition_work_execution(org, actor, 'job', target, 2, 'interrupted', 'Waiting for access');
  if not exists (select 1 from public.jobs
    where id = target and status = 'in_bearbeitung' and execution_state = 'interrupted')
  then raise exception 'interrupting a job with resolved parking parked it again'; end if;
end $$;
rollback;
