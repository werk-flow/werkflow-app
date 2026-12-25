-- A project whose jobs are all finished can be handed over
-- (werk-flow/werkflow-planning#1253).
--
-- A project without its own state takes its state from its jobs, and the project
-- page shows that state. The Übergabe read only the project's own state and,
-- without one, the old status, so it refused such a project. Both functions
-- below now read app_private.resolve_project_execution_state, the rule that the
-- page's lifecycle snapshot reads.
--
-- - save_work_handover_draft_p1_17_inner decides whether a draft may be saved.
-- - transition_work_execution_for_handover_p1_17_inner changes the state for a
--   release, a withdrawal and a correction, and for nothing else. It locks the
--   project, then its jobs in id order, and reads the state after the locks. A
--   job that is being changed at that moment refuses with
--   work_handover_gate_stale, the refusal the review already explains.
--
-- A project with its own state and one without jobs keep their behaviour. An old
-- status "abgeschlossen" no longer outvotes a job that still runs.
--
-- Expand-only: signatures, grants and every other line stay, so the previous
-- release works unchanged. supabase/tests/work_handover_project_state.sql and
-- work_handover_project_state_concurrency.sql hold the rules.

create or replace function public.save_work_handover_draft_p1_17_inner(
  p_organization_id uuid,
  p_actor_id uuid,
  p_target_type text,
  p_target_id uuid,
  p_package_id uuid,
  p_expected_version bigint,
  p_request_id uuid,
  p_items jsonb
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_package public.work_handover_packages%rowtype;
  v_existing_event public.work_handover_events%rowtype;
  v_execution_state public.work_execution_state;
  v_request_fingerprint text;
  v_next_version bigint;
  v_package_exists boolean;
begin
  if p_target_type not in ('job', 'project') or p_expected_version < 0
    or jsonb_typeof(p_items) <> 'array'
    or jsonb_array_length(p_items) > 200
  then raise exception 'work_handover_invalid_input'; end if;
  if not app_private.work_handover_actor_can_review(p_organization_id, p_actor_id)
  then raise exception 'work_handover_not_authorized'; end if;

  v_request_fingerprint := encode(extensions.digest(
    jsonb_build_object('targetType', p_target_type, 'targetId', p_target_id,
      'packageId', p_package_id, 'expectedVersion', p_expected_version,
      'items', p_items)::text, 'sha256'
  ), 'hex');
  select * into v_existing_event from public.work_handover_events event
  where event.organization_id = p_organization_id and event.request_id = p_request_id;
  if found then
    if v_existing_event.request_fingerprint <> v_request_fingerprint
    then raise exception 'work_handover_idempotency_conflict'; end if;
    select * into v_package from public.work_handover_packages package
    where package.id = v_existing_event.package_id;
    return jsonb_build_object('packageId', v_package.id, 'version', v_package.version,
      'state', v_package.state, 'duplicate', true);
  end if;

  if p_target_type = 'job' then
    select coalesce(job.execution_state,
      app_private.resolve_legacy_job_execution_state(job.status))
    into v_execution_state from public.jobs job
    where job.id = p_target_id and job.organization_id = p_organization_id;
  else
    select app_private.resolve_project_execution_state(project.id)
    into v_execution_state from public.projects project
    where project.id = p_target_id and project.organization_id = p_organization_id;
  end if;
  if v_execution_state is null then raise exception 'work_handover_target_not_found'; end if;
  if v_execution_state <> 'execution_complete'
  then raise exception 'work_handover_execution_state_invalid'; end if;

  select * into v_package from public.work_handover_packages package
  where package.organization_id = p_organization_id
    and ((p_target_type = 'job' and package.job_id = p_target_id)
      or (p_target_type = 'project' and package.project_id = p_target_id))
  for update;
  v_package_exists := found;

  perform set_config('app.work_handover_write', 'true', true);
  if v_package_exists then
    if v_package.id <> p_package_id then raise exception 'work_handover_package_id_conflict'; end if;
    if v_package.version <> p_expected_version then raise exception 'work_handover_stale_version'; end if;
    if v_package.state not in ('draft', 'reopened')
    then raise exception 'work_handover_draft_state_invalid'; end if;
    v_next_version := v_package.version + 1;
    delete from public.work_handover_draft_items where package_id = v_package.id;
  else
    if p_expected_version <> 0 then raise exception 'work_handover_stale_version'; end if;
    insert into public.work_handover_packages (
      id, organization_id, job_id, project_id, state, version,
      created_by, updated_by
    ) values (
      p_package_id, p_organization_id,
      case when p_target_type = 'job' then p_target_id else null end,
      case when p_target_type = 'project' then p_target_id else null end,
      'draft', 1, p_actor_id, p_actor_id
    ) returning * into v_package;
    v_next_version := 1;
  end if;

  insert into public.work_handover_draft_items (
    id, organization_id, package_id, source_kind,
    work_artifact_revision_id, document_id, document_version_number,
    document_storage_path, child_handover_release_id, customer_label,
    sort_order, created_by
  )
  select item.id, p_organization_id, p_package_id,
    item.source_kind::public.work_handover_source_kind,
    item.work_artifact_revision_id, item.document_id,
    item.document_version_number, item.document_storage_path,
    item.child_handover_release_id, item.customer_label,
    item.sort_order, p_actor_id
  from jsonb_to_recordset(p_items) as item(
    id uuid, source_kind text, work_artifact_revision_id uuid,
    document_id uuid, document_version_number integer,
    document_storage_path text, child_handover_release_id uuid,
    customer_label text, sort_order integer
  );

  perform app_private.validate_work_handover_sources(p_package_id);
  if v_package.version <> v_next_version then
    update public.work_handover_packages set version = v_next_version,
      state = case when state = 'reopened'
        then 'reopened'::public.work_handover_package_state
        else 'draft'::public.work_handover_package_state end,
      updated_by = p_actor_id, updated_at = now()
    where id = p_package_id returning * into v_package;
  end if;

  insert into public.work_handover_events (
    id, organization_id, package_id, event_type, request_id,
    request_fingerprint, from_state, to_state, event_payload, created_by
  ) values (
    gen_random_uuid(), p_organization_id, p_package_id, 'draft_saved',
    p_request_id, v_request_fingerprint, v_package.state, v_package.state,
    jsonb_build_object('itemCount', jsonb_array_length(p_items),
      'resultingVersion', v_package.version), p_actor_id
  );
  return jsonb_build_object('packageId', v_package.id, 'version', v_package.version,
    'state', v_package.state, 'duplicate', false);
end;
$$;

create or replace function app_private.transition_work_execution_for_handover_p1_17_inner(
  p_organization_id uuid,
  p_actor_id uuid,
  p_target_type text,
  p_target_id uuid,
  p_expected_version bigint,
  p_to_state public.work_execution_state,
  p_reason text,
  p_override_gates boolean,
  p_origin text
)
returns table (
  execution_state public.work_execution_state,
  execution_version bigint,
  event_id uuid,
  gate_snapshot jsonb,
  gate_fingerprint text
)
language plpgsql security definer set search_path = ''
as $$
declare
  v_job public.jobs%rowtype;
  v_project public.projects%rowtype;
  v_from_state public.work_execution_state;
  v_snapshot jsonb;
  v_fingerprint text;
  v_event_id uuid;
  v_event_type text;
  v_next_version bigint;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_legacy_status text;
  v_package_is_released boolean := false;
begin
  if p_target_type not in ('job', 'project') or p_expected_version < 0
    or v_reason is null or length(v_reason) not between 3 and 1000
    or not app_private.work_handover_actor_can_review(p_organization_id, p_actor_id)
  then raise exception 'work_transition_not_authorized'; end if;

  if p_target_type = 'job' then
    select * into v_job from public.jobs job
    where job.id = p_target_id and job.organization_id = p_organization_id for update;
    if not found then raise exception 'work_transition_target_not_found'; end if;
    if v_job.execution_version <> p_expected_version
    then raise exception 'work_transition_stale_version'; end if;
    v_from_state := coalesce(v_job.execution_state,
      app_private.resolve_legacy_job_execution_state(v_job.status));
    v_legacy_status := v_job.status::text;
  else
    select * into v_project from public.projects project
    where project.id = p_target_id and project.organization_id = p_organization_id for update;
    if not found then raise exception 'work_transition_target_not_found'; end if;
    if v_project.execution_version <> p_expected_version
    then raise exception 'work_transition_stale_version'; end if;
    if v_project.execution_state_override is null then
      -- The jobs decide. Holding them stops a change that has not committed yet.
      -- nowait: others lock a job, then its project, so waiting here could deadlock.
      begin
        perform 1 from public.jobs job
        where job.project_id = v_project.id
        order by job.id
        for share nowait;
      exception when lock_not_available then
        raise exception 'work_handover_gate_stale';
      end;
    end if;
    -- A statement of its own, so its snapshot is newer than every lock above.
    v_from_state := app_private.resolve_project_execution_state(v_project.id);
    v_legacy_status := coalesce(v_project.status_override::text, 'derived');
  end if;

  if not (
    (p_origin = 'p1_17_release'
      and v_from_state = 'execution_complete' and p_to_state = 'handed_over')
    or (p_origin = 'p1_17_withdrawal'
      and v_from_state = 'handed_over' and p_to_state = 'execution_complete')
    or (p_origin = 'p1_17_correction'
      and v_from_state = 'execution_complete' and p_to_state = 'in_progress')
  ) then raise exception 'work_transition_not_allowed'; end if;

  v_snapshot := app_private.build_work_gate_snapshot(
    p_organization_id,
    case when p_target_type = 'job' then p_target_id else null end,
    case when p_target_type = 'project' then p_target_id else null end
  );
  v_fingerprint := encode(extensions.digest(v_snapshot::text, 'sha256'), 'hex');

  if p_origin = 'p1_17_release' then
    v_package_is_released := v_snapshot->>'handoverPackageState' = 'released';
    if not v_package_is_released then raise exception 'work_handover_release_required'; end if;
    if (v_snapshot->>'activeJobClocks')::integer > 0
    then raise exception 'work_handover_active_clock'; end if;
  elsif p_override_gates then
    raise exception 'work_handover_override_not_allowed';
  end if;

  v_next_version := p_expected_version + 1;
  perform set_config('app.work_execution_write', 'true', true);
  if p_target_type = 'job' then
    update public.jobs set
      execution_state = p_to_state,
      execution_version = v_next_version,
      status = case
        when p_to_state = 'in_progress' then 'in_bearbeitung'::public.job_status
        else 'fertig'::public.job_status
      end,
      actual_completion_date = case
        when p_to_state in ('execution_complete', 'handed_over')
          then coalesce(actual_completion_date, (now() at time zone 'Europe/Berlin')::date)
        else null end,
      updated_at = now()
    where id = v_job.id;
  else
    update public.projects set
      execution_state_override = p_to_state,
      execution_version = v_next_version,
      execution_override_reason = v_reason,
      status_override = case
        when p_to_state = 'in_progress' then 'in_bearbeitung'::public.project_status
        else 'abgeschlossen'::public.project_status
      end,
      updated_at = now()
    where id = v_project.id;
  end if;

  v_event_type := case
    when p_origin = 'p1_17_release' then 'handed_over'
    when p_origin = 'p1_17_withdrawal' then 'handover_withdrawn'
    else 'reopened' end;
  insert into public.work_execution_events (
    organization_id, job_id, project_id, event_type, from_state, to_state,
    previous_version, resulting_version, reason, gate_snapshot,
    gate_fingerprint, event_payload, created_by
  ) values (
    p_organization_id,
    case when p_target_type = 'job' then p_target_id else null end,
    case when p_target_type = 'project' then p_target_id else null end,
    v_event_type, v_from_state, p_to_state, p_expected_version, v_next_version,
    v_reason, v_snapshot, v_fingerprint,
    jsonb_build_object(
      'legacyStatus', v_legacy_status,
      'legacyInitialization', case when p_target_type = 'job'
        then v_job.execution_state is null else v_project.execution_state_override is null end,
      'gateOverride', p_override_gates,
      'gatePassed', not p_override_gates,
      'handoverOrigin', p_origin
    ), p_actor_id
  ) returning id into v_event_id;
  return query select p_to_state, v_next_version, v_event_id, v_snapshot, v_fingerprint;
end;
$$;
