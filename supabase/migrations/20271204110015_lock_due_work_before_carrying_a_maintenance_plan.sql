-- An Anlage was replaced while a colleague skipped a Rückkehr of its plan. The
-- carried plan took the Rückkehr's date as its first due date, and the next
-- generation opened that date again as a regular Wartung. The carry-over now
-- locks the items it moves before it reads them, not only when it moves them.
-- Only that lock is new.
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
  -- The items the loop below moves, before any read: one settled meanwhile must
  -- count as settled in all of them. Items of other Anlagen stay where they are.
  perform 1
  from public.maintenance_due_work due_work
  join public.maintenance_plan_revision_equipment link
    on link.maintenance_plan_revision_id = due_work.maintenance_plan_revision_id
   and link.organization_id = due_work.organization_id
   and link.equipment_id = p_from_equipment_id
  where due_work.organization_id = p_plan.organization_id
    and due_work.maintenance_plan_id = p_plan.id
    and due_work.status in ('open', 'visit_created')
  order by due_work.id
  for update of due_work;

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
