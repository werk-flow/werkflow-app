-- The office skips a Rückkehr while a colleague replaces the Anlage. The
-- carried plan must start from the due items as the skip left them, or the
-- next generation opens the skipped date again as a regular Wartung.
-- A replacement locks the plan and then its due items, so every other call that
-- needs both takes them in that order, or the two can deadlock.
-- Only these committed synthetic fixtures cross sessions; cleanup runs at both ends.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('carry_setup', 'dbname=postgres user=postgres');
select dblink_connect('carry_skip', 'dbname=postgres user=postgres');
select dblink_connect('carry_replace', 'dbname=postgres user=postgres');
create temporary table carry_cleanup (statement text) on commit drop;
insert into carry_cleanup values
  ($cleanup$do $$ begin
    perform set_config('app.deleting_organization_ids', '46610000-0000-4000-8000-000000000010', true);
    delete from public.organizations where id = '46610000-0000-4000-8000-000000000010';
  end $$;$cleanup$),
  ($cleanup$delete from auth.users where id = '46610000-0000-4000-8000-000000000001'$cleanup$);
select dblink_exec('carry_setup', statement) from carry_cleanup;
select dblink_exec('carry_setup', $setup$
do $$
declare
  v_org constant uuid := '46610000-0000-4000-8000-000000000010';
  v_actor constant uuid := '46610000-0000-4000-8000-000000000001';
  v_plan constant uuid := '46610000-0000-4000-8000-000000000050';
  v_today constant date := (timezone('Europe/Berlin', now()))::date;
  v_next constant date := (v_today - 20 + interval '12 months')::date;
  v_template uuid;
  v_version uuid;
  v_done public.maintenance_due_work%rowtype;
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  (v_actor, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'carry-race-office@example.test', '', now(), '{}',
   '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  (v_org, 'Haustechnik Sonnenberg Tausch', v_actor, 'CARRYRAC');
  insert into public.clients (id, organization_id, name) values
  ('46610000-0000-4000-8000-000000000020', v_org, 'Hausverwaltung Lindenhof');
  insert into public.client_sites (id, organization_id, client_id, name, is_primary, created_by) values
  ('46610000-0000-4000-8000-000000000021', v_org, '46610000-0000-4000-8000-000000000020',
   'Heizraum', true, v_actor);
  v_template := public.create_work_template(v_org, 'job', 'Heizungswartung', v_actor);
  perform public.save_work_template_draft(
    p_organization_id => v_org, p_template_id => v_template, p_actor_id => v_actor,
    p_name => 'Heizungswartung',
    p_items => jsonb_build_array(jsonb_build_object(
      'id', '46610000-0000-4000-8000-000000000030', 'item_kind', 'checklist', 'content', 'Anlage warten',
      'requirement_state', 'required', 'group_label', null, 'notes', null, 'sort_order', 0))
  );
  v_version := public.publish_work_template(v_org, v_template, v_actor);
  perform public.create_installed_equipment(v_org, '46610000-0000-4000-8000-000000000040',
    jsonb_build_object('clientId', '46610000-0000-4000-8000-000000000020',
      'siteId', '46610000-0000-4000-8000-000000000021', 'name', 'Gaskessel alt',
      'category', 'heat_generation', 'state', 'active', 'identifiers', '[]'::jsonb),
    v_actor, gen_random_uuid());
  perform public.create_maintenance_plan_with_due_work(v_org, v_plan, '46610000-0000-4000-8000-000000000051',
    jsonb_build_object(
      'clientId', '46610000-0000-4000-8000-000000000020', 'siteId', '46610000-0000-4000-8000-000000000021',
      'maintenanceCoverageId', null, 'status', 'active', 'templateVersionId', v_version,
      'effectiveFromDate', v_today - 30, 'firstDueDate', v_today - 30, 'intervalMonths', 12,
      'dueWindowBeforeDays', 0, 'dueWindowAfterDays', 0, 'plannedDurationMinutes', 90,
      'nextDueBasis', 'actual_completion_date', 'operationalInstructions', null, 'overlapReason', null,
      'reason', 'Wartungsplan angelegt',
      'equipmentIds', jsonb_build_array('46610000-0000-4000-8000-000000000040')),
    v_actor, gen_random_uuid(), v_today);

  -- The first Wartung is done with a Rückkehr open; the next regular one is skipped.
  perform set_config('app.maintenance_write', 'true', true);
  update public.maintenance_due_work due_work set
    status = 'completed', scope_outcome = 'partial', completed_on = v_today - 20, next_due_date = v_next
  where due_work.organization_id = v_org and due_work.maintenance_plan_id = v_plan
  returning * into strict v_done;
  insert into public.maintenance_due_work (
    id, organization_id, maintenance_plan_id, maintenance_plan_revision_id, original_due_date, due_date,
    window_start_date, window_end_date, return_for_due_work_id, created_by, updated_by
  ) values
  ('46610000-0000-4000-8000-000000000061', v_org, v_plan, v_done.maintenance_plan_revision_id,
   v_next, v_next, v_next, v_next, null, v_actor, v_actor),
  ('46610000-0000-4000-8000-000000000062', v_org, v_plan, v_done.maintenance_plan_revision_id,
   v_today + 10, v_today + 10, v_today - 20, v_today + 10, v_done.id, v_actor, v_actor);
  perform set_config('app.maintenance_write', 'false', true);
  perform set_config('app.service_case_write', 'true', true);
  insert into public.service_cases (id, organization_id, case_number, intake_type, client_id, site_id,
    original_statement, summary, created_by, updated_by) values
  ('46610000-0000-4000-8000-000000000070', v_org, 'SF-TAUSCH', 'direct', '46610000-0000-4000-8000-000000000020',
   '46610000-0000-4000-8000-000000000021', 'Heizung tropft', 'Heizung tropft', v_actor, v_actor);
  perform set_config('app.service_case_write', 'false', true);
  perform public.set_maintenance_due_exception(v_org, '46610000-0000-4000-8000-000000000061', 1,
    'skipped', 'Kunde verzichtet', v_actor, gen_random_uuid());
end $$;
$setup$);

-- One session holds the plan, as a replacement does. The other call must wait
-- for it with its due item still free. Waits end on the blocking fact, with no
-- sleep or private deadline.
do $$
declare
  holding integer;
  waiting integer;
  call record;
begin
  select pid into holding from dblink('carry_skip', 'select pg_backend_pid()') as session(pid integer);
  select pid into waiting from dblink('carry_replace', 'select pg_backend_pid()') as session(pid integer);
  for call in select * from (values
    ('linking a Servicefall', '46610000-0000-4000-8000-000000000061', 'OK', $link$
      select (public.link_maintenance_service_case('46610000-0000-4000-8000-000000000010',
        '46610000-0000-4000-8000-000000000050', '46610000-0000-4000-8000-000000000061',
        '46610000-0000-4000-8000-000000000070',
        (select version from public.maintenance_due_work where id = '46610000-0000-4000-8000-000000000061'),
        'Undichtigkeit gemeldet', '46610000-0000-4000-8000-000000000001', gen_random_uuid())).id
    $link$),
    -- An outdated version ends this call right after its locks, without a visit to complete.
    ('completing a visit', '46610000-0000-4000-8000-000000000062', 'maintenance_stale_version', $complete$
      select (public.complete_maintenance_due_work('46610000-0000-4000-8000-000000000010',
        '46610000-0000-4000-8000-000000000062', 99, 'complete', current_date, array[gen_random_uuid()],
        'Wartung erledigt', '46610000-0000-4000-8000-000000000001', gen_random_uuid())).id
    $complete$)
  ) calls(label, due_id, answer, statement) loop
    perform dblink_exec('carry_skip', 'begin');
    perform * from dblink('carry_skip',
      'select id from public.maintenance_plans where id = ''46610000-0000-4000-8000-000000000050'' for update')
      as plan(id uuid);
    perform dblink_send_query('carry_replace', call.statement);
    while not holding = any(pg_blocking_pids(waiting)) loop
      if dblink_is_busy('carry_replace') = 0 then
        raise exception '% must wait for the plan', call.label;
      end if;
    end loop;
    perform * from dblink('carry_skip', format(
      'select id from public.maintenance_due_work where id = %L for update nowait', call.due_id)) as item(id uuid);
    perform dblink_exec('carry_skip', 'commit');
    perform * from dblink_get_result('carry_replace', false) as result(id uuid);
    if position(call.answer in dblink_error_message('carry_replace')) = 0 then
      raise exception '% must answer %, not %', call.label, call.answer, dblink_error_message('carry_replace');
    end if;
    perform * from dblink_get_result('carry_replace', false) as result(id uuid);
  end loop;
end $$;

do $$
declare
  skipping integer;
  replacing integer;
  reopened date;
begin
  select pid into skipping from dblink('carry_skip', 'select pg_backend_pid()') as session(pid integer);
  select pid into replacing from dblink('carry_replace', 'select pg_backend_pid()') as session(pid integer);

  perform dblink_exec('carry_skip', 'begin');
  perform * from dblink('carry_skip', $skip$
    select (public.set_maintenance_due_exception('46610000-0000-4000-8000-000000000010',
      '46610000-0000-4000-8000-000000000062', 1, 'skipped', 'Mangel ist behoben',
      '46610000-0000-4000-8000-000000000001', gen_random_uuid())).status::text
  $skip$) as result(status text);
  perform dblink_send_query('carry_replace', $replace$
    select (public.replace_installed_equipment('46610000-0000-4000-8000-000000000010',
      '46610000-0000-4000-8000-000000000040', '46610000-0000-4000-8000-000000000041', 1,
      jsonb_build_object('name', 'Wärmepumpe neu', 'category', 'heat_generation', 'state', 'active',
        'identifiers', '[]'::jsonb),
      now(), 'Kessel defekt, Wärmepumpe eingebaut', '46610000-0000-4000-8000-000000000001', gen_random_uuid(),
      jsonb_build_object('components', '[]'::jsonb, 'plans', jsonb_build_array(jsonb_build_object(
        'planId', '46610000-0000-4000-8000-000000000050', 'carry', true, 'reason', null,
        'expectedVersion', (select version from public.maintenance_plans
          where id = '46610000-0000-4000-8000-000000000050')))))).id
  $replace$);
  while not skipping = any(pg_blocking_pids(replacing)) loop
    if dblink_is_busy('carry_replace') = 0 then
      perform * from dblink_get_result('carry_replace', false) as result(id uuid);
      raise exception 'the replacement must wait for the running skip: %', dblink_error_message('carry_replace');
    end if;
  end loop;
  perform dblink_exec('carry_skip', 'commit');
  perform * from dblink_get_result('carry_replace', false) as result(id uuid);
  if dblink_error_message('carry_replace') is distinct from 'OK' then
    raise exception 'the replacement must succeed: %', dblink_error_message('carry_replace');
  end if;
  perform * from dblink_get_result('carry_replace', false) as result(id uuid);

  perform * from dblink('carry_setup', $generate$
    select count(*) from public.generate_maintenance_due_work('46610000-0000-4000-8000-000000000010',
      '46610000-0000-4000-8000-000000000050',
      (select version from public.maintenance_plans where id = '46610000-0000-4000-8000-000000000050'),
      ((timezone('Europe/Berlin', now()))::date + interval '12 months')::date,
      '46610000-0000-4000-8000-000000000001', gen_random_uuid())
  $generate$) as result(items bigint);
  select due_date into reopened from dblink('carry_setup', $open$
    select due_date from public.maintenance_due_work
    where maintenance_plan_id = '46610000-0000-4000-8000-000000000050' and status = 'open'
  $open$) as item(due_date date);
  if reopened is not null then
    raise exception 'the skipped Rückkehr came back as an open Wartung on %', reopened;
  end if;
end $$;

select dblink_exec('carry_setup', statement) from carry_cleanup;
select dblink_disconnect('carry_setup');
select dblink_disconnect('carry_skip');
select dblink_disconnect('carry_replace');
rollback;
