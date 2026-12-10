-- An unplanned take may name its new line's id (werk-flow/werkflow-planning#717).
-- The phone books material offline through the field sync kind
-- `material.booking` (decision record 0010). A take of an article the job never
-- planned creates its line, and a use or return the phone records offline
-- afterwards names that line before the server has answered. So the phone
-- makes the line's id itself, as it makes the operation id, and the take
-- creates the line under it.
--
-- 1. p_line_id names the new line. Without it, the line gets a server-made id
--    as before, which the web's take relies on.
-- 2. An id that names any existing line, of this job, another job or another
--    organization, is refused with material_idempotency_conflict and books
--    nothing. A resend of the same take under its operation id answers the
--    first take, as before, and only when it named the same line.
-- 3. The public function claims its operation id with
--    app_private.claim_write_attempt (20271021090001) after its actor check,
--    with the sent take as the request: the same take from the same actor
--    answers the first result, anything else raises attempt_changed. A call
--    without an operation id books every time, as before: its claim takes a
--    fresh key, and the booking stores no id.
--
-- Two functions, one call and one transaction, as
-- 20271210100000_compare_time_correction_request_hash.sql does for a
-- Zeitkorrektur: the public function runs as its caller, `service_role`,
-- checks the actor, claims the id and calls
-- app_private.book_unplanned_inventory_take. That security definer step holds
-- the body of the previous public function (20261204110000) and checks the
-- actor's role, the job's assignment and the repeat again, so a direct call
-- skips only the claim.
--
-- Expand-only: the public function keeps every argument of the one it
-- replaces in place, defaults the new p_line_id, and keeps its result and
-- grants, so the deployed build's named call resolves to it unchanged.
--
-- Prevention: Tier 2, supabase/tests/job_material_device_line.sql, and
-- lib/conventions/database-function-races.test.ts for the claim.

-- @destructive: after release cce2b5d1aa230c29121a73a74f5102d9c96cfabc: that release calls this function by name with its first 10 parameters, unchanged in the replacement below; the added p_line_id defaults to null
drop function public.take_unplanned_inventory_material(uuid, uuid, uuid, uuid, uuid, uuid, numeric, text, text, uuid);

-- Creates the unplanned line, under p_line_id when given, and books its take.
-- Under a booked p_operation_id it returns the stock after that take and
-- writes nothing. Refusals: invalid_input, not_authorized, job_not_found,
-- project_not_found, item_not_found, location_not_found,
-- material_idempotency_conflict; record_inventory_movement raises its own
-- stock errors. Returns the stock of the Lager after the take.
create function app_private.book_unplanned_inventory_take(
  p_organization_id uuid,
  p_actor_id uuid,
  p_job_id uuid,
  p_project_id uuid,
  p_item_id uuid,
  p_location_id uuid,
  p_quantity numeric,
  p_reason text,
  p_notes text,
  p_operation_id uuid,
  p_line_id uuid
)
returns numeric
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_role public.org_role;
  v_project_id uuid := p_project_id;
  v_is_billable boolean;
  v_line_id uuid;
  v_quantity_after numeric;
  v_booked public.inventory_movements%rowtype;
