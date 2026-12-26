-- Both old checks imply their replacements. New writes are checked immediately.
-- Validating here would scan the tables while this transaction still holds their exclusive locks.
-- @destructive: after release 01b1eca4a: the replacement keeps every accepted statement and only raises the details limit.
alter table public.service_cases
  drop constraint service_cases_statement_length,
  add constraint service_cases_statement_length check (
    length(btrim(original_statement)) between 2 and 5000
    and (original_details is null or length(btrim(original_details)) between 1 and 20000)
  ) not valid;

-- 256 KiB covers 6 JSON bytes per character × (20000 + 5000 + 300 + 3000 + 5000 + 5000), plus 32344 bytes for keys, IDs and metadata.
-- @destructive: after release 01b1eca4a: all three event limits grow from 64 to 256 KiB.
alter table public.service_case_events
  drop constraint service_case_events_payload_size,
  add constraint service_case_events_payload_size check (
    octet_length(request_payload::text) <= 262144
    and octet_length(after_snapshot::text) <= 262144
    and (before_snapshot is null or octet_length(before_snapshot::text) <= 262144)
  ) not valid;

-- As in 20261129100001, except only the default case summary is shortened.
-- original_statement keeps the whole request summary.
create or replace function public.create_service_case(
  p_organization_id uuid,
  p_service_case_id uuid,
  p_payload jsonb,
  p_actor_id uuid,
  p_idempotency_key uuid
)
returns public.service_cases
language plpgsql security definer set search_path = ''
as $$
declare
  v_existing_event public.service_case_events%rowtype;
  v_service_case public.service_cases%rowtype;
  v_request public.client_requests%rowtype;
  v_intake_type public.service_case_intake_type;
  v_client_id uuid;
  v_contact_id uuid;
  v_site_id uuid;
  v_source_request_id uuid := nullif(p_payload->>'sourceRequestId', '')::uuid;
  v_original_statement text;
  v_original_details text;
  v_summary text;
  v_urgency public.request_urgency;
  v_charge_context public.service_case_charge_context;
  v_equipment_ids jsonb := coalesce(p_payload->'equipmentIds', '[]'::jsonb);
  v_snapshot jsonb;
begin
  perform app_private.assert_service_case_manager(p_organization_id, p_actor_id);
  perform app_private.lock_service_case_operation(
    p_organization_id, 'create', p_idempotency_key
  );

  select * into v_existing_event
  from public.service_case_events event
  where event.organization_id = p_organization_id
    and event.request_operation = 'create'
    and event.idempotency_key = p_idempotency_key;
  if found then
    if v_existing_event.service_case_id <> p_service_case_id
       or v_existing_event.request_payload <> p_payload then
      raise exception 'service_case_idempotency_conflict';
    end if;
    select * into strict v_service_case from public.service_cases service_case
    where service_case.id = p_service_case_id
      and service_case.organization_id = p_organization_id;
    return v_service_case;
  end if;

  if v_source_request_id is not null then
    v_intake_type := 'request';
    select * into v_request from public.client_requests request
    where request.id = v_source_request_id
      and request.organization_id = p_organization_id
    for update;
    if not found then raise exception 'service_case_request_not_found'; end if;
    if v_request.status not in ('offen', 'in_klaerung')
       or v_request.converted_at is not null
       or v_request.converted_job_id is not null
       or v_request.converted_project_id is not null then
      raise exception 'service_case_request_already_converted';
    end if;
    if v_request.client_id is null or v_request.site_id is null then
      raise exception 'service_case_request_customer_site_required';
    end if;
    v_client_id := v_request.client_id;
    v_contact_id := v_request.contact_id;
    v_site_id := v_request.site_id;
    v_original_statement := v_request.summary;
    v_original_details := v_request.details;
    v_summary := coalesce(nullif(btrim(p_payload->>'summary'), ''), left(v_request.summary, 300));
    v_urgency := coalesce(
      nullif(p_payload->>'urgency', '')::public.request_urgency,
      v_request.urgency
    );
    -- An archived or voided Anlage is refused by the link's validation
    -- trigger with service_case_equipment_mismatch.
    if v_request.equipment_id is not null and jsonb_typeof(v_equipment_ids) = 'array' then
      v_equipment_ids := v_equipment_ids || jsonb_build_array(v_request.equipment_id);
    end if;
  else
    v_intake_type := 'direct';
    v_client_id := nullif(p_payload->>'clientId', '')::uuid;
    v_contact_id := nullif(p_payload->>'contactId', '')::uuid;
    v_site_id := nullif(p_payload->>'siteId', '')::uuid;
    v_original_statement := nullif(btrim(p_payload->>'originalStatement'), '');
    v_original_details := nullif(btrim(p_payload->>'originalDetails'), '');
    v_summary := nullif(btrim(p_payload->>'summary'), '');
    v_urgency := coalesce(
      nullif(p_payload->>'urgency', '')::public.request_urgency,
      'normal'::public.request_urgency
    );
    if v_client_id is null or v_site_id is null
       or v_original_statement is null or v_summary is null then
      raise exception 'service_case_direct_input_required';
    end if;
  end if;

  v_charge_context := coalesce(
    nullif(p_payload->>'chargeContext', '')::public.service_case_charge_context,
    'unknown'::public.service_case_charge_context
  );

  perform set_config('app.service_case_write', 'true', true);
  insert into public.service_cases (
    id, organization_id, case_number, intake_type, source_request_id,
    client_id, contact_id, site_id, original_statement, original_details,
    summary, urgency, charge_context, access_instructions, triage_note,
    created_by, updated_by
  ) values (
    p_service_case_id, p_organization_id,
    app_private.next_service_case_number(p_organization_id), v_intake_type,
    v_source_request_id, v_client_id, v_contact_id, v_site_id,
    v_original_statement, v_original_details, v_summary, v_urgency,
    v_charge_context, nullif(btrim(p_payload->>'accessInstructions'), ''),
    nullif(btrim(p_payload->>'triageNote'), ''), p_actor_id, p_actor_id
  ) returning * into v_service_case;
  perform set_config('app.service_case_write', 'false', true);

  perform app_private.sync_service_case_equipment_links(
    p_organization_id, p_service_case_id, p_actor_id, v_equipment_ids
  );

  if v_source_request_id is not null then
    update public.client_requests request set
      status = 'umgewandelt',
      converted_by = p_actor_id,
      converted_at = now(),
      updated_at = now()
    where request.id = v_source_request_id
      and request.organization_id = p_organization_id;
    insert into public.client_request_events (
      organization_id, request_id, event_type, event_payload, created_by
    ) values (
      p_organization_id, v_source_request_id, 'converted_to_service_case',
      jsonb_build_object(
        'serviceCaseId', p_service_case_id,
        'serviceCaseNumber', v_service_case.case_number
      ), p_actor_id
    );
  end if;

  v_snapshot := app_private.service_case_snapshot(
    p_service_case_id, p_organization_id
  );
  perform app_private.record_service_case_event(
    p_organization_id, p_service_case_id, 'created', p_actor_id, null,
    'create', p_idempotency_key, p_payload, null, v_snapshot
  );
  return v_service_case;
end;
$$;
