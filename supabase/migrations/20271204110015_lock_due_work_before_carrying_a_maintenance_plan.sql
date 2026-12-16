-- An Anlage was replaced while a colleague skipped a Rückkehr of its plan. The
-- carried plan took the Rückkehr's date as its first due date, and the next
-- generation opened that date again as a regular Wartung. The carry-over now
-- locks the plan's outstanding items before it reads them.
-- Linking a Servicefall and completing a visit locked the due item first and the
-- plan second, through a foreign key. The replacement holds the plan first, so
-- they could deadlock; both now take the plan first too.
-- Only these three locks are new.
create or replace function app_private.carry_maintenance_plan_to_equipment(p_plan public.maintenance_plans, p_expected_plan_version bigint, p_from_equipment_id uuid, p_to_equipment_id uuid, p_effective_on date, p_reason text, p_actor_id uuid, p_request_operation text, p_idempotency_key uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_revision public.maintenance_plan_revisions%rowtype;
  v_revision_id uuid := gen_random_uuid();
  v_first_due date;
  v_before jsonb;
  v_due record;
  v_due_before jsonb;
  v_duplicate boolean;
  v_reason text := left(btrim(p_reason), 1000);
  v_payload jsonb := jsonb_build_object(
    'fromEquipmentId', p_from_equipment_id,
    'toEquipmentId', p_to_equipment_id,
    'revisionId', v_revision_id
  );
begin
  -- The caller holds the plan. An item settled meanwhile must count as settled
  -- in every read below, not only in the loop that moves the open ones.
  perform 1 from public.maintenance_due_work due_work
  where due_work.organization_id = p_plan.organization_id
    and due_work.maintenance_plan_id = p_plan.id
    and due_work.status in ('open', 'visit_created')
  order by due_work.id
  for update;

  select * into strict v_revision from public.maintenance_plan_revisions revision
  where revision.id = p_plan.current_revision_id
    and revision.organization_id = p_plan.organization_id;
  -- An outstanding item moves onto the copy of the current revision. If its
  -- own revision names other Anlagen beside the old equipment, the move would
  -- drop one Anlage from it and add another, so refuse instead.
  if exists (
    select 1
    from public.maintenance_due_work due_work
    join public.maintenance_plan_revision_equipment link
      on link.maintenance_plan_revision_id = due_work.maintenance_plan_revision_id
     and link.organization_id = due_work.organization_id
     and link.equipment_id = p_from_equipment_id
    where due_work.organization_id = p_plan.organization_id
      and due_work.maintenance_plan_id = p_plan.id
      and due_work.status in ('open', 'visit_created')
      and due_work.maintenance_plan_revision_id <> v_revision.id
      and exists (
        (
          select other.equipment_id from public.maintenance_plan_revision_equipment other
          where other.maintenance_plan_revision_id = due_work.maintenance_plan_revision_id
            and other.organization_id = p_plan.organization_id
            and other.equipment_id <> p_from_equipment_id
          except
          select current_link.equipment_id from public.maintenance_plan_revision_equipment current_link
          where current_link.maintenance_plan_revision_id = v_revision.id
            and current_link.organization_id = p_plan.organization_id
            and current_link.equipment_id <> p_from_equipment_id
        ) union all (
          select current_link.equipment_id from public.maintenance_plan_revision_equipment current_link
          where current_link.maintenance_plan_revision_id = v_revision.id
            and current_link.organization_id = p_plan.organization_id
            and current_link.equipment_id <> p_from_equipment_id
          except
          select other.equipment_id from public.maintenance_plan_revision_equipment other
          where other.maintenance_plan_revision_id = due_work.maintenance_plan_revision_id
            and other.organization_id = p_plan.organization_id
            and other.equipment_id <> p_from_equipment_id
        )
      )
  ) then
    raise exception 'installed_equipment_replacement_plan_scope_changed';
  end if;
  if v_revision.next_due_basis = 'planned_due_date' then
    -- Never before the current revision's own start: a carried revision may
    -- hold only moved older items below its saved boundary.
    select greatest(
      app_private.add_months_clamped(max(due_work.original_due_date), v_revision.interval_months),
      v_revision.first_due_date
    )
    into v_first_due
    from public.maintenance_due_work due_work
    where due_work.organization_id = p_plan.organization_id
      and due_work.maintenance_plan_id = p_plan.id
      and due_work.maintenance_plan_revision_id = v_revision.id;
  else
    -- The latest completion decides, not the latest next date: revisions
    -- with different intervals put an older item's next date later.
    select coalesce(
      (
        select min(due_work.original_due_date)
        from public.maintenance_due_work due_work
        where due_work.organization_id = p_plan.organization_id
          and due_work.maintenance_plan_id = p_plan.id
          and due_work.status in ('open', 'visit_created')
      ),
      (
        select due_work.next_due_date
        from public.maintenance_due_work due_work
        where due_work.organization_id = p_plan.organization_id
          and due_work.maintenance_plan_id = p_plan.id
          and due_work.status = 'completed'
        order by due_work.completed_on desc nulls last, due_work.original_due_date desc, due_work.id
        limit 1
      )
    ) into v_first_due;
  end if;
  v_first_due := coalesce(v_first_due, v_revision.first_due_date);

  v_before := app_private.maintenance_plan_snapshot(p_plan.id, p_plan.organization_id);
  perform set_config('app.maintenance_write', 'true', true);
  insert into public.maintenance_plan_revisions (
    id, organization_id, maintenance_plan_id, revision_number,
    template_version_id, effective_from_date, first_due_date, interval_months,
    due_window_before_days, due_window_after_days, planned_duration_minutes,
    next_due_basis, operational_instructions, overlap_reason, reason, created_by
  )
  select v_revision_id, p_plan.organization_id, p_plan.id, max(revision.revision_number) + 1,
    v_revision.template_version_id, least(v_first_due, p_effective_on), v_first_due,
    v_revision.interval_months, v_revision.due_window_before_days,
    v_revision.due_window_after_days, v_revision.planned_duration_minutes,
    v_revision.next_due_basis, v_revision.operational_instructions,
    v_revision.overlap_reason, v_reason, p_actor_id
  from public.maintenance_plan_revisions revision
  where revision.maintenance_plan_id = p_plan.id
    and revision.organization_id = p_plan.organization_id;
  insert into public.maintenance_plan_revision_equipment (
    organization_id, maintenance_plan_revision_id, equipment_id, created_by
  )
  select p_plan.organization_id, v_revision_id, carried.equipment_id, p_actor_id
  from (
    select case when link.equipment_id = p_from_equipment_id then p_to_equipment_id else link.equipment_id end
      as equipment_id
    from public.maintenance_plan_revision_equipment link
    where link.maintenance_plan_revision_id = v_revision.id
      and link.organization_id = p_plan.organization_id
    union
    select p_to_equipment_id
  ) carried;
  update public.maintenance_plans plan set
    current_revision_id = v_revision_id,
    version = plan.version + 1, updated_by = p_actor_id, updated_at = now()
  where plan.id = p_plan.id and plan.organization_id = p_plan.organization_id
    and plan.version = p_expected_plan_version;
  if not found then raise exception 'installed_equipment_stale_version'; end if;

  for v_due in
    select due_work.id, due_work.original_due_date, due_work.status
    from public.maintenance_due_work due_work
    join public.maintenance_plan_revision_equipment link
      on link.maintenance_plan_revision_id = due_work.maintenance_plan_revision_id
     and link.organization_id = due_work.organization_id
     and link.equipment_id = p_from_equipment_id
    where due_work.organization_id = p_plan.organization_id
      and due_work.maintenance_plan_id = p_plan.id
      and due_work.status in ('open', 'visit_created')
    order by due_work.status = 'visit_created' desc, due_work.created_at desc, due_work.id
    for update of due_work
  loop
    v_due_before := app_private.maintenance_due_snapshot(v_due.id, p_plan.organization_id);
    v_duplicate := exists (
      select 1 from public.maintenance_due_work moved
      where moved.organization_id = p_plan.organization_id
        and moved.maintenance_plan_id = p_plan.id
        and moved.maintenance_plan_revision_id = v_revision_id
        and moved.original_due_date = v_due.original_due_date
    );
    -- Two visits for one date: superseding one would strand its visit job.
    if v_duplicate and v_due.status = 'visit_created' then
      raise exception 'installed_equipment_replacement_duplicate_visit';
    end if;
    perform set_config('app.maintenance_write', 'true', true);
    if v_duplicate then
      update public.maintenance_due_work due_work set
        status = 'superseded',
        exception_reason = 'Beim Anlagentausch mit der gleichen Fälligkeit zusammengeführt',
        version = due_work.version + 1, updated_by = p_actor_id, updated_at = now()
      where due_work.id = v_due.id and due_work.organization_id = p_plan.organization_id;
    else
      update public.maintenance_due_work due_work set
        maintenance_plan_revision_id = v_revision_id,
        version = due_work.version + 1, updated_by = p_actor_id, updated_at = now()
      where due_work.id = v_due.id and due_work.organization_id = p_plan.organization_id;
    end if;
    perform set_config('app.maintenance_write', 'false', true);
    perform app_private.record_maintenance_due_event(
      p_plan.organization_id, v_due.id,
      case when v_duplicate then 'superseded' else 'equipment_replaced' end::public.maintenance_due_event_type,
      p_actor_id, v_reason, p_request_operation,
      md5(p_idempotency_key::text || ':' || v_due.id::text)::uuid,
      v_payload, v_due_before,
      app_private.maintenance_due_snapshot(v_due.id, p_plan.organization_id)
    );
  end loop;
  perform set_config('app.maintenance_write', 'false', true);
  perform app_private.record_maintenance_plan_event(
    p_plan.organization_id, p_plan.id, 'revised', p_actor_id, v_reason,
    p_request_operation, md5(p_idempotency_key::text || ':' || p_plan.id::text)::uuid,
    v_payload, v_before,
    app_private.maintenance_plan_snapshot(p_plan.id, p_plan.organization_id)
  );
end;
$function$;

create or replace function public.link_maintenance_service_case(p_organization_id uuid, p_maintenance_plan_id uuid, p_maintenance_due_work_id uuid, p_service_case_id uuid, p_expected_due_version bigint, p_reason text, p_actor_id uuid, p_idempotency_key uuid)
 RETURNS public.maintenance_service_case_links
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_existing public.maintenance_due_work_events%rowtype;
  v_due public.maintenance_due_work%rowtype;
  v_link public.maintenance_service_case_links%rowtype;
  v_payload jsonb := jsonb_build_object('serviceCaseId', p_service_case_id);
begin
  perform app_private.assert_maintenance_manager(p_organization_id, p_actor_id);
  perform app_private.lock_maintenance_operation(p_organization_id, 'due_service_case_link', p_idempotency_key);
  if length(btrim(coalesce(p_reason, ''))) not between 3 and 1000 then raise exception 'maintenance_reason_required'; end if;
  select * into v_existing from public.maintenance_due_work_events event
  where event.organization_id = p_organization_id
    and event.request_operation = 'due_service_case_link'
    and event.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.maintenance_due_work_id <> p_maintenance_due_work_id
       or v_existing.request_payload <> v_payload then raise exception 'maintenance_idempotency_conflict'; end if;
    select * into strict v_link from public.maintenance_service_case_links link
    where link.organization_id = p_organization_id
      and link.maintenance_plan_id = p_maintenance_plan_id
      and link.maintenance_due_work_id = p_maintenance_due_work_id
      and link.service_case_id = p_service_case_id;
    return v_link;
  end if;
  -- The plan before its due item, as a replacement of the Anlage locks them.
  perform 1 from public.maintenance_plans plan
  where plan.organization_id = p_organization_id and plan.id = p_maintenance_plan_id
  for key share;
  select * into v_due from public.maintenance_due_work due_work
  where due_work.id = p_maintenance_due_work_id and due_work.organization_id = p_organization_id for update;
  if not found or v_due.maintenance_plan_id <> p_maintenance_plan_id then raise exception 'maintenance_due_not_found'; end if;
  if v_due.version <> p_expected_due_version then raise exception 'maintenance_stale_version'; end if;
  perform set_config('app.maintenance_write', 'true', true);
  insert into public.maintenance_service_case_links (
    organization_id, maintenance_plan_id, maintenance_due_work_id,
    service_case_id, reason, created_by
  ) values (
    p_organization_id, p_maintenance_plan_id, p_maintenance_due_work_id,
    p_service_case_id, btrim(p_reason), p_actor_id
  ) returning * into v_link;
  update public.maintenance_due_work due_work set version = due_work.version + 1,
    updated_by = p_actor_id, updated_at = now()
  where due_work.id = p_maintenance_due_work_id and due_work.organization_id = p_organization_id;
  perform set_config('app.maintenance_write', 'false', true);
  perform app_private.record_maintenance_due_event(
    p_organization_id, p_maintenance_due_work_id, 'service_case_linked', p_actor_id,
    p_reason, 'due_service_case_link', p_idempotency_key, v_payload,
    to_jsonb(v_due), app_private.maintenance_due_snapshot(p_maintenance_due_work_id, p_organization_id)
  );
  return v_link;
end;
$function$;

create or replace function app_private.complete_maintenance_due_work_with_next_action(p_organization_id uuid, p_maintenance_due_work_id uuid, p_expected_version bigint, p_scope_outcome public.maintenance_scope_outcome, p_completed_on date, p_work_artifact_revision_ids uuid[], p_reason text, p_defects text[], p_next_action public.maintenance_next_action, p_next_action_owner_id uuid, p_next_action_target_date date, p_next_action_note text, p_actor_id uuid, p_idempotency_key uuid, p_previous_entry boolean)
 RETURNS public.maintenance_due_work
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_existing public.maintenance_due_work_events%rowtype;
  v_before public.maintenance_due_work%rowtype;
  v_after public.maintenance_due_work%rowtype;
  v_revision public.maintenance_plan_revisions%rowtype;
  v_plan public.maintenance_plans%rowtype;
  v_job_number text;
  v_defects text[];
  v_note text := nullif(btrim(coalesce(p_next_action_note, '')), '');
  v_unfinished boolean := p_scope_outcome in ('partial', 'unresolved');
  v_is_return boolean;
  v_regular_next_date date;
  v_next_due_date date;
  v_next_due_id uuid;
  v_return_id uuid;
  v_return_for_id uuid;
  v_follow_up_id uuid;
  v_due_at timestamptz;
  v_payload jsonb;
begin
  select coalesce(array_agg(btrim(defect) order by position), '{}') into v_defects
  from unnest(coalesce(p_defects, '{}')) with ordinality as item(defect, position)
  where nullif(btrim(defect), '') is not null;
  v_payload := jsonb_build_object(
    'scopeOutcome', p_scope_outcome,
    'completedOn', p_completed_on,
    'workArtifactRevisionIds', p_work_artifact_revision_ids,
    'defects', case when cardinality(v_defects) > 0 then to_jsonb(v_defects) end,
    'nextAction', p_next_action,
    'ownerUserId', p_next_action_owner_id,
    'targetDate', p_next_action_target_date,
    'note', v_note
  );
  if p_work_artifact_revision_ids is null
     or cardinality(p_work_artifact_revision_ids) not between 1 and 50
     or array_position(p_work_artifact_revision_ids, null) is not null then
    raise exception 'maintenance_due_evidence_required';
  end if;
  if length(btrim(coalesce(p_reason, ''))) not between 3 and 1000 then raise exception 'maintenance_reason_required'; end if;
  if not v_unfinished or p_previous_entry then
    if p_next_action is not null or cardinality(v_defects) > 0 or p_next_action_owner_id is not null
       or p_next_action_target_date is not null or v_note is not null then
      raise exception 'maintenance_next_action_not_allowed';
    end if;
  else
    if p_next_action is null then raise exception 'maintenance_next_action_required'; end if;
    if cardinality(v_defects) not between 1 and 10
       or exists (select 1 from unnest(v_defects) defect where length(defect) not between 3 and 160) then
      raise exception 'maintenance_defect_required';
    end if;
    if p_next_action = 'none' then
      if p_next_action_owner_id is not null or p_next_action_target_date is not null then
        raise exception 'maintenance_next_action_not_allowed';
      end if;
      if v_note is null or length(v_note) not between 3 and 1000 then raise exception 'maintenance_reason_required'; end if;
    else
      if v_note is not null then raise exception 'maintenance_next_action_not_allowed'; end if;
      if p_next_action_owner_id is null then raise exception 'maintenance_next_action_owner_invalid'; end if;
      if p_next_action_target_date is null then raise exception 'maintenance_next_action_date_invalid'; end if;
    end if;
  end if;

  select * into v_existing from public.maintenance_due_work_events event
  where event.organization_id = p_organization_id and event.request_operation = 'due_complete'
    and event.idempotency_key = p_idempotency_key;
  if found then
    -- Null keys are stripped, so a retry of the previous entry's request still matches.
    if v_existing.maintenance_due_work_id <> p_maintenance_due_work_id
       or jsonb_strip_nulls(v_existing.request_payload) <> jsonb_strip_nulls(v_payload) then
      raise exception 'maintenance_idempotency_conflict';
    end if;
    select * into strict v_after from public.maintenance_due_work due_work
    where due_work.id = p_maintenance_due_work_id and due_work.organization_id = p_organization_id;
    return v_after;
  end if;
  -- After the replay: an owner who lost the manager role since keeps the recorded completion.
  if p_next_action_owner_id is not null
     and not app_private.maintenance_actor_is_manager(p_organization_id, p_next_action_owner_id) then
    raise exception 'maintenance_next_action_owner_invalid';
  end if;

  -- The plan before its due item, as a replacement of the Anlage locks them.
  perform 1 from public.maintenance_plans plan
  where plan.organization_id = p_organization_id and plan.id = (
    select due_work.maintenance_plan_id from public.maintenance_due_work due_work
    where due_work.id = p_maintenance_due_work_id and due_work.organization_id = p_organization_id
  )
  for key share;
  select * into v_before from public.maintenance_due_work due_work
  where due_work.id = p_maintenance_due_work_id and due_work.organization_id = p_organization_id for update;
  if not found then raise exception 'maintenance_due_not_found'; end if;
  if v_before.version <> p_expected_version then raise exception 'maintenance_stale_version'; end if;
  if v_before.status <> 'visit_created' or v_before.job_id is null then raise exception 'maintenance_due_completion_not_allowed'; end if;
  if p_completed_on is null
     or p_completed_on < v_before.window_start_date
     or p_completed_on > (timezone('Europe/Berlin', now()))::date then
    raise exception 'maintenance_completion_date_invalid';
  end if;
  select * into strict v_revision from public.maintenance_plan_revisions revision
  where revision.id = v_before.maintenance_plan_revision_id and revision.organization_id = p_organization_id;
  v_is_return := v_before.return_for_due_work_id is not null;

  -- A Rückkehr keeps the plan's schedule: no next due date, no new regular item.
  if not v_is_return then
    if v_revision.next_due_basis = 'actual_completion_date' then
      v_next_due_date := app_private.add_months_clamped(p_completed_on, v_revision.interval_months);
    else
      v_next_due_date := app_private.add_months_clamped(v_before.original_due_date, v_revision.interval_months);
    end if;
    v_regular_next_date := v_next_due_date;
  else
    select due_work.next_due_date into v_regular_next_date from public.maintenance_due_work due_work
    where due_work.id = v_before.return_for_due_work_id and due_work.organization_id = p_organization_id;
  end if;
  if p_next_action is not null and p_next_action <> 'none' and (
    p_next_action_target_date <= p_completed_on
    or (p_next_action = 'return_visit' and p_next_action_target_date >= v_regular_next_date)
  ) then
    raise exception 'maintenance_next_action_date_invalid';
  end if;

  perform set_config('app.maintenance_write', 'true', true);
  insert into public.maintenance_due_evidence_links (
    organization_id, maintenance_due_work_id, work_artifact_revision_id, created_by
  )
  select distinct
    p_organization_id, p_maintenance_due_work_id, evidence.revision_id, p_actor_id
  from unnest(p_work_artifact_revision_ids) as evidence(revision_id)
  on conflict (maintenance_due_work_id, work_artifact_revision_id) do nothing;
  update public.maintenance_due_work due_work set status = 'completed',
    scope_outcome = p_scope_outcome, completed_on = p_completed_on,
    next_due_date = v_next_due_date, exception_reason = null,
    version = due_work.version + 1, updated_by = p_actor_id, updated_at = now()
  where due_work.id = p_maintenance_due_work_id and due_work.organization_id = p_organization_id
  returning * into v_after;

  if not v_is_return and v_revision.next_due_basis = 'actual_completion_date' then
    v_next_due_id := gen_random_uuid();
    insert into public.maintenance_due_work (
      id, organization_id, maintenance_plan_id, maintenance_plan_revision_id,
      original_due_date, due_date, window_start_date, window_end_date,
      created_by, updated_by
    ) values (
      v_next_due_id, p_organization_id, v_before.maintenance_plan_id, v_revision.id,
      v_next_due_date, v_next_due_date,
      v_next_due_date - v_revision.due_window_before_days,
      v_next_due_date + v_revision.due_window_after_days,
      p_actor_id, p_actor_id
    ) on conflict (maintenance_plan_id, maintenance_plan_revision_id, original_due_date)
      do nothing returning id into v_next_due_id;
    -- A Rückkehr on that date would hide the regular obligation.
    if v_next_due_id is null and exists (
      select 1 from public.maintenance_due_work due_work
      where due_work.organization_id = p_organization_id
        and due_work.maintenance_plan_id = v_before.maintenance_plan_id
        and due_work.maintenance_plan_revision_id = v_revision.id
        and due_work.original_due_date = v_next_due_date
        and due_work.return_for_due_work_id is not null
    ) then
      raise exception 'maintenance_return_date_taken';
    end if;
    if v_next_due_id is not null then
      perform app_private.record_maintenance_due_event(
        p_organization_id, v_next_due_id, 'generated', p_actor_id, null,
        'due_generated', v_next_due_id, jsonb_build_object('dueDate', v_next_due_date),
        null, app_private.maintenance_due_snapshot(v_next_due_id, p_organization_id)
      );
    end if;
  end if;

  if p_next_action = 'return_visit' then
    -- A return from a return item still returns to the regular item, in row and history alike.
    v_return_for_id := coalesce(v_before.return_for_due_work_id, v_before.id);
    v_return_id := gen_random_uuid();
    insert into public.maintenance_due_work (
      id, organization_id, maintenance_plan_id, maintenance_plan_revision_id,
      original_due_date, due_date, window_start_date, window_end_date,
      return_for_due_work_id, created_by, updated_by
    ) values (
      v_return_id, p_organization_id, v_before.maintenance_plan_id, v_revision.id,
      p_next_action_target_date, p_next_action_target_date,
      p_completed_on, p_next_action_target_date + v_revision.due_window_after_days,
      v_return_for_id, p_actor_id, p_actor_id
    ) on conflict (maintenance_plan_id, maintenance_plan_revision_id, original_due_date)
      do nothing returning id into v_return_id;
    if v_return_id is null then raise exception 'maintenance_return_date_taken'; end if;
    perform app_private.record_maintenance_due_event(
      p_organization_id, v_return_id, 'generated', p_actor_id, null,
      'due_return_opened', v_return_id,
      jsonb_build_object('dueDate', p_next_action_target_date, 'returnForDueWorkId', v_return_for_id),
      null, app_private.maintenance_due_snapshot(v_return_id, p_organization_id)
    );
  end if;
  perform set_config('app.maintenance_write', 'false', true);

  if p_next_action is not null and p_next_action <> 'none' then
    select * into strict v_plan from public.maintenance_plans plan
    where plan.id = v_before.maintenance_plan_id and plan.organization_id = p_organization_id;
    select job.job_number into strict v_job_number from public.jobs job
    where job.id = v_before.job_id and job.organization_id = p_organization_id;
    v_due_at := (p_next_action_target_date + time '08:00') at time zone 'Europe/Berlin';
    insert into public.client_follow_ups (
      organization_id, client_id, source_type, source_id, title, note,
      owner_user_id, due_at, created_by, updated_by
    ) values (
      p_organization_id, v_plan.client_id, 'job', v_before.job_id,
      case p_next_action
        when 'return_visit' then 'Rückkehr einplanen'
        when 'warranty_check' then 'Garantie prüfen'
        else 'Austausch anbieten'
      end || ' · ' || v_plan.plan_number || ' · ' || coalesce(v_job_number, 'Wartungsbesuch'),
      'Offene Mängel: ' || array_to_string(v_defects, '; '),
      p_next_action_owner_id, v_due_at, p_actor_id, p_actor_id
    ) returning id into v_follow_up_id;
    insert into public.client_follow_up_events (
      organization_id, client_id, follow_up_id, event_type, event_payload, actor_id
    ) values (
      p_organization_id, v_plan.client_id, v_follow_up_id, 'created',
      jsonb_build_object('ownerUserId', p_next_action_owner_id, 'dueAt', v_due_at,
        'sourceType', 'job', 'sourceId', v_before.job_id),
      p_actor_id
    );
  end if;
  if v_unfinished and not p_previous_entry then
    insert into public.maintenance_visit_findings (
      organization_id, maintenance_due_work_id, defects, next_action, owner_user_id,
      target_date, note, return_due_work_id, client_follow_up_id, created_by
    ) values (
      p_organization_id, v_before.id, v_defects, p_next_action, p_next_action_owner_id,
      p_next_action_target_date, v_note, v_return_id, v_follow_up_id, p_actor_id
    );
  end if;

  perform app_private.record_maintenance_due_event(
    p_organization_id, p_maintenance_due_work_id, 'completed', p_actor_id, p_reason,
    'due_complete', p_idempotency_key, v_payload, to_jsonb(v_before),
    app_private.maintenance_due_snapshot(p_maintenance_due_work_id, p_organization_id)
  );
  return v_after;
end;
$function$;
