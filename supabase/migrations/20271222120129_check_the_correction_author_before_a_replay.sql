-- A withdrawal and a resubmission of a Zeitkorrektur check their author before
-- they answer a repeated operation id (werk-flow/werkflow-planning#1513).
--
-- Both functions looked up the operation id first, so another person who knew
-- it was told the first result. The resubmission also took the operation id of
-- any event of the request, so a withdrawal's id was answered as "submitted".
--
-- Neither asked whether the author still has access, so a suspended person could
-- withdraw a request.
--
-- Now each function locks the request, refuses anyone but its author and an
-- author without current access, and only then answers a repeat, which must name
-- the same request and the same kind of event. The lock comes before the lookup, so a repeat that waited for the
-- first call answers its result instead of refusing the changed status.
--
-- Expand-only: signatures, grants, settings, answers and refusal codes stay.
-- Every other line is the newest body, including the source owner that
-- 20260928125922_follow_reassigned_correction_owner.sql wrote into the first one.

create or replace function app_private.p1_22_revise_time_correction_request_impl(
  p_request_id uuid,
  p_actor_id uuid,
  p_operation_id uuid,
  p_expected_revision bigint,
  p_reason text,
  p_source_scope_key text,
  p_source_fingerprint text,
  p_before_snapshot jsonb,
  p_proposed_snapshot jsonb,
  p_sources jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to ''
set timezone to 'UTC'
as $$
declare
  v_request public.time_correction_requests%rowtype;
  v_existing public.time_correction_events%rowtype;
  v_source jsonb;
  v_source_kind public.time_correction_source_kind;
  v_source_id uuid;
  v_source_version text;
  v_actual_version text;
  v_actual_employee_id uuid;
  v_revision bigint;
  v_ordinal integer := 0;
  v_application_source_count integer := 0;
begin
  if p_actor_id is null or p_operation_id is null
    or nullif(btrim(p_reason), '') is null
    or char_length(btrim(p_reason)) not between 3 and 2000
    or p_source_scope_key !~ '^[0-9a-f]{64}$'
    or p_source_fingerprint !~ '^[0-9a-f]{64}$'
    or jsonb_typeof(p_before_snapshot -> 'facts') <> 'array'
    or jsonb_typeof(p_proposed_snapshot -> 'facts') <> 'array'
    or jsonb_typeof(p_sources) <> 'array'
  then raise exception 'time_correction_invalid_input'; end if;

  select * into v_request from public.time_correction_requests
  where id = p_request_id for update;
  if not found then raise exception 'time_correction_not_found'; end if;
  if v_request.requested_by is distinct from p_actor_id then
    raise exception 'time_correction_not_requester';
  end if;
  if app_private.effective_member_role(v_request.organization_id, p_actor_id) is null then
    raise exception 'time_correction_not_a_member';
  end if;

  select * into v_existing from public.time_correction_events
  where operation_id = p_operation_id;
  if found then
    if v_existing.request_id <> p_request_id
      or v_existing.event_type <> 'resubmitted'
    then raise exception 'time_correction_idempotency_conflict'; end if;
    return jsonb_build_object(
      'requestId', p_request_id, 'revision', v_existing.revision,
      'status', 'submitted', 'replayed', true
    );
  end if;

  if v_request.status <> 'clarification_required' then
    raise exception 'time_correction_not_clarifiable';
  end if;
  if v_request.current_revision <> p_expected_revision then
    raise exception 'time_correction_stale_revision';
  end if;
  if v_request.kind in ('add', 'missed_clock')
    and jsonb_array_length(p_sources) <> 0
  then raise exception 'time_correction_sources_invalid'; end if;
  if v_request.kind not in ('add', 'missed_clock')
    and jsonb_array_length(p_sources) = 0
  then raise exception 'time_correction_sources_required'; end if;

  v_revision := p_expected_revision + 1;
  insert into public.time_correction_request_revisions (
    request_id, organization_id, revision, reason, source_fingerprint,
    before_snapshot, proposed_snapshot, created_by
  ) values (
    p_request_id, v_request.organization_id, v_revision, btrim(p_reason),
    p_source_fingerprint, p_before_snapshot, p_proposed_snapshot, p_actor_id
  );

  for v_source in select value from jsonb_array_elements(p_sources)
  loop
    begin
      v_source_kind := (v_source ->> 'kind')::public.time_correction_source_kind;
      v_source_id := (v_source ->> 'id')::uuid;
      v_source_version := v_source ->> 'version';
    exception when others then
      raise exception 'time_correction_source_invalid';
    end;
    if v_source_kind = 'legacy_entry' then
      select entry.updated_at::text, employee.id
        into v_actual_version, v_actual_employee_id
      from public.time_entries entry
      join public.employee_records employee
        on employee.organization_id = entry.organization_id
       and employee.user_id = entry.user_id
      where entry.id = v_source_id
        and entry.organization_id = v_request.organization_id;
    elsif v_source_kind = 'canonical_session' then
      select version::text, employee_record_id
        into v_actual_version, v_actual_employee_id
      from public.time_sessions
      where id = v_source_id and organization_id = v_request.organization_id;
    elsif v_source_kind = 'canonical_segment' then
      select updated_at::text, employee_record_id
        into v_actual_version, v_actual_employee_id
      from public.time_segments
      where id = v_source_id and organization_id = v_request.organization_id;
    else
      v_application_source_count := v_application_source_count + 1;
      select application.source_fingerprint, coalesce((
        select case when count(distinct fact->>'employeeRecordId') = 1
          then min(fact->>'employeeRecordId')::uuid end
        from jsonb_array_elements(application.applied_snapshot->'facts') fact
      ), request.subject_employee_record_id)
        into v_actual_version, v_actual_employee_id
      from public.time_correction_applications application
      join public.time_correction_requests request on request.id = application.request_id
      where application.id = v_source_id
        and application.organization_id = v_request.organization_id;
    end if;
    if v_application_source_count > 1 or v_actual_version is null
      or v_actual_employee_id <> v_request.subject_employee_record_id
      or v_actual_version <> v_source_version
    then raise exception 'time_correction_source_stale_or_wrong_subject'; end if;
    insert into public.time_correction_request_sources (
      request_id, organization_id, revision, ordinal, source_kind,
      time_entry_id, time_session_id, time_segment_id,
      correction_application_id, source_version
    ) values (
      p_request_id, v_request.organization_id, v_revision, v_ordinal,
      v_source_kind,
      case when v_source_kind = 'legacy_entry' then v_source_id end,
      case when v_source_kind = 'canonical_session' then v_source_id end,
      case when v_source_kind = 'canonical_segment' then v_source_id end,
      case when v_source_kind = 'correction_application' then v_source_id end,
      v_source_version
    );
    v_ordinal := v_ordinal + 1;
  end loop;

  update public.time_correction_requests set
    current_revision = v_revision, source_scope_key = p_source_scope_key,
    status = 'submitted', reviewed_by = null, reviewed_at = null,
    decision_comment = null
  where id = p_request_id;
  insert into public.time_correction_events (
    organization_id, request_id, revision, event_type, actor_id, operation_id
  ) values (
    v_request.organization_id, p_request_id, v_revision,
    'resubmitted', p_actor_id, p_operation_id
  );
  return jsonb_build_object(
    'requestId', p_request_id, 'revision', v_revision,
    'status', 'submitted', 'replayed', false
  );
end;
$$;

create or replace function public.withdraw_time_correction(
  p_request_id uuid,
  p_actor_id uuid,
  p_operation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_request public.time_correction_requests%rowtype;
  v_existing public.time_correction_events%rowtype;
begin
  select * into v_request from public.time_correction_requests
  where id = p_request_id for update;
  if not found then raise exception 'time_correction_not_found'; end if;
  if v_request.requested_by is distinct from p_actor_id then
    raise exception 'time_correction_not_requester';
  end if;
  if app_private.effective_member_role(v_request.organization_id, p_actor_id) is null then
    raise exception 'time_correction_not_a_member';
  end if;

  select * into v_existing from public.time_correction_events
  where operation_id = p_operation_id;
  if found then
    if v_existing.request_id <> p_request_id
      or v_existing.event_type <> 'withdrawn'
    then raise exception 'time_correction_idempotency_conflict'; end if;
    return jsonb_build_object(
      'requestId', p_request_id, 'status', 'withdrawn', 'replayed', true
    );
  end if;

  if v_request.status not in ('submitted', 'clarification_required') then
    raise exception 'time_correction_not_withdrawable';
  end if;
  update public.time_correction_requests set
    status = 'withdrawn', reviewed_by = null, reviewed_at = null
  where id = p_request_id;
  insert into public.time_correction_events (
    organization_id, request_id, revision, event_type, actor_id, operation_id
  ) values (
    v_request.organization_id, p_request_id, v_request.current_revision,
    'withdrawn', p_actor_id, p_operation_id
  );
  return jsonb_build_object(
    'requestId', p_request_id, 'status', 'withdrawn', 'replayed', false
  );
end;
$$;
