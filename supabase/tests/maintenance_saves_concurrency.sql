-- Hold the first save at a row it needs. Queue the second save, then
-- release the row. Opposite lock orders now deadlock inside the real calls.
-- Only the synthetic fixtures cross sessions. Clean them before and after each race.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('fixture', 'dbname=postgres user=postgres');
select dblink_connect('first_save', 'dbname=postgres user=postgres');
select dblink_connect('second_save', 'dbname=postgres user=postgres');
select dblink_exec('first_save', 'set role service_role');
select dblink_exec('second_save', 'set role service_role');

create temporary table saves (name text primary key, statement text) on commit drop;
insert into saves values
('setup', $setup$
do $$
declare
  v_org constant uuid := 'e1614000-0000-4000-8000-000000000010';
  v_actor constant uuid := 'e1614000-0000-4000-8000-000000000001';
  v_plan constant uuid := 'e1614000-0000-4000-8000-000000000050';
  v_today constant date := (timezone('Europe/Berlin', now()))::date;
  v_next constant date := (v_today - 30 + interval '12 months')::date;
  v_template uuid;
  v_version uuid;
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  (v_actor, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'maintenance-saves@example.test', '', now(), '{}',
   '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  (v_org, 'Haustechnik Sonnenberg Tausch', v_actor, 'MSAVES');
  insert into public.clients (id, organization_id, name) values
  ('e1614000-0000-4000-8000-000000000020', v_org, 'Hausverwaltung Lindenhof');
  insert into public.client_sites (id, organization_id, client_id, name, is_primary, created_by) values
  ('e1614000-0000-4000-8000-000000000021', v_org, 'e1614000-0000-4000-8000-000000000020',
   'Heizraum', true, v_actor);
  v_template := public.create_work_template(v_org, 'job', 'Heizungswartung', v_actor);
  perform public.save_work_template_draft(
    p_organization_id => v_org, p_template_id => v_template, p_actor_id => v_actor,
    p_name => 'Heizungswartung',
    p_items => jsonb_build_array(jsonb_build_object(
      'id', 'e1614000-0000-4000-8000-000000000030', 'item_kind', 'checklist', 'content', 'Anlage warten',
      'requirement_state', 'required', 'group_label', null, 'notes', null, 'sort_order', 0))
  );
  v_version := public.publish_work_template(v_org, v_template, v_actor);
  perform public.create_installed_equipment(v_org, 'e1614000-0000-4000-8000-000000000040',
    jsonb_build_object('clientId', 'e1614000-0000-4000-8000-000000000020',
      'siteId', 'e1614000-0000-4000-8000-000000000021', 'name', 'Gaskessel alt',
      'category', 'heat_generation', 'state', 'active', 'identifiers', '[]'::jsonb),
    v_actor, gen_random_uuid());
  perform public.create_maintenance_plan(v_org, v_plan, 'e1614000-0000-4000-8000-000000000051',
    jsonb_build_object(
      'clientId', 'e1614000-0000-4000-8000-000000000020', 'siteId', 'e1614000-0000-4000-8000-000000000021',
      'maintenanceCoverageId', null, 'status', 'active', 'templateVersionId', v_version,
      'effectiveFromDate', v_today - 30, 'firstDueDate', v_today - 30, 'intervalMonths', 12,
      'dueWindowBeforeDays', 0, 'dueWindowAfterDays', 0, 'plannedDurationMinutes', 90,
      'nextDueBasis', 'planned_due_date', 'operationalInstructions', null, 'overlapReason', null,
      'reason', 'Wartungsplan angelegt',
      'equipmentIds', jsonb_build_array('e1614000-0000-4000-8000-000000000040')),
    v_actor, gen_random_uuid());

  -- The earlier date has the larger id.
  perform set_config('app.maintenance_write', 'true', true);
  insert into public.maintenance_due_work (
    id, organization_id, maintenance_plan_id, maintenance_plan_revision_id,
    original_due_date, due_date, window_start_date, window_end_date, created_by, updated_by
  ) values
  ('e1614000-0000-4000-8000-000000000062', v_org, v_plan, 'e1614000-0000-4000-8000-000000000051',
   v_today - 30, v_today - 30, v_today - 30, v_today - 30, v_actor, v_actor),
  ('e1614000-0000-4000-8000-000000000061', v_org, v_plan, 'e1614000-0000-4000-8000-000000000051',
   v_next, v_next, v_next, v_next, v_actor, v_actor);
end $$;
$setup$),
('visit', $visit$
  select id from public.create_maintenance_visit_job(
    'e1614000-0000-4000-8000-000000000010', 'e1614000-0000-4000-8000-000000000001',
    array['e1614000-0000-4000-8000-000000000061', 'e1614000-0000-4000-8000-000000000062']::uuid[],
    array[1, 1]::bigint[], 'Besuch', gen_random_uuid(),
    '{"title":"Wartung","client_id":"e1614000-0000-4000-8000-000000000020","site_id":"e1614000-0000-4000-8000-000000000021"}',
    '{}', (now() at time zone 'Europe/Berlin')::date, '{}', '[]', '{}', 'fingerprint', null, null, false,
    (select template_version_id from public.maintenance_plan_revisions where id = 'e1614000-0000-4000-8000-000000000051'), false)
$visit$),
('schedule', $schedule$
  select public.schedule_maintenance_visit(
    organization_id, 'e1614000-0000-4000-8000-000000000001', 'e1614000-0000-4000-8000-000000000061', 2,
    jsonb_build_object('jobId', id, 'entryKind', 'job_visit', 'timeKind', 'timed',
      'originalStartLocal', '2038-01-11T09:00', 'startAt', '2038-01-11T08:00:00Z', 'endAt', '2038-01-11T09:30:00Z'),
    '[]', gen_random_uuid(), '{}', 'capacity', '{}', 'qualification')
  from public.jobs where organization_id = 'e1614000-0000-4000-8000-000000000010'
$schedule$),
('cancel', $cancel$
  select execution_state from public.transition_work_execution(
    'e1614000-0000-4000-8000-000000000010', 'e1614000-0000-4000-8000-000000000001', 'job',
    (select id from public.jobs where organization_id = 'e1614000-0000-4000-8000-000000000010'),
    0, 'cancelled', 'Kunde hat abgesagt.')
$cancel$),
('replace', $replace$
  select id from public.replace_installed_equipment(
    'e1614000-0000-4000-8000-000000000010', 'e1614000-0000-4000-8000-000000000040',
    'e1614000-0000-4000-8000-000000000041', 1,
    '{"name":"Wärmepumpe neu","category":"heat_generation","state":"active","identifiers":[]}',
    now(), 'Kessel defekt, Wärmepumpe eingebaut', 'e1614000-0000-4000-8000-000000000001', gen_random_uuid(),
    '{"components":[],"plans":[{"planId":"e1614000-0000-4000-8000-000000000050","action":"end","expectedVersion":1}]}')
$replace$),
('correct', $correct$
  select id from public.correct_installed_equipment_terminal_action(
    'e1614000-0000-4000-8000-000000000010', 'e1614000-0000-4000-8000-000000000040', 2,
    (select id from public.installed_equipment_events
     where equipment_id = 'e1614000-0000-4000-8000-000000000040' and event_type = 'replaced'),
    now(), 'Wieder falsch', 'e1614000-0000-4000-8000-000000000001', gen_random_uuid())
$correct$);

create function pg_temp.start_save(connection text, action text) returns void language plpgsql as $$
declare
  pid integer;
begin
  select * into strict pid from dblink(connection, 'select pg_backend_pid()') as session(id integer);
  perform dblink_send_query(connection, (select statement from saves where name = action));
  while cardinality(pg_blocking_pids(pid)) = 0 and dblink_is_busy(connection) = 1 loop
  end loop;
  if cardinality(pg_blocking_pids(pid)) = 0 then
    perform * from dblink_get_result(connection) as result(answer text);
    raise exception '% did not wait for the other session', action;
  end if;
end $$;

create function pg_temp.finish_save(connection text) returns text language plpgsql as $$
declare
  answer text;
begin
  begin
    select * into strict answer from dblink_get_result(connection) as result(value text);
  exception when raise_exception then
    if sqlerrm <> 'maintenance_stale_version' then raise; end if;
    answer := sqlerrm;
  end;
  perform * from dblink_get_result(connection) as result(value text);
  return answer;
end $$;

create function pg_temp.race(first_action text, second_action text) returns void language plpgsql as $race$
declare
  org constant uuid := 'e1614000-0000-4000-8000-000000000010';
  cleanup constant text := $clean$
    set local app.deleting_organization_ids = 'e1614000-0000-4000-8000-000000000010';
    delete from public.organizations where id = 'e1614000-0000-4000-8000-000000000010';
    delete from auth.users where id = 'e1614000-0000-4000-8000-000000000001';
  $clean$;
  lock_row text;
  first_answer text;
  second_answer text;
  answers jsonb;
begin
  perform dblink_exec('fixture', cleanup);
  perform dblink_exec('fixture', (select statement from saves where name = 'setup'));
  if 'cancel' in (first_action, second_action) then
    perform * from dblink('fixture', (select statement from saves where name = 'visit')) as result(id uuid);
  elsif 'correct' in (first_action, second_action) then
    perform * from dblink('fixture', (select statement from saves where name = 'replace')) as result(id uuid);
  end if;

  lock_row := case
    when first_action = 'cancel' then
      format('select id from public.jobs where organization_id = %L for update nowait', org)
    when first_action in ('schedule', 'visit') then
      $$select id from public.maintenance_due_work where id = 'e1614000-0000-4000-8000-000000000061' for update nowait$$
    else
      $$select id from public.maintenance_due_work where id = 'e1614000-0000-4000-8000-000000000062' for update nowait$$
  end;
  perform dblink_exec('fixture', 'begin');
  begin
    perform * from dblink('fixture', lock_row) as held(id uuid);
    if not found then raise exception 'missing row to hold for %', first_action; end if;
  exception when lock_not_available then
    raise exception 'could not hold the first row for %', first_action;
  end;
  perform pg_temp.start_save('first_save', first_action);
  perform pg_temp.start_save('second_save', second_action);
  perform dblink_exec('fixture', 'commit');
  first_answer := pg_temp.finish_save('first_save');
  second_answer := pg_temp.finish_save('second_save');
  answers := jsonb_build_object(first_action, first_answer, second_action, second_answer);
  if answers ? 'cancel' then
    if answers->>'cancel' is distinct from 'cancelled'
      or (select execution_state from public.jobs where organization_id = org) is distinct from 'cancelled'
      or (select count(*) from public.maintenance_due_work where organization_id = org
          and status = 'open' and job_id is null and planning_occurrence_id is null) <> 2
    then raise exception 'cancellation must reopen both items without a visit after %', first_action; end if;
    if first_action = 'schedule' then
      if not exists (select 1 from public.planning_occurrences occurrence
          join public.jobs job on job.id = occurrence.job_id
          where occurrence.organization_id = org and occurrence.id::text = answers->>'schedule')
        or (select count(*) from public.maintenance_due_work_events
            where organization_id = org and event_type = 'visit_rescheduled') <> 1
      then raise exception 'the first schedule must return its saved appointment and record the link'; end if;
    elsif answers->>'schedule' is distinct from 'maintenance_stale_version'
      or exists (select 1 from public.planning_occurrences where organization_id = org)
    then raise exception 'scheduling after cancellation must refuse the stale item without an appointment, got %', answers; end if;
  else
    if answers ? 'replace' then
      if answers->>'replace' is distinct from 'e1614000-0000-4000-8000-000000000041'
        or (select state from public.installed_equipment where organization_id = org
            and id = 'e1614000-0000-4000-8000-000000000040') is distinct from 'replaced'
        or (select status from public.maintenance_plans where organization_id = org) is distinct from 'terminated'
        or (select count(*) from public.maintenance_due_work where organization_id = org and status = 'cancelled') <> 2
      then raise exception 'replacement must return the successor, end the plan and cancel both items'; end if;
    elsif answers->>'correct' is distinct from 'e1614000-0000-4000-8000-000000000040'
      or not exists (select 1 from public.installed_equipment where organization_id = org
          and id = 'e1614000-0000-4000-8000-000000000041' and voided_at is not null)
      or (select status from public.maintenance_plans where organization_id = org) is distinct from 'active'
      or (select count(*) from public.maintenance_due_work where organization_id = org and status = 'open') <> 2
    then raise exception 'correction must void the successor and restore the plan and both items'; end if;

    if first_action = 'visit' and second_action = 'replace' then
      if not exists (select 1 from public.jobs where organization_id = org and id::text = answers->>'visit')
        or (select count(*) from public.maintenance_due_work
            where organization_id = org and job_id::text = answers->>'visit') <> 2
      then raise exception 'the visit created before replacement must keep both links'; end if;
    elsif answers->>'visit' is distinct from 'maintenance_stale_version'
      or exists (select 1 from public.jobs where organization_id = org)
      or exists (select 1 from public.maintenance_due_work where organization_id = org and job_id is not null)
    then raise exception 'a stale visit must leave no job or links after %', first_action; end if;
  end if;
  perform dblink_exec('fixture', cleanup);
end $race$;

select pg_temp.race('schedule', 'cancel');
select pg_temp.race('cancel', 'schedule');
-- Visit creation locks both rows by id before it checks their versions.
select pg_temp.race('visit', 'replace');
select pg_temp.race('replace', 'visit');
-- The office still has the selection from before replacement.
select pg_temp.race('visit', 'correct');
select pg_temp.race('correct', 'visit');

select dblink_disconnect('fixture');
select dblink_disconnect('first_save');
select dblink_disconnect('second_save');
rollback;
