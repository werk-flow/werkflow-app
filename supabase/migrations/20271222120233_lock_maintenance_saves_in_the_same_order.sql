-- CREATE OR REPLACE keeps the signatures, owners and grants.
create or replace function public.schedule_maintenance_visit(
  p_organization_id uuid,
  p_actor_id uuid,
  p_maintenance_due_work_id uuid,
  p_expected_version bigint,
  p_occurrence jsonb,
  p_assignments jsonb,
  p_idempotency_key uuid,
  p_capacity_snapshot jsonb,
  p_capacity_fingerprint text,
  p_qualification_snapshot jsonb,
  p_qualification_fingerprint text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_job_id uuid;
  v_due_job_id uuid;
  v_occurrence_ids uuid[];
begin
  perform app_private.assert_maintenance_manager(p_organization_id, p_actor_id);
  if p_occurrence is null or jsonb_typeof(p_occurrence) <> 'object' then
    raise exception 'invalid_input';
  end if;

  -- Keep the local start too. During the spring clock change two wall times can resolve
  -- to the same instant. The server serializes both instants as UTC ISO strings.
  -- An older appointment has no claim. Its first repeat still returns the saved id
  -- through the planning and due event lookups and sets the claim for later repeats.
  v_job_id := nullif(p_occurrence->>'jobId', '')::uuid;
  perform app_private.claim_write_attempt_step(
    p_organization_id, p_actor_id, p_idempotency_key, 'schedule_maintenance_visit',
    jsonb_build_array(
      p_maintenance_due_work_id, v_job_id,
      p_occurrence->>'originalStartLocal', p_occurrence->>'startAt', p_occurrence->>'endAt'
    )
  );

  -- Cancellation locks the job before reopening its due items. Leave the
  -- existing checks below to decide whether this job and item match.
  if v_job_id is not null then
    perform 1 from public.jobs job
    where job.id = v_job_id and job.organization_id = p_organization_id
    for no key update;
  end if;

  select due_work.job_id into v_due_job_id
  from public.maintenance_due_work due_work
  where due_work.id = p_maintenance_due_work_id
    and due_work.organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'maintenance_due_not_found';
  end if;
  if v_due_job_id is not null and v_due_job_id is distinct from v_job_id then
    raise exception 'maintenance_due_job_mismatch';
  end if;

  v_occurrence_ids := public.create_planning_entry_materialized(
    p_organization_id, p_actor_id, null, jsonb_build_array(p_occurrence), p_assignments,
    p_idempotency_key, p_capacity_snapshot, p_capacity_fingerprint, p_qualification_snapshot,
    p_qualification_fingerprint, null
  );
  if cardinality(v_occurrence_ids) <> 1 then
    raise exception 'invalid_input';
  end if;
  perform public.set_maintenance_due_occurrence(
    p_organization_id, p_maintenance_due_work_id, p_expected_version, v_occurrence_ids[1],
    p_actor_id, p_idempotency_key
  );
  return v_occurrence_ids[1];
end;
$$;

create or replace function app_private.end_maintenance_plan_with_equipment(
  p_plan public.maintenance_plans,
  p_expected_plan_version bigint,
  p_equipment_id uuid,
  p_actor_id uuid,
  p_idempotency_key uuid
)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_reason constant text := 'Gerät getauscht';
  v_before jsonb := app_private.maintenance_plan_snapshot(p_plan.id, p_plan.organization_id);
  v_payload jsonb := jsonb_build_object('toStatus', 'terminated', 'endedWithEquipmentId', p_equipment_id);
  v_due record;
  v_due_before jsonb;
begin
  -- Visit creation locks these items by id. Keep the events in date order.
  perform 1
  from public.maintenance_due_work due_work
  where due_work.organization_id = p_plan.organization_id
    and due_work.maintenance_plan_id = p_plan.id
    and due_work.status in ('open', 'visit_created')
  order by due_work.id
  for update of due_work;

  for v_due in
    select due_work.id, (
      select job.execution_version from public.jobs job
      where job.id = due_work.job_id and job.organization_id = due_work.organization_id
    ) as job_execution_version
    from public.maintenance_due_work due_work
    where due_work.organization_id = p_plan.organization_id
      and due_work.maintenance_plan_id = p_plan.id
      and due_work.status in ('open', 'visit_created')
    order by due_work.original_due_date, due_work.id
    for update of due_work
  loop
    v_due_before := app_private.maintenance_due_snapshot(v_due.id, p_plan.organization_id);
    perform set_config('app.maintenance_write', 'true', true);
    update public.maintenance_due_work due_work set
      status = 'cancelled', exception_reason = v_reason,
      version = due_work.version + 1, updated_by = p_actor_id, updated_at = now()
    where due_work.id = v_due.id and due_work.organization_id = p_plan.organization_id;
    perform set_config('app.maintenance_write', 'false', true);
    perform app_private.record_maintenance_due_event(
      p_plan.organization_id, v_due.id, 'cancelled', p_actor_id, v_reason, 'equipment_replace',
      md5(p_idempotency_key::text || ':' || v_due.id::text)::uuid,
      jsonb_build_object(
        'toStatus', 'cancelled', 'endedWithEquipmentId', p_equipment_id,
        'jobExecutionVersion', v_due.job_execution_version
      ),
      v_due_before, app_private.maintenance_due_snapshot(v_due.id, p_plan.organization_id)
    );
  end loop;

  perform set_config('app.maintenance_write', 'true', true);
  update public.maintenance_plans plan set
    status = 'terminated', version = plan.version + 1, updated_by = p_actor_id, updated_at = now()
  where plan.id = p_plan.id and plan.organization_id = p_plan.organization_id
    and plan.version = p_expected_plan_version;
  if not found then raise exception 'installed_equipment_stale_version'; end if;
  perform set_config('app.maintenance_write', 'false', true);
  perform app_private.record_maintenance_plan_event(
    p_plan.organization_id, p_plan.id, 'status_changed', p_actor_id, v_reason, 'equipment_replace',
    md5(p_idempotency_key::text || ':' || p_plan.id::text)::uuid, v_payload, v_before,
    app_private.maintenance_plan_snapshot(p_plan.id, p_plan.organization_id)
  );
end;
$$;

create or replace function app_private.restore_maintenance_plan_ended_with_equipment(
  p_organization_id uuid,
  p_plan_id uuid,
  p_expected_plan_version bigint,
  p_replacement_key uuid,
  p_reason text,
  p_actor_id uuid,
  p_idempotency_key uuid
)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  v_ended public.maintenance_plan_events%rowtype;
  v_plan public.maintenance_plans%rowtype;
  v_before jsonb;
  v_due record;
  v_due_before jsonb;
  v_status public.maintenance_due_status;
  v_keeps_job boolean;
begin
  select * into v_ended from public.maintenance_plan_events event
  where event.organization_id = p_organization_id
    and event.request_operation = 'equipment_replace'
    and event.idempotency_key = md5(p_replacement_key::text || ':' || p_plan_id::text)::uuid
    and event.maintenance_plan_id = p_plan_id
    and event.event_type = 'status_changed';
  if not found then raise exception 'installed_equipment_correction_target_invalid'; end if;
  select * into v_plan from public.maintenance_plans plan
  where plan.id = p_plan_id and plan.organization_id = p_organization_id
  for update;
  if v_plan.archived_at is not null then raise exception 'installed_equipment_correction_plan_archived'; end if;
  if v_plan.status <> 'terminated' then raise exception 'installed_equipment_correction_target_invalid'; end if;

  v_before := app_private.maintenance_plan_snapshot(p_plan_id, p_organization_id);
  perform set_config('app.maintenance_write', 'true', true);
  update public.maintenance_plans plan set
    status = (v_ended.before_snapshot->>'status')::public.maintenance_plan_status,
    version = plan.version + 1, updated_by = p_actor_id, updated_at = now()
  where plan.id = p_plan_id and plan.organization_id = p_organization_id
    and plan.version = p_expected_plan_version;
  if not found then raise exception 'installed_equipment_stale_version'; end if;
  perform set_config('app.maintenance_write', 'false', true);
  perform app_private.record_maintenance_plan_event(
    p_organization_id, p_plan_id, 'status_changed', p_actor_id, p_reason, 'equipment_replace_correct',
    md5(p_idempotency_key::text || ':' || p_plan_id::text)::uuid,
    jsonb_build_object('toStatus', v_ended.before_snapshot->>'status', 'restoresEventId', v_ended.id),
    v_before, app_private.maintenance_plan_snapshot(p_plan_id, p_organization_id)
  );

  -- Visit creation locks these items by id. Keep the events in date order.
  perform 1
  from public.maintenance_due_work due_work
  join public.maintenance_due_work_events event
    on event.maintenance_due_work_id = due_work.id
   and event.organization_id = due_work.organization_id
   and event.request_operation = 'equipment_replace'
   and event.event_type = 'cancelled'
   and event.idempotency_key = md5(p_replacement_key::text || ':' || due_work.id::text)::uuid
  where due_work.organization_id = p_organization_id
    and due_work.maintenance_plan_id = p_plan_id
    and due_work.status = 'cancelled'
  order by due_work.id
  for update of due_work;

  for v_due in
    select due_work.id, due_work.job_id, event.id as event_id, event.before_snapshot,
      (event.request_payload->>'jobExecutionVersion')::bigint as job_execution_version
    from public.maintenance_due_work due_work
    join public.maintenance_due_work_events event
      on event.maintenance_due_work_id = due_work.id
     and event.organization_id = due_work.organization_id
     and event.request_operation = 'equipment_replace'
     and event.event_type = 'cancelled'
     and event.idempotency_key = md5(p_replacement_key::text || ':' || due_work.id::text)::uuid
    where due_work.organization_id = p_organization_id
      and due_work.maintenance_plan_id = p_plan_id
      and due_work.status = 'cancelled'
    order by due_work.original_due_date, due_work.id
    for update of due_work
  loop
    v_status := (v_due.before_snapshot->>'status')::public.maintenance_due_status;
    v_keeps_job := v_status = 'visit_created' and exists (
      select 1 from public.jobs job
      where job.id = v_due.job_id and job.organization_id = p_organization_id
        and job.execution_state <> 'cancelled'
    ) and not exists (
      select 1 from public.work_execution_events execution
      where execution.organization_id = p_organization_id
        and execution.job_id = v_due.job_id
        and execution.to_state = 'cancelled'
        and execution.resulting_version > coalesce(v_due.job_execution_version, 0)
    );
    if v_status = 'visit_created' and not v_keeps_job then v_status := 'open'; end if;
    v_due_before := app_private.maintenance_due_snapshot(v_due.id, p_organization_id);
    perform set_config('app.maintenance_write', 'true', true);
    update public.maintenance_due_work due_work set
      status = v_status,
      exception_reason = null,
      job_id = case when v_keeps_job then due_work.job_id end,
      planning_occurrence_id = case when v_keeps_job then due_work.planning_occurrence_id end,
      version = due_work.version + 1, updated_by = p_actor_id, updated_at = now()
    where due_work.id = v_due.id and due_work.organization_id = p_organization_id;
    perform set_config('app.maintenance_write', 'false', true);
    perform app_private.record_maintenance_due_event(
      p_organization_id, v_due.id, 'equipment_replaced', p_actor_id, p_reason, 'equipment_replace_correct',
      md5(p_idempotency_key::text || ':' || v_due.id::text)::uuid,
      jsonb_build_object('toStatus', v_status, 'restoresEventId', v_due.event_id),
      v_due_before, app_private.maintenance_due_snapshot(v_due.id, p_organization_id)
    );
  end loop;
end;
$$;
