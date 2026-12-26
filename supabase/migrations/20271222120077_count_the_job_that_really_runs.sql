-- The completion check of a job counts who really works on it
-- (werk-flow/werkflow-planning#1242, point 1 of werk-flow/werkflow-planning#1399).
--
-- activeJobClocks holds a job or project open while somebody works on it. It was wrong twice:
--
-- - Live time counted for the recorded job. After an approved correction moved running time from job A to
--   job B, A stayed held and B did not, until the person's next clock action. The count now takes the
--   activity and the job from the correction in force, as the person's clock and
--   app_private.transition_time_activity do.
-- - An older start without its end held its job for good, although nobody works. It now holds the job only
--   on its own Berlin day, as the clock, the week and the calendar read it. The missing end stays visible
--   on its day.
--
-- A live session that nobody ended still runs on the clock, so it still holds its job on every day.
--
-- Everything else in both functions is unchanged: build_work_gate_snapshot_p1_15 from
-- 20260824024603_integrate_p1_15_artifacts.sql, where it still had the name build_work_gate_snapshot, and
-- build_work_gate_snapshot from 20260831100920_add_p1_21_time_segments.sql. Expand-only: both keep their
-- signature, result, owner and grants (create or replace).

create or replace function app_private.build_work_gate_snapshot_p1_15(
  p_organization_id uuid,
  p_job_id uuid,
  p_project_id uuid
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_incomplete_required integer;
  v_reopened_predecessors integer;
  v_open_blockers integer;
  v_open_start_dependencies integer;
  v_open_completion_dependencies integer;
  v_active_clock integer := 0;
  -- Today in Berlin. An older start without an end runs on its own day only.
  v_day timestamp := date_trunc('day', clock_timestamp() at time zone 'Europe/Berlin');
  v_incomplete_project_children integer := 0;
  v_incomplete_instruction_evidence integer := 0;
  v_measurement_artifacts integer := 0;
  v_open_defects integer := 0;
  v_pending_formal_approvals integer := 0;
  v_required_customer_decisions integer := 0;
  v_required_signatures integer := 0;
  v_artifact_facts jsonb := '[]'::jsonb;
  v_not_assessable jsonb := jsonb_build_array(
    'time_segment_completeness', 'material_consumption', 'handover_package', 'tool_custody'
  );
begin
  select count(*) into v_incomplete_required
  from public.job_instruction_items item
  where item.organization_id = p_organization_id
    and ((p_job_id is not null and item.job_id = p_job_id)
      or (p_project_id is not null and item.project_id = p_project_id))
    and item.requirement_state = 'required' and not item.is_completed;

  select count(*) into v_reopened_predecessors
  from public.job_instruction_item_dependencies dependency
  join public.job_instruction_items dependent on dependent.id = dependency.dependent_item_id
  join public.job_instruction_items predecessor on predecessor.id = dependency.predecessor_item_id
  where dependency.organization_id = p_organization_id
    and dependent.is_completed and not predecessor.is_completed
    and ((p_job_id is not null and dependent.job_id = p_job_id)
      or (p_project_id is not null and dependent.project_id = p_project_id));

  select count(*) into v_incomplete_instruction_evidence
  from public.job_instruction_item_evidence_requirements requirement
  join public.job_instruction_items item on item.id = requirement.instruction_item_id
  where requirement.organization_id = p_organization_id
    and item.requirement_state = 'required'
    and ((p_job_id is not null and item.job_id = p_job_id)
      or (p_project_id is not null and item.project_id = p_project_id))
    and not exists (
      select 1 from public.job_instruction_item_evidence_fulfillments fulfillment
      where fulfillment.evidence_requirement_id = requirement.id and fulfillment.removed_at is null
    );

  select count(*) into v_open_blockers
  from public.work_blockers blocker
  where blocker.organization_id = p_organization_id and blocker.state = 'open'
    and (
      (p_job_id is not null and (blocker.job_id = p_job_id or blocker.instruction_item_id in (
        select item.id from public.job_instruction_items item where item.job_id = p_job_id
      )))
      or (p_project_id is not null and (blocker.project_id = p_project_id or blocker.instruction_item_id in (
        select item.id from public.job_instruction_items item where item.project_id = p_project_id
      )))
    );

  select count(*) filter (
      where dependency.effect = 'blocks_start'
        and not app_private.work_dependency_is_satisfied(dependency.id)
    ), count(*) filter (
      where dependency.effect = 'blocks_completion'
        and not app_private.work_dependency_is_satisfied(dependency.id)
    )
  into v_open_start_dependencies, v_open_completion_dependencies
  from public.work_dependencies dependency
  where dependency.organization_id = p_organization_id and dependency.removed_at is null
    and ((p_job_id is not null and dependency.dependent_job_id = p_job_id)
      or (p_project_id is not null and dependency.dependent_project_id = p_project_id));

  if p_job_id is not null then
    select count(*) into v_active_clock from (
      select distinct on (entry.user_id) entry.entry_type, entry.job_id
      from public.time_entries entry
      where entry.organization_id = p_organization_id
        and entry.status not in ('rejected', 'pending_delete')
        and entry.timestamp >= v_day at time zone 'Europe/Berlin'
        and entry.timestamp < (v_day + interval '1 day') at time zone 'Europe/Berlin'
      order by entry.user_id, entry.timestamp desc, entry.created_at desc, entry.id desc
    ) latest
    where latest.entry_type in ('clock_in', 'break_end') and latest.job_id = p_job_id;
  end if;

  if p_project_id is not null then
    select count(*) into v_incomplete_project_children
    from public.jobs job
    where job.organization_id = p_organization_id and job.project_id = p_project_id
      and coalesce(job.execution_state, app_private.resolve_legacy_job_execution_state(job.status))
        not in ('execution_complete', 'handed_over', 'cancelled');
  end if;

  with current_artifacts as (
    select artifact.*, revision.visibility, revision.requires_customer_response,
      revision.requires_signature
    from public.work_artifacts artifact
    join public.work_artifact_revisions revision on revision.id = artifact.current_revision_id
    where artifact.organization_id = p_organization_id and artifact.status <> 'voided'
      and ((p_job_id is not null and artifact.job_id = p_job_id)
        or (p_project_id is not null and artifact.project_id = p_project_id))
  )
  select
    count(*) filter (where current.kind = 'measurement'),
    count(*) filter (
      where current.kind = 'defect' and exists (
        select 1 from public.work_artifact_defect_details detail
        where detail.revision_id = current.current_revision_id and detail.state <> 'resolved'
      )
    ),
    count(*) filter (where current.status in ('submitted', 'correction_requested')),
    count(*) filter (
      where current.requires_customer_response and not exists (
        select 1 from public.work_artifact_actions action
        where action.revision_id = current.current_revision_id
          and action.action_type in ('customer_acknowledged', 'customer_refused', 'customer_reserved')
      )
    ),
    count(*) filter (
      where current.requires_signature and not exists (
        select 1 from public.work_artifact_actions action
        where action.revision_id = current.current_revision_id
          and action.action_type = 'signature_captured'
      )
    ),
    coalesce(jsonb_agg(jsonb_build_object(
      'artifactId', current.id, 'version', current.version,
      'revisionId', current.current_revision_id, 'status', current.status,
      'kind', current.kind,
      'latestActionId', (select action.id from public.work_artifact_actions action
        where action.revision_id = current.current_revision_id
        order by action.created_at desc, action.id desc limit 1),
      'defectState', (select detail.state from public.work_artifact_defect_details detail
        where detail.revision_id = current.current_revision_id)
    ) order by current.id), '[]'::jsonb)
  into v_measurement_artifacts, v_open_defects, v_pending_formal_approvals,
    v_required_customer_decisions, v_required_signatures, v_artifact_facts
  from current_artifacts current;

  if v_measurement_artifacts = 0 then
    v_not_assessable := v_not_assessable || jsonb_build_array('measurements');
  end if;
  if not exists (
    select 1 from public.work_artifact_revisions revision
    join public.work_artifacts artifact on artifact.current_revision_id = revision.id
    where artifact.organization_id = p_organization_id and artifact.status <> 'voided'
      and revision.requires_customer_response
      and ((p_job_id is not null and artifact.job_id = p_job_id)
        or (p_project_id is not null and artifact.project_id = p_project_id))
  ) then v_not_assessable := v_not_assessable || jsonb_build_array('customer_decision'); end if;
  if not exists (
    select 1 from public.work_artifact_revisions revision
    join public.work_artifacts artifact on artifact.current_revision_id = revision.id
    where artifact.organization_id = p_organization_id and artifact.status <> 'voided'
      and revision.requires_signature
      and ((p_job_id is not null and artifact.job_id = p_job_id)
        or (p_project_id is not null and artifact.project_id = p_project_id))
  ) then v_not_assessable := v_not_assessable || jsonb_build_array('signature'); end if;

  return jsonb_build_object(
    'incompleteRequiredInstructions', v_incomplete_required,
    'reopenedInstructionPredecessors', v_reopened_predecessors,
    'incompleteInstructionEvidence', v_incomplete_instruction_evidence,
    'openBlockers', v_open_blockers,
    'openStartDependencies', v_open_start_dependencies,
    'openCompletionDependencies', v_open_completion_dependencies,
    'activeJobClocks', v_active_clock,
    'incompleteProjectChildren', v_incomplete_project_children,
    'measurementArtifacts', v_measurement_artifacts,
    'openDefects', v_open_defects,
    'pendingFormalApprovals', v_pending_formal_approvals,
    'requiredCustomerDecisions', v_required_customer_decisions,
    'requiredSignatures', v_required_signatures,
    'artifactFacts', v_artifact_facts,
    'notAssessable', v_not_assessable
  );
end;
$$;

create or replace function app_private.build_work_gate_snapshot(
  p_organization_id uuid,
  p_job_id uuid,
  p_project_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_snapshot jsonb;
  v_canonical_active integer := 0;
  v_canonical_total integer := 0;
  v_canonical_incomplete integer := 0;
  v_not_assessable jsonb;
begin
  v_snapshot := app_private.build_work_gate_snapshot_legacy_p1_21(
    p_organization_id, p_job_id, p_project_id
  );
  if p_job_id is not null then
    select
      count(*),
      count(*) filter (where segment.ended_at is null or session.status = 'recovery_required')
    into v_canonical_total, v_canonical_incomplete
    from public.time_segments segment
    join public.time_sessions session
      on session.id = segment.session_id
      and session.organization_id = segment.organization_id
    where segment.organization_id = p_organization_id
      and segment.job_id = p_job_id
      and segment.kind in ('work', 'callout');
  elsif p_project_id is not null then
    select
      count(*),
      count(*) filter (where segment.ended_at is null or session.status = 'recovery_required')
    into v_canonical_total, v_canonical_incomplete
    from public.time_segments segment
    join public.time_sessions session
      on session.id = segment.session_id
      and session.organization_id = segment.organization_id
    join public.jobs job
      on job.id = segment.job_id
      and job.organization_id = segment.organization_id
    where segment.organization_id = p_organization_id
      and job.project_id = p_project_id
      and segment.kind in ('work', 'callout');
  end if;

  -- What runs is what the approved corrections say. An approval claims its sources, so the claims lead
  -- from the running segment to the correction in force, whose last fact runs on. Without a correction,
  -- or when it leaves nothing open, the segment counts as it was recorded, as on the person's clock.
  with recursive running as (
    select segment.id, segment.kind::text as kind, segment.job_id
    from public.time_sessions session
    join public.time_segments segment
      on segment.session_id = session.id
      and segment.organization_id = session.organization_id
    where session.organization_id = p_organization_id
      and session.ended_at is null
      and segment.ended_at is null
  ), correction as (
    select running.id as segment_id, application.id, application.applied_snapshot, 1 as depth
    from running
    join app_private.time_correction_applied_sources claim
      on claim.organization_id = p_organization_id
      and claim.source_kind = 'canonical_segment'
      and claim.source_id = running.id
    join public.time_correction_applications application on application.id = claim.application_id
    union all
    select correction.segment_id, application.id, application.applied_snapshot, correction.depth + 1
    from correction
    join app_private.time_correction_applied_sources claim
      on claim.organization_id = p_organization_id
      and claim.source_kind = 'correction_application'
      and claim.source_id = correction.id
    join public.time_correction_applications application on application.id = claim.application_id
  ), in_force as (
    select distinct on (correction.segment_id) correction.segment_id, correction.applied_snapshot
    from correction
    order by correction.segment_id, correction.depth desc
  ), corrected as (
    select in_force.segment_id, fact.value
    from in_force
    cross join lateral (
      select entry.value
      from jsonb_array_elements(in_force.applied_snapshot -> 'facts') with ordinality entry(value, ordinal)
      order by (entry.value ->> 'timestamp')::timestamptz desc, entry.ordinal desc
      limit 1
    ) fact
    where fact.value ->> 'entryType' is distinct from 'clock_out'
  ), counted as (
    select
      case
        when corrected.segment_id is null then running.kind
        else coalesce(
          corrected.value #>> '{activity,kind}',
          case when corrected.value ->> 'entryType' = 'break_start' then 'break' end,
          corrected.value ->> 'activityKind',
          'work'
        )
      end as kind,
      case
        when corrected.segment_id is null then running.job_id
        else (corrected.value ->> 'jobId')::uuid
      end as job_id
    from running
    left join corrected on corrected.segment_id = running.id
  )
  select count(*) into v_canonical_active
  from counted
  join public.jobs job
    on job.id = counted.job_id
    and job.organization_id = p_organization_id
  where counted.kind in ('work', 'callout')
    and (job.id = p_job_id or job.project_id = p_project_id);

  v_snapshot := jsonb_set(
    v_snapshot,
    '{activeJobClocks}',
    to_jsonb(coalesce((v_snapshot->>'activeJobClocks')::integer, 0) + v_canonical_active)
  );
  v_not_assessable := coalesce(v_snapshot->'notAssessable', '[]'::jsonb);
  if v_canonical_total > 0 and v_canonical_incomplete = 0 then
    v_not_assessable := v_not_assessable - 'time_segment_completeness';
  end if;
  return jsonb_set(v_snapshot, '{notAssessable}', v_not_assessable);
end;
$$;
