-- The field worker reports a visit from the phone as erledigt, teilweise or
-- nicht möglich (werk-flow/werkflow-planning#722, field sync kind
-- `job.visit_outcome`, decision record 0010).
--
-- * public.job_visit_reports keeps each report: who reported which outcome on
--   which job and visit, what is left or why the visit was not possible, and
--   the job's execution version the report left. A report is history: no
--   role updates or deletes one, and only the cascade of its job or
--   organization removes it.
-- * public.record_job_visit_outcome checks the actor, claims the operation id
--   with app_private.claim_write_attempt and calls
--   app_private.record_job_visit_outcome, the one step that rechecks the actor,
--   the assignment and the job's state under the job's lock and records the
--   report with its lifecycle step in the same call. `done` completes
--   execution through public.transition_work_execution, resuming interrupted
--   or unstarted work first; failing gates raise
--   `job_visit_completion_blocked` and name them in the error's detail.
--   `partial` and `not_possible` interrupt work in progress, with what is left
--   or the reason as the transition's reason; other work keeps its state.
-- * public.read_manager_attention_sets also returns the open „Besuch prüfen“
--   reports: per visit the latest report, when it is teilweise or nicht
--   möglich and not settled yet. A maintenance visit settles once no due
--   maintenance item waits on its job any more (E11's outcome or a missed
--   visit), any other job once its execution moved, it was parked, or a visit
--   of it was planned after the report.
--
-- Expand-only: a new table, two new functions, and one new key in the
-- office's attention sets, which the deployed build does not read.

create table public.job_visit_reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  job_id uuid not null,
  -- The scheduled visit of the job on the Berlin day of the report; null for an unscheduled job.
  visit_id uuid references public.planning_occurrences (id) on delete set null,
  operation_id uuid not null,
  reported_by uuid references auth.users (id) on delete set null,
  outcome text not null,
  open_point text,
  not_possible_reason text,
  note text,
  captured_at timestamptz not null,
  created_at timestamptz not null default now(),
  -- The job's execution version after the report: a later lifecycle step settles the review.
  execution_version bigint not null,
  maintenance_visit boolean not null,
  constraint job_visit_reports_id_organization_key unique (id, organization_id),
  constraint job_visit_reports_operation_key unique (organization_id, operation_id),
  constraint job_visit_reports_job_fk foreign key (job_id, organization_id)
    references public.jobs (id, organization_id) on delete cascade,
  constraint job_visit_reports_outcome_check check (coalesce(
    case outcome
      when 'done' then open_point is null and not_possible_reason is null and note is null
      when 'partial' then not_possible_reason is null and note is null
        and open_point = btrim(open_point) and length(open_point) between 3 and 1000
      when 'not_possible' then open_point is null
        and not_possible_reason in ('customer_absent', 'no_access', 'customer_declined', 'other')
        and (note is null or (note = btrim(note) and length(note) between 3 and 1000))
        and (not_possible_reason <> 'other' or note is not null)
    end, false)),
  constraint job_visit_reports_execution_version_check check (execution_version >= 0)
);

create index job_visit_reports_job_fk_idx on public.job_visit_reports (job_id, organization_id, created_at desc);
create index job_visit_reports_visit_fk_idx on public.job_visit_reports (visit_id) where visit_id is not null;
create index job_visit_reports_reported_by_fk_idx on public.job_visit_reports (reported_by);
create index job_visit_reports_open_idx on public.job_visit_reports (organization_id, created_at)
  where outcome <> 'done';

-- A session reads only the columns that signal a change, and only as Admin
-- or Büro of the organization: no field reader needs a report. The server
-- reads the rest.
alter table public.job_visit_reports enable row level security;
create policy "Managers can view visit reports" on public.job_visit_reports
  for select to authenticated
  using (organization_id in (select app_private.get_user_admin_or_manager_org_ids((select auth.uid()))));
revoke all on table public.job_visit_reports from public, anon, authenticated, service_role;
grant select (id, organization_id, job_id, created_at) on table public.job_visit_reports to authenticated;
grant select on table public.job_visit_reports to service_role;

-- A report is history: nothing rewrites or erases it, also for privileged
-- roles. Only its job's or organization's deletion removes it, and only the
-- deletion of its visit or reporter clears that reference.
create trigger guard_event_ledger_history before update or delete on public.job_visit_reports
  for each row execute function app_private.guard_event_ledger_history();

-- The visit stays inside the report's organization and job. A composite key
-- cannot clear only `visit_id` past the history guard, so a trigger checks it.
create function app_private.check_job_visit_report_visit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.visit_id is not null and not exists (
    select 1 from public.planning_occurrences visit
    where visit.id = new.visit_id and visit.organization_id = new.organization_id and visit.job_id = new.job_id
  ) then
    raise exception 'job_visit_report_visit_mismatch';
  end if;
  return new;
end;
$$;
revoke all on function app_private.check_job_visit_report_visit() from public, anon, authenticated, service_role;
create trigger check_job_visit_report_visit before insert on public.job_visit_reports
  for each row execute function app_private.check_job_visit_report_visit();

