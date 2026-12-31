-- What a phone captured before a newer decision never overwrites it when it arrives late
-- (werk-flow/werkflow-planning#1548, decision record 0010).
--
-- 1. A visit report from before the office closed the job, or opened it again, answers
--    job_visit_office_changed. Only a job that still stood closed was checked before, so an erledigt
--    completed a job the office had reopened.
-- 2. A clock-in from before an interruption is recorded and leaves the job interrupted, so its
--    „Besuch prüfen“ entry stays. The trigger on time_segments resumed the job whatever the time.
--    app_private.transition_time_activity repeated the trigger's step after its insert, with nothing
--    left to do; that repetition would now resume the job, so it goes.
--
-- The rest of the bodies is unchanged from 20271222120066, 20260831111220 and 20271222120075. The
-- functions keep their signatures, owner and grants (create or replace).

create or replace function app_private.record_job_visit_outcome(
  p_organization_id uuid,
  p_actor_id uuid,
  p_operation_id uuid,
  p_job_id uuid,
  p_outcome text,
  p_open_point text,
  p_not_possible_reason text,
  p_note text,
  p_captured_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_job public.jobs%rowtype;
  v_state public.work_execution_state;
  v_version bigint;
  v_now timestamptz;
  v_reported_at timestamptz;
  v_day date;
  v_visit_id uuid;
  v_reason text;
  v_snapshot jsonb;
  v_gates text;
  v_transition record;
  v_report public.job_visit_reports%rowtype;
begin
  -- The report's shape, as job_visit_reports_outcome_check holds it: teilweise names what is left.
  if p_organization_id is null or p_actor_id is null or p_operation_id is null or p_job_id is null
    or p_captured_at is null
    or not coalesce(case p_outcome
      when 'done' then p_open_point is null and p_not_possible_reason is null and p_note is null
      when 'partial' then p_not_possible_reason is null and p_note is null
        and p_open_point = btrim(p_open_point) and length(p_open_point) between 3 and 1000
      when 'not_possible' then p_open_point is null
        and p_not_possible_reason in ('customer_absent', 'no_access', 'customer_declined', 'other')
        and (p_note is null or (p_note = btrim(p_note) and length(p_note) between 3 and 1000))
        and (p_not_possible_reason <> 'other' or p_note is not null)
    end, false)
  then raise exception 'job_visit_invalid_input'; end if;
  -- An effective member until commit, so a suspension cannot commit before the report.
  if app_private.effective_member_role(p_organization_id, p_actor_id) is null then
    raise exception 'job_visit_not_authorized';
  end if;

  select * into v_job from public.jobs job
  where job.id = p_job_id and job.organization_id = p_organization_id
  for no key update;
  if not found then raise exception 'job_visit_job_not_found'; end if;
  -- A visit is reported by a person on the job, whatever their role.
  perform 1 from public.job_assignments assignment
  where assignment.job_id = v_job.id and assignment.organization_id = p_organization_id
    and assignment.user_id = p_actor_id
  for share;
  if not found then raise exception 'job_visit_not_authorized'; end if;

  v_now := clock_timestamp();
  -- A device clock ahead of the server never dates a report into the future.
  v_reported_at := least(p_captured_at, v_now);
  v_state := coalesce(v_job.execution_state, app_private.resolve_legacy_job_execution_state(v_job.status));
  -- Server state wins: the job closed or opened again after the worker reported, whatever it is now.
  -- Only a step between open and closed counts, so a handover after a completion the worker
  -- already saw is no change of the office. The first event of older work has none before it.
  if exists (
    select 1 from (
      select event.created_at,
        event.to_state in ('execution_complete', 'handed_over', 'cancelled') as closed,
        lag(event.to_state in ('execution_complete', 'handed_over', 'cancelled'))
          over (order by event.resulting_version) as was_closed,
        event.from_state in ('execution_complete', 'handed_over', 'cancelled') as began_closed
      from public.work_execution_events event
      where event.organization_id = p_organization_id and event.job_id = v_job.id
    ) step
    where step.created_at > v_reported_at
      and case when step.closed then step.was_closed is not true
        else coalesce(step.was_closed, step.began_closed) is true end
  ) then raise exception 'job_visit_office_changed'; end if;
  if v_state in ('execution_complete', 'handed_over', 'cancelled')
  then raise exception 'job_visit_job_closed'; end if;

  v_day := (v_reported_at at time zone 'Europe/Berlin')::date;
  -- Whatever its status now: parking or the office may have cancelled it since,
  -- and every report of that visit belongs to one review.
  select visit.id into v_visit_id from public.planning_occurrences visit
  where visit.organization_id = p_organization_id and visit.job_id = v_job.id
    and v_day between coalesce((visit.start_at at time zone 'Europe/Berlin')::date, visit.start_date)
      and coalesce(
        ((visit.end_at - interval '1 microsecond') at time zone 'Europe/Berlin')::date,
        visit.end_date_exclusive - 1,
        (visit.start_at at time zone 'Europe/Berlin')::date,
        visit.start_date
      )
  -- A scheduled visit first; then the one that started last before the report, else the day's first.
  order by visit.status = 'scheduled' desc,
    coalesce(visit.start_at, visit.start_date::timestamp at time zone 'Europe/Berlin') <= v_reported_at desc,
    case when coalesce(visit.start_at, visit.start_date::timestamp at time zone 'Europe/Berlin') <= v_reported_at
      then coalesce(visit.start_at, visit.start_date::timestamp at time zone 'Europe/Berlin') end desc nulls last,
    coalesce(visit.start_at, visit.start_date::timestamp at time zone 'Europe/Berlin'), visit.id
  limit 1;
  -- A visit the office moved off the capture day after the report: its window then,
  -- as the first move after the report recorded it before (the calendar and batches do).
  if v_visit_id is null then
    select first_move.occurrence_id into v_visit_id
    from public.planning_occurrences visit
    cross join lateral (
      select moved.occurrence_id, moved.before_state as state
      from public.planning_events moved
      where moved.organization_id = p_organization_id and moved.occurrence_id = visit.id
        and moved.created_at > v_reported_at
        and moved.event_type not in ('batch_rescheduled', 'series_changed', 'series_split', 'reassigned')
      order by moved.created_at, moved.id
      limit 1
    ) first_move
    where visit.organization_id = p_organization_id and visit.job_id = v_job.id
      and v_day between coalesce(
          ((coalesce(first_move.state ->> 'start_at', first_move.state ->> 'startAt'))::timestamptz
            at time zone 'Europe/Berlin')::date,
          (coalesce(first_move.state ->> 'start_date', first_move.state ->> 'startDate'))::date
        )
        and coalesce(
          (((coalesce(first_move.state ->> 'end_at', first_move.state ->> 'endAt'))::timestamptz - interval '1 microsecond')
            at time zone 'Europe/Berlin')::date,
          (coalesce(first_move.state ->> 'end_date_exclusive', first_move.state ->> 'endDateExclusive'))::date - 1,
          ((coalesce(first_move.state ->> 'start_at', first_move.state ->> 'startAt'))::timestamptz
            at time zone 'Europe/Berlin')::date,
          (coalesce(first_move.state ->> 'start_date', first_move.state ->> 'startDate'))::date
        )
    order by visit.id
    limit 1;
  end if;
  -- Else the visit an earlier upload of the same capture day found, so one visit stays one review
  -- even after a move that kept no window (the job form's).
  if v_visit_id is null then
    select report.visit_id into v_visit_id from public.job_visit_reports report
    where report.organization_id = p_organization_id and report.job_id = v_job.id
      and report.visit_id is not null
      and (report.captured_at at time zone 'Europe/Berlin')::date = v_day
    order by report.captured_at desc, report.id desc
    limit 1;
  end if;

  v_version := v_job.execution_version;
  if p_outcome = 'done' then
    begin
      if v_state in ('not_started', 'interrupted') then
        select * into v_transition from public.transition_work_execution(
          p_organization_id, p_actor_id, 'job', v_job.id, v_version, 'in_progress', null, false
        );
        v_version := v_transition.execution_version;
      end if;
      select * into v_transition from public.transition_work_execution(
        p_organization_id, p_actor_id, 'job', v_job.id, v_version, 'execution_complete', null, false
      );
      v_version := v_transition.execution_version;
    exception when raise_exception then
      if sqlerrm not in ('work_transition_completion_blocked', 'work_transition_start_blocked') then raise; end if;
      v_snapshot := app_private.build_work_gate_snapshot(p_organization_id, v_job.id, null);
      select string_agg(gate.key, ',' order by gate.key) into v_gates
      from jsonb_each_text(v_snapshot) gate
      where gate.key in (
          'activeJobClocks', 'incompleteRequiredInstructions', 'reopenedInstructionPredecessors',
          'incompleteInstructionEvidence', 'openBlockers', 'openCompletionDependencies', 'openStartDependencies'
        )
        and gate.value ~ '^[0-9]+$' and gate.value::integer > 0
        -- Open start dependencies block only a start or a resume, never running work's completion.
        and (gate.key <> 'openStartDependencies' or sqlerrm = 'work_transition_start_blocked');
      raise exception 'job_visit_completion_blocked' using detail = coalesce(v_gates, '');
    end;
  elsif v_state = 'in_progress' then
    v_reason := case p_outcome
      when 'partial' then p_open_point
      else concat_ws(': ',
        case p_not_possible_reason
          when 'customer_absent' then 'Kunde nicht angetroffen'
          when 'no_access' then 'Kein Zutritt'
          when 'customer_declined' then 'Kunde lehnt ab'
          else 'Anderer Grund'
        end,
        left(p_note, 900))
    end;
    select * into v_transition from public.transition_work_execution(
      p_organization_id, p_actor_id, 'job', v_job.id, v_version, 'interrupted', v_reason, false
    );
    v_version := v_transition.execution_version;
  end if;

  insert into public.job_visit_reports (
    organization_id, job_id, visit_id, operation_id, reported_by, outcome,
    open_point, not_possible_reason, note, captured_at, execution_version, maintenance_visit
  ) values (
    p_organization_id, v_job.id, v_visit_id, p_operation_id, p_actor_id, p_outcome,
    p_open_point, p_not_possible_reason, p_note, v_reported_at, v_version,
    exists (
      select 1 from public.maintenance_due_work due_work
      where due_work.organization_id = p_organization_id and due_work.job_id = v_job.id
        and due_work.status = 'visit_created'
    )
  ) returning * into v_report;

  return jsonb_build_object('reportId', v_report.id, 'executionVersion', v_version, 'replayed', false);
end;
$$;

create or replace function app_private.transition_work_on_canonical_time_start()
returns trigger
language plpgsql
security invoker
set search_path to ''
as $$
begin
  -- Time from before the job was interrupted never resumes it. A report interrupts when the worker
  -- captured it, and one recorded later on the same version keeps its review open the same way.
  if new.kind in ('work', 'callout') and exists (
    select 1 from public.jobs job
    join public.work_execution_events change on change.job_id = job.id
      and change.organization_id = job.organization_id and change.resulting_version = job.execution_version
    left join public.job_visit_reports report on report.job_id = job.id
      and report.organization_id = job.organization_id and report.execution_version = job.execution_version
    where job.id = new.job_id and job.organization_id = new.organization_id
      and job.execution_state = 'interrupted'
    group by change.id
    -- The report that interrupted the job shares its transaction, so its creation time.
    having greatest(
      max(report.captured_at),
      case when bool_or(report.created_at = change.created_at) is not true then change.created_at end
    ) > new.started_at
  ) then return new; end if;
  perform app_private.apply_time_activity_job_start(
    new.organization_id, new.started_by, new.job_id, new.kind
  );
  return new;
end;
$$;

create or replace function app_private.transition_time_activity(
  p_organization_id uuid,
  p_actor_id uuid,
  p_operation_id uuid,
  p_request_hash text,
  p_action public.time_operation_kind,
  p_expected_session_id uuid default null,
  p_expected_version bigint default null,
  p_segment_kind public.time_segment_kind default null,
  p_allocation_kind public.time_allocation_kind default null,
  p_job_id uuid default null,
  p_internal_type public.planning_internal_type default null,
  p_travel_route public.time_travel_route default null,
  p_travel_role public.time_travel_role default null,
  p_standby_context public.time_standby_context default null,
  p_acknowledge_long boolean default false,
  p_captured_at timestamptz default null,
  p_sent_at timestamptz default null
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  -- The offline time window (decision record 0010). Change a value here, never on a device.
  c_clock_skew_tolerance constant interval := interval '5 minutes';
  c_automatic_window constant interval := interval '24 hours';
  c_recording_deadline constant interval := interval '7 days';
  v_now timestamptz := clock_timestamp();
  -- The recorded time of the user's act: the server clock online; offline the
  -- captured time, capped at the receipt (least ignores a null), so a later
  -- online transition never ends a segment before it started. Every check on
  -- the captured time (closed period, window, order) reads p_captured_at.
  v_at timestamptz := least(p_captured_at, v_now);
  -- The Berlin day of v_at. An older start without an end runs on its own day only.
  v_day timestamp := date_trunc('day', v_at at time zone 'Europe/Berlin');
  v_captured_date date;
  v_last_recorded_at timestamptz;
  v_role public.org_role;
  v_employee public.employee_records%rowtype;
  v_session public.time_sessions%rowtype;
  v_segment public.time_segments%rowtype;
  v_legacy_last public.time_entries%rowtype;
  v_existing public.time_operations%rowtype;
  v_legacy_open boolean := false;
  v_recovery_transitioned boolean := false;
  v_new_session_id uuid;
  v_new_segment_id uuid;
  v_result jsonb;
  v_source public.time_capture_source := 'employee'::public.time_capture_source;
  v_corrected boolean;
  v_break_mode text;
begin
  if p_actor_id is null or p_operation_id is null
    or p_request_hash !~ '^[0-9a-f]{64}$'
    or (p_captured_at is null) <> (p_sent_at is null)
  then raise exception 'time_transition_invalid_input'; end if;
  if p_captured_at is not null and p_action not in ('start', 'switch', 'end')
  then raise exception 'time_transition_action_invalid'; end if;

  select membership.role into v_role
  from public.organization_members membership
  where membership.organization_id = p_organization_id
    and membership.user_id = p_actor_id;
  if v_role is null then raise exception 'time_transition_not_authorized'; end if;

  select * into v_employee
  from public.employee_records employee
  where employee.organization_id = p_organization_id
    and employee.user_id = p_actor_id
  for update;
  if not found then raise exception 'time_transition_employee_missing'; end if;

  select * into v_existing
  from public.time_operations operation
  where operation.id = p_operation_id;
  if found then
    if v_existing.organization_id <> p_organization_id
      or v_existing.employee_record_id <> v_employee.id
      or v_existing.request_hash <> p_request_hash
    then raise exception 'time_transition_idempotency_conflict'; end if;
    return v_existing.result_payload || jsonb_build_object('replayed', true);
  end if;

  -- A device whose clock is wrong captured a wrong time, so no check below can
  -- judge that time: the person puts it right in a correction. Only a resend
  -- of a recorded operation is answered before this.
  if p_sent_at < v_now - c_clock_skew_tolerance
    or p_sent_at > v_now + c_clock_skew_tolerance
  then raise exception 'time_transition_device_clock_wrong'; end if;

  if p_captured_at is not null then
    v_captured_date := (p_captured_at at time zone 'Europe/Berlin')::date;
    perform app_private.assert_time_facts_period_open(
      p_organization_id, v_captured_date, v_captured_date
    );
    if p_captured_at > v_now + c_clock_skew_tolerance
    then raise exception 'time_transition_captured_in_future'; end if;
    if v_now - p_captured_at > c_recording_deadline
    then raise exception 'time_transition_outside_recording_window'; end if;
    if v_now - p_captured_at > c_automatic_window
    then raise exception 'time_transition_correction_required'; end if;
  end if;

  if exists (
    select 1 from public.time_sessions session
    where session.user_id = p_actor_id
      and session.ended_at is null
      and session.organization_id <> p_organization_id
  ) then raise exception 'time_transition_working_other_org'; end if;

  if exists (
    select 1
    from (
      select distinct on (entry.organization_id)
        entry.organization_id, entry.entry_type
      from public.time_entries entry
      where entry.user_id = p_actor_id
        and entry.status not in ('rejected', 'pending_delete')
        and entry.timestamp >= v_day at time zone 'Europe/Berlin'
        and entry.timestamp < (v_day + interval '1 day') at time zone 'Europe/Berlin'
      order by entry.organization_id, entry.timestamp desc, entry.created_at desc, entry.id desc
    ) latest
    where latest.organization_id <> p_organization_id
      and latest.entry_type <> 'clock_out'
  ) then raise exception 'time_transition_working_other_org'; end if;

  select * into v_session
  from public.time_sessions session
  where session.user_id = p_actor_id and session.ended_at is null
  for update;

  select * into v_legacy_last
  from public.time_entries entry
  where entry.user_id = p_actor_id
    and entry.organization_id = p_organization_id
    and entry.status not in ('rejected', 'pending_delete')
    and entry.timestamp >= v_day at time zone 'Europe/Berlin'
    and entry.timestamp < (v_day + interval '1 day') at time zone 'Europe/Berlin'
  order by entry.timestamp desc, entry.created_at desc, entry.id desc
  limit 1;
  v_legacy_open := found and v_legacy_last.entry_type <> 'clock_out';

  if v_session.id is not null then
    select * into v_segment
    from public.time_segments segment
    where segment.session_id = v_session.id and segment.ended_at is null
    for update;
  end if;

  if p_captured_at is not null then
    -- An approval holds its organization's timeline revision row until it
    -- commits. Locking that row of each of the person's organizations first
    -- makes an approval still in flight finish before the reads below, so
    -- they see its correction (werk-flow/werkflow-planning#447). The revision
    -- row comes before any job row, as in every time write; across
    -- organizations in id order.
    insert into public.time_timeline_revisions (organization_id)
    select employee.organization_id from public.employee_records employee
    where employee.user_id = p_actor_id
    order by employee.organization_id
    on conflict (organization_id) do nothing;
    perform 1 from public.time_timeline_revisions revision
    where revision.organization_id in (
      select employee.organization_id from public.employee_records employee
      where employee.user_id = p_actor_id
    )
    order by revision.organization_id
    for update;
    -- The person's latest recorded time in any organization, so a late event
    -- never overlaps time recorded since, also elsewhere. Across every
    -- session: two sessions can start at the same instant. The refusal names
    -- no other organization.
    select max(event.occurred_at) into v_last_recorded_at
    from public.employee_records employee
    join public.time_sessions session
      on session.organization_id = employee.organization_id
      and session.employee_record_id = employee.id
    join public.time_segment_events event
      on event.session_id = session.id and event.organization_id = session.organization_id
    where employee.user_id = p_actor_id;
    select greatest(v_last_recorded_at, max(entry.timestamp)) into v_last_recorded_at
    from public.time_entries entry
    where entry.user_id = p_actor_id
      and entry.status not in ('rejected', 'pending_delete');
    -- Time an approved correction gave the person is recorded time too
    -- (werk-flow/werkflow-planning#447). A replaced application no longer counts.
    select greatest(v_last_recorded_at, max((fact.value ->> 'timestamp')::timestamptz))
    into v_last_recorded_at
    from public.time_correction_applications application
    cross join lateral jsonb_array_elements(application.applied_snapshot -> 'facts') fact
    where application.organization_id in (
        select employee.organization_id from public.employee_records employee
        where employee.user_id = p_actor_id
      )
      and application.applied_snapshot -> 'facts'
        @> jsonb_build_array(jsonb_build_object('userId', p_actor_id))
      and fact.value ->> 'userId' = p_actor_id::text
      and not exists (
        select 1 from public.time_correction_applications later
        where later.previous_application_id = application.id
      );
    if p_captured_at < v_last_recorded_at
    then raise exception 'time_transition_captured_out_of_order'; end if;
  end if;

  if v_session.id is not null and v_legacy_open then
    perform set_config('app.time_capture_write', 'true', true);
    update public.time_sessions
    set status = 'recovery_required', recovery_reason = 'canonical_and_legacy_open',
        version = version + 1, updated_at = v_now
    where id = v_session.id
    returning * into v_session;
    v_recovery_transitioned := true;
  end if;

  if v_session.id is not null
    and v_session.status = 'open'
    and v_segment.id is null
  then
    perform set_config('app.time_capture_write', 'true', true);
    update public.time_sessions
    set status = 'recovery_required', recovery_reason = 'open_segment_missing',
        version = version + 1, updated_at = v_now
    where id = v_session.id
    returning * into v_session;
    v_recovery_transitioned := true;
  end if;

  if v_session.id is not null
    and v_session.status = 'open'
    and v_at - v_session.started_at > interval '24 hours'
    and (
      p_action = 'recover_end'
      or (p_action <> 'end' and not p_acknowledge_long)
    )
  then
    perform set_config('app.time_capture_write', 'true', true);
    update public.time_sessions
    set status = 'recovery_required', recovery_reason = 'unusually_long',
        version = version + 1, updated_at = v_now
    where id = v_session.id
    returning * into v_session;
    v_recovery_transitioned := true;
    -- The recovery end below records the marking as the separate call would.
    if p_action = 'recover_end' then
      insert into public.time_segment_events (
        organization_id, session_id, segment_id, operation_id, event_type,
        source, actor_id, occurred_at, event_payload
      ) values (
        p_organization_id, v_session.id, v_segment.id, p_operation_id,
        'recovery_required', 'system_recovery', null, v_now,
        jsonb_build_object('reason', v_session.recovery_reason)
      );
    end if;
  end if;

  if v_session.id is not null and v_session.status = 'recovery_required'
    and p_action not in ('recover_continue', 'recover_end')
  then
    v_result := jsonb_build_object(
      'outcome', 'recovery_required',
      'sessionId', v_session.id,
      'segmentId', v_segment.id,
      'version', v_session.version,
      'recoveryReason', v_session.recovery_reason,
      'replayed', false
    );
    perform set_config('app.time_capture_write', 'true', true);
    insert into public.time_operations (
      id, organization_id, employee_record_id, actor_id, operation_kind,
      request_hash, expected_session_id, expected_version,
      resulting_session_id, resulting_segment_id, resulting_version, result_payload,
      captured_at, sent_at
    ) values (
      p_operation_id, p_organization_id, v_employee.id, p_actor_id, p_action,
      p_request_hash, p_expected_session_id, p_expected_version,
      v_session.id, v_segment.id, v_session.version, v_result,
      p_captured_at, p_sent_at
    );
    insert into public.time_segment_events (
      organization_id, session_id, segment_id, operation_id, event_type,
      source, actor_id, occurred_at, event_payload
    ) values (
      p_organization_id, v_session.id, v_segment.id, p_operation_id,
      'recovery_required', 'system_recovery', null, v_now,
      jsonb_build_object('reason', v_session.recovery_reason)
    );
    perform set_config('app.time_capture_write', 'false', true);
    return v_result;
  end if;

  if v_session.id is not null and p_expected_session_id is distinct from v_session.id
  then raise exception 'time_transition_stale_version'; end if;
  if v_session.id is not null
    and p_expected_version is distinct from (
      case
        when v_recovery_transitioned
          and p_action in ('recover_continue', 'recover_end')
        then v_session.version - 1
        else v_session.version
      end
    )
  then raise exception 'time_transition_stale_version'; end if;

  if p_action in ('start', 'continue_legacy', 'recover_continue', 'switch') then
    if p_segment_kind is null or p_allocation_kind is null
    then raise exception 'time_transition_segment_required'; end if;
    perform app_private.validate_time_segment_input(
      p_organization_id, p_actor_id, v_role, p_segment_kind,
      p_allocation_kind, p_job_id, p_internal_type,
      p_travel_route, p_travel_role, p_standby_context
    );
    -- A person stamps a break only under the manual rule. A tap with signal has no captured time
    -- and follows the rule in force now; a captured one follows the version in force when it was
    -- captured, so a rule saved before the phone sent it changes nothing.
    if p_segment_kind = 'break' then
      select coalesce((
        select version.entry ->> 'breakMode'
        from jsonb_array_elements(settings.break_policy_history) with ordinality as version(entry, position)
        where (version.entry ->> 'effectiveFrom')::timestamptz <= p_captured_at
        order by (version.entry ->> 'effectiveFrom')::timestamptz desc, version.position desc
        limit 1
      ), settings.break_mode::text) into v_break_mode
      from public.organization_settings settings
      where settings.organization_id = p_organization_id;
      if coalesce(v_break_mode, 'manual') <> 'manual'
      then raise exception 'time_transition_break_mode_automatic'; end if;
    end if;
  end if;

  perform set_config('app.time_capture_write', 'true', true);

  if p_action = 'start' then
    if v_session.id is not null then raise exception 'time_transition_already_open'; end if;
    if v_legacy_open then raise exception 'time_transition_legacy_open'; end if;
    if p_expected_session_id is not null or p_expected_version is not null
    then raise exception 'time_transition_stale_version'; end if;

    v_new_session_id := gen_random_uuid();
    v_new_segment_id := gen_random_uuid();
    insert into public.time_sessions (
      id, organization_id, employee_record_id, user_id, status,
      started_at, version, created_by
    ) values (
      v_new_session_id, p_organization_id, v_employee.id, p_actor_id,
      'open', v_at, 1, p_actor_id
    ) returning * into v_session;

  elsif p_action = 'continue_legacy' then
    if v_session.id is not null or not v_legacy_open
    then raise exception 'time_transition_legacy_state_changed'; end if;
    insert into public.time_entries (
      user_id, organization_id, entry_type, timestamp, is_manual, status,
      job_id, capture_source, operation_id
    ) values (
      p_actor_id, p_organization_id, 'clock_out', v_now, false, 'approved',
      null, 'legacy_compatibility', p_operation_id
    );
    v_source := 'legacy_compatibility';
    v_new_session_id := gen_random_uuid();
    v_new_segment_id := gen_random_uuid();
    insert into public.time_sessions (
      id, organization_id, employee_record_id, user_id, status,
      started_at, version, created_by
    ) values (
      v_new_session_id, p_organization_id, v_employee.id, p_actor_id,
      'open', v_now, 1, p_actor_id
    ) returning * into v_session;

  elsif p_action = 'end_legacy' then
    if v_session.id is not null or not v_legacy_open
    then raise exception 'time_transition_legacy_state_changed'; end if;
    insert into public.time_entries (
      user_id, organization_id, entry_type, timestamp, is_manual, status,
      job_id, capture_source, operation_id
    ) values (
      p_actor_id, p_organization_id, 'clock_out', v_now, false, 'approved',
      null, 'legacy_compatibility', p_operation_id
    );
    v_result := jsonb_build_object(
      'outcome', 'ended', 'sessionId', null, 'segmentId', null,
      'version', null, 'legacyBridged', true, 'replayed', false
    );
    insert into public.time_operations (
      id, organization_id, employee_record_id, actor_id, operation_kind,
      request_hash, expected_session_id, expected_version, result_payload
    ) values (
      p_operation_id, p_organization_id, v_employee.id, p_actor_id, p_action,
      p_request_hash, null, null, v_result
    );
    insert into public.time_segment_events (
      organization_id, operation_id, event_type, source, actor_id,
      occurred_at, event_payload
    ) values (
      p_organization_id, p_operation_id, 'legacy_closed',
      'legacy_compatibility', p_actor_id, v_now,
      jsonb_build_object('legacyEntryId', v_legacy_last.id)
    );
    perform set_config('app.time_capture_write', 'false', true);
    return v_result;

  elsif p_action in ('switch', 'recover_continue') then
    if v_session.id is null then raise exception 'time_transition_not_open'; end if;
    if p_action = 'recover_continue' then
      if v_session.status <> 'recovery_required' or not p_acknowledge_long
      then raise exception 'time_transition_recovery_ack_required'; end if;
      update public.time_sessions
      set status = 'open', recovery_reason = null, version = version + 1,
          updated_at = v_now
      where id = v_session.id returning * into v_session;
      insert into public.time_segment_events (
        organization_id, session_id, segment_id, operation_id, event_type,
        source, actor_id, occurred_at
      ) values (
        p_organization_id, v_session.id, v_segment.id, p_operation_id,
        'recovery_acknowledged', 'employee', p_actor_id, v_now
      );
    end if;

    -- Whether a correction has made another activity or job of the running segment. An approval
    -- claims its sources, so the claims lead from the segment to the correction in force. Only those
    -- approved by the time of the act count: a switch captured before an approval meant the segment
    -- as it was recorded. The last fact of the correction is the one that runs on. Kind and job tell
    -- them apart: a correction that leaves the kind keeps the stored route, role and other details.
    with recursive correction as (
      select application.id, application.applied_snapshot, 1 as depth
      from app_private.time_correction_applied_sources claim
      join public.time_correction_applications application on application.id = claim.application_id
      where claim.organization_id = p_organization_id
        and claim.source_kind = 'canonical_segment'
        and claim.source_id = v_segment.id
        and application.applied_at <= v_at + c_clock_skew_tolerance
      union all
      select application.id, application.applied_snapshot, correction.depth + 1
      from correction
      join app_private.time_correction_applied_sources claim
        on claim.organization_id = p_organization_id
        and claim.source_kind = 'correction_application'
        and claim.source_id = correction.id
      join public.time_correction_applications application on application.id = claim.application_id
      where application.applied_at <= v_at + c_clock_skew_tolerance
    )
    select fact.activity_kind is distinct from v_segment.kind::text
      or fact.job_id is distinct from v_segment.job_id::text
    into v_corrected
    from (select applied_snapshot from correction order by depth desc limit 1) in_force
    left join lateral (
      select entry.value ->> 'activityKind' as activity_kind, entry.value ->> 'jobId' as job_id
      from jsonb_array_elements(in_force.applied_snapshot -> 'facts') with ordinality entry(value, ordinal)
      order by (entry.value ->> 'timestamp')::timestamptz desc, entry.ordinal desc
      limit 1
    ) fact on true;

    if v_segment.id is not null
      and not coalesce(v_corrected, false)
      and v_segment.kind = p_segment_kind
      and v_segment.allocation_kind = p_allocation_kind
      and v_segment.job_id is not distinct from p_job_id
      and v_segment.internal_type is not distinct from p_internal_type
      and v_segment.travel_route is not distinct from p_travel_route
      and v_segment.travel_role is not distinct from p_travel_role
      and v_segment.standby_context is not distinct from p_standby_context
    then
      v_result := jsonb_build_object(
        'outcome', 'no_change', 'sessionId', v_session.id,
        'segmentId', v_segment.id, 'version', v_session.version,
        'replayed', false
      );
      insert into public.time_operations (
        id, organization_id, employee_record_id, actor_id, operation_kind,
        request_hash, expected_session_id, expected_version,
        resulting_session_id, resulting_segment_id, resulting_version, result_payload,
        captured_at, sent_at
      ) values (
        p_operation_id, p_organization_id, v_employee.id, p_actor_id, p_action,
        p_request_hash, p_expected_session_id, p_expected_version,
        v_session.id, v_segment.id, v_session.version, v_result,
        p_captured_at, p_sent_at
      );
      perform set_config('app.time_capture_write', 'false', true);
      return v_result;
    end if;

    if v_segment.id is not null then
      update public.time_segments
      set ended_at = v_at, end_source = 'employee', ended_by = p_actor_id,
          updated_at = v_now
      where id = v_segment.id;
      insert into public.time_segment_events (
        organization_id, session_id, segment_id, operation_id, event_type,
        source, actor_id, occurred_at
      ) values (
        p_organization_id, v_session.id, v_segment.id, p_operation_id,
        'segment_ended', 'employee', p_actor_id, v_at
      );
    end if;
    v_new_segment_id := gen_random_uuid();
    update public.time_sessions
    set version = version + 1, updated_at = v_now
    where id = v_session.id returning * into v_session;

  elsif p_action in ('end', 'recover_end') then
    if v_session.id is null then raise exception 'time_transition_not_open'; end if;
    if p_action = 'recover_end' and v_session.status <> 'recovery_required'
    then raise exception 'time_transition_recovery_state_changed'; end if;
    if v_segment.id is not null then
      update public.time_segments
      set ended_at = v_at,
          end_source = case when p_action = 'recover_end'
            then 'system_recovery'::public.time_capture_source
            else 'employee'::public.time_capture_source end,
          ended_by = p_actor_id, updated_at = v_now
      where id = v_segment.id;
      insert into public.time_segment_events (
        organization_id, session_id, segment_id, operation_id, event_type,
        source, actor_id, occurred_at
      ) values (
        p_organization_id, v_session.id, v_segment.id, p_operation_id,
        'segment_ended',
        case when p_action = 'recover_end'
          then 'system_recovery'::public.time_capture_source
          else 'employee'::public.time_capture_source end,
        p_actor_id, v_at
      );
    end if;
    update public.time_sessions
    set status = 'closed', ended_at = v_at, ended_by = p_actor_id,
        recovery_reason = null, version = version + 1, updated_at = v_now
    where id = v_session.id returning * into v_session;
    insert into public.time_segment_events (
      organization_id, session_id, operation_id, event_type,
      source, actor_id, occurred_at
    ) values (
      p_organization_id, v_session.id, p_operation_id, 'session_ended',
      case when p_action = 'recover_end'
        then 'system_recovery'::public.time_capture_source
        else 'employee'::public.time_capture_source end,
      p_actor_id, v_at
    );
    v_result := jsonb_build_object(
      'outcome', 'ended', 'sessionId', v_session.id,
      'segmentId', v_segment.id, 'version', v_session.version,
      'legacyBridged', false, 'replayed', false
    );
    insert into public.time_operations (
      id, organization_id, employee_record_id, actor_id, operation_kind,
      request_hash, expected_session_id, expected_version,
      resulting_session_id, resulting_segment_id, resulting_version, result_payload,
      captured_at, sent_at
    ) values (
      p_operation_id, p_organization_id, v_employee.id, p_actor_id, p_action,
      p_request_hash, p_expected_session_id, p_expected_version,
      v_session.id, v_segment.id, v_session.version, v_result,
      p_captured_at, p_sent_at
    );
    perform set_config('app.time_capture_write', 'false', true);
    return v_result;
  else
    raise exception 'time_transition_action_invalid';
  end if;

  insert into public.time_segments (
    id, organization_id, session_id, employee_record_id, kind,
    allocation_kind, job_id, internal_type, travel_route, travel_role,
    standby_context, started_at, start_source, started_by
  ) values (
    v_new_segment_id, p_organization_id, v_session.id, v_employee.id,
    p_segment_kind, p_allocation_kind, p_job_id, p_internal_type,
    p_travel_route, p_travel_role, p_standby_context, v_at,
    v_source, p_actor_id
  ) returning * into v_segment;

  if p_action in ('start', 'continue_legacy') then
    insert into public.time_segment_events (
      organization_id, session_id, operation_id, event_type,
      source, actor_id, occurred_at
    ) values (
      p_organization_id, v_session.id, p_operation_id, 'session_started',
      v_source, p_actor_id, v_at
    );
  end if;
  insert into public.time_segment_events (
    organization_id, session_id, segment_id, operation_id, event_type,
    source, actor_id, occurred_at
  ) values (
    p_organization_id, v_session.id, v_segment.id, p_operation_id,
    'segment_started', v_source, p_actor_id, v_at
  );

  v_result := jsonb_build_object(
    'outcome', 'active', 'sessionId', v_session.id,
    'segmentId', v_segment.id, 'version', v_session.version,
    'legacyBridged', p_action = 'continue_legacy', 'replayed', false
  );
  insert into public.time_operations (
    id, organization_id, employee_record_id, actor_id, operation_kind,
    request_hash, expected_session_id, expected_version,
    resulting_session_id, resulting_segment_id, resulting_version, result_payload,
    captured_at, sent_at
  ) values (
    p_operation_id, p_organization_id, v_employee.id, p_actor_id, p_action,
    p_request_hash, p_expected_session_id, p_expected_version,
    v_session.id, v_segment.id, v_session.version, v_result,
    p_captured_at, p_sent_at
  );
  perform set_config('app.time_capture_write', 'false', true);
  return v_result;
end;
$$;