begin
  if p_quantity is null or p_quantity <= 0 or (p_job_id is null and p_project_id is null) then
    raise exception 'invalid_input';
  end if;

  select member.role into v_role from public.organization_members member
  where member.organization_id = p_organization_id and member.user_id = p_actor_id
  for share;
  if v_role is null then
    raise exception 'not_authorized';
  end if;

  if p_job_id is not null then
    select job.project_id into v_project_id from public.jobs job
    where job.id = p_job_id and job.organization_id = p_organization_id
    for share;
    if not found then
      raise exception 'job_not_found';
    end if;
    if v_role not in ('admin', 'buero') then
      perform 1 from public.job_assignments assignment
      where assignment.organization_id = p_organization_id and assignment.job_id = p_job_id
        and assignment.user_id = p_actor_id
      for share;
      if not found then
        raise exception 'not_authorized';
      end if;
    end if;
  else
    perform 1 from public.projects project
    where project.id = p_project_id and project.organization_id = p_organization_id
    for share;
    if not found then
      raise exception 'project_not_found';
    end if;
    if v_role not in ('admin', 'buero') then
      raise exception 'not_authorized';
    end if;
  end if;

  -- A repeat finds the take before a second line is created, after the access checks.
  if p_operation_id is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      p_organization_id::text || ':material_operation:' || p_operation_id::text, 0
    ));
    select * into v_booked from public.inventory_movements movement
    where movement.organization_id = p_organization_id and movement.operation_id = p_operation_id;
    if found then
      if v_booked.actor_id = p_actor_id
        and v_booked.movement_type = 'job_take'
        and v_booked.item_id = p_item_id
        and v_booked.location_id = p_location_id
        and v_booked.quantity_delta = (-p_quantity)::numeric(12,3)
        and v_booked.job_id is not distinct from p_job_id
        and (p_job_id is not null or v_booked.project_id is not distinct from p_project_id)
        and v_booked.reason is not distinct from nullif(btrim(coalesce(p_reason, '')), '')
        and (p_line_id is null or v_booked.job_material_line_id = p_line_id)
        -- The claim compared the sent note; the line's notes are the office's to edit since.
        and exists (
          select 1 from public.job_material_lines line
          where line.id = v_booked.job_material_line_id and line.is_unplanned
        )
      then
        return v_booked.quantity_after;
      end if;
      raise exception 'material_idempotency_conflict';
    end if;
    if exists (
      select 1 from public.job_material_use_events event
      where event.organization_id = p_organization_id and event.operation_id = p_operation_id
    ) then
      raise exception 'material_idempotency_conflict';
    end if;
  end if;

  select item.is_billable into v_is_billable from public.inventory_items item
  where item.id = p_item_id and item.organization_id = p_organization_id;
  if v_is_billable is null then
    raise exception 'item_not_found';
  end if;
  perform 1 from public.inventory_locations location
  where location.id = p_location_id and location.organization_id = p_organization_id
  for share;
  if not found then
    raise exception 'location_not_found';
  end if;

  -- A line id the device made names a new line only: any line under it, in
  -- any organization, refuses the take before anything is booked.
  begin
    insert into public.job_material_lines (
      id, organization_id, job_id, project_id, item_id, preferred_location_id, planned_quantity,
      is_billable, is_unplanned, notes, created_by
    ) values (
      coalesce(p_line_id, gen_random_uuid()), p_organization_id, p_job_id, v_project_id, p_item_id,
      p_location_id, 0, v_is_billable, true, nullif(btrim(coalesce(p_notes, '')), ''), p_actor_id
    )
    returning id into v_line_id;
  exception when unique_violation then
    raise exception 'material_idempotency_conflict';
  end;

  select movement.quantity_after into v_quantity_after
  from public.record_inventory_movement(
    p_organization_id, p_actor_id, p_item_id, p_location_id, 'job_take', -p_quantity,
    p_job_id, v_project_id, v_line_id, null, p_reason, p_operation_id
  ) movement;
  return v_quantity_after;
end;
$$;

revoke all on function app_private.book_unplanned_inventory_take(uuid, uuid, uuid, uuid, uuid, uuid, numeric, text, text, uuid, uuid)
  from public, anon, authenticated;
grant execute on function app_private.book_unplanned_inventory_take(uuid, uuid, uuid, uuid, uuid, uuid, numeric, text, text, uuid, uuid)
  to service_role;

-- Checks the actor, claims the operation id for the sent take and books it
-- through app_private.book_unplanned_inventory_take.
-- @destructive: after release cce2b5d1aa230c29121a73a74f5102d9c96cfabc: that release passes only the first 10 parameters by name, which keep their names and order; p_line_id defaults to null
create function public.take_unplanned_inventory_material(
  p_organization_id uuid,
  p_actor_id uuid,
  p_job_id uuid,
  p_project_id uuid,
  p_item_id uuid,
  p_location_id uuid,
  p_quantity numeric,
  p_reason text,
  p_notes text,
  p_operation_id uuid default null,
  p_line_id uuid default null
)
returns numeric
language plpgsql
security invoker
set search_path to ''
as $$
declare
  -- The id the caller sent; a call without one books every time, as before.
  v_sent_operation_id constant uuid := p_operation_id;
begin
  if not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  p_operation_id := coalesce(p_operation_id, gen_random_uuid());
  perform app_private.claim_write_attempt(p_organization_id, p_actor_id, p_operation_id,
    'take_unplanned_inventory_material', jsonb_build_object(
      'jobId', p_job_id, 'projectId', p_project_id, 'itemId', p_item_id, 'locationId', p_location_id,
      'quantity', p_quantity::numeric(12,3), 'reason', nullif(btrim(coalesce(p_reason, '')), ''),
      'notes', nullif(btrim(coalesce(p_notes, '')), ''), 'lineId', p_line_id));
  return app_private.book_unplanned_inventory_take(
    p_organization_id, p_actor_id, p_job_id, p_project_id, p_item_id, p_location_id, p_quantity,
    p_reason, p_notes, v_sent_operation_id, p_line_id
  );
end;
$$;

revoke all on function public.take_unplanned_inventory_material(uuid, uuid, uuid, uuid, uuid, uuid, numeric, text, text, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.take_unplanned_inventory_material(uuid, uuid, uuid, uuid, uuid, uuid, numeric, text, text, uuid, uuid)
  to service_role;
