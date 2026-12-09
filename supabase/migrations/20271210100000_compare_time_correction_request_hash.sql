-- A Zeitkorrektur's operation id answers only the content it was first filed
-- with (decision record 0010, "The operation envelope"). The server keeps a
-- hash of the submitted content per operation. A later call with the same
-- operation id from another actor or organization, or with another hash, is
-- refused with `time_correction_idempotency_conflict` instead of answered as
-- replayed. The history rows refuse every update and the request function
-- writes its event itself, so the hash lives beside the event, keyed by the
-- operation id. The request function itself stays unchanged.
--
-- The wrapper answers replayed only for the event that filed the request, so
-- an operation id another correction call used (a withdrawal, a decision) is
-- no resend either. A new filing takes the organization's period order lock
-- that close_time_period and reopen take
-- (20261107230000_serialize_period_close_and_reopen_per_organization.sql) and
-- refuses a recorded or proposed fact in a closed month with `period_closed`,
-- by the Berlin month bounds the close's pending-correction rule uses. A
-- deletion proposes no fact, so its recorded facts count too, as on
-- application. A close then never closes under a filing in progress, and a
-- filing after it is refused.
--
-- Expand-only: the wrapper's new parameter defaults to null, so the deployed
-- build's 12-argument call resolves to it unchanged, and an operation filed
-- before this migration or without a hash keeps answering replayed.

create table app_private.time_correction_request_hashes (
  operation_id uuid primary key,
  organization_id uuid not null,
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  constraint time_correction_request_hashes_operation_fkey
    foreign key (operation_id)
    references public.time_correction_events(operation_id)
    on delete cascade
);

alter table app_private.time_correction_request_hashes enable row level security;

revoke all on table app_private.time_correction_request_hashes
from public, anon, authenticated, service_role;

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
  p_request_hash text default null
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
  v_stored_hash text;
  v_result jsonb;
begin
  if p_before_snapshot is null
    or p_proposed_snapshot is null
    or p_sources is null
    or p_request_hash !~ '^[0-9a-f]{64}$'
  then raise exception 'time_correction_invalid_input'; end if;

  -- One send of an operation id at a time: a concurrent send of the same id
  -- waits here until the first commits, then meets its event and hash below
  -- instead of the request function's own, unchecked replay answer.
  perform pg_advisory_xact_lock(
    hashtextextended('time_correction_operation:' || p_operation_id::text, 0)
  );

  -- An operation id names one actor's one submission. Another actor or
  -- organization never learns that request's result, other content is no
  -- resend of it, and neither is an id another correction call used.
  select * into v_existing from public.time_correction_events
  where operation_id = p_operation_id;
  v_filed := found;
  if v_filed then
    select request_hash into v_stored_hash
    from app_private.time_correction_request_hashes
    where operation_id = p_operation_id;
    if v_existing.actor_id is distinct from p_actor_id
      or v_existing.organization_id is distinct from p_organization_id
      or v_stored_hash <> p_request_hash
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
      where period.organization_id = p_organization_id
        and period.state = 'closed'
        and nullif(fact.value ->> 'timestamp', '') is not null
        and (fact.value ->> 'timestamp')::timestamptz
          >= (period.period_start_date::timestamp at time zone 'Europe/Berlin')
        and (fact.value ->> 'timestamp')::timestamptz
          < ((period.period_end_date + 1)::timestamp at time zone 'Europe/Berlin')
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
  if p_request_hash is not null and (v_result ->> 'replayed')::boolean is not true then
    insert into app_private.time_correction_request_hashes (
      operation_id, organization_id, request_hash
    ) values (p_operation_id, p_organization_id, p_request_hash);
  end if;
  return v_result;
end;
$$;

revoke all on function public.create_time_correction_request(
  uuid, uuid, uuid, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb, text
) from public, anon, authenticated;
grant execute on function public.create_time_correction_request(
  uuid, uuid, uuid, uuid, text, text, text, text, jsonb, jsonb, jsonb, jsonb, text
) to service_role;
