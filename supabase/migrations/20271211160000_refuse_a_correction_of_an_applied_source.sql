-- A new Zeitkorrektur on a source an approved correction already applied is
-- stale (decision record 0010, "a correction request names the source version
-- it was built on"). Applying a correction leaves the raw entry's or
-- segment's updated_at, or an earlier application's fingerprint, unchanged,
-- so the version a phone read still matched, and the request was filed
-- although its approval would always raise
-- time_correction_source_already_applied
-- (20260901103000_guard_p1_22_applied_sources.sql). The filing step now
-- raises that code for a new request, after it locked the sources, so an
-- approval that commits first is seen. A resend of a request filed earlier
-- still answers from its filing.
--
-- Expand-only: the same signature, grants and body otherwise
-- (20271211130000_compare_time_correction_request_hash.sql).

create or replace function app_private.file_time_correction_request(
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
  -- A source an approved correction already applied keeps its version, yet
  -- its time is that correction's now, and the approval of a new request on
  -- it would always be refused. A new request on it is stale; a resend of a
  -- request filed before that approval still answers from its filing.
  if not v_filed and exists (
    select 1
    from jsonb_array_elements(p_sources) source
    join app_private.time_correction_applied_sources applied
      on applied.organization_id = p_organization_id
     and applied.source_kind = (source.value ->> 'kind')::public.time_correction_source_kind
     and applied.source_id = (source.value ->> 'id')::uuid
  ) then raise exception 'time_correction_source_already_applied'; end if;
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
