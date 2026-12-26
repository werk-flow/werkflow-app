-- Five functions that decide by a project's state read the one rule
-- (werk-flow/werkflow-planning#1255).
--
-- A project without its own state takes its state from its jobs, and the project
-- page shows that state and offers its steps. Five functions skipped the jobs, so
-- a running project could not be interrupted or completed by hand. They now read
-- app_private.resolve_project_execution_state:
--
-- - transition_work_execution_p1_15, a change by hand. It still gives the project
--   its own state; the history names the derived state as the one before.
-- - park_work_target_base refuses a project whose jobs are all finished.
-- - work_dependency_is_satisfied releases work that waits for such a project.
-- - set_job_material_reservation and create_purchase_order refuse a project whose
--   jobs are all cancelled. What such a project already holds can still be
--   lowered and released, because cancelling its last job releases nothing.
--
-- The four that write lock the project, then its jobs through try_hold_project_jobs,
-- and read the state in a later statement. A job that is being saved at that
-- moment refuses the call: with work_transition_stale_version for the state and
-- for parking, with work_state_changing for a reservation and an order. Parking
-- also writes the open jobs, so it takes the stronger lock at once: raising a share
-- lock later waits for a visit or a time entry that refers to the job, while that
-- save waits for the share lock.
-- It holds the responsible person before that, as the clock does.
--
-- A project with its own state and one without jobs keep their behaviour. An old
-- status no longer outvotes the jobs of a project without its own state.
--
-- Expand-only: signatures, grants and every other line stay, so the previous
-- release works unchanged. supabase/tests/project_state_from_jobs.sql and
-- project_state_from_jobs_concurrency.sql hold the rules.

-- Holds every job that decides the state of a project without its own state, or
-- answers false when one of them is being changed. The caller holds the project.
-- It never waits: other functions lock a job, then its project, so waiting here
-- could deadlock. A row that only refers to a job (for key share) is no conflict,
-- unless the caller goes on to write the jobs (p_for_update).
create function app_private.try_hold_project_jobs(
  p_organization_id uuid,
  p_project_id uuid,
  p_for_update boolean default false
)
returns boolean language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.projects project
  where project.id = p_project_id and project.organization_id = p_organization_id
    and project.execution_state_override is null;
  if not found then return true; end if;
  if p_for_update then
    perform 1 from public.jobs job
    where job.project_id = p_project_id and job.organization_id = p_organization_id
    order by job.id
    for update nowait;
  else
    perform 1 from public.jobs job
    where job.project_id = p_project_id and job.organization_id = p_organization_id
    order by job.id
    for share nowait;
  end if;
  return true;
exception when lock_not_available then
  return false;
end;
$$;
revoke all on function app_private.try_hold_project_jobs(uuid, uuid, boolean)
  from public, anon, authenticated, service_role;

create or replace function public.transition_work_execution_p1_15(
  p_organization_id uuid,
  p_actor_id uuid,
  p_target_type text,
  p_target_id uuid,
  p_expected_version bigint,
  p_to_state public.work_execution_state,
  p_reason text DEFAULT NULL::text,
  p_override_gates boolean DEFAULT false
)
returns table(execution_state public.work_execution_state, execution_version bigint, event_id uuid, gate_snapshot jsonb, gate_fingerprint text)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role public.org_role;
  v_is_manager boolean;
  v_job public.jobs%rowtype;
  v_project public.projects%rowtype;
  v_from_state public.work_execution_state;
  v_snapshot jsonb;
  v_fingerprint text;
  v_event_id uuid;
  v_event_type text := 'transitioned';
  v_next_version bigint;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_legacy_status text;
  v_gates_pass boolean;
begin
  if p_target_type not in ('job', 'project') or p_expected_version < 0
  then raise exception 'work_transition_invalid_input'; end if;
  select member.role into v_role from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = p_actor_id;
  if v_role is null then raise exception 'work_transition_not_authorized'; end if;
  v_is_manager := v_role in ('admin', 'buero');

  if p_target_type = 'job' then
    select * into v_job from public.jobs job
    where job.id = p_target_id and job.organization_id = p_organization_id for no key update;
    if not found then raise exception 'work_transition_target_not_found'; end if;
    if not v_is_manager and not exists (
      select 1 from public.job_assignments assignment
      where assignment.job_id = v_job.id and assignment.user_id = p_actor_id
    ) then raise exception 'work_transition_not_authorized'; end if;
    if v_job.execution_version <> p_expected_version then raise exception 'work_transition_stale_version'; end if;
    v_from_state := coalesce(v_job.execution_state, app_private.resolve_legacy_job_execution_state(v_job.status));
    v_legacy_status := v_job.status::text;
  else
    if not v_is_manager then raise exception 'work_transition_not_authorized'; end if;
    select * into v_project from public.projects project
    where project.id = p_target_id and project.organization_id = p_organization_id for update;
    if not found then raise exception 'work_transition_target_not_found'; end if;
    if v_project.execution_version <> p_expected_version then raise exception 'work_transition_stale_version'; end if;
    -- Without its own state the project follows its jobs, so they are held as well.
    if not app_private.try_hold_project_jobs(p_organization_id, v_project.id)
    then raise exception 'work_transition_stale_version'; end if;
    v_from_state := app_private.resolve_project_execution_state(v_project.id);
    v_legacy_status := coalesce(v_project.status_override::text, 'derived');
  end if;

  if v_from_state = p_to_state then raise exception 'work_transition_same_state'; end if;
  if not (
    (v_from_state = 'not_started' and p_to_state in ('in_progress', 'cancelled'))
    or (v_from_state = 'in_progress' and p_to_state in ('interrupted', 'execution_complete', 'cancelled'))
    or (v_from_state = 'interrupted' and p_to_state in ('in_progress', 'cancelled'))
    or (v_from_state = 'execution_complete' and p_to_state in ('handed_over', 'in_progress'))
    or (v_from_state = 'handed_over' and p_to_state = 'execution_complete')
    or (v_from_state = 'cancelled' and p_to_state = 'not_started')
  ) then raise exception 'work_transition_not_allowed'; end if;

  if not v_is_manager and (
    p_to_state in ('cancelled', 'handed_over')
    or v_from_state in ('execution_complete', 'handed_over', 'cancelled')
    or p_override_gates
  ) then raise exception 'work_transition_not_authorized'; end if;
  if (
    p_to_state in ('interrupted', 'cancelled', 'handed_over')
    or v_from_state in ('execution_complete', 'handed_over', 'cancelled')
    or p_target_type = 'project' or p_override_gates
  ) and (v_reason is null or length(v_reason) not between 3 and 1000)
  then raise exception 'work_transition_reason_required'; end if;

  v_snapshot := app_private.build_work_gate_snapshot(
    p_organization_id,
    case when p_target_type = 'job' then p_target_id else null end,
    case when p_target_type = 'project' then p_target_id else null end
  );
  v_fingerprint := encode(extensions.digest(v_snapshot::text, 'sha256'), 'hex');

  if p_to_state = 'in_progress' then
    v_gates_pass := (v_snapshot->>'openBlockers')::integer = 0
      and (v_snapshot->>'openStartDependencies')::integer = 0;
    if not v_gates_pass then raise exception 'work_transition_start_blocked'; end if;
  elsif p_to_state in ('execution_complete', 'handed_over') then
    v_gates_pass := (v_snapshot->>'incompleteRequiredInstructions')::integer = 0
      and (v_snapshot->>'reopenedInstructionPredecessors')::integer = 0
      and (v_snapshot->>'incompleteInstructionEvidence')::integer = 0
      and (v_snapshot->>'openBlockers')::integer = 0
      and (v_snapshot->>'openCompletionDependencies')::integer = 0
      and (v_snapshot->>'activeJobClocks')::integer = 0
      and (v_snapshot->>'incompleteProjectChildren')::integer = 0;
    if p_to_state = 'handed_over' then
      v_gates_pass := v_gates_pass
        and (v_snapshot->>'requiredCustomerDecisions')::integer = 0
        and (v_snapshot->>'requiredSignatures')::integer = 0;
    end if;
    if not v_gates_pass and not (v_is_manager and p_override_gates)
    then raise exception 'work_transition_completion_blocked'; end if;
  end if;

  v_next_version := p_expected_version + 1;
  perform set_config('app.work_execution_write', 'true', true);
  if p_target_type = 'job' then
    update public.jobs set
      execution_state = p_to_state,
      execution_version = v_next_version,
      status = case
        when p_to_state = 'not_started' and exists (
          select 1 from public.work_blockers blocker
          where blocker.job_id = v_job.id and blocker.kind = 'parking' and blocker.state = 'open'
        ) then 'geparkt'::public.job_status
        when p_to_state = 'not_started' then 'nicht_bearbeitet'::public.job_status
        when p_to_state in ('in_progress', 'interrupted') then 'in_bearbeitung'::public.job_status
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
        when p_to_state = 'not_started' then 'nicht_begonnen'::public.project_status
        when p_to_state in ('in_progress', 'interrupted') then 'in_bearbeitung'::public.project_status
        when p_to_state in ('execution_complete', 'handed_over', 'cancelled')
          then 'abgeschlossen'::public.project_status end,
      updated_at = now()
    where id = v_project.id;
  end if;

  v_event_type := case
    when current_setting('app.work_transition_origin', true) = 'automatic_time_start' then 'automatic_time_start'
    when p_to_state = 'cancelled' then 'cancelled'
    when v_from_state = 'cancelled' then 'restored'
    when p_to_state = 'handed_over' then 'handed_over'
    when v_from_state = 'handed_over' then 'handover_withdrawn'
    when v_from_state = 'execution_complete' and p_to_state = 'in_progress' then 'reopened'
    when p_target_type = 'project' then 'override_set'
    else 'transitioned' end;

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
      'gateOverride', p_override_gates, 'gatePassed', v_gates_pass
    ), p_actor_id
  ) returning id into v_event_id;
  return query select p_to_state, v_next_version, v_event_id, v_snapshot, v_fingerprint;
