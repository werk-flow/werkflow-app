-- Batch and series summaries and crew changes say nothing about the visit's time.
-- Keep creation and legacy_synced as boundaries even without a window: the visit
-- may have been off the plan or its previous time may be unknown.
-- Expand-only: the function signature, return shape and grants stay unchanged.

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
  v_closed_at timestamptz;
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
  if v_state in ('execution_complete', 'handed_over', 'cancelled') then
    -- When the job last closed: the first step into a closed state since it was last open,
    -- so a handover after a completion the worker already saw is no change of the office.
    select min(event.created_at) into v_closed_at from public.work_execution_events event
    where event.organization_id = p_organization_id and event.job_id = v_job.id
      and event.to_state in ('execution_complete', 'handed_over', 'cancelled')
      and event.resulting_version > coalesce((
        select max(open_event.resulting_version) from public.work_execution_events open_event
        where open_event.organization_id = p_organization_id and open_event.job_id = v_job.id
          and open_event.to_state not in ('execution_complete', 'handed_over', 'cancelled')
      ), -1);
    -- Server state wins: closed after the worker reported is the office's change, before it a closed job.
    if v_closed_at is not null and v_closed_at > v_reported_at then
      raise exception 'job_visit_office_changed';
    end if;
    raise exception 'job_visit_job_closed';
  end if;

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
