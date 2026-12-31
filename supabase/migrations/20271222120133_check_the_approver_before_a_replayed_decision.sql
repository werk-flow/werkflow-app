-- A decision on a Zeitkorrektur checks the approver before it answers a repeated
-- operation id (werk-flow/werkflow-planning#1518).
--
-- The function looked up the operation id first, so a person without the right to
-- approve who knew it was told the first result. It also took the id of any event
-- of the request: a rejection with a withdrawal's id was answered with
-- "clarification_required", although nothing was decided.
--
-- Now it locks the request, refuses anyone who may not approve it, and only then
-- answers a repeat, which must name the same request, approver, revision and
-- decision. The lock comes before the lookup, so a repeat that waited for the first
-- call answers its result instead of refusing the changed status.
--
-- decide_time_correction_batch calls this function for each request and needs no
-- change of its own.
--
-- A missing decision is refused as invalid. It passed the old check and counted as a
-- question to the requester.
--
-- Expand-only: signature, grants, settings, answers and refusal codes stay. Every
-- other line is the newest body, from 20260901090000_add_p1_22_time_corrections.sql.

create or replace function public.decide_time_correction(
  p_request_id uuid,
  p_actor_id uuid,
  p_operation_id uuid,
  p_expected_revision bigint,
  p_decision text,
  p_comment text,
  p_responsibility_snapshot jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_request public.time_correction_requests%rowtype;
  v_revision public.time_correction_request_revisions%rowtype;
  v_existing public.time_correction_events%rowtype;
  v_application_id uuid;
  v_previous_application_id uuid;
begin
  if p_actor_id is null or p_operation_id is null
    or p_decision is null or p_decision not in ('approve', 'reject', 'clarify')
  then raise exception 'time_correction_invalid_input'; end if;

  select * into v_request from public.time_correction_requests
  where id = p_request_id for update;
  if not found then raise exception 'time_correction_not_found'; end if;
  if not app_private.is_time_approval_holder(
    v_request.organization_id, p_actor_id, v_request.subject_user_id
  ) then
    if p_actor_id = v_request.subject_user_id then
      raise exception 'time_correction_self_approval_forbidden';
    end if;
    raise exception 'time_correction_not_responsible';
  end if;

  select * into v_existing from public.time_correction_events
  where operation_id = p_operation_id;
  if found then
    if v_existing.request_id <> p_request_id
      or v_existing.actor_id <> p_actor_id
      or v_existing.revision is distinct from p_expected_revision
      or v_existing.event_type <> (case p_decision
        when 'approve' then 'approved'
        when 'reject' then 'rejected'
        else 'clarification_requested' end)::public.time_correction_event_type
    then raise exception 'time_correction_idempotency_conflict'; end if;
    return jsonb_build_object(
      'requestId', p_request_id,
      'status', case p_decision
        when 'approve' then 'approved'
        when 'reject' then 'rejected'
        else 'clarification_required' end,
      'replayed', true
    );
  end if;

  if v_request.status <> 'submitted' then
    raise exception 'time_correction_not_submitted';
  end if;
  if v_request.current_revision <> p_expected_revision then
    raise exception 'time_correction_stale_revision';
  end if;
  if p_decision in ('reject', 'clarify')
    and nullif(btrim(p_comment), '') is null
  then raise exception 'time_correction_comment_required'; end if;

  select * into v_revision from public.time_correction_request_revisions
  where request_id = p_request_id and revision = p_expected_revision;
  if not found then raise exception 'time_correction_revision_missing'; end if;

  if p_decision = 'approve' then
    perform app_private.assert_time_correction_sources_current(
      p_request_id, p_expected_revision
    );
    select correction_application_id into v_previous_application_id
    from public.time_correction_request_sources
    where request_id = p_request_id and revision = p_expected_revision
      and source_kind = 'correction_application'
    order by ordinal
    limit 1;
    insert into public.time_correction_applications (
      organization_id, request_id, revision, applied_by, operation_id,
      previous_application_id, source_fingerprint, before_snapshot, applied_snapshot,
      responsibility_snapshot
    ) values (
      v_request.organization_id, p_request_id, p_expected_revision,
      p_actor_id, p_operation_id, v_previous_application_id,
      v_revision.source_fingerprint,
      v_revision.before_snapshot, v_revision.proposed_snapshot,
      coalesce(p_responsibility_snapshot, '{}'::jsonb)
    ) returning id into v_application_id;

    update public.time_correction_requests set
      status = 'approved', reviewed_by = p_actor_id,
      reviewed_at = clock_timestamp(), decision_comment = null
    where id = p_request_id;
    insert into public.time_correction_events (
      organization_id, request_id, revision, event_type, actor_id,
      operation_id, comment, responsibility_snapshot
    ) values (
      v_request.organization_id, p_request_id, p_expected_revision,
      'approved', p_actor_id, p_operation_id, null,
      coalesce(p_responsibility_snapshot, '{}'::jsonb)
    );
    return jsonb_build_object(
      'requestId', p_request_id, 'applicationId', v_application_id,
      'status', 'approved', 'replayed', false
    );
  end if;

  update public.time_correction_requests set
    status = case when p_decision = 'reject'
      then 'rejected'::public.time_correction_status
      else 'clarification_required'::public.time_correction_status end,
    reviewed_by = case when p_decision = 'reject' then p_actor_id else null end,
    reviewed_at = case when p_decision = 'reject' then clock_timestamp() else null end,
    decision_comment = btrim(p_comment)
  where id = p_request_id;
  insert into public.time_correction_events (
    organization_id, request_id, revision, event_type, actor_id,
    operation_id, comment, responsibility_snapshot
  ) values (
    v_request.organization_id, p_request_id, p_expected_revision,
    case when p_decision = 'reject'
      then 'rejected'::public.time_correction_event_type
      else 'clarification_requested'::public.time_correction_event_type end,
    p_actor_id, p_operation_id, btrim(p_comment),
    coalesce(p_responsibility_snapshot, '{}'::jsonb)
  );
  return jsonb_build_object(
    'requestId', p_request_id,
    'status', case when p_decision = 'reject'
      then 'rejected' else 'clarification_required' end,
    'replayed', false
  );
end;
$$;