end;
$function$;

create or replace function app_private.park_work_target_base(
  p_organization_id uuid,
  p_actor_id uuid,
  p_target_type text,
  p_target_id uuid,
  p_expected_execution_version bigint,
  p_reason public.work_blocker_reason,
  p_details text,
  p_responsible_employee_record_id uuid,
  p_next_review_date date
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_job public.jobs%rowtype;
  v_project public.projects%rowtype;
  v_child public.jobs%rowtype;
  v_occurrence public.planning_occurrences%rowtype;
  v_blocker_id uuid;
  v_target_blocker_id uuid;
  v_details text := nullif(btrim(coalesce(p_details, '')), '');
begin
  if p_target_type not in ('job', 'project')
    or p_reason is null
    or p_responsible_employee_record_id is null
    or p_next_review_date is null
    or (p_reason = 'other' and v_details is null)
  then raise exception 'work_parking_invalid_input'; end if;
  if not exists (
    select 1 from public.organization_members m
    where m.organization_id = p_organization_id and m.user_id = p_actor_id
      and m.role in ('admin', 'buero')
  ) then raise exception 'work_parking_not_authorized'; end if;
  -- Held before the project and its jobs, because the blockers below refer to this
  -- person: the clock locks the person first and then the job.
  perform 1 from public.employee_records e
  where e.id = p_responsible_employee_record_id
    and e.organization_id = p_organization_id and e.user_id is not null
  for key share;
  if not found then raise exception 'work_blocker_owner_invalid'; end if;

  if p_target_type = 'job' then
    select * into v_job from public.jobs j
    where j.id = p_target_id and j.organization_id = p_organization_id
    for update;
    if not found then raise exception 'work_parking_target_not_found'; end if;
    if v_job.execution_version <> p_expected_execution_version then
      raise exception 'work_transition_stale_version';
    end if;
    if coalesce(
      v_job.execution_state,
      app_private.resolve_legacy_job_execution_state(v_job.status)
    ) in ('execution_complete', 'handed_over', 'cancelled') then
      raise exception 'work_parking_terminal_work';
    end if;
    if exists (
      select 1 from public.work_blockers b
      where b.job_id = v_job.id and b.kind = 'parking' and b.state = 'open'
    ) then raise exception 'work_already_parked'; end if;

    for v_occurrence in
      select * from public.planning_occurrences o
      where o.organization_id = p_organization_id and o.job_id = v_job.id
        and o.status = 'scheduled'
      for update
    loop
      insert into public.planning_events (
        organization_id, series_id, occurrence_id, event_type, mutation_scope,
        before_state, after_state, reason, created_by
      ) values (
        p_organization_id, v_occurrence.series_id, v_occurrence.id,
        'status_changed', 'occurrence', to_jsonb(v_occurrence),
        to_jsonb(v_occurrence) || jsonb_build_object(
          'status', 'cancelled', 'version', v_occurrence.version + 1
        ), 'work_parked', p_actor_id
      );
      update public.planning_occurrences set
        status = 'cancelled', version = version + 1, updated_at = now()
      where id = v_occurrence.id;
    end loop;

    insert into public.work_blockers (
      organization_id, job_id, kind, reason, details,
      responsible_employee_record_id, next_review_date, created_by, updated_by
    ) values (
      p_organization_id, v_job.id, 'parking', p_reason, v_details,
      p_responsible_employee_record_id, p_next_review_date, p_actor_id, p_actor_id
    ) returning id into v_target_blocker_id;
    insert into public.work_blocker_events (
      organization_id, blocker_id, event_type, after_state, created_by
    ) select p_organization_id, b.id, 'parked', to_jsonb(b), p_actor_id
      from public.work_blockers b where b.id = v_target_blocker_id;
    update public.jobs set
      status = 'geparkt', planned_date = null, planned_time = null, updated_at = now()
    where id = v_job.id;
  else
    select * into v_project from public.projects p
    where p.id = p_target_id and p.organization_id = p_organization_id
    for update;
    if not found then raise exception 'work_parking_target_not_found'; end if;
    if v_project.execution_version <> p_expected_execution_version then
      raise exception 'work_transition_stale_version';
    end if;
    -- Without its own state the project follows its jobs, so they are held as well,
    -- with the lock the loop below takes to park them.
    if not app_private.try_hold_project_jobs(p_organization_id, v_project.id, p_for_update => true)
    then raise exception 'work_transition_stale_version'; end if;
    if app_private.resolve_project_execution_state(v_project.id)
      in ('execution_complete', 'handed_over', 'cancelled') then
      raise exception 'work_parking_terminal_work';
    end if;
    if exists (
      select 1 from public.work_blockers b
      where b.project_id = v_project.id and b.kind = 'parking' and b.state = 'open'
    ) then raise exception 'work_already_parked'; end if;

    insert into public.work_blockers (
      organization_id, project_id, kind, reason, details,
      responsible_employee_record_id, next_review_date, created_by, updated_by
    ) values (
      p_organization_id, v_project.id, 'parking', p_reason, v_details,
      p_responsible_employee_record_id, p_next_review_date, p_actor_id, p_actor_id
    ) returning id into v_target_blocker_id;
    insert into public.work_blocker_events (
      organization_id, blocker_id, event_type, after_state, created_by
    ) select p_organization_id, b.id, 'parked', to_jsonb(b), p_actor_id
      from public.work_blockers b where b.id = v_target_blocker_id;

    update public.projects set status_override = 'geparkt', updated_at = now()
    where id = v_project.id;

    for v_child in
      select * from public.jobs j
      where j.organization_id = p_organization_id and j.project_id = v_project.id
        and coalesce(
          j.execution_state,
          app_private.resolve_legacy_job_execution_state(j.status)
        ) not in ('execution_complete', 'handed_over', 'cancelled')
      for update
    loop
      if not exists (
        select 1 from public.work_blockers b
        where b.job_id = v_child.id and b.kind = 'parking' and b.state = 'open'
      ) then
        insert into public.work_blockers (
          organization_id, job_id, kind, reason, details,
          responsible_employee_record_id, next_review_date, created_by, updated_by
        ) values (
          p_organization_id, v_child.id, 'parking', p_reason, v_details,
          p_responsible_employee_record_id, p_next_review_date, p_actor_id, p_actor_id
        ) returning id into v_blocker_id;
        insert into public.work_blocker_events (
          organization_id, blocker_id, event_type, after_state, created_by
        ) select p_organization_id, b.id, 'parked', to_jsonb(b), p_actor_id
          from public.work_blockers b where b.id = v_blocker_id;
      end if;
      for v_occurrence in
        select * from public.planning_occurrences o
        where o.organization_id = p_organization_id and o.job_id = v_child.id
          and o.status = 'scheduled'
        for update
      loop
        insert into public.planning_events (
          organization_id, series_id, occurrence_id, event_type, mutation_scope,
          before_state, after_state, reason, created_by
        ) values (
          p_organization_id, v_occurrence.series_id, v_occurrence.id,
          'status_changed', 'occurrence', to_jsonb(v_occurrence),
          to_jsonb(v_occurrence) || jsonb_build_object(
            'status', 'cancelled', 'version', v_occurrence.version + 1
          ), 'project_parked', p_actor_id
        );
        update public.planning_occurrences set
          status = 'cancelled', version = version + 1, updated_at = now()
        where id = v_occurrence.id;
      end loop;
      update public.jobs set
        status = 'geparkt', planned_date = null, planned_time = null, updated_at = now()
      where id = v_child.id;
    end loop;
  end if;
  return v_target_blocker_id;
end;
$$;

create or replace function app_private.work_dependency_is_satisfied(
  p_dependency_id uuid
)
returns boolean language plpgsql stable security definer set search_path = ''
as $$
declare
  v_dependency public.work_dependencies%rowtype;
  v_job public.jobs%rowtype;
  v_project public.projects%rowtype;
  v_completed boolean;
begin
  select * into v_dependency from public.work_dependencies dependency
  where dependency.id = p_dependency_id and dependency.removed_at is null;
  if not found then return true; end if;
  if v_dependency.declared_kind is not null and v_dependency.manual_state = 'waived'
  then return true; end if;
  if v_dependency.artifact_approval_action_id is not null then
    return exists (
      select 1 from public.work_artifact_actions action
      join public.work_artifacts artifact on artifact.id = action.artifact_id
      where action.id = v_dependency.artifact_approval_action_id
        and action.action_type = 'internal_approved'
        and action.revision_id = artifact.current_revision_id
        and artifact.status = 'approved'
        and artifact.organization_id = v_dependency.organization_id
    );
  end if;
  if v_dependency.declared_kind is not null then
    return v_dependency.manual_state in ('satisfied', 'waived');
  end if;
  if v_dependency.predecessor_instruction_item_id is not null then
    select item.is_completed into v_completed from public.job_instruction_items item
    where item.id = v_dependency.predecessor_instruction_item_id
      and item.organization_id = v_dependency.organization_id;
    return coalesce(v_completed, false);
  end if;
  if v_dependency.predecessor_job_id is not null then
    select * into v_job from public.jobs job
    where job.id = v_dependency.predecessor_job_id
      and job.organization_id = v_dependency.organization_id;
    if not found then return false; end if;
    return coalesce(v_job.execution_state, app_private.resolve_legacy_job_execution_state(v_job.status))
      in ('execution_complete', 'handed_over');
  end if;
  select * into v_project from public.projects project
  where project.id = v_dependency.predecessor_project_id
    and project.organization_id = v_dependency.organization_id;
  if not found then return false; end if;
  return app_private.resolve_project_execution_state(v_project.id)
    in ('execution_complete', 'handed_over');
end;
$$;

create or replace function public.set_job_material_reservation(
  p_organization_id uuid,
  p_actor_id uuid,
  p_line_id uuid,
  p_item_id uuid,
  p_location_id uuid,
  p_quantity numeric
) returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quantity numeric(12,3);
  v_item uuid;
  v_line public.job_material_lines;
  v_on_hand numeric(12,3);
  v_current public.inventory_reservations;
  v_line_elsewhere numeric(12,3);
  v_place_others numeric(12,3);
  v_open numeric(12,3);
  v_item_usable boolean;
  v_location_usable boolean;
begin
  perform 1 from public.organization_members member
    where member.organization_id = p_organization_id and member.user_id = p_actor_id
      and member.role in ('admin', 'buero') for share;
  if not found or not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  if p_quantity is null or p_quantity::text in ('NaN', 'Infinity', '-Infinity')
    or p_quantity < 0 or p_quantity >= 1000000000 or p_quantity <> round(p_quantity, 3) then
    raise exception 'quantity_required';
  end if;
  v_quantity := p_quantity;

  select * into v_line from public.job_material_lines line
  where line.id = p_line_id and line.organization_id = p_organization_id;
  if not found then raise exception 'line_not_found'; end if;
  v_item := v_line.item_id;
  if v_item is distinct from p_item_id then raise exception 'material_line_item_changed'; end if;
  -- The work first: a running cancellation holds it, and this then sees it cancelled.
  if v_line.job_id is not null then
    perform 1 from public.jobs job
    where job.id = v_line.job_id and job.organization_id = p_organization_id for share;
  else
    perform 1 from public.projects project
    where project.id = v_line.project_id and project.organization_id = p_organization_id for share;
    -- Without its own state the project follows its jobs, so they are held as well.
    if not app_private.try_hold_project_jobs(p_organization_id, v_line.project_id) then
      raise exception 'work_state_changing';
    end if;
  end if;
  -- Locked as before, so an archive waits for this booking; an archived article
  -- or Lager can still lower and release a hold, only raising one needs them active.
  select item.is_active and item.track_quantity into v_item_usable from public.inventory_items item
  where item.organization_id = p_organization_id and item.id = v_item for share;
  select location.is_active into v_location_usable from public.inventory_locations location
  where location.organization_id = p_organization_id and location.id = p_location_id for share;
  if v_location_usable is null then raise exception 'location_not_found'; end if;

  -- Stock row, then line, then the article's reservations: the order of record_inventory_movement.
  select stock.quantity_on_hand into v_on_hand from public.inventory_stock_levels stock
  where stock.organization_id = p_organization_id and stock.item_id = v_item
    and stock.location_id = p_location_id
  for update;
  select * into v_line from public.job_material_lines line
  where line.id = p_line_id and line.organization_id = p_organization_id
  for no key update;
  if not found or v_line.status = 'cancelled' then raise exception 'line_not_found'; end if;
  if v_line.item_id <> v_item then raise exception 'material_line_item_changed'; end if;
  if exists (
    select 1 from public.jobs job where job.id = v_line.job_id and job.execution_state = 'cancelled'
  ) then
    raise exception 'work_cancelled';
  end if;
  perform app_private.lock_item_reservations(p_organization_id, v_item);

  select * into v_current from public.inventory_reservations reservation
  where reservation.job_material_line_id = p_line_id and reservation.location_id = p_location_id
  for update;
  if coalesce(v_current.quantity, 0) = v_quantity then return v_quantity; end if;

  if v_quantity > coalesce(v_current.quantity, 0) then
    -- Only for more: cancelling a project's last job releases nothing of the project's own lines,
    -- so what they still hold must stay releasable.
    if v_line.job_id is null
      and app_private.resolve_project_execution_state(v_line.project_id) = 'cancelled' then
      raise exception 'work_cancelled';
    end if;
    if not coalesce(v_item_usable, false) then raise exception 'item_not_found'; end if;
    if not v_location_usable then raise exception 'location_not_found'; end if;
    v_open := greatest(0, v_line.planned_quantity - v_line.taken_quantity);
    select coalesce(sum(reservation.quantity), 0) into v_line_elsewhere
    from public.inventory_reservations reservation
    where reservation.job_material_line_id = p_line_id and reservation.location_id <> p_location_id;
    if v_line_elsewhere + v_quantity > v_open then
      raise exception 'reservation_exceeds_plan' using detail = (v_open - v_line_elsewhere)::text;
    end if;
    select coalesce(sum(reservation.quantity), 0) into v_place_others
    from public.inventory_reservations reservation
    where reservation.organization_id = p_organization_id and reservation.item_id = v_item
      and reservation.location_id = p_location_id and reservation.job_material_line_id <> p_line_id;
    if v_place_others + v_quantity > coalesce(v_on_hand, 0) then
      raise exception 'reservation_exceeds_stock'
        using detail = greatest(0, coalesce(v_on_hand, 0) - v_place_others)::text;
    end if;
    insert into public.inventory_reservations (organization_id, job_material_line_id, item_id, location_id, quantity)
    values (p_organization_id, p_line_id, v_item, p_location_id, v_quantity)
    on conflict (job_material_line_id, location_id)
    do update set quantity = excluded.quantity, updated_at = now();
    insert into public.inventory_reservation_events (organization_id, job_material_line_id, item_id,
      location_id, kind, quantity_delta, quantity_after, actor_id)
    values (p_organization_id, p_line_id, v_item, p_location_id, 'reserved',
      v_quantity - coalesce(v_current.quantity, 0), v_quantity, p_actor_id);
  else
    perform app_private.lower_inventory_reservation(v_current, v_current.quantity - v_quantity,
      'released', p_actor_id, null);
  end if;
  -- The line is published: other sessions read the new availability.
  update public.job_material_lines line set updated_at = now() where line.id = p_line_id;
  -- Again after every wait: a scheduled suspension can fall due meanwhile.
  if not app_private.p1_24_has_effective_access(
    p_organization_id, p_actor_id, p_at => pg_catalog.clock_timestamp()
  ) then
    raise exception 'not_authorized';
  end if;
  return v_quantity;
end;
$$;

create or replace function public.create_purchase_order(
  p_organization_id uuid,
  p_actor_id uuid,
  p_operation_id uuid,
  p_supplier_id uuid,
  p_job_id uuid,
  p_project_id uuid,
  p_location_id uuid,
  p_state text,
  p_supplier_order_number text,
  p_kommission text,
  p_lines jsonb
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_existing public.inventory_purchase_orders;
  v_line jsonb;
  v_position integer := 0;
  v_item public.inventory_items;
  v_item_id uuid;
  v_catalog public.inventory_supplier_catalog_articles;
  v_article_number text;
  v_short_text text;
  -- Unconstrained, so a quantity with more than three decimals is refused, not rounded.
  v_quantity numeric;
  v_request jsonb;
  v_job_project uuid;
  v_locked_project uuid;
  v_unit_text text;
  v_unit text;
  -- Unconstrained, so a conversion past the column's range is refused by name, not by overflow.
  v_base numeric;
  v_reference public.inventory_item_suppliers;
  v_price_cents bigint;
  v_price_quantity integer;
  v_line_id uuid;
begin
  if p_operation_id is null or p_supplier_id is null
    or num_nonnulls(p_job_id, p_project_id, p_location_id) <> 1
    or p_state is null or p_state not in ('warenkorb', 'bestellt')
    or p_lines is null or jsonb_typeof(p_lines) <> 'array'
    or jsonb_array_length(p_lines) not between 1 and 500
  then
    raise exception 'invalid_input';
  end if;

  perform 1 from public.organization_members member
    where member.organization_id = p_organization_id and member.user_id = p_actor_id
      and member.role in ('admin', 'buero') for share;
  if not found or not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;

  -- A repeat answers the first order when it sent exactly the same; two concurrent calls wait
  -- for each other here. Checked before any live state, which may have changed since.
  v_request := jsonb_build_object('supplierId', p_supplier_id, 'jobId', p_job_id, 'projectId', p_project_id,
    'locationId', p_location_id, 'state', p_state, 'supplierOrderNumber', p_supplier_order_number,
    'kommission', p_kommission, 'lines', p_lines);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_organization_id::text || ':purchase_order:' || p_operation_id::text, 0));
  select * into v_existing from public.inventory_purchase_orders purchase_order
  where purchase_order.organization_id = p_organization_id and purchase_order.operation_id = p_operation_id;
  if found then
    if v_existing.request = v_request then return v_existing.id; end if;
    raise exception 'purchase_order_idempotency_conflict';
  end if;

  perform 1 from public.inventory_suppliers supplier
  where supplier.id = p_supplier_id and supplier.organization_id = p_organization_id;
  if not found then raise exception 'supplier_not_found'; end if;

  -- The work first and shared, as plan_job_material and a cancellation lock it: a job's project
  -- before the job, the order a project's deletion takes, and the job's project rechecked after.
  if p_job_id is not null then
    select project.id into v_locked_project from public.projects project
    where project.organization_id = p_organization_id and project.id = (
      select job.project_id from public.jobs job where job.id = p_job_id and job.organization_id = p_organization_id)
    for key share;
    select job.project_id into v_job_project from public.jobs job
    where job.id = p_job_id and job.organization_id = p_organization_id
    for share;
    if not found then raise exception 'job_not_found'; end if;
    if v_job_project is distinct from v_locked_project then raise exception 'work_changed'; end if;
    if exists (select 1 from public.jobs job where job.id = p_job_id and job.execution_state = 'cancelled') then
      raise exception 'work_cancelled';
    end if;
  elsif p_project_id is not null then
    perform 1 from public.projects project
    where project.id = p_project_id and project.organization_id = p_organization_id for share;
    if not found then raise exception 'project_not_found'; end if;
    -- Without its own state the project follows its jobs, so they are held as well.
    if not app_private.try_hold_project_jobs(p_organization_id, p_project_id) then
      raise exception 'work_state_changing';
    end if;
    if app_private.resolve_project_execution_state(p_project_id) = 'cancelled' then
      raise exception 'work_cancelled';
    end if;
  else
    perform 1 from public.inventory_locations location
    where location.id = p_location_id and location.organization_id = p_organization_id
      and location.is_active
    for share;
    if not found then raise exception 'location_not_found'; end if;
  end if;

  insert into public.inventory_purchase_orders (organization_id, supplier_id, job_id, project_id,
    location_id, supplier_order_number, kommission, state, operation_id, request, created_by)
  values (p_organization_id, p_supplier_id, p_job_id, p_project_id, p_location_id,
    nullif(btrim(coalesce(p_supplier_order_number, '')), ''), nullif(btrim(coalesce(p_kommission, '')), ''),
    p_state, p_operation_id, v_request, p_actor_id)
  returning id into v_order_id;

  -- Catalog rows in id order: adopting one holds its row to the end, so two orders that name the
  -- same catalog articles in another order never wait on each other in a cycle.
  perform 1 from public.inventory_supplier_catalog_articles catalog
  where catalog.organization_id = p_organization_id and catalog.id in (
    select (line ->> 'catalogArticleId')::uuid from jsonb_array_elements(p_lines) line
    where jsonb_typeof(line) = 'object' and line ->> 'catalogArticleId' is not null)
  order by catalog.id
  for update;
  -- Adoption claims each EAN as a barcode of the organization; claims in EAN order keep two
  -- orders that adopt rows with the same EANs from waiting on each other in a cycle.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_organization_id::text || ':barcode:' || claim.ean, 0))
  from (
    select distinct catalog.ean from public.inventory_supplier_catalog_articles catalog
    where catalog.organization_id = p_organization_id and catalog.ean is not null and catalog.id in (
      select (line ->> 'catalogArticleId')::uuid from jsonb_array_elements(p_lines) line
      where jsonb_typeof(line) = 'object' and line ->> 'catalogArticleId' is not null)
    order by catalog.ean
  ) claim;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_position := v_position + 1;
    if jsonb_typeof(v_line) <> 'object'
      or jsonb_typeof(v_line -> 'quantity') is distinct from 'number'
      or jsonb_typeof(v_line -> 'unitText') is distinct from 'string'
    then
      raise exception 'invalid_input';
    end if;
    v_quantity := (v_line ->> 'quantity')::numeric;
    if v_quantity <= 0 or v_quantity >= 1000000000 or v_quantity <> round(v_quantity, 3) then
      raise exception 'invalid_input';
    end if;
    v_unit_text := btrim(v_line ->> 'unitText');
    v_unit := nullif(btrim(coalesce(v_line ->> 'unit', '')), '');
    v_article_number := nullif(btrim(coalesce(v_line ->> 'supplierArticleNumber', '')), '');
    v_short_text := nullif(btrim(coalesce(v_line ->> 'shortText', '')), '');
    v_price_cents := (v_line ->> 'priceCents')::bigint;
    v_price_quantity := coalesce((v_line ->> 'priceQuantity')::integer, 1);
    v_item_id := null;
    v_item := null;
    v_reference := null;

    if v_line ? 'itemId' and v_line ->> 'itemId' is not null then
      select item.* into v_item from public.inventory_items item
      where item.id = (v_line ->> 'itemId')::uuid and item.organization_id = p_organization_id
        and item.is_active
      -- Held until commit, so the unit the line counts in cannot change under it.
      for share;
      if not found then raise exception 'item_not_found'; end if;
    elsif v_line ? 'catalogArticleId' and v_line ->> 'catalogArticleId' is not null then
      select catalog.* into v_catalog from public.inventory_supplier_catalog_articles catalog
      where catalog.id = (v_line ->> 'catalogArticleId')::uuid
        and catalog.organization_id = p_organization_id and catalog.supplier_id = p_supplier_id;
      if not found then raise exception 'catalog_article_not_found'; end if;
      v_item_id := (public.adopt_supplier_catalog_article(p_organization_id, p_actor_id, v_catalog.id)
        ->> 'item_id')::uuid;
      select item.* into v_item from public.inventory_items item where item.id = v_item_id for share;
      v_article_number := coalesce(v_article_number, v_catalog.article_number);
      v_short_text := coalesce(v_short_text, left(btrim(v_catalog.name || ' ' || v_catalog.name_addition), 500));
    elsif v_article_number is not null then
      select item.* into v_item from public.inventory_item_suppliers reference
      join public.inventory_items item on item.id = reference.item_id
      where reference.organization_id = p_organization_id and reference.supplier_id = p_supplier_id
        and reference.supplier_article_number = v_article_number and item.is_active
      for share of item;
    end if;

    v_base := null;
    if v_item.id is not null then
      v_short_text := coalesce(v_short_text, v_item.name);
      -- The reference the line names converts it; without a number, only the supplier's one reference does.
      if v_article_number is not null then
        select reference.* into v_reference from public.inventory_item_suppliers reference
        where reference.organization_id = p_organization_id and reference.item_id = v_item.id
          and reference.supplier_id = p_supplier_id and reference.supplier_article_number = v_article_number;
      else
        -- One statement, one snapshot: the reference only when it is the supplier's only one.
        select reference.* into v_reference from public.inventory_item_suppliers reference
        where reference.organization_id = p_organization_id and reference.item_id = v_item.id
          and reference.supplier_id = p_supplier_id
          and not exists (
            select 1 from public.inventory_item_suppliers other
            where other.organization_id = p_organization_id and other.item_id = v_item.id
              and other.supplier_id = p_supplier_id and other.id <> reference.id)
        for share of reference;
      end if;
      v_article_number := coalesce(v_article_number, v_reference.supplier_article_number);
      if v_unit is not null and v_unit = v_item.unit then
        v_base := v_quantity;
      elsif v_unit is not null and v_reference.purchase_unit = v_unit then
        v_base := round(v_quantity * v_reference.base_quantity / v_reference.pack_quantity, 3);
        if v_base <= 0 then v_base := null; end if;
      end if;
      if v_base >= 1000000000 then
        raise exception 'order_line_quantity_too_large' using detail = v_position::text;
      end if;
    end if;
    if v_short_text is null then raise exception 'invalid_input'; end if;
    -- An article the caller chose counts in the unit the caller showed, or the line is refused.
    -- baseUnit is the unit the caller showed the article in; it must still be the article's.
    if v_line ->> 'itemId' is not null
      and (v_base is null or v_item.unit is distinct from coalesce(v_line ->> 'baseUnit', v_item.unit)) then
      raise exception 'unit_changed' using detail = v_position::text;
    end if;

    -- A code is kept only where the line counts in it, the article's unit or its reference's
    -- purchase unit; the unit list keeps one database owner (app_private.guard_inventory_item_unit).
    if v_base is null then v_unit := null; end if;

    insert into public.inventory_purchase_order_lines (organization_id, order_id, position,
      supplier_article_number, item_id, short_text, quantity, unit_text, unit, quantity_in_base_unit, base_unit,
      price_cents, price_quantity)
    values (p_organization_id, v_order_id, v_position, v_article_number, v_item.id,
      left(v_short_text, 500), v_quantity, v_unit_text, v_unit, v_base,
      case when v_base is not null then v_item.unit end, v_price_cents, v_price_quantity)
    returning id into v_line_id;

    if v_base is not null and (p_job_id is not null or p_project_id is not null) then
      perform public.plan_job_material(p_organization_id, p_actor_id, p_job_id,
        case when p_job_id is null then p_project_id end, v_item.id, v_base, null, null,
        'purchase_order_line', v_line_id);
    end if;
  end loop;

  perform app_private.signal_inventory_orders(p_organization_id);
  -- Again after every wait: a scheduled suspension can fall due meanwhile.
  if not app_private.p1_24_has_effective_access(
    p_organization_id, p_actor_id, p_at => pg_catalog.clock_timestamp()
  ) then
    raise exception 'not_authorized';
  end if;
  return v_order_id;
end;
$$;
