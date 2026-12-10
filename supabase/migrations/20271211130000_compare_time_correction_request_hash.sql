-- A Zeitkorrektur's operation id answers only the content it was first filed
-- with (decision record 0010, "The operation envelope"). The request function
-- answered `replayed` to any later call under that id, whatever its content
-- and whoever sent it. The public function now claims the id with
-- app_private.claim_write_attempt (20271021090001_claim_each_write_attempt_once.sql)
-- after its actor check, with the submitted content as the request: the same
-- content from the same actor answers the first result, anything else raises
-- `attempt_changed`. The request function itself stays unchanged.
--
-- Two functions, one call and one transaction. The public function runs as
-- its caller, `service_role`, like the other functions that claim a retry
-- key: it checks the actor, claims the id and calls
-- app_private.file_time_correction_request. That security definer step is the
-- one gate in front of the request function, which stays revoked from
-- `service_role` (20260901101500_finalize_p1_22_rpc_boundaries.sql). It checks
-- the actor again, so a direct call skips only the claim.
--
-- An operation filed before this migration has no claim. Its first resend
-- claims the id and meets the request function's own replay answer, so it
-- keeps answering replayed. The step answers replayed only for the event that
-- filed the request, by its requester in its organization: an id another
-- correction call used (a withdrawal, a decision, another organization) is
-- refused as `time_correction_idempotency_conflict`.
--
-- A new filing takes the organization's period order lock that
-- close_time_period and reopen take
-- (20261107230000_serialize_period_close_and_reopen_per_organization.sql) and
-- refuses a recorded or proposed fact in a closed month with `period_closed`,
-- by the Berlin date that owns it on application
-- (20260928145403_guard_midnight_correction_period.sql): a clock-out or break
-- end at Berlin midnight closes the day before. A deletion proposes no fact,
-- so its recorded facts count too, as on application.
--
-- Expand-only: the public function's new parameter defaults to null, so the
-- deployed build's 12-argument call resolves to it unchanged and claims the id
-- with the submitted fields it carries.

