-- A repeated capture of an Anfrage answers the saved one, and a changed one under the same key is refused
-- with attempt_changed (werk-flow/werkflow-planning#1520). Until now the change was dropped silently.
--
-- Expand-only: every signature stays. The deployed build already shows attempt_changed.

-- The claim of app_private.claim_write_attempt (20271209090000), as a step no role executes: a public
-- SECURITY DEFINER function may reach only such a step (supabase/tests/security_boundaries.sql). It runs
-- with its caller's rights, and its callers are definer functions.
create function app_private.claim_write_attempt_step(
  p_organization_id uuid,
  p_actor_id uuid,
  p_attempt_key uuid,
  p_operation text,
  p_request jsonb
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_hash text;
  v_claim app_private.write_attempts;
begin
  if p_organization_id is null or p_actor_id is null or p_attempt_key is null
    or lower(coalesce(p_operation, '')) !~ '^[a-z_][a-z0-9_]*$' or p_request is null
  then
    raise exception 'invalid_input';
  end if;
  if app_private.effective_member_role(p_organization_id, p_actor_id) is null then
    raise exception 'not_authorized';
  end if;
  -- jsonb keeps one spelling of a request: key order and whitespace do not change the hash.
  v_hash := encode(extensions.digest(p_request::text, 'sha256'), 'hex');
  insert into app_private.write_attempts (organization_id, attempt_key, operation, actor_id, request_hash)
  values (p_organization_id, p_attempt_key, lower(p_operation), p_actor_id, v_hash)
  on conflict (organization_id, attempt_key) do nothing;
  if found then return true; end if;
  select * into v_claim from app_private.write_attempts claim
  where claim.organization_id = p_organization_id and claim.attempt_key = p_attempt_key;
  if v_claim.operation is distinct from lower(p_operation) or v_claim.actor_id is distinct from p_actor_id
    or v_claim.request_hash is distinct from v_hash
  then
    raise exception 'attempt_changed';
  end if;
  return false;
end;
$$;
revoke all on function app_private.claim_write_attempt_step(uuid, uuid, uuid, text, jsonb)
  from public, anon, authenticated, service_role;

-- The entry for the functions service_role runs as itself; same answers and refusals as before.
create or replace function app_private.claim_write_attempt(
  p_organization_id uuid,
  p_actor_id uuid,
  p_attempt_key uuid,
  p_operation text,
  p_request jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  return app_private.claim_write_attempt_step(
    p_organization_id, p_actor_id, p_attempt_key, p_operation, p_request);
end;
$$;
revoke all on function app_private.claim_write_attempt(uuid, uuid, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function app_private.claim_write_attempt(uuid, uuid, uuid, text, jsonb) to service_role;

-- As in 20270703090000_confirm_ki_changes_before_they_run.sql, except that the attempt claims its key with
-- everything the form sent. A call without a key captures every time: its claim takes a fresh key.
create or replace function public.create_client_request(
  p_actor_id uuid,
  p_organization_id uuid,
  p_summary text,
  p_details text,
  p_request_number text,
  p_client_id uuid,
  p_site_id uuid,
  p_contact_id uuid,
  p_caller_name text,
  p_caller_phone text,
  p_caller_email text,
  p_caller_address text,
  p_category public.request_category,
  p_urgency public.request_urgency,
  p_source public.request_source,
  p_assigned_to uuid,
  p_received_at timestamptz,
  p_callback_due_at timestamptz default null,
  p_equipment_id uuid default null,
  p_attempt_key uuid default null
)
returns public.client_requests
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_first boolean;
  v_request public.client_requests;
  v_constraint text;
begin
  if p_actor_id is null or p_organization_id is null then raise exception 'invalid_input'; end if;
  perform app_private.lock_request_manager(p_organization_id, p_actor_id);
  p_attempt_key := coalesce(p_attempt_key, gen_random_uuid());
  -- app_private.create_client_request_from_ai_approval takes this lock before it calls this function. Both
  -- take it before the claim, so neither waits for the other.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_organization_id::text || ':client_request_capture:' || p_attempt_key::text, 0
  ));
  v_first := app_private.claim_write_attempt_step(p_organization_id, p_actor_id, p_attempt_key,
    'create_client_request', jsonb_build_array(
      p_summary, p_details, p_request_number, p_client_id, p_site_id, p_contact_id,
      p_caller_name, p_caller_phone, p_caller_email, p_caller_address, p_category, p_urgency, p_source,
      p_assigned_to, p_received_at, p_callback_due_at, p_equipment_id));
  select * into v_request from public.client_requests request
  where request.organization_id = p_organization_id and request.attempt_key = p_attempt_key;
  if found then
    -- A new claim on a saved key: the request is older than this migration. Its row may have been edited
    -- since, so the comparison reads the 'created' entry, which keeps these values as they were sent.
    if v_first and exists (
      select 1 from public.client_request_events event
      where event.organization_id = p_organization_id and event.request_id = v_request.id
        and event.event_type = 'created'
        and row(
          event.created_by, event.event_payload ->> 'summary', event.event_payload ->> 'category',
          event.event_payload ->> 'urgency', event.event_payload ->> 'source',
          (event.event_payload ->> 'clientId')::uuid, (event.event_payload ->> 'callbackDueAt')::timestamptz,
          (event.event_payload ->> 'equipmentId')::uuid
        ) is distinct from row(
          p_actor_id, p_summary, coalesce(p_category, 'sonstiges')::text,
          coalesce(p_urgency, 'normal')::text, coalesce(p_source, 'telefon')::text,
          p_client_id, p_callback_due_at, p_equipment_id
        )
    ) then
      raise exception 'attempt_changed';
    end if;
    return v_request;
  end if;

  if coalesce(btrim(p_summary), '') = '' then raise exception 'summary_required'; end if;
  perform app_private.assert_work_customer_references(p_organization_id, p_client_id, p_site_id, p_contact_id);
  perform app_private.assert_request_equipment(p_organization_id, p_client_id, p_site_id, p_equipment_id, true);
  perform app_private.assert_request_assignee(p_organization_id, p_assigned_to);

  begin
    insert into public.client_requests (
      organization_id, request_number, client_id, contact_id, site_id, equipment_id,
      caller_name, caller_phone, caller_email, caller_address, summary, details,
      category, urgency, source, assigned_to, received_at, callback_due_at, attempt_key, created_by
    ) values (
      p_organization_id, p_request_number, p_client_id, p_contact_id, p_site_id, p_equipment_id,
      p_caller_name, p_caller_phone, p_caller_email, p_caller_address, p_summary, p_details,
      coalesce(p_category, 'sonstiges'), coalesce(p_urgency, 'normal'), coalesce(p_source, 'telefon'),
      p_assigned_to, coalesce(p_received_at, now()), p_callback_due_at, p_attempt_key, p_actor_id
    )
    returning * into v_request;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'client_requests_org_number_unique' then raise exception 'request_number_taken'; end if;
    raise;
  end;

  insert into public.client_request_events (
    organization_id, request_id, event_type, event_payload, created_by
  ) values (
    p_organization_id, v_request.id, 'created',
    jsonb_build_object(
      'summary', v_request.summary, 'category', v_request.category, 'urgency', v_request.urgency,
      'source', v_request.source, 'clientId', v_request.client_id
    ) || jsonb_strip_nulls(jsonb_build_object(
      'callbackDueAt', v_request.callback_due_at, 'equipmentId', v_request.equipment_id,
      'via', app_private.ai_provenance()
    )),
    p_actor_id
  );

  return v_request;
end;
$$;
revoke all on function public.create_client_request(
  uuid, uuid, text, text, text, uuid, uuid, uuid, text, text, text, text, public.request_category,
  public.request_urgency, public.request_source, uuid, timestamptz, timestamptz, uuid, uuid
) from public, anon, authenticated;
grant execute on function public.create_client_request(
  uuid, uuid, text, text, text, uuid, uuid, uuid, text, text, text, text, public.request_category,
  public.request_urgency, public.request_source, uuid, timestamptz, timestamptz, uuid, uuid
) to service_role;
