-- The Übergabe of a project that takes its state from its jobs
-- (werk-flow/werkflow-planning#1253). A project without its own state is ready
-- when its jobs are: the draft, the release, the withdrawal and the correction
-- all read app_private.resolve_project_execution_state. A project with its own
-- state and one without jobs keep their behaviour, and another organization
-- reaches none of it. work_handover_project_state_concurrency.sql holds the
-- release against a job that changes at the same moment.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('12530000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'project-handover-admin@example.test', '', now(), '{}',
 '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()),
('12530000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'project-handover-outsider@example.test', '', now(), '{}',
 '{"first_name":"Max","last_name":"Mustermann"}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code) values
('12530000-0000-4000-8000-000000000010', 'Projektübergabe SQL',
 '12530000-0000-4000-8000-000000000001', 'PRJHAND'),
('12530000-0000-4000-8000-000000000011', 'Projektübergabe SQL Fremd',
 '12530000-0000-4000-8000-000000000002', 'PRJHANDX');

-- A project with one job per given state and one document to hand over.
create function pg_temp.make_project(
  p_own_state public.work_execution_state,
  p_old_status public.project_status,
  p_job_states public.work_execution_state[]
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_org constant uuid := '12530000-0000-4000-8000-000000000010';
  v_admin constant uuid := '12530000-0000-4000-8000-000000000001';
  v_project constant uuid := gen_random_uuid();
begin
  insert into public.projects (id, organization_id, name, created_by, execution_state_override, status_override)
  values (v_project, v_org, 'Heizungstausch', v_admin, p_own_state, p_old_status);
  insert into public.jobs (organization_id, project_id, title, job_number, created_by, execution_state)
  select v_org, v_project, 'Montage ' || job.position,
    'PH-' || left(v_project::text, 8) || '-' || job.position, v_admin, job.state
  from unnest(p_job_states) with ordinality job(state, position);
  -- The document carries the project's id, so the helpers below find it.
  insert into public.documents (
    id, organization_id, display_name, original_file_name, size_bytes, storage_path, uploaded_by
  ) values (
    v_project, v_org, 'Prüfprotokoll ' || v_project, 'pruefprotokoll.pdf', 1,
    v_org::text || '/' || v_project::text || '/pruefprotokoll.pdf', v_admin
  );
  insert into public.document_links (organization_id, document_id, project_id, created_by)
  values (v_org, v_project, v_project, v_admin);
  return v_project;
end;
$$;

-- The package carries the project's id too. Each call uses the versions and the
-- gates of the moment, so a refusal is about the state and nothing else.
create function pg_temp.save_draft(p_org uuid, p_actor uuid, p_project uuid) returns jsonb
language sql as $$
  select public.save_work_handover_draft(
    p_organization_id => p_org, p_actor_id => p_actor, p_target_type => 'project',
    p_target_id => p_project, p_package_id => p_project,
    p_expected_version => coalesce(
      (select version from public.work_handover_packages where id = p_project), 0),
    p_request_id => gen_random_uuid(),
    p_items => jsonb_build_array(jsonb_build_object(
      'id', gen_random_uuid(), 'source_kind', 'document_version',
      'document_id', p_project, 'document_version_number', 1,
      'document_storage_path', '12530000-0000-4000-8000-000000000010/' || p_project::text || '/pruefprotokoll.pdf',
      'customer_label', 'Prüfprotokoll', 'sort_order', 0)));
$$;

create function pg_temp.release(p_org uuid, p_actor uuid, p_project uuid) returns jsonb
language plpgsql as $$
declare
  v_release constant uuid := gen_random_uuid();
  v_gate constant jsonb := public.get_work_handover_gate_snapshot(
    '12530000-0000-4000-8000-000000000010', '12530000-0000-4000-8000-000000000001', 'project', p_project);
  -- No job has a handover of its own here. A project without jobs has nothing to override.
  v_has_open_points constant boolean := (v_gate -> 'snapshot' ->> 'incompleteChildHandovers')::integer > 0;
begin
  return public.release_work_handover(
    p_organization_id => p_org, p_actor_id => p_actor, p_package_id => p_project,
    p_release_id => v_release, p_request_id => gen_random_uuid(),
    p_expected_package_version => (select version from public.work_handover_packages where id = p_project),
    p_expected_execution_version => (select execution_version from public.projects where id = p_project),
    p_expected_gate_fingerprint => v_gate ->> 'fingerprint',
    p_handover_reason => 'Übergabe an Kunden', p_override_gates => v_has_open_points,
    p_override_reason => 'Offene Punkte sind ausgewiesen.',
    p_target_snapshot => '{}', p_time_summary => '{}', p_material_summary => '{}',
    p_responsibility_snapshot => '{}', p_unassessed_facts => '[]',
    p_item_payloads => (
      select jsonb_agg(jsonb_build_object('draft_item_id', item.id, 'customer_payload', '{}'::jsonb))
      from public.work_handover_draft_items item where item.package_id = p_project),
    p_document_id => gen_random_uuid(), p_document_link_id => gen_random_uuid(),
    p_storage_path => p_org::text || '/work-handover-packages/' || v_release
      || '/' || gen_random_uuid() || '-sql-test-v1-' || repeat('b', 64) || '.html',
    p_file_name => 'uebergabe-' || v_release || '.html', p_size_bytes => 1,
    p_renderer_version => 'sql-test-v1', p_content_hash => repeat('b', 64));
end;
$$;

create function pg_temp.withdraw(p_org uuid, p_actor uuid, p_project uuid) returns jsonb
language sql as $$
  select public.withdraw_work_handover(p_org, p_actor, p_project, gen_random_uuid(),
    (select version from public.work_handover_packages where id = p_project),
    (select execution_version from public.projects where id = p_project), 'Protokoll fehlt noch.');
$$;

create function pg_temp.return_for_correction(p_org uuid, p_actor uuid, p_project uuid) returns jsonb
language sql as $$
  select public.return_work_handover_for_correction(p_org, p_actor, p_project, gen_random_uuid(),
    (select version from public.work_handover_packages where id = p_project),
    (select execution_version from public.projects where id = p_project), 'Nacharbeit nötig.');
$$;

-- The refusal of one step, or null when it went through.
create function pg_temp.refusal(p_step text, p_org uuid, p_actor uuid, p_project uuid) returns text
language plpgsql as $$
begin
  execute format('select pg_temp.%I($1, $2, $3)', p_step) using p_org, p_actor, p_project;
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

-- The rule itself, with the cases of lib/work-handover/project-state.test.ts:
-- the page and the database must call the same project ready.
do $$
declare
  v_case record;
  v_project uuid;
begin
  for v_case in select * from (values
    ('every job handed over', null, null, '{handed_over,handed_over}', 'execution_complete'),
    ('own state handed over', 'handed_over', null, '{execution_complete}', 'handed_over'),
    ('one job still running', null, null, '{handed_over,in_progress}', 'in_progress'),
    ('no jobs, old status finished', null, 'abgeschlossen', '{}', 'execution_complete'),
    ('no jobs, old status running', null, 'in_bearbeitung', '{}', 'in_progress'),
    ('no jobs, no old status', null, null, '{}', 'not_started'),
    ('every job cancelled', null, null, '{cancelled,cancelled}', 'cancelled'),
    ('complete and cancelled jobs', null, null, '{execution_complete,cancelled}', 'execution_complete'),
    ('one job interrupted, the others not started', null, null, '{interrupted,not_started}', 'interrupted')
  ) cases(label, own_state, old_status, job_states, expected) loop
    -- A statement of its own: the rule is stable and reads what stood before its statement.
    v_project := pg_temp.make_project(v_case.own_state::public.work_execution_state,
      v_case.old_status::public.project_status, v_case.job_states::public.work_execution_state[]);
    perform pg_temp.expect('state with ' || v_case.label,
      app_private.resolve_project_execution_state(v_project)::text, v_case.expected);
  end loop;
end;
$$;

grant execute on function
  pg_temp.make_project(public.work_execution_state, public.project_status, public.work_execution_state[]),
  pg_temp.save_draft(uuid, uuid, uuid), pg_temp.release(uuid, uuid, uuid), pg_temp.withdraw(uuid, uuid, uuid),
  pg_temp.return_for_correction(uuid, uuid, uuid), pg_temp.refusal(text, uuid, uuid, uuid),
  pg_temp.expect(text, text, text)
to service_role;
set local role service_role;

-- Which project takes a draft. A refused one keeps no package.
do $$
declare
  v_org constant uuid := '12530000-0000-4000-8000-000000000010';
  v_admin constant uuid := '12530000-0000-4000-8000-000000000001';
  v_case record;
  v_project uuid;
begin
  for v_case in select * from (values
    ('every job complete', null, null, '{execution_complete,execution_complete}', true),
    ('complete and cancelled jobs', null, null, '{execution_complete,cancelled}', true),
    ('a parked project with complete jobs', null, 'geparkt', '{execution_complete}', true),
    ('one job still running', null, null, '{execution_complete,in_progress}', false),
    ('every job cancelled', null, null, '{cancelled,cancelled}', false),
    ('old status finished, one job running', null, 'abgeschlossen', '{execution_complete,in_progress}', false),
    ('own state complete, one job running', 'execution_complete', null, '{in_progress}', true),
    ('own state running, every job complete', 'in_progress', null, '{execution_complete}', false),
    ('no jobs, old status finished', null, 'abgeschlossen', '{}', true),
    ('no jobs, no old status', null, null, '{}', false)
  ) cases(label, own_state, old_status, job_states, is_ready) loop
    v_project := pg_temp.make_project(v_case.own_state::public.work_execution_state,
      v_case.old_status::public.project_status, v_case.job_states::public.work_execution_state[]);
    perform pg_temp.expect('draft with ' || v_case.label,
      pg_temp.refusal('save_draft', v_org, v_admin, v_project),
      case when not v_case.is_ready then 'work_handover_execution_state_invalid' end);
    if exists (select 1 from public.work_handover_packages where project_id = v_project)
      is distinct from v_case.is_ready
    then raise exception 'draft with %: the stored package does not match the answer', v_case.label; end if;
  end loop;
end;
$$;

-- The whole way: preview, draft, release and withdrawal, and the correction.
-- The first step that changes the state gives the project its own state.
do $$
declare
  v_org constant uuid := '12530000-0000-4000-8000-000000000010';
  v_admin constant uuid := '12530000-0000-4000-8000-000000000001';
  v_case record;
  v_project uuid;
  v_gate jsonb;
  v_history text;
begin
  for v_case in select * from (values
    ('every job complete', null, null, '{execution_complete,execution_complete}'),
    ('own state complete', 'execution_complete', null, '{in_progress}'),
    ('no jobs, old status finished', null, 'abgeschlossen', '{}')
  ) cases(label, own_state, old_status, job_states) loop
    v_project := pg_temp.make_project(v_case.own_state::public.work_execution_state,
      v_case.old_status::public.project_status, v_case.job_states::public.work_execution_state[]);
    perform pg_temp.expect('draft with ' || v_case.label,
      pg_temp.refusal('save_draft', v_org, v_admin, v_project), null);
    if v_case.label = 'every job complete' then
      v_gate := public.get_work_handover_gate_snapshot(v_org, v_admin, 'project', v_project) -> 'snapshot';
      perform pg_temp.expect('open jobs in the preview', v_gate ->> 'incompleteProjectChildren', '0');
    end if;
    perform pg_temp.expect('release with ' || v_case.label,
      pg_temp.refusal('release', v_org, v_admin, v_project), null);
    perform pg_temp.expect('withdrawal with ' || v_case.label,
      pg_temp.refusal('withdraw', v_org, v_admin, v_project), null);
    perform pg_temp.expect('correction with ' || v_case.label,
      pg_temp.refusal('return_for_correction', v_org, v_admin, v_project), null);
    select string_agg(event.from_state || ' > ' || event.to_state, ', ' order by event.resulting_version)
    into v_history from public.work_execution_events event where event.project_id = v_project;
    perform pg_temp.expect('history with ' || v_case.label, v_history,
      'execution_complete > handed_over, handed_over > execution_complete, execution_complete > in_progress');
    perform pg_temp.expect('own state after the correction with ' || v_case.label,
      (select execution_state_override::text from public.projects where id = v_project), 'in_progress');
  end loop;

  -- A correction straight from the draft, before any release.
  v_project := pg_temp.make_project(null, null, '{execution_complete}');
  perform pg_temp.save_draft(v_org, v_admin, v_project);
  perform pg_temp.expect('correction of a draft',
    pg_temp.refusal('return_for_correction', v_org, v_admin, v_project), null);
  perform pg_temp.expect('own state after the correction of a draft',
    (select execution_state_override::text from public.projects where id = v_project), 'in_progress');
end;
$$;

-- A job reopened after the draft: neither step starts from complete work.
do $$
declare
  v_org constant uuid := '12530000-0000-4000-8000-000000000010';
  v_admin constant uuid := '12530000-0000-4000-8000-000000000001';
  v_project constant uuid := pg_temp.make_project(null, null, '{execution_complete,execution_complete}');
begin
  perform pg_temp.save_draft(v_org, v_admin, v_project);
  perform public.transition_work_execution(
    p_organization_id => v_org, p_target_type => 'job',
    p_target_id => (select id from public.jobs where project_id = v_project limit 1),
    p_to_state => 'in_progress', p_expected_version => 0, p_actor_id => v_admin,
    p_reason => 'Ventil undicht.');
  perform pg_temp.expect('release after a job was reopened',
    pg_temp.refusal('release', v_org, v_admin, v_project), 'work_transition_not_allowed');
  perform pg_temp.expect('correction after a job was reopened',
    pg_temp.refusal('return_for_correction', v_org, v_admin, v_project), 'work_transition_not_allowed');
  if exists (select 1 from public.work_handover_releases where package_id = v_project)
    or exists (select 1 from public.projects where id = v_project and execution_state_override is not null)
  then raise exception 'a refused handover left a trace'; end if;
end;
$$;

-- Another organization reaches no step, neither with its own id nor with the
-- owner's.
do $$
declare
  v_org constant uuid := '12530000-0000-4000-8000-000000000010';
  v_admin constant uuid := '12530000-0000-4000-8000-000000000001';
  v_foreign_org constant uuid := '12530000-0000-4000-8000-000000000011';
  v_outsider constant uuid := '12530000-0000-4000-8000-000000000002';
  v_project constant uuid := pg_temp.make_project(null, null, '{execution_complete}');
  v_untouched constant uuid := pg_temp.make_project(null, null, '{execution_complete}');
  v_step text;
begin
  perform pg_temp.expect('foreign draft', pg_temp.refusal('save_draft', v_foreign_org, v_outsider, v_untouched),
    'work_handover_target_not_found');
  perform pg_temp.expect('outsider draft', pg_temp.refusal('save_draft', v_org, v_outsider, v_untouched),
    'work_handover_not_authorized');

  perform pg_temp.save_draft(v_org, v_admin, v_project);
  foreach v_step in array array['release', 'return_for_correction'] loop
    perform pg_temp.expect('foreign ' || v_step, pg_temp.refusal(v_step, v_foreign_org, v_outsider, v_project),
      'work_handover_package_not_found');
    perform pg_temp.expect('outsider ' || v_step, pg_temp.refusal(v_step, v_org, v_outsider, v_project),
      'work_handover_not_authorized');
  end loop;
  perform pg_temp.release(v_org, v_admin, v_project);
  perform pg_temp.expect('foreign withdrawal', pg_temp.refusal('withdraw', v_foreign_org, v_outsider, v_project),
    'work_handover_package_not_found');
  perform pg_temp.expect('outsider withdrawal', pg_temp.refusal('withdraw', v_org, v_outsider, v_project),
    'work_handover_not_authorized');
  perform pg_temp.expect('state after the foreign steps',
    (select execution_state_override::text from public.projects where id = v_project), 'handed_over');
end;
$$;

rollback;