create function app_private.file_time_correction_request(
  p_organization_id uuid,
  p_subject_employee_record_id uuid,
  p_actor_id uuid,
  p_operation_id uuid,
  p_kind text,
  p_reason text,
  p_source_scope_key text,
  p_source_fingerprint text,
  p_before_snapshot jsonb,
  p_proposed_snapshot jsonb,
  p_sources jsonb,
  p_responsibility_snapshot jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to ''
set timezone to 'UTC'
as $$
declare
  v_existing public.time_correction_events%rowtype;
  v_filed boolean;
  v_result jsonb;
begin
  if p_organization_id is null or p_actor_id is null or p_operation_id is null
    or p_before_snapshot is null or p_proposed_snapshot is null or p_sources is null
  then raise exception 'time_correction_invalid_input'; end if;
  if not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'time_correction_not_a_member';
  end if;

  -- Only the event that filed a request answers a resend of it.
  select * into v_existing from public.time_correction_events
  where operation_id = p_operation_id;
  v_filed := found;
  if v_filed then
    if v_existing.actor_id is distinct from p_actor_id
      or v_existing.organization_id is distinct from p_organization_id
      or v_existing.revision <> 1
      or v_existing.event_type not in ('submitted', 'approved')
      or not exists (
        select 1 from public.time_correction_requests request
        where request.id = v_existing.request_id and request.requested_by = p_actor_id
      )
    then raise exception 'time_correction_idempotency_conflict'; end if;
  else
    -- A new request waits for a close or reopen of its organization's months,
    -- and a close waits for it; then the closed months are settled.
    perform pg_advisory_xact_lock(
      hashtextextended(p_organization_id::text || ':p1-23-period-order', 0)
    );
    if exists (
      select 1
      from public.time_periods period
      cross join lateral jsonb_array_elements(
        coalesce(p_before_snapshot -> 'facts', '[]'::jsonb)
          || coalesce(p_proposed_snapshot -> 'facts', '[]'::jsonb)
      ) fact
      cross join lateral (
        select nullif(fact.value ->> 'timestamp', '')::timestamptz at time zone 'Europe/Berlin' as local_at
      ) local
      where period.organization_id = p_organization_id
        and period.state = 'closed'
        and local.local_at is not null
        and local.local_at::date
          - case when fact.value ->> 'entryType' in ('clock_out', 'break_end')
              and local.local_at::time = time '00:00' then 1 else 0 end
          between period.period_start_date and period.period_end_date
    ) then raise exception 'period_closed'; end if;
  end if;

  perform app_private.lock_time_correction_sources(p_organization_id, p_sources);
  v_result := app_private.p1_22_create_time_correction_request_impl(
    p_organization_id, p_subject_employee_record_id, p_actor_id,
    p_operation_id, p_kind, p_reason, p_source_scope_key,
    p_source_fingerprint, p_before_snapshot, p_proposed_snapshot,
    p_sources, p_responsibility_snapshot
  );
  -- Another correction call took the id after the lookup above: its event is
  -- no filing of this request.
  if (v_result ->> 'replayed')::boolean is true and not v_filed then
    raise exception 'time_correction_idempotency_conflict';
  end if;
  return v_result;
end;
$$;

revoke all on function app_private.file_time_correction_request(
  uuid, uuid, uuid, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb
) from public, anon, authenticated;
grant execute on function app_private.file_time_correction_request(
  uuid, uuid, uuid, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb
) to service_role;

-- @destructive: after release cce2b5d1aa230c29121a73a74f5102d9c96cfabc: the 13-argument function created below answers every 12-argument call of that release, since its new parameter defaults to null
drop function public.create_time_correction_request(
  uuid, uuid, uuid, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb
);

-- @destructive: after release cce2b5d1aa230c29121a73a74f5102d9c96cfabc: that release calls this function by name with the first 12 parameters, unchanged here; the added parameter defaults to null
create function public.create_time_correction_request(
  p_organization_id uuid,
  p_subject_employee_record_id uuid,
  p_actor_id uuid,
  p_operation_id uuid,
  p_kind text,
  p_reason text,
  p_source_scope_key text,
  p_source_fingerprint text,
  p_before_snapshot jsonb,
  p_proposed_snapshot jsonb,
  p_sources jsonb,
  p_responsibility_snapshot jsonb default '{}'::jsonb,
  p_request jsonb default null
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
begin
  if p_organization_id is null or p_actor_id is null or p_operation_id is null
    or (p_request is not null and jsonb_typeof(p_request) <> 'object')
  then raise exception 'time_correction_invalid_input'; end if;
  if not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'time_correction_not_a_member';
  end if;

  -- One operation id answers one submission. A concurrent send under it waits
  -- here for the first to commit. The deployed build sends no request; its
  -- submitted fields stand in.
  perform app_private.claim_write_attempt(
    p_organization_id, p_actor_id, p_operation_id, 'create_time_correction_request',
    coalesce(p_request, jsonb_build_object(
      'subjectEmployeeRecordId', p_subject_employee_record_id,
      'kind', p_kind,
      'reason', p_reason,
      'sourceScopeKey', p_source_scope_key
    ))
  );

  return app_private.file_time_correction_request(
    p_organization_id, p_subject_employee_record_id, p_actor_id,
    p_operation_id, p_kind, p_reason, p_source_scope_key,
    p_source_fingerprint, p_before_snapshot, p_proposed_snapshot,
    p_sources, coalesce(p_responsibility_snapshot, '{}'::jsonb)
  );
end;
$$;

revoke all on function public.create_time_correction_request(
  uuid, uuid, uuid, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb, jsonb
) from public, anon, authenticated;
grant execute on function public.create_time_correction_request(
  uuid, uuid, uuid, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb, jsonb
) to service_role;