alter table public.job_visit_reports replica identity using index job_visit_reports_id_organization_key;
alter publication supabase_realtime add table public.job_visit_reports;
create trigger emit_realtime_deletion after delete on public.job_visit_reports
  for each row
  when (not coalesce(old.organization_id::text = any (pg_catalog.string_to_array(
    pg_catalog.current_setting('app.deleting_organization_ids', true), ',')), false))
  execute function app_private.emit_realtime_deletion();

-- The step behind the claim. It runs as its owner only to reach the lifecycle
-- entry point; it rechecks the actor itself, so a direct call skips only the
-- claim. Raises:
--   job_visit_invalid_input, job_visit_not_authorized, job_visit_job_not_found,
--   job_visit_job_closed (cancelled or finished before the report was captured),
--   job_visit_office_changed (cancelled or finished after it was captured),
--   job_visit_completion_blocked (detail: the failing gates of the snapshot, comma-separated),
--   and the lifecycle's own work_transition_* codes.
create function app_private.record_job_visit_outcome(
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
revoke all on function app_private.record_job_visit_outcome(
  uuid, uuid, uuid, uuid, text, text, text, text, timestamptz
) from public, anon, authenticated;
grant execute on function app_private.record_job_visit_outcome(
  uuid, uuid, uuid, uuid, text, text, text, text, timestamptz
) to service_role;

-- One operation id answers one report. A repeat of the same report by the
-- same person answers the stored report as replayed; another report, person
-- or organization under the id raises `attempt_changed`. A refused report
-- rolls its claim back, so a resend after the worker fixed a gate reports anew.
create function public.record_job_visit_outcome(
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
security invoker
set search_path to ''
as $$
declare
  v_first boolean;
  v_report public.job_visit_reports%rowtype;
begin
  if p_organization_id is null or p_actor_id is null or p_operation_id is null or p_job_id is null
    or p_captured_at is null
  then raise exception 'job_visit_invalid_input'; end if;
  if not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'job_visit_not_authorized';
  end if;

  v_first := app_private.claim_write_attempt(
    p_organization_id, p_actor_id, p_operation_id, 'record_job_visit_outcome',
    jsonb_build_object(
      'jobId', p_job_id,
      'outcome', p_outcome,
      'openPoint', p_open_point,
      'notPossibleReason', p_not_possible_reason,
      'note', p_note,
      'capturedAt', p_captured_at
    )
  );
  if not v_first then
    -- A replay is a fresh request: the person must still be on the job.
    if not exists (
      select 1 from public.job_assignments assignment
      where assignment.organization_id = p_organization_id and assignment.job_id = p_job_id
        and assignment.user_id = p_actor_id
    ) and exists (
      select 1 from public.jobs job where job.organization_id = p_organization_id and job.id = p_job_id
    ) then
      raise exception 'job_visit_not_authorized';
    end if;
    select * into v_report from public.job_visit_reports report
    where report.organization_id = p_organization_id and report.operation_id = p_operation_id;
    if not found then
      -- A report leaves only with its job: the resend of a deleted job's report finds no job.
      if not exists (
        select 1 from public.jobs job where job.organization_id = p_organization_id and job.id = p_job_id
      ) then
        raise exception 'job_visit_job_not_found';
      end if;
      raise exception 'attempt_changed';
    end if;
    return jsonb_build_object('reportId', v_report.id, 'executionVersion', v_report.execution_version, 'replayed', true);
  end if;

  return app_private.record_job_visit_outcome(
    p_organization_id, p_actor_id, p_operation_id, p_job_id, p_outcome,
    p_open_point, p_not_possible_reason, p_note, p_captured_at
  );
end;
$$;
revoke all on function public.record_job_visit_outcome(
  uuid, uuid, uuid, uuid, text, text, text, text, timestamptz
) from public, anon, authenticated;
grant execute on function public.record_job_visit_outcome(
  uuid, uuid, uuid, uuid, text, text, text, text, timestamptz
) to service_role;

-- The office's pending sets of 20271003120000 with the open visit reports.
-- read_office_attention_sets reads through this function, so a later change
-- of that one keeps this set.
create or replace function public.read_manager_attention_sets(p_organization_id uuid, p_limit integer)
returns jsonb
language sql
stable
security invoker
set search_path to ''
as $$
  select jsonb_build_object(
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
              and app_private.p1_24_has_effective_access(member.organization_id, member.user_id)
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
                    where parking.organization_id = p_organization_id and parking.job_id = job.id
                      and parking.kind = 'parking' and parking.state = 'open'
                      and parking.created_at > pending.created_at
                  )
                  and not exists (
                    select 1 from public.planning_occurrences visit
                    where visit.organization_id = p_organization_id and visit.job_id = job.id
                      and visit.status = 'scheduled' and visit.created_at > pending.created_at
                  )
                  -- A visit the office moved after the report, by the calendar, a batch or the
                  -- job form; a change of only its people settles nothing.
                  and not exists (
                    select 1 from public.planning_events moved
                    join public.planning_occurrences visit on visit.id = moved.occurrence_id
                      and visit.organization_id = p_organization_id
                    where moved.organization_id = p_organization_id and visit.job_id = job.id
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
$$;
revoke all on function public.read_manager_attention_sets(uuid, integer) from public, anon, authenticated;
grant execute on function public.read_manager_attention_sets(uuid, integer) to service_role;
