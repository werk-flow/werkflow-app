-- read_attention_first_sets answers the first reads of the Aufgaben derivation in one call
-- (werk-flow/werkflow-planning#1186). It returns the rows that wait for lib/attention, and for
-- the queues another module reads only whether something waits there. Every rule stays in TypeScript,
-- which passes the Berlin day and the windows, and decides from these rows what is a task.
--
-- Three reads it needs walked the organization's history or were planned again on every call. They are fixed
-- in place, with the same signature, result and grants:
-- - read_open_absences walked every past visit of each person who left. It now starts from the
--   visits still ahead (the period indexes of 20271222120008).
-- - list_pending_dispatch_recipients looked up every dispatch a person ever received. It now settles
--   the acknowledged ones from two indexes, and looks up only the rest. It still reads the index
--   entries of that one person's own dispatches.
-- - read_office_attention_sets and read_manager_attention_sets keep their query. As PL/pgSQL a
--   connection plans it once instead of on every call. The visits, events and parked work of a
--   reported job are found by that job: by organization, the plan could walk every visit.
--
-- Statistics are young on a new stack and after an import, so the plan leans on them as little as it can: the
-- reused plan is made without parameter values, sequential scans are off, and an index that bounds a set holds
-- the organization in its key only for the rows of that set, so no other index of the organization offers itself.
-- `is not distinct from` checks the organization without offering such an index. Where two indexes serve a read,
-- statistics still choose: the waiting WerkFlow KI cards and the due maintenance walk a whole thread or plan
-- while the statistics know one row of each (werk-flow/werkflow-planning#1273).
--
-- The handover indexes leave updated_at out: with it, no update of a job or project could stay heap-only.
--
-- Proven by supabase/tests/attention_pending_sets.sql.

-- One person's dispatches and answers, without the table: the only reads here that grow with a history, that person's own.
create index planning_dispatch_recipients_person_idx on public.planning_dispatch_recipients
  (employee_record_id, revision_id) include (organization_id, dispatch_id, id);
create index planning_dispatch_acks_person_idx on public.planning_dispatch_acknowledgements
  (employee_record_id, revision_id) include (organization_id, state);
-- The work that waits for its handover, not every finished job and project.
create index jobs_awaiting_handover_idx on public.jobs ((case
    when execution_state = 'execution_complete' or (execution_state is null and status = 'fertig') then organization_id
  end)) where execution_state = 'execution_complete' or (execution_state is null and status = 'fertig');
create index projects_awaiting_handover_idx on public.projects ((case
    when execution_state_override = 'execution_complete'
      or (execution_state_override is null and status_override = 'abgeschlossen') then organization_id
  end)) where execution_state_override = 'execution_complete'
    or (execution_state_override is null and status_override = 'abgeschlossen');
-- The defects nobody resolved, the vacations by their end, and the notices of the last weeks.
create index work_artifact_defect_details_open_due_idx on public.work_artifact_defect_details
  ((case when state <> 'resolved' then organization_id end), due_date) where state <> 'resolved';
create index vacation_requests_approved_end_idx on public.vacation_requests
  ((case when status = 'approved' then organization_id end), end_date) where status = 'approved';
create index vacation_requests_decided_idx on public.vacation_requests
  (employee_record_id, (greatest(decided_at, cancelled_at))) where status in ('approved', 'rejected', 'cancelled');
create index sickness_reports_changed_idx on public.sickness_reports (organization_id, updated_at);

create or replace function public.list_pending_dispatch_recipients(p_organization_id uuid, p_employee_record_id uuid)
returns table(revision_id uuid, dispatch_id uuid)
language plpgsql
stable
security invoker
set search_path = ''
set enable_seqscan = off
set jit = off
set plan_cache_mode = force_generic_plan
as $$
#variable_conflict use_column
begin
  return query
  with fact as (
    select recipient.revision_id, recipient.dispatch_id, recipient.id, null::boolean as settled
    from public.planning_dispatch_recipients recipient
    where recipient.employee_record_id = p_employee_record_id
      and recipient.organization_id is not distinct from p_organization_id
    union all
    select acknowledgement.revision_id, null, null, acknowledgement.state in ('acknowledged', 'carried_forward')
    from public.planning_dispatch_acknowledgements acknowledgement
    where acknowledgement.employee_record_id = p_employee_record_id
      and acknowledgement.organization_id is not distinct from p_organization_id
  ),
  -- Grouped, not joined: a join of two sets of unknown size may compare every pair. A person has one
  -- row per revision; only answers that all settle it take it out here.
  candidate as materialized (
    select fact.revision_id,
      (array_agg(fact.dispatch_id) filter (where fact.settled is null))[1] as dispatch_id,
      (array_agg(fact.id) filter (where fact.settled is null))[1] as id
    from fact
    group by fact.revision_id
    having bool_or(fact.settled is null) and bool_and(fact.settled) is not true
  )
  select candidate.revision_id, candidate.dispatch_id
  from candidate
  where exists (
      select 1 from public.planning_dispatches dispatch
      where dispatch.id = candidate.dispatch_id
        and dispatch.organization_id is not distinct from p_organization_id
        and dispatch.status = 'active'
        and dispatch.current_revision_id is not distinct from candidate.revision_id
      offset 0
    )
    and coalesce(
      (
        select acknowledgement.state::text
        from public.planning_dispatch_acknowledgements acknowledgement
        where acknowledgement.employee_record_id = p_employee_record_id
          and acknowledgement.revision_id = candidate.revision_id
          and acknowledgement.organization_id is not distinct from p_organization_id
        order by date_trunc('milliseconds', acknowledgement.created_at) desc, acknowledgement.id desc
        limit 1
      ),
      'none'
    ) not in ('acknowledged', 'carried_forward')
  order by candidate.id;
end;
$$;
revoke all on function public.list_pending_dispatch_recipients(uuid, uuid) from public, anon, authenticated;
grant execute on function public.list_pending_dispatch_recipients(uuid, uuid) to service_role;

create or replace function public.read_open_absences(p_organization_id uuid, p_today date)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
set enable_seqscan = off
set jit = off
set plan_cache_mode = force_generic_plan
as $$
begin
  return jsonb_build_object(
    'vacations', coalesce((
      select jsonb_agg(to_jsonb(request) order by request.start_date, request.id)
      from (
        select pending.* from public.vacation_requests pending
        where pending.organization_id = p_organization_id and pending.status = 'pending'
        union all
        select approved.* from public.vacation_requests approved
        where approved.status = 'approved'
          and case when approved.status = 'approved' then approved.organization_id end = p_organization_id
          and approved.end_date >= p_today
      ) request
    ), '[]'::jsonb),
    'leaverWindows', (
      with leaver as materialized (
        select record.id, record.exit_date
        from public.employee_records record
        where record.organization_id = p_organization_id and record.exit_date is not null
      ),
      ahead as materialized (
        select timed.id, (timed.start_at at time zone 'Europe/Berlin')::date as day
        from public.planning_occurrences timed
        where timed.time_kind = 'timed'
          and case when timed.time_kind = 'timed' then timed.organization_id end = p_organization_id
          and tstzrange(timed.start_at, timed.end_at) && tstzrange(now(), null)
          and timed.start_at > now()
          and timed.status = 'scheduled'
        union all
        select all_day.id, all_day.start_date
        from public.planning_occurrences all_day
        where all_day.time_kind = 'all_day'
          and case when all_day.time_kind = 'all_day' then all_day.organization_id end = p_organization_id
          and daterange(all_day.start_date, all_day.end_date_exclusive) && daterange(p_today, null)
          and all_day.start_date > p_today
          and all_day.status = 'scheduled'
      ),
      -- Both lists as arrays: one walk of the index, whatever the planner thinks of their sizes.
      planned as materialized (
        select assignment.employee_record_id, assignment.occurrence_id
        from public.planning_occurrence_assignments assignment
        where assignment.occurrence_id = any(array(select ahead.id from ahead))
          and assignment.employee_record_id = any(array(select leaver.id from leaver))
      )
      select coalesce(jsonb_agg(
        jsonb_build_object('employeeRecordId', leaver.id, 'from', greatest(leaver.exit_date + 1, p_today))
        order by leaver.id
      ), '[]'::jsonb)
      from leaver
      where exists (
        select 1 from planned join ahead on ahead.id = planned.occurrence_id
        where planned.employee_record_id = leaver.id and ahead.day > leaver.exit_date
      )
    )
  );
end;
$$;
revoke all on function public.read_open_absences(uuid, date) from public, anon, authenticated;
grant execute on function public.read_open_absences(uuid, date) to service_role;

create or replace function public.read_manager_attention_sets(p_organization_id uuid, p_limit integer)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
set enable_seqscan = off
set jit = off
set plan_cache_mode = force_generic_plan
as $$
begin
  return jsonb_build_object(
    'maintenance_lookahead_days', coalesce((
      select settings.maintenance_lookahead_days from public.organization_settings settings
      where settings.organization_id = p_organization_id
    ), 14),
    'requests', coalesce((
      select jsonb_agg(to_jsonb(open_request) order by open_request.received_at, open_request.id)
      from (
        select
          request.id, request.request_number, request.summary, request.status, request.urgency,
          request.assigned_to, request.received_at, request.callback_due_at,
          coalesce(request.callback_due_at < now(), false) as callback_overdue,
          exists (
            select 1 from public.organization_members member
            where member.organization_id = p_organization_id
              and member.user_id = request.assigned_to
              and member.role in ('admin', 'buero')
              -- A suspended or ended manager keeps the membership row but cannot act.
              -- The state itself, not p1_24_has_effective_access: what that wrapper calls is planned again for every person.
              and app_private.p1_24_effective_access_state(member.organization_id, member.user_id, now()) = 'active'
          ) as owner_is_manager
        from public.client_requests request
        where request.organization_id = p_organization_id
          and request.status in ('offen', 'in_klaerung')
        order by request.received_at, request.id
        limit p_limit + 1
      ) open_request
    ), '[]'::jsonb),
    'access_proposals', coalesce((
      select jsonb_agg(to_jsonb(open_proposal) order by open_proposal.proposed_at, open_proposal.id)
      from (
        select
          proposal.id, proposal.job_id, proposal.site_id, proposal.proposed_by, proposal.proposed_at
        from public.site_access_proposals proposal
        where proposal.organization_id = p_organization_id
          and proposal.status = 'open'
        order by proposal.proposed_at, proposal.id
        limit p_limit + 1
      ) open_proposal
    ), '[]'::jsonb),
    'overdue_jobs', coalesce((
      select jsonb_agg(to_jsonb(overdue_job) order by overdue_job.created_at, overdue_job.id)
      from (
        select
          job.id, job.job_number, job.title, job.project_id, job.created_at,
          timed.last_timed_end, all_day.last_all_day_end,
          (
            select case when project.organization_id = p_organization_id then project.project_number end
            from public.projects project
            where project.id = job.project_id
          ) as project_number
        from public.jobs job
        cross join lateral (
          select max(visit.end_at) filter (where visit.organization_id = p_organization_id) as last_timed_end
          from public.planning_occurrences visit
          where visit.job_id = job.id and visit.start_at is not null and visit.status = 'scheduled'
        ) timed
        cross join lateral (
          select max(visit.end_date_exclusive) filter (where visit.organization_id = p_organization_id)
            as last_all_day_end
          from public.planning_occurrences visit
          where visit.job_id = job.id and visit.start_date is not null and visit.status = 'scheduled'
        ) all_day
        where job.organization_id = p_organization_id
          and job.status in ('nicht_bearbeitet', 'in_bearbeitung')
          and job.execution_state is distinct from 'cancelled'
          and (timed.last_timed_end is not null or all_day.last_all_day_end is not null)
          -- No scheduled visit is still running or ahead.
          and coalesce(timed.last_timed_end <= now(), true)
          and coalesce(all_day.last_all_day_end <= (now() at time zone 'Europe/Berlin')::date, true)
        order by job.created_at, job.id
        limit p_limit + 1
      ) overdue_job
    ), '[]'::jsonb),
    'due_maintenance', app_private.maintenance_attention_candidates(p_organization_id, p_limit, 14),
    'configured_due_maintenance', app_private.maintenance_attention_candidates(
      p_organization_id, p_limit, coalesce((
        select settings.maintenance_lookahead_days from public.organization_settings settings
        where settings.organization_id = p_organization_id
      ), 14)
    ),
    'order_extras', coalesce((
      select jsonb_agg(to_jsonb(open_extra) order by open_extra.created_at, open_extra.id)
      from (
        select
          extra.id, extra.job_id, project.id as project_id, extra.price_status, extra.created_at,
          revision.title, job.job_number, job.title as job_title,
          project.project_number, project.name as project_name
        from public.order_extras extra
        join public.work_artifact_revisions revision
          on revision.id = extra.evidence_revision_id and revision.organization_id = p_organization_id
        left join public.jobs job on job.id = extra.job_id and job.organization_id = p_organization_id
        left join public.projects project
          on project.id = coalesce(extra.project_id, job.project_id) and project.organization_id = p_organization_id
        where extra.organization_id = p_organization_id
          and extra.decision <> 'declined'
          and extra.lead_state <> 'withdrawn'
          and extra.price_status in ('unpriced', 'disputed')
        order by extra.created_at, extra.id
        limit p_limit + 1
      ) open_extra
    ), '[]'::jsonb),
    -- Per visit its latest report, while it is teilweise or nicht möglich and
    -- nothing settled it; a report on no visit is a review of its own.
    'visit_reports', coalesce((
      select jsonb_agg(to_jsonb(open_report) order by open_report.created_at, open_report.id)
      from (
        select
          report.id, report.job_id, report.visit_id, report.outcome, report.open_point,
          report.not_possible_reason, report.note, report.captured_at, report.created_at,
          job.job_number, job.title as job_title, job.project_id,
          (
            select case when project.organization_id = p_organization_id then project.project_number end
            from public.projects project
            where project.id = job.project_id
          ) as project_number,
          profile.first_name as reporter_first_name, profile.last_name as reporter_last_name,
          case when report.maintenance_visit then (
            select plan.plan_number
            from public.maintenance_due_work due_work
            join public.maintenance_plans plan
              on plan.id = due_work.maintenance_plan_id and plan.organization_id = p_organization_id
            where due_work.organization_id = p_organization_id and due_work.job_id = job.id
              and due_work.status = 'visit_created'
            order by due_work.due_date, due_work.id
            limit 1
          ) end as plan_number
        from public.job_visit_reports report
        join public.jobs job on job.id = report.job_id and job.organization_id = p_organization_id
        left join public.profiles profile on profile.id = report.reported_by
        where report.organization_id = p_organization_id
          and report.outcome <> 'done'
          -- The visit's latest report by capture: a report sent late never replaces a newer one.
          -- Reports on no visit never group, so none hides another.
          and not exists (
            select 1 from public.job_visit_reports later
            where later.organization_id = p_organization_id and later.job_id = report.job_id
              and later.visit_id = report.visit_id
              and (later.captured_at, later.created_at, later.id) > (report.captured_at, report.created_at, report.id)
          )
          -- Open while any report of the visit is: a report that arrives late may interrupt
          -- work again after the office moved on from the one shown.
          and exists (
            select 1 from public.job_visit_reports pending
            where pending.organization_id = p_organization_id and pending.job_id = report.job_id
              and (pending.visit_id = report.visit_id or pending.id = report.id) and pending.outcome <> 'done'
              and case when pending.maintenance_visit then exists (
                  select 1 from public.maintenance_due_work due_work
                  where due_work.organization_id = p_organization_id and due_work.job_id = job.id
                    and due_work.status = 'visit_created'
                )
                else job.execution_version = pending.execution_version
                  and not exists (
                    select 1 from public.work_blockers parking
                    where parking.job_id = job.id and parking.organization_id is not distinct from p_organization_id
                      and parking.kind = 'parking' and parking.state = 'open'
                      and parking.created_at > pending.created_at
                  )
                  and not exists (
                    select 1 from public.planning_occurrences visit
                    where visit.job_id = job.id and visit.organization_id is not distinct from p_organization_id
                      and visit.status = 'scheduled' and visit.created_at > pending.created_at
                  )
                  -- A visit the office moved after the report, by the calendar, a batch or the
                  -- job form; a change of only its people settles nothing.
                  and not exists (
                    select 1 from public.planning_events moved
                    join public.planning_occurrences visit on visit.id = moved.occurrence_id
                      and visit.organization_id is not distinct from p_organization_id
                    where visit.job_id = job.id and moved.organization_id is not distinct from p_organization_id
                      and visit.status = 'scheduled' and moved.created_at > pending.created_at
                      and (moved.event_type = 'legacy_synced'
                        or (coalesce(moved.before_state ->> 'start_at', moved.before_state ->> 'startAt'),
                          coalesce(moved.before_state ->> 'end_at', moved.before_state ->> 'endAt'),
                          coalesce(moved.before_state ->> 'start_date', moved.before_state ->> 'startDate'),
                          coalesce(moved.before_state ->> 'end_date_exclusive', moved.before_state ->> 'endDateExclusive'))
                        is distinct from
                          (coalesce(moved.after_state ->> 'start_at', moved.after_state ->> 'startAt'),
                          coalesce(moved.after_state ->> 'end_at', moved.after_state ->> 'endAt'),
                          coalesce(moved.after_state ->> 'start_date', moved.after_state ->> 'startDate'),
                          coalesce(moved.after_state ->> 'end_date_exclusive', moved.after_state ->> 'endDateExclusive')))
                  )
              end
          )
        order by report.created_at, report.id
        limit p_limit + 1
      ) open_report
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.read_manager_attention_sets(uuid, integer) from public, anon, authenticated;
grant execute on function public.read_manager_attention_sets(uuid, integer) to service_role;

create or replace function public.read_office_attention_sets(p_organization_id uuid, p_user_id uuid, p_limit integer)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
set enable_seqscan = off
set jit = off
set plan_cache_mode = force_generic_plan
as $$
begin
  return public.read_manager_attention_sets(p_organization_id, p_limit) || pg_catalog.jsonb_build_object(
    'ai_approvals', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(pending) order by pending.expires_at, pending.id)
      from (
        select approval.id, approval.thread_id, approval.expires_at,
          item.body -> 'approval' ->> 'title' as title
        from public.ai_approvals approval
        join public.ai_thread_items item
          on item.thread_id = approval.thread_id and item.idempotency_key = approval.item_key
        where approval.organization_id = p_organization_id
          and approval.user_id = p_user_id
          and approval.status = 'pending'
          and approval.expires_at > now()
          and exists (
            select from public.ai_organization_settings setting
            where setting.organization_id = p_organization_id and setting.enabled
          )
        order by approval.expires_at, approval.id
        limit p_limit + 1
      ) pending
    ), '[]'::jsonb),
    'ai_memory_proposals', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(waiting) order by waiting.expires_at, waiting.id)
      from (
        select proposal.id, proposal.document, proposal.change, proposal.expires_at
        from public.ai_memory_proposals proposal
        where proposal.organization_id = p_organization_id and proposal.expires_at > now()
        order by proposal.expires_at, proposal.id
        limit p_limit + 1
      ) waiting
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.read_office_attention_sets(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.read_office_attention_sets(uuid, uuid, integer) to service_role;

create function public.read_attention_first_sets(
  p_organization_id uuid, p_user_id uuid, p_is_office boolean, p_today date,
  p_notices_from timestamptz, p_follow_ups_until timestamptz, p_limit integer
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
set enable_seqscan = off
set jit = off
set plan_cache_mode = force_generic_plan
as $$
declare
  v_record uuid;
  v_sets jsonb;
begin
  select record.id into v_record
  from public.employee_records record
  where record.user_id = p_user_id and record.organization_id is not distinct from p_organization_id;
  v_sets := jsonb_build_object(
    'own_record_id', v_record,
    'dispatch_recipients', coalesce((
      select jsonb_agg(jsonb_build_object('revision_id', waiting.revision_id, 'dispatch_id', waiting.dispatch_id) order by waiting.position)
      from (
        select recipient.revision_id, recipient.dispatch_id, recipient.ordinality as position
        from public.list_pending_dispatch_recipients(p_organization_id, v_record) with ordinality recipient
        limit p_limit + 1
      ) waiting
    ), '[]'::jsonb),
    'vacation_decisions', coalesce((
      select jsonb_agg(to_jsonb(waiting) order by waiting.id)
      from (
        select request.id, request.status, request.start_date, request.end_date, request.day_portion,
          request.decided_at, request.cancelled_at, request.decision_comment, request.cancellation_reason
        from public.vacation_requests request
        where request.employee_record_id = v_record
          and request.organization_id is not distinct from p_organization_id
          and request.status in ('approved', 'rejected', 'cancelled')
          and greatest(request.decided_at, request.cancelled_at) >= p_notices_from
        limit p_limit + 1
      ) waiting
    ), '[]'::jsonb),
    'sickness_reports', coalesce((
      select jsonb_agg(to_jsonb(waiting) order by waiting.updated_at desc, waiting.id)
      from (
        select report.id, report.employee_record_id, report.status, report.start_date, report.end_date, report.day_portion,
          report.reported_by, report.cancelled_by, report.cancelled_at, report.updated_at
        from public.sickness_reports report
        where report.organization_id = p_organization_id
          and report.updated_at >= p_notices_from
          and (p_is_office or report.employee_record_id = v_record)
        limit p_limit + 1
      ) waiting
    ), '[]'::jsonb),
    -- The organization's: which of them a field worker may see is row level security's answer to their own session.
    'artifacts', coalesce((
      select jsonb_agg(to_jsonb(waiting) order by waiting.updated_at desc, waiting.id desc)
      from (
        select artifact.id, artifact.job_id, artifact.project_id, artifact.status, artifact.kind,
          artifact.current_revision_id, artifact.version, artifact.updated_at
        from public.work_artifacts artifact
        where artifact.organization_id = p_organization_id
          and artifact.status in ('submitted', 'correction_requested')
        limit p_limit + 1
      ) waiting
    ), '[]'::jsonb),
    'due_defects', coalesce((
      select jsonb_agg(to_jsonb(waiting) order by waiting.revision_id)
      from (
        select defect.revision_id, defect.due_date, defect.severity, defect.state, defect.responsible_employee_record_id
        from public.work_artifact_defect_details defect
        where defect.state <> 'resolved'
          and case when defect.state <> 'resolved' then defect.organization_id end = p_organization_id
          and defect.due_date <= p_today
        limit p_limit + 1
      ) waiting
    ), '[]'::jsonb)
  );
  -- Beside the office, only a person somebody named can hold an approval, whatever the date or state of
  -- the entry. For anyone else approvals is null. lib/responsibilities/resolution.ts decides who holds one.
  if p_is_office
    or exists (
      select 1 from public.organization_responsibility_assignments assignment
      where assignment.employee_record_id = v_record
        and assignment.organization_id is not distinct from p_organization_id
    )
    or exists (
      select 1 from public.organization_responsibility_delegations delegation
      where delegation.substitute_employee_record_id = v_record
        and delegation.organization_id is not distinct from p_organization_id
    )
  then
    v_sets := v_sets || jsonb_build_object('approvals', jsonb_build_object(
      'time_entries_wait', exists (
        select 1 from public.time_entries waiting
        where waiting.organization_id = p_organization_id and waiting.status = 'pending'
      ),
      'time_corrections_wait', exists (
        select 1 from public.time_correction_requests waiting
        where waiting.organization_id = p_organization_id and waiting.status = 'submitted'
      ),
      'vacations_wait', exists (
        select 1 from public.vacation_requests waiting
        where waiting.organization_id = p_organization_id and waiting.status = 'pending'
      ),
      'handover_jobs', coalesce((
        select jsonb_agg(to_jsonb(waiting) order by waiting.updated_at, waiting.id)
        from (
          select job.id, job.job_number, job.title, job.execution_version, job.project_id, job.updated_at,
            job.actual_completion_date
          from public.jobs job
          where (job.execution_state = 'execution_complete' or (job.execution_state is null and job.status = 'fertig'))
            and case
              when job.execution_state = 'execution_complete' or (job.execution_state is null and job.status = 'fertig')
                then job.organization_id
            end = p_organization_id
          limit p_limit + 1
        ) waiting
      ), '[]'::jsonb),
      'handover_projects', coalesce((
        select jsonb_agg(to_jsonb(waiting) order by waiting.updated_at, waiting.id)
        from (
          select project.id, project.project_number, project.name, project.execution_version,
            project.execution_state_override, project.status_override, project.updated_at,
            coalesce((
              select jsonb_agg(jsonb_build_object('event_type', event.event_type, 'created_at', event.created_at))
              from public.work_execution_events event
              where event.project_id = project.id
                and event.organization_id is not distinct from p_organization_id
                and event.to_state = 'execution_complete'
            ), '[]'::jsonb) as work_execution_events
          from public.projects project
          where (project.execution_state_override = 'execution_complete'
              or (project.execution_state_override is null and project.status_override = 'abgeschlossen'))
            and case
              when project.execution_state_override = 'execution_complete'
                or (project.execution_state_override is null and project.status_override = 'abgeschlossen')
                then project.organization_id
            end = p_organization_id
          limit p_limit + 1
        ) waiting
      ), '[]'::jsonb),
      -- The states their jobs are in, each once: whether that completes the project is the caller's rule.
      'handover_candidates', coalesce((
        select jsonb_agg(to_jsonb(waiting) order by waiting.project_id)
        from (
          select candidate.project_id, (
            select jsonb_agg(distinct jsonb_build_object('execution_state', job.execution_state, 'status', job.status))
            from public.jobs job
            where job.project_id = candidate.project_id and job.organization_id is not distinct from p_organization_id
          ) as child_states
          from public.list_handover_candidate_projects(p_organization_id) candidate
          limit p_limit + 1
        ) waiting
      ), '[]'::jsonb)
    ));
  else
    v_sets := v_sets || jsonb_build_object('approvals', null);
  end if;
  if p_is_office then
    v_sets := v_sets || public.read_office_attention_sets(p_organization_id, p_user_id, p_limit) || jsonb_build_object(
      'open_absences', public.read_open_absences(p_organization_id, p_today),
      'change_requests_wait', exists (
        select 1 from public.entry_change_requests waiting
        where waiting.organization_id = p_organization_id and waiting.status = 'pending'
      ),
      'join_requests_wait', exists (
        select 1 from public.organization_join_requests waiting
        where waiting.organization_id = p_organization_id and waiting.status = 'pending'
      ),
      'dispatch_challenges', coalesce((
        select jsonb_agg(to_jsonb(waiting) order by waiting.created_at, waiting.id)
        from (
          select acknowledgement.id, acknowledgement.dispatch_id, acknowledgement.revision_id,
            acknowledgement.employee_record_id, acknowledgement.reason, acknowledgement.created_at
          from public.planning_dispatch_acknowledgements acknowledgement
          where acknowledgement.organization_id is not distinct from p_organization_id
            and acknowledgement.state = 'challenged'
            and acknowledgement.challenge_resolved_at is null
          limit p_limit + 1
        ) waiting
      ), '[]'::jsonb),
      'parking_reviews', coalesce((
        select jsonb_agg(to_jsonb(waiting) order by waiting.next_review_date, waiting.id)
        from (
          select blocker.id, blocker.job_id, blocker.project_id, blocker.instruction_item_id, blocker.kind,
            blocker.next_review_date, blocker.responsible_employee_record_id, blocker.version
          from public.work_blockers blocker
          where blocker.organization_id = p_organization_id
            and blocker.state = 'open'
            and blocker.next_review_date <= p_today
          limit p_limit + 1
        ) waiting
      ), '[]'::jsonb),
      'manager_user_ids', coalesce((
        select jsonb_agg(member.user_id)
        from public.organization_members member
        where member.organization_id = p_organization_id and member.role in ('admin', 'buero')
          -- A suspended manager cannot act, so the others see their follow-ups.
          and app_private.p1_24_effective_access_state(member.organization_id, member.user_id, now()) = 'active'
      ), '[]'::jsonb),
      'follow_ups', coalesce((
        select jsonb_agg(to_jsonb(waiting) order by waiting.due_at, waiting.id)
        from (
          select follow_up.id, follow_up.client_id, follow_up.title, follow_up.due_at, follow_up.owner_user_id
          from public.client_follow_ups follow_up
          where follow_up.organization_id = p_organization_id
            and follow_up.status = 'open'
            and follow_up.due_at <= p_follow_ups_until
          limit p_limit + 1
        ) waiting
      ), '[]'::jsonb),
      -- Per certification its earliest end and its warning time: whether that is a notice is the caller's rule.
      'certification_ends', coalesce((
        select jsonb_agg(jsonb_build_object(
          'valid_until', ending.valid_until, 'warning_days', definition.default_expiry_warning_days
        ))
        from (
          select held.capability_id, min(held.valid_until) as valid_until
          from public.employee_capabilities held
          where held.organization_id = p_organization_id
            and held.capability_kind = 'certification'
            and held.superseded_at is null
            and held.valid_until is not null
          group by held.capability_id
        ) ending
        join public.organization_capabilities definition
          on definition.id = ending.capability_id
          and definition.organization_id is not distinct from p_organization_id
      ), '[]'::jsonb)
    );
  end if;
  return v_sets;
end;
$$;
revoke all on function public.read_attention_first_sets(uuid, uuid, boolean, date, timestamptz, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.read_attention_first_sets(uuid, uuid, boolean, date, timestamptz, timestamptz, integer) to service_role;
