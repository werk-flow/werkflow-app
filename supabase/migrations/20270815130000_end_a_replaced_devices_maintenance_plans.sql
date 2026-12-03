-- Replacing an Anlage ends its maintenance plans by default
-- (werk-flow/werkflow-planning#677).
--
-- A replaced device gets a new contract, so the replace dialog now ends each
-- running plan of the predecessor by default. replace_installed_equipment
-- takes a third choice per plan, "action": "end", beside "carry" and "leave".
-- An ended plan becomes terminated with the reason „Gerät getauscht“ in its
-- history, and each of its open and visit-created due items closes as
-- cancelled with that reason, each with its history event, in the same call.
-- The plan keeps its contract, and no contract is ended here. A carried plan
-- behaves as before and keeps its contract.
--
-- Correcting the replacement restores each plan it ended to its earlier
-- status and each due item it closed to its earlier state. A restored item
-- whose visit job was cancelled since, even if reopened afterwards, opens
-- again without the job, as the cancellation would have opened it.
--
-- Expand-only: a choice without "action" reads "carry" as before, so the
-- previous release replaces exactly as it did. The new event value is written
-- only by this release; the previous release shows it without a heading.

alter type public.installed_equipment_event_type add value if not exists 'maintenance_plan_ended';

-- Ends one plan with the replaced Anlage: the plan becomes terminated, and
-- every open and visit-created due item of the plan is cancelled with the
-- reason „Gerät getauscht“. Each change writes its history event, and each
-- item's event keeps its visit job's execution version, which the correction
-- compares with later cancellations. The caller holds the plan's row lock and
-- share locks on the plan's visit jobs, checked its version and the manager
-- role.
create function app_private.end_maintenance_plan_with_equipment(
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

-- Undoes end_maintenance_plan_with_equipment for one plan of the corrected
-- replacement (p_replacement_key): the plan returns to the status it had, and
-- each due item that replacement cancelled returns to its earlier state. An
-- item whose visit job was cancelled after the replacement ended it (a
-- cancellation event past the job's execution version the ending recorded),
-- also one reopened afterwards, opens again without the job, as that
-- cancellation would have opened it, so it stays due. The caller holds the
-- plan's row lock and share locks on the visit jobs, passes the plan version
-- it read under that lock, and checked the manager role. An archived plan
-- refuses the correction ('installed_equipment_correction_plan_archived').
create function app_private.restore_maintenance_plan_ended_with_equipment(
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

-- Replaces an Anlage with its plans and components handled by the manager's
-- choice. p_carry_over is {"plans": [{"planId", "expectedVersion", "action",
-- "reason"}], "components": [{"equipmentId", "carry"}]} and names every
-- running plan of the predecessor and every component below it, exactly once.
-- A plan's "action" is "end" (the plan ends with the predecessor), "carry"
-- (to the successor) or "leave" (running on the predecessor, with a reason).
-- A choice without "action" reads its boolean "carry": true carries, false
-- leaves. Refusals: those of the nine-argument replacement;
-- 'installed_equipment_stale_version' for a choice set that does not match,
-- an unknown action or a stale plan version;
-- 'installed_equipment_replacement_plan_reason_required' for a plan left
-- without a reason; 'installed_equipment_replacement_too_many_plans' for more
-- than 50 running plans; 'installed_equipment_replacement_plan_scope_changed'
-- for an outstanding item whose revision names other Anlagen than the current
-- one; 'maintenance_template_version_unavailable' when a carried plan's
-- template version is no longer published.
create or replace function public.replace_installed_equipment(
  p_organization_id uuid,
  p_predecessor_id uuid,
  p_successor_id uuid,
  p_expected_version bigint,
  p_successor_payload jsonb,
  p_effective_at timestamptz,
  p_reason text,
  p_actor_id uuid,
  p_idempotency_key uuid,
  p_carry_over jsonb
)
returns public.installed_equipment
language plpgsql security invoker set search_path = ''
as $$
declare
  v_successor public.installed_equipment%rowtype;
  v_plan public.maintenance_plans%rowtype;
  v_choice record;
  v_component public.installed_equipment%rowtype;
  v_component_before jsonb;
  v_effective_on date := (p_effective_at at time zone 'Europe/Berlin')::date;
  v_plan_subject jsonb;
begin
  perform app_private.assert_installed_equipment_manager(p_organization_id, p_actor_id);
  if exists (
    select 1 from public.installed_equipment_events event
    where event.organization_id = p_organization_id
      and event.equipment_id = p_predecessor_id
      and event.request_operation = 'replace'
      and event.idempotency_key = p_idempotency_key
  ) then
    return public.replace_installed_equipment(
      p_organization_id, p_predecessor_id, p_successor_id, p_expected_version,
      p_successor_payload, p_effective_at, p_reason, p_actor_id, p_idempotency_key
    );
  end if;
  if jsonb_typeof(p_carry_over->'plans') is distinct from 'array'
     or jsonb_typeof(p_carry_over->'components') is distinct from 'array' then
    raise exception 'installed_equipment_stale_version';
  end if;
  -- One replacement carries at most 50 plans (REPLACEMENT_PLAN_LIMIT); more
  -- would never match the dialog's choice set, so refuse them by name.
  if (
    select count(*)
    from public.list_installed_equipment_replacement_plans(p_organization_id, p_predecessor_id, null)
  ) > 50 then
    raise exception 'installed_equipment_replacement_too_many_plans';
  end if;

  v_successor := public.replace_installed_equipment(
    p_organization_id, p_predecessor_id, p_successor_id, p_expected_version,
    p_successor_payload, p_effective_at, p_reason, p_actor_id, p_idempotency_key
  );

  -- Lock the components below the predecessor and the named ones, so the
  -- comparison and the carry read the same committed rows.
  perform 1 from public.installed_equipment component
  where component.organization_id = p_organization_id
    and (
      component.parent_equipment_id = p_predecessor_id
      or component.id in (
        select choice."equipmentId"
        from jsonb_to_recordset(p_carry_over->'components') as choice("equipmentId" uuid)
      )
    )
  order by component.id
  for update;

  -- The choices name exactly the running plans and the components below the
  -- predecessor, each once.
  if exists (
    select choice."planId" from jsonb_to_recordset(p_carry_over->'plans') as choice("planId" uuid)
    group by choice."planId" having count(*) > 1
  ) or exists (
    select choice."equipmentId" from jsonb_to_recordset(p_carry_over->'components') as choice("equipmentId" uuid)
    group by choice."equipmentId" having count(*) > 1
  ) or exists (
    (
      select choice."planId" from jsonb_to_recordset(p_carry_over->'plans') as choice("planId" uuid)
      except
      select running.plan_id
      from public.list_installed_equipment_replacement_plans(p_organization_id, p_predecessor_id, null) running
    ) union all (
      select running.plan_id
      from public.list_installed_equipment_replacement_plans(p_organization_id, p_predecessor_id, null) running
      except
      select choice."planId" from jsonb_to_recordset(p_carry_over->'plans') as choice("planId" uuid)
    )
  ) or exists (
    (
      select choice."equipmentId"
      from jsonb_to_recordset(p_carry_over->'components') as choice("equipmentId" uuid)
      except
      select component.id from public.installed_equipment component
      where component.organization_id = p_organization_id
        and component.parent_equipment_id = p_predecessor_id
        and component.voided_at is null and component.archived_at is null
        and component.state not in ('replaced', 'decommissioned')
    ) union all (
      select component.id from public.installed_equipment component
      where component.organization_id = p_organization_id
        and component.parent_equipment_id = p_predecessor_id
        and component.voided_at is null and component.archived_at is null
        and component.state not in ('replaced', 'decommissioned')
      except
      select choice."equipmentId"
      from jsonb_to_recordset(p_carry_over->'components') as choice("equipmentId" uuid)
    )
  ) then
    raise exception 'installed_equipment_stale_version';
  end if;

  -- The visit jobs of every listed plan's outstanding work, share-locked in
  -- one order before any plan's due items, as a job cancellation locks its
  -- job before its due items.
  perform 1 from public.jobs job
  where job.organization_id = p_organization_id
    and job.id in (
      select due_work.job_id from public.maintenance_due_work due_work
      where due_work.organization_id = p_organization_id
        and due_work.status = 'visit_created'
        and due_work.maintenance_plan_id in (
          select choice."planId" from jsonb_to_recordset(p_carry_over->'plans') as choice("planId" uuid)
        )
    )
  order by job.id
  for share;

  for v_choice in
    select choice."planId" as plan_id, choice."expectedVersion" as expected_version,
      coalesce(choice.action, case when coalesce(choice.carry, true) then 'carry' else 'leave' end) as action,
      nullif(btrim(choice.reason), '') as reason
    from jsonb_to_recordset(p_carry_over->'plans')
      as choice("planId" uuid, "expectedVersion" bigint, action text, carry boolean, reason text)
    order by choice."planId"
  loop
    if v_choice.action not in ('end', 'carry', 'leave') then
      raise exception 'installed_equipment_stale_version';
    end if;
    select * into v_plan from public.maintenance_plans plan
    where plan.id = v_choice.plan_id and plan.organization_id = p_organization_id
    for update;
    if v_plan.version is distinct from v_choice.expected_version then
      raise exception 'installed_equipment_stale_version';
    end if;
    v_plan_subject := jsonb_build_object(
      'maintenancePlanId', v_plan.id, 'maintenancePlanNumber', v_plan.plan_number
    );
    if v_choice.action = 'end' then
      perform app_private.end_maintenance_plan_with_equipment(
        v_plan, v_choice.expected_version, p_predecessor_id, p_actor_id, p_idempotency_key
      );
      perform app_private.record_installed_equipment_subject_event(
        p_organization_id, p_predecessor_id, 'maintenance_plan_ended', v_plan_subject,
        p_effective_at, p_actor_id, p_reason, 'replace',
        md5(p_idempotency_key::text || ':' || v_plan.id::text)::uuid
      );
    elsif v_choice.action = 'carry' then
      perform app_private.carry_maintenance_plan_to_equipment(
        v_plan, v_choice.expected_version, p_predecessor_id, p_successor_id, v_effective_on,
        'Anlagentausch: ' || btrim(p_reason), p_actor_id, 'equipment_replace', p_idempotency_key
      );
      perform app_private.record_installed_equipment_subject_event(
        p_organization_id, p_predecessor_id, 'maintenance_plan_carried_over', v_plan_subject,
        p_effective_at, p_actor_id, p_reason, 'replace',
        md5(p_idempotency_key::text || ':' || v_plan.id::text)::uuid
      );
      perform app_private.record_installed_equipment_subject_event(
        p_organization_id, p_successor_id, 'maintenance_plan_carried_over', v_plan_subject,
        p_effective_at, p_actor_id, p_reason, 'replace',
        md5(p_idempotency_key::text || ':' || v_plan.id::text)::uuid
      );
    else
      if length(coalesce(v_choice.reason, '')) not between 3 and 1000 then
        raise exception 'installed_equipment_replacement_plan_reason_required';
      end if;
      perform app_private.record_installed_equipment_subject_event(
        p_organization_id, p_predecessor_id, 'maintenance_plan_left', v_plan_subject,
        p_effective_at, p_actor_id, v_choice.reason, 'replace',
        md5(p_idempotency_key::text || ':' || v_plan.id::text)::uuid
      );
    end if;
  end loop;

  for v_component in
    select component.* from public.installed_equipment component
    join jsonb_to_recordset(p_carry_over->'components') as choice("equipmentId" uuid, carry boolean)
      on choice."equipmentId" = component.id
    where component.organization_id = p_organization_id and coalesce(choice.carry, true)
    order by component.id
    for update of component
  loop
    v_component_before := app_private.installed_equipment_snapshot(v_component.id, p_organization_id);
    perform set_config('app.installed_equipment_write', 'true', true);
    update public.installed_equipment component set
      parent_equipment_id = p_successor_id,
      version = component.version + 1, updated_by = p_actor_id, updated_at = now()
    where component.id = v_component.id and component.organization_id = p_organization_id;
    perform set_config('app.installed_equipment_write', 'false', true);
    perform app_private.record_installed_equipment_event(
      p_organization_id, v_component.id, 'parent_replaced', v_component.state, v_component.state,
      p_effective_at, p_actor_id, p_reason, 'replace', p_idempotency_key, null,
      v_component_before, app_private.installed_equipment_snapshot(v_component.id, p_organization_id)
    );
    perform app_private.record_installed_equipment_subject_event(
      p_organization_id, p_successor_id, 'component_carried_over',
      jsonb_build_object('componentId', v_component.id, 'componentNumber', v_component.equipment_number),
      p_effective_at, p_actor_id, p_reason, 'replace',
      md5(p_idempotency_key::text || ':' || v_component.id::text)::uuid
    );
  end loop;

  select * into strict v_successor from public.installed_equipment equipment
  where equipment.id = p_successor_id and equipment.organization_id = p_organization_id;
  return v_successor;
end;
$$;

-- As before, and the correction also restores every plan the replacement
-- ended, with the due items it closed.
create or replace function public.correct_installed_equipment_terminal_action(
  p_organization_id uuid,
  p_equipment_id uuid,
  p_expected_version bigint,
  p_corrects_event_id uuid,
  p_effective_at timestamptz,
  p_reason text,
  p_actor_id uuid,
  p_idempotency_key uuid
)
returns public.installed_equipment
language plpgsql security invoker set search_path = ''
as $$
declare
  v_equipment public.installed_equipment%rowtype;
  v_corrected public.installed_equipment_events%rowtype;
  v_successor public.installed_equipment%rowtype;
  v_successor_registration public.installed_equipment_events%rowtype;
  v_plan public.maintenance_plans%rowtype;
  v_component public.installed_equipment%rowtype;
  v_component_before jsonb;
  v_before jsonb;
  v_after jsonb;
  v_successor_before jsonb;
  v_successor_after jsonb;
begin
  perform app_private.assert_installed_equipment_manager(p_organization_id, p_actor_id);
  if exists (
    select 1 from public.installed_equipment_events event
    where event.organization_id = p_organization_id
      and event.equipment_id = p_equipment_id
      and event.request_operation = 'correct_terminal'
      and event.idempotency_key = p_idempotency_key
  ) then
    select * into v_equipment from public.installed_equipment equipment
    where equipment.id = p_equipment_id and equipment.organization_id = p_organization_id;
    if found then return v_equipment; end if;
    raise exception 'installed_equipment_idempotency_conflict';
  end if;

  select * into v_equipment from public.installed_equipment equipment
  where equipment.id = p_equipment_id and equipment.organization_id = p_organization_id
  for update;
  if not found then raise exception 'installed_equipment_not_found'; end if;
  if v_equipment.voided_at is not null then raise exception 'installed_equipment_voided'; end if;
  if v_equipment.archived_at is not null then raise exception 'installed_equipment_archived'; end if;
  if v_equipment.version <> p_expected_version then
    raise exception 'installed_equipment_stale_version';
  end if;
  select * into v_corrected from public.installed_equipment_events event
  where event.id = p_corrects_event_id
    and event.organization_id = p_organization_id
    and event.equipment_id = p_equipment_id
    and event.event_type in ('replaced', 'decommissioned')
    and event.to_state = v_equipment.state;
  if not found or v_corrected.from_state is null then
    raise exception 'installed_equipment_correction_target_invalid';
  end if;
  if length(btrim(coalesce(p_reason, ''))) not between 3 and 1000 then
    raise exception 'installed_equipment_reason_required';
  end if;
  v_before := app_private.installed_equipment_snapshot(p_equipment_id, p_organization_id);
  if v_equipment.state = 'replaced' then
    select * into v_successor from public.installed_equipment successor
    where successor.organization_id = p_organization_id
      and successor.predecessor_equipment_id = p_equipment_id
      and successor.voided_at is null
    for update;
    if not found then raise exception 'installed_equipment_successor_not_found'; end if;
    select * into v_successor_registration
    from public.installed_equipment_events event
    where event.organization_id = p_organization_id
      and event.equipment_id = v_successor.id
      and event.event_type = 'registered'
      and event.request_operation = 'replace'
      and event.idempotency_key = v_corrected.idempotency_key;
    if not found then raise exception 'installed_equipment_successor_origin_invalid'; end if;

    -- The visit jobs of the due work both loops below touch, share-locked in
    -- one order before any due item, as a job cancellation locks its job
    -- before its due items.
    perform 1 from public.jobs job
    where job.organization_id = p_organization_id
      and job.id in (
        select due_work.job_id from public.maintenance_due_work due_work
        where due_work.organization_id = p_organization_id
          and due_work.status in ('visit_created', 'cancelled')
          and (
            exists (
              select 1 from public.maintenance_plan_revision_equipment link
              where link.maintenance_plan_revision_id = due_work.maintenance_plan_revision_id
                and link.organization_id = due_work.organization_id
                and link.equipment_id = v_successor.id
            )
            or due_work.maintenance_plan_id in (
              select (event.after_snapshot->'subject'->>'maintenancePlanId')::uuid
              from public.installed_equipment_events event
              where event.organization_id = p_organization_id
                and event.equipment_id = p_equipment_id
                and event.event_type = 'maintenance_plan_ended'
                and event.request_operation = 'replace'
                and event.idempotency_key = md5(
                  v_corrected.idempotency_key::text || ':' || (event.after_snapshot->'subject'->>'maintenancePlanId')
                )::uuid
            )
          )
      )
    order by job.id
    for share;

    -- Every running plan of the successor and every plan, also a terminated
    -- or archived one, that still holds open work bound to it; the status
    -- stays as it is.
    for v_plan in
      select plan.* from public.maintenance_plans plan
      where plan.organization_id = p_organization_id
        and (
          plan.id in (
            select running.plan_id
            from public.list_installed_equipment_replacement_plans(p_organization_id, v_successor.id, null) running
          ) or exists (
            select 1 from public.maintenance_due_work due_work
            join public.maintenance_plan_revision_equipment link
              on link.maintenance_plan_revision_id = due_work.maintenance_plan_revision_id
             and link.organization_id = due_work.organization_id
             and link.equipment_id = v_successor.id
            where due_work.organization_id = p_organization_id
              and due_work.maintenance_plan_id = plan.id
              and due_work.status in ('open', 'visit_created')
          )
        )
      order by plan.id
      for update
    loop
      perform app_private.carry_maintenance_plan_to_equipment(
        v_plan, v_plan.version, v_successor.id, p_equipment_id,
        (p_effective_at at time zone 'Europe/Berlin')::date,
        'Korrektur des Anlagentauschs: ' || btrim(p_reason), p_actor_id,
        'equipment_replace_correct', p_idempotency_key
      );
    end loop;
    -- Every plan the replacement ended runs again, with its closed due items.
    for v_plan in
      select plan.* from public.maintenance_plans plan
      where plan.organization_id = p_organization_id
        and plan.id in (
          select (event.after_snapshot->'subject'->>'maintenancePlanId')::uuid
          from public.installed_equipment_events event
          where event.organization_id = p_organization_id
            and event.equipment_id = p_equipment_id
            and event.event_type = 'maintenance_plan_ended'
            and event.request_operation = 'replace'
            and event.idempotency_key = md5(
              v_corrected.idempotency_key::text || ':' || (event.after_snapshot->'subject'->>'maintenancePlanId')
            )::uuid
        )
      order by plan.id
      for update
    loop
      perform app_private.restore_maintenance_plan_ended_with_equipment(
        p_organization_id, v_plan.id, v_plan.version, v_corrected.idempotency_key,
        left('Korrektur des Anlagentauschs: ' || btrim(p_reason), 1000), p_actor_id, p_idempotency_key
      );
    end loop;
    for v_component in
      select component.* from public.installed_equipment component
      where component.organization_id = p_organization_id
        and component.parent_equipment_id = v_successor.id
        and component.voided_at is null
      order by component.id
      for update
    loop
      v_component_before := app_private.installed_equipment_snapshot(v_component.id, p_organization_id);
      perform set_config('app.installed_equipment_write', 'true', true);
      update public.installed_equipment component set
        parent_equipment_id = p_equipment_id,
        version = component.version + 1, updated_by = p_actor_id, updated_at = now()
      where component.id = v_component.id and component.organization_id = p_organization_id;
      perform set_config('app.installed_equipment_write', 'false', true);
      perform app_private.record_installed_equipment_event(
        p_organization_id, v_component.id, 'parent_replaced', v_component.state, v_component.state,
        p_effective_at, p_actor_id, p_reason, 'correct_terminal', p_idempotency_key, null,
        v_component_before, app_private.installed_equipment_snapshot(v_component.id, p_organization_id)
      );
    end loop;

    v_successor_before := app_private.installed_equipment_snapshot(
      v_successor.id, p_organization_id
    );
    perform set_config('app.installed_equipment_write', 'true', true);
    update public.installed_equipment successor set
      voided_at = now(),
      voided_by = p_actor_id,
      void_reason = btrim(p_reason),
      version = version + 1,
      updated_by = p_actor_id,
      updated_at = now()
    where successor.id = v_successor.id;
    v_successor_after := app_private.installed_equipment_snapshot(
      v_successor.id, p_organization_id
    );
  end if;
  perform set_config('app.installed_equipment_write', 'true', true);
  update public.installed_equipment equipment set
    state = v_corrected.from_state,
    version = version + 1,
    updated_by = p_actor_id,
    updated_at = now()
  where equipment.id = p_equipment_id;
  perform set_config('app.installed_equipment_write', 'false', true);
  v_after := app_private.installed_equipment_snapshot(p_equipment_id, p_organization_id);
  perform app_private.record_installed_equipment_event(
    p_organization_id, p_equipment_id, 'terminal_action_corrected',
    v_equipment.state, v_corrected.from_state, p_effective_at, p_actor_id,
    p_reason, 'correct_terminal', p_idempotency_key, p_corrects_event_id,
    v_before, v_after
  );
  if v_successor.id is not null then
    perform app_private.record_installed_equipment_event(
      p_organization_id, v_successor.id, 'terminal_action_corrected',
      v_successor.state, v_successor.state, p_effective_at, p_actor_id,
      p_reason, 'correct_terminal', p_idempotency_key,
      v_successor_registration.id,
      v_successor_before, v_successor_after
    );
  end if;
  select * into v_equipment from public.installed_equipment equipment
  where equipment.id = p_equipment_id;
  return v_equipment;
end;
$$;

-- The invoker replacement and correction run these as service_role
-- (docs/technical/security.md, "Add a privileged function").
revoke all on function app_private.end_maintenance_plan_with_equipment(
  public.maintenance_plans, bigint, uuid, uuid, uuid
) from public, anon, authenticated;
revoke all on function app_private.restore_maintenance_plan_ended_with_equipment(
  uuid, uuid, bigint, uuid, text, uuid, uuid
) from public, anon, authenticated;
grant execute on function app_private.end_maintenance_plan_with_equipment(
  public.maintenance_plans, bigint, uuid, uuid, uuid
) to service_role;
grant execute on function app_private.restore_maintenance_plan_ended_with_equipment(
  uuid, uuid, bigint, uuid, text, uuid, uuid
) to service_role;
