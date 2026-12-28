-- A project whose work is cancelled leaves the open work: the list of Aufträge
-- archives it as cancelled, and the project field of a job no longer offers it
-- (werk-flow/werkflow-planning#1260).
--
-- lib/ui/project-list-state.test.tsx runs the same cases against the browser's
-- rule, so the page the database selects and the row the browser draws agree.
-- In each case:
-- - `workState` is the answer of app_private.resolve_project_execution_state.
-- - `section` and `listState` are where the list keeps the project and how.
-- - `offered` is whether the project field of a job offers it.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('12600000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'project-list-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('12600000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'project-list-worker@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code) values
('12600000-0000-4000-8000-000000000010', 'Projektliste SQL', '12600000-0000-4000-8000-000000000001', 'PRJLIST');
insert into public.organization_members (organization_id, user_id, role) values
('12600000-0000-4000-8000-000000000010', '12600000-0000-4000-8000-000000000002', 'employee');

do $$
declare
  v_org constant uuid := '12600000-0000-4000-8000-000000000010';
  v_admin constant uuid := '12600000-0000-4000-8000-000000000001';
  v_worker constant uuid := '12600000-0000-4000-8000-000000000002';
  v_case record;
  v_project uuid;
  v_job uuid;
  v_query jsonb;
  v_is_manager boolean;
  v_found jsonb;
  v_expected jsonb;
  v_failures text[] := '{}';
begin
  -- A rolled-back browser puts both rows back in the Parkplatz. If the RPC
  -- sends either in the archive instead, the browser drops it from both lists.
  insert into public.jobs (organization_id, title, created_by, status, execution_state)
  values (v_org, 'B Montage', v_admin, 'geparkt', 'cancelled') returning id into v_job;
  insert into public.projects (organization_id, name, created_by, status_override, execution_state_override)
  values (v_org, 'A Heizung', v_admin, 'geparkt', 'cancelled') returning id into v_project;
  foreach v_query in array array['{}'::jsonb, '{"workStates":"true"}'::jsonb] loop
    v_found := public.list_job_entries_page(v_org, v_admin, true, jsonb_build_object(
      'parked', v_query || '{"sort":"bezeichnung","direction":"asc","status":"parked"}',
      'archived', v_query));
    if v_found #> '{parked,statusCounts}' is distinct from '{"alle":2,"not_started":0,"in_progress":0,"interrupted":0}'::jsonb
      or v_found #>> '{parked,total}' is distinct from '2'
      or v_found #>> '{parked,entries,0,id}' is distinct from v_project::text
      or v_found #>> '{parked,entries,1,id}' is distinct from v_job::text
      or v_found #> '{parked,entries,0}' ? 'interruptedByJobs'
      or v_found #>> '{archived,sectionTotal}' is distinct from '0'
      or v_found #> '{archived,entries}' is distinct from '[]'::jsonb then
      raise exception 'The previous build lost its parked rows or counts: %', v_found;
    end if;
  end loop;
  v_found := public.list_job_entries_page(v_org, v_admin, true,
    '{"archived":{"workStates":true,"status":"cancelled"},"parked":{"workStates":true}}');
  if v_found #>> '{archived,total}' is distinct from '2' or v_found #>> '{parked,total}' is distinct from '0' then
    raise exception 'A standalone job and project cancelled while parked must appear only in the archive as cancelled';
  end if;

  for v_case in select * from jsonb_to_recordset($cases$[
    {"label": "every job cancelled before its start", "ownState": null, "setStatus": null,
     "jobs": [{"status": "nicht_bearbeitet", "state": "cancelled"}, {"status": "nicht_bearbeitet", "state": "cancelled"}],
     "workState": "cancelled", "section": "archived", "listState": "cancelled", "offered": false},
    {"label": "every job cancelled while running", "ownState": null, "setStatus": null,
     "jobs": [{"status": "in_bearbeitung", "state": "cancelled"}, {"status": "nicht_bearbeitet", "state": "cancelled"}],
     "workState": "cancelled", "section": "archived", "listState": "cancelled", "offered": false},
    {"label": "every job cancelled while parked", "ownState": null, "setStatus": null,
     "jobs": [{"status": "geparkt", "state": "cancelled"}],
     "workState": "cancelled", "section": "archived", "listState": "cancelled", "offered": false},
    {"label": "finished and cancelled jobs", "ownState": null, "setStatus": null,
     "jobs": [{"status": "fertig", "state": "execution_complete"}, {"status": "in_bearbeitung", "state": "cancelled"}],
     "workState": "execution_complete", "section": "archived", "listState": "execution_complete", "offered": false},
    {"label": "handed over and cancelled jobs", "ownState": null, "setStatus": null,
     "jobs": [{"status": "fertig", "state": "handed_over"}, {"status": "nicht_bearbeitet", "state": "cancelled"}],
     "workState": "execution_complete", "section": "archived", "listState": "execution_complete", "offered": false},
    {"label": "a job cancelled while running beside one not started", "ownState": null, "setStatus": null,
     "jobs": [{"status": "in_bearbeitung", "state": "cancelled"}, {"status": "nicht_bearbeitet", "state": "not_started"}],
     "workState": "not_started", "section": "active", "listState": "not_started", "offered": true},
    {"label": "a cancelled job beside a running one", "ownState": null, "setStatus": null,
     "jobs": [{"status": "nicht_bearbeitet", "state": "cancelled"}, {"status": "in_bearbeitung", "state": "in_progress"}],
     "workState": "in_progress", "section": "active", "listState": "in_progress", "offered": true},
    {"label": "a cancelled job beside an interrupted one", "ownState": null, "setStatus": null,
     "jobs": [{"status": "nicht_bearbeitet", "state": "cancelled"}, {"status": "in_bearbeitung", "state": "interrupted"}],
     "workState": "interrupted", "section": "active", "listState": "interrupted", "offered": true},
    {"label": "a cancelled job beside a parked one", "ownState": null, "setStatus": null,
     "jobs": [{"status": "nicht_bearbeitet", "state": "cancelled"}, {"status": "geparkt", "state": "not_started"}],
     "workState": "not_started", "section": "parked", "listState": "parked", "offered": true},
    {"label": "a job cancelled while parked beside a parked one", "ownState": null, "setStatus": null,
     "jobs": [{"status": "geparkt", "state": "cancelled"}, {"status": "geparkt", "state": "not_started"}],
     "workState": "not_started", "section": "parked", "listState": "parked", "offered": true},
    {"label": "a job cancelled while parked beside one not started", "ownState": null, "setStatus": null,
     "jobs": [{"status": "geparkt", "state": "cancelled"}, {"status": "nicht_bearbeitet", "state": "not_started"}],
     "workState": "not_started", "section": "active", "listState": "not_started", "offered": true},
    {"label": "no jobs", "ownState": null, "setStatus": null, "jobs": [],
     "workState": "not_started", "section": "active", "listState": "not_started", "offered": true},
    {"label": "old jobs without a work state, all finished", "ownState": null, "setStatus": null,
     "jobs": [{"status": "fertig", "state": null}, {"status": "fertig", "state": null}],
     "workState": "execution_complete", "section": "archived", "listState": "execution_complete", "offered": false},
    {"label": "old jobs without a work state, one running", "ownState": null, "setStatus": null,
     "jobs": [{"status": "nicht_bearbeitet", "state": null}, {"status": "in_bearbeitung", "state": null}],
     "workState": "in_progress", "section": "active", "listState": "in_progress", "offered": true},
    {"label": "an old finished job beside a cancelled one", "ownState": null, "setStatus": null,
     "jobs": [{"status": "fertig", "state": null}, {"status": "nicht_bearbeitet", "state": "cancelled"}],
     "workState": "execution_complete", "section": "archived", "listState": "execution_complete", "offered": false},
    {"label": "own state cancelled, a job not started", "ownState": "cancelled", "setStatus": "in_bearbeitung",
     "jobs": [{"status": "nicht_bearbeitet", "state": "not_started"}],
     "workState": "cancelled", "section": "archived", "listState": "cancelled", "offered": false},
    {"label": "own state running, every job cancelled", "ownState": "in_progress", "setStatus": "in_bearbeitung",
     "jobs": [{"status": "nicht_bearbeitet", "state": "cancelled"}],
     "workState": "in_progress", "section": "active", "listState": "in_progress", "offered": true},
    {"label": "set status running, every job cancelled", "ownState": null, "setStatus": "in_bearbeitung",
     "jobs": [{"status": "nicht_bearbeitet", "state": "cancelled"}],
     "workState": "cancelled", "section": "archived", "listState": "cancelled", "offered": false},
    {"label": "set status parked, every job cancelled", "ownState": null, "setStatus": "geparkt",
     "jobs": [{"status": "nicht_bearbeitet", "state": "cancelled"}],
     "workState": "cancelled", "section": "archived", "listState": "cancelled", "offered": false},
    {"label": "own state cancelled while parked", "ownState": "cancelled", "setStatus": "geparkt", "jobs": [],
     "workState": "cancelled", "section": "archived", "listState": "cancelled", "offered": false},
    {"label": "interrupted beside unstarted", "ownState": null, "setStatus": null,
     "jobs": [{"status": "in_bearbeitung", "state": "interrupted"}, {"status": "nicht_bearbeitet", "state": null}],
     "workState": "interrupted", "section": "active", "listState": "interrupted", "offered": true},
    {"label": "interrupted beside finished", "ownState": null, "setStatus": null,
     "jobs": [{"status": "in_bearbeitung", "state": "interrupted"}, {"status": "fertig", "state": null}],
     "workState": "in_progress", "section": "active", "listState": "in_progress", "offered": true},
    {"label": "set status finished, a job running", "ownState": null, "setStatus": "abgeschlossen",
     "jobs": [{"status": "in_bearbeitung", "state": "in_progress"}],
     "workState": "in_progress", "section": "archived", "listState": "execution_complete", "offered": false}
  ]$cases$) cases(
    "label" text, "ownState" public.work_execution_state, "setStatus" public.project_status, "jobs" jsonb,
    "workState" text, "section" text, "listState" text, "offered" boolean
  ) loop
    v_project := gen_random_uuid();
    insert into public.projects (id, organization_id, name, created_by, execution_state_override, status_override)
    values (v_project, v_org, v_case."label", v_admin, v_case."ownState", v_case."setStatus");
    with created as (
      insert into public.jobs (organization_id, project_id, title, created_by, status, execution_state)
      select v_org, v_project, 'Montage', v_admin,
        (job.value ->> 'status')::public.job_status, (job.value ->> 'state')::public.work_execution_state
      from jsonb_array_elements(v_case."jobs") job
      returning id
    )
    insert into public.job_assignments (organization_id, job_id, user_id, assigned_by)
    select v_org, created.id, v_worker, v_admin from created;

    if app_private.resolve_project_execution_state(v_project)::text is distinct from v_case."workState" then
      v_failures := v_failures || format('work state of a project with %s: %s', v_case."label",
        app_private.resolve_project_execution_state(v_project));
    end if;

    -- The status filter finds it in its section and nowhere else. The worker is
    -- assigned to every job, so both roles read the same project.
    foreach v_is_manager in array array[true, false] loop
      select jsonb_agg(jsonb_build_object('section', page.key, 'jobCount', entry.value -> 'jobCount',
        'completedJobCount', entry.value -> 'completedJobCount', 'parkedJobCount', entry.value -> 'parkedJobCount',
        'cancelledJobCount', entry.value -> 'cancelledJobCount', 'interruptedByJobs', entry.value -> 'interruptedByJobs'))
      into v_found
      from jsonb_each(public.list_job_entries_page(v_org, case when v_is_manager then v_admin else v_worker end,
        v_is_manager, (select jsonb_object_agg(section, jsonb_build_object('workStates', true, 'status', v_case."listState", 'pageSize', 100))
          from unnest(array['active', 'parked', 'archived']) section))) page,
        jsonb_array_elements(page.value -> 'entries') entry
      where entry.value ->> 'id' = v_project::text;
      -- A cancelled job is among the completed ones here, and among the parked ones once those two are all jobs:
      -- the previous release puts the project into its section by these counts alone.
      select jsonb_build_array(jsonb_build_object('section', v_case."section", 'jobCount', jobs.total,
        'completedJobCount', jobs.completed + jobs.cancelled,
        'parkedJobCount', case when jobs.parked > 0 and jobs.parked + jobs.cancelled = jobs.total then jobs.total else jobs.parked end,
        'cancelledJobCount', jobs.cancelled, 'interruptedByJobs', v_case."workState" = 'interrupted'))
      into v_expected from (
        select count(*) total, count(*) filter (where job.value ->> 'state' = 'cancelled') cancelled,
          count(*) filter (where job.value ->> 'status' = 'fertig' and job.value ->> 'state' is distinct from 'cancelled') completed,
          count(*) filter (where job.value ->> 'status' = 'geparkt' and job.value ->> 'state' is distinct from 'cancelled') parked
        from jsonb_array_elements(v_case."jobs") job
      ) jobs;
      -- An employee sees a project through its jobs.
      if v_found is distinct from
        (case when v_is_manager or jsonb_array_length(v_case."jobs") > 0 then v_expected end) then
        v_failures := v_failures || format('the list (manager %s) has a project with %s as %s, not %s',
          v_is_manager, v_case."label", coalesce(v_found::text, 'missing'), v_expected);
      end if;
    end loop;

    if (public.search_project_options(v_org, v_case."label", null, true) -> 'options'
      @> jsonb_build_array(jsonb_build_object('id', v_project))) is distinct from v_case."offered" then
      v_failures := v_failures || format('the project field of a job offers a project with %s: not %s',
        v_case."label", v_case."offered");
    end if;
    -- Only the open work is narrowed: every other picker still finds it.
    if (public.search_project_options(v_org, v_case."label", null, false) -> 'options'
      @> jsonb_build_array(jsonb_build_object('id', v_project))) is distinct from true then
      v_failures := v_failures || format('the search for every project lost one with %s', v_case."label");
    end if;
  end loop;

  -- An employee's list judges a project by their own jobs in it, the office's by all of them.
  v_project := gen_random_uuid();
  insert into public.projects (id, organization_id, name, created_by)
  values (v_project, v_org, 'a cancelled job of the worker beside a running one of a colleague', v_admin);
  insert into public.jobs (organization_id, project_id, title, created_by, status, execution_state)
  values (v_org, v_project, 'Montage', v_admin, 'in_bearbeitung', 'in_progress');
  with own as (
    insert into public.jobs (organization_id, project_id, title, created_by, status, execution_state)
    values (v_org, v_project, 'Demontage', v_admin, 'nicht_bearbeitet', 'cancelled') returning id
  )
  insert into public.job_assignments (organization_id, job_id, user_id, assigned_by)
  select v_org, own.id, v_worker, v_admin from own;
  foreach v_is_manager in array array[true, false] loop
    v_expected := case when v_is_manager then '[{"section": "active", "status": "in_progress", "jobCount": 2}]'::jsonb
      else '[{"section": "archived", "status": "cancelled", "jobCount": 1}]'::jsonb end;
    select jsonb_agg(jsonb_build_object('section', page.key, 'status', wanted.status, 'jobCount', entry.value -> 'jobCount'))
    into v_found
    from unnest(array['not_started', 'in_progress', 'cancelled']) wanted(status),
      jsonb_each(public.list_job_entries_page(v_org, case when v_is_manager then v_admin else v_worker end,
        v_is_manager, (select jsonb_object_agg(section, jsonb_build_object('workStates', true, 'status', wanted.status, 'pageSize', 100))
          from unnest(array['active', 'parked', 'archived']) section))) page,
      jsonb_array_elements(page.value -> 'entries') entry
    where entry.value ->> 'id' = v_project::text;
    if v_found is distinct from v_expected then
      v_failures := v_failures || format('the list (manager %s) has the project both work in as %s, not %s',
        v_is_manager, coalesce(v_found::text, 'missing'), v_expected);
    end if;
  end loop;
  if cardinality(v_failures) > 0 then raise exception '%', array_to_string(v_failures, chr(10)); end if;
end;
$$;
rollback;
