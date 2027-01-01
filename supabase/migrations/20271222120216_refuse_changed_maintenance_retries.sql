-- One Wartung dialog keeps its key even when the office chooses another action.
-- All three actions claim it for the manager, operation and input. Versions,
-- assignments and assessments may change between presses. Older exceptions
-- and links have no claim, so their saved events still check the first retry.
-- CREATE OR REPLACE keeps the signatures, owners and grants.
--
-- Each action checks the manager and claims the key before taking any other lock.
-- Scheduling then locks the due item, the planning key and the due occurrence
-- operation in that order. Exceptions and links take their operation lock
-- before reading the event or locking the due item.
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

-- retry-key: own-comparison — the claim uses the event operation due_exception. Older events compare the due item, status and trimmed reason
create or replace function public.set_maintenance_due_exception(
  p_organization_id uuid,
  p_maintenance_due_work_id uuid,
  p_expected_version bigint,
  p_to_status public.maintenance_due_status,
  p_reason text,
  p_actor_id uuid,
  p_idempotency_key uuid
)
returns public.maintenance_due_work
language plpgsql security definer set search_path = ''
as $$
declare
  v_existing public.maintenance_due_work_events%rowtype;
  v_before public.maintenance_due_work%rowtype;
  v_after public.maintenance_due_work%rowtype;
  v_payload jsonb := jsonb_build_object('toStatus', p_to_status);
begin
  perform app_private.assert_maintenance_manager(p_organization_id, p_actor_id);
  perform app_private.claim_write_attempt_step(
    p_organization_id, p_actor_id, p_idempotency_key, 'due_exception',
    jsonb_build_array(p_maintenance_due_work_id, p_to_status, nullif(btrim(p_reason), ''))
  );
  perform app_private.lock_maintenance_operation(p_organization_id, 'due_exception', p_idempotency_key);
  if p_to_status not in ('skipped', 'cancelled', 'superseded') then raise exception 'maintenance_due_exception_status_invalid'; end if;
  if length(btrim(coalesce(p_reason, ''))) not between 3 and 1000 then raise exception 'maintenance_reason_required'; end if;
  select * into v_existing from public.maintenance_due_work_events event
  where event.organization_id = p_organization_id and event.request_operation = 'due_exception'
    and event.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.maintenance_due_work_id is distinct from p_maintenance_due_work_id
       or v_existing.request_payload is distinct from v_payload
       or v_existing.reason is distinct from nullif(btrim(p_reason), '') then
      raise exception 'attempt_changed';
    end if;
    select * into strict v_after from public.maintenance_due_work due_work
    where due_work.id = p_maintenance_due_work_id and due_work.organization_id = p_organization_id;
    return v_after;
  end if;
  select * into v_before from public.maintenance_due_work due_work
  where due_work.id = p_maintenance_due_work_id and due_work.organization_id = p_organization_id for update;
  if not found then raise exception 'maintenance_due_not_found'; end if;
  if v_before.version <> p_expected_version then raise exception 'maintenance_stale_version'; end if;
  if v_before.status not in ('open', 'visit_created') then raise exception 'maintenance_due_exception_not_allowed'; end if;
  perform set_config('app.maintenance_write', 'true', true);
  update public.maintenance_due_work due_work set status = p_to_status,
    exception_reason = btrim(p_reason), version = due_work.version + 1,
    updated_by = p_actor_id, updated_at = now()
  where due_work.id = p_maintenance_due_work_id and due_work.organization_id = p_organization_id
  returning * into v_after;
  perform set_config('app.maintenance_write', 'false', true);
  perform app_private.record_maintenance_due_event(
    p_organization_id, p_maintenance_due_work_id, p_to_status::text::public.maintenance_due_event_type,
    p_actor_id, p_reason, 'due_exception', p_idempotency_key, v_payload,
    to_jsonb(v_before), app_private.maintenance_due_snapshot(p_maintenance_due_work_id, p_organization_id)
  );
  return v_after;
end;
$$;

-- retry-key: own-comparison — the claim uses the event operation due_service_case_link. Older events compare the due item, service case and trimmed reason
create or replace function public.link_maintenance_service_case(
  p_organization_id uuid,
  p_maintenance_plan_id uuid,
  p_maintenance_due_work_id uuid,
  p_service_case_id uuid,
  p_expected_due_version bigint,
  p_reason text,
  p_actor_id uuid,
  p_idempotency_key uuid
)
returns public.maintenance_service_case_links
language plpgsql security definer set search_path = ''
as $$
declare
  v_existing public.maintenance_due_work_events%rowtype;
  v_due public.maintenance_due_work%rowtype;
  v_link public.maintenance_service_case_links%rowtype;
  v_payload jsonb := jsonb_build_object('serviceCaseId', p_service_case_id);
begin
  perform app_private.assert_maintenance_manager(p_organization_id, p_actor_id);
  perform app_private.claim_write_attempt_step(
    p_organization_id, p_actor_id, p_idempotency_key, 'due_service_case_link',
    jsonb_build_array(p_maintenance_due_work_id, p_maintenance_plan_id, p_service_case_id, nullif(btrim(p_reason), ''))
  );
  perform app_private.lock_maintenance_operation(p_organization_id, 'due_service_case_link', p_idempotency_key);
  if length(btrim(coalesce(p_reason, ''))) not between 3 and 1000 then raise exception 'maintenance_reason_required'; end if;
  select * into v_existing from public.maintenance_due_work_events event
  where event.organization_id = p_organization_id
    and event.request_operation = 'due_service_case_link'
    and event.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.maintenance_due_work_id is distinct from p_maintenance_due_work_id
       or v_existing.request_payload is distinct from v_payload
       or v_existing.reason is distinct from nullif(btrim(p_reason), '') then
      raise exception 'attempt_changed';
    end if;
    select * into strict v_link from public.maintenance_service_case_links link
    where link.organization_id = p_organization_id
      and link.maintenance_plan_id = p_maintenance_plan_id
      and link.maintenance_due_work_id = p_maintenance_due_work_id
      and link.service_case_id = p_service_case_id;
    return v_link;
  end if;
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
$$;
