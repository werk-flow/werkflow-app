-- Only the current revision can have a due defect. Reports and defect details are
-- immutable history, and later changes can reopen a review. Keep just the keys
-- that still wait in private indexes, in the transaction that changes the work.
create table app_private.open_defects (
  revision_id uuid primary key references public.work_artifact_defect_details(revision_id) on delete cascade,
  organization_id uuid not null,
  due_date date not null
);
create index open_defects_due_idx on app_private.open_defects (organization_id, due_date);
create table app_private.open_visit_reviews (
  report_id uuid primary key references public.job_visit_reports(id) on delete cascade,
  organization_id uuid not null,
  job_id uuid not null,
  created_at timestamptz not null
);
create index open_visit_reviews_job_idx on app_private.open_visit_reviews (job_id);
create index open_visit_reviews_order_idx on app_private.open_visit_reviews (organization_id, created_at, report_id);
alter table app_private.open_defects enable row level security;
alter table app_private.open_visit_reviews enable row level security;
revoke all on app_private.open_defects, app_private.open_visit_reviews from public, anon, authenticated, service_role;
grant select on app_private.open_defects, app_private.open_visit_reviews to service_role;

-- The detail and the pointer to it can arrive in either order. The second
-- write sees both. A replacement or a void removes the old key.
create function app_private.index_due_defect() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_revision uuid;
begin
  if tg_table_name = 'work_artifacts' then
    if tg_op = 'UPDATE' then
      delete from app_private.open_defects where revision_id = old.current_revision_id and organization_id = old.organization_id;
    end if;
    v_revision := new.current_revision_id;
  else
    v_revision := new.revision_id;
  end if;
  insert into app_private.open_defects
  select defect.revision_id, defect.organization_id, defect.due_date
  from public.work_artifact_defect_details defect
  join public.work_artifacts artifact on artifact.current_revision_id = defect.revision_id
    and artifact.organization_id = defect.organization_id
  where defect.organization_id = new.organization_id and defect.revision_id = v_revision
    and artifact.status <> 'voided' and defect.state <> 'resolved' and defect.due_date is not null
  on conflict do nothing;
  return null;
end $$;
revoke all on function app_private.index_due_defect() from public, anon, authenticated, service_role;
create trigger index_due_defect after insert or update of current_revision_id, status on public.work_artifacts
  for each row when (new.kind = 'defect') execute function app_private.index_due_defect();
create trigger index_due_defect after insert on public.work_artifact_defect_details
  for each row execute function app_private.index_due_defect();
alter table public.work_artifacts enable always trigger index_due_defect;
alter table public.work_artifact_defect_details enable always trigger index_due_defect;
insert into app_private.open_defects
select defect.revision_id, defect.organization_id, defect.due_date
from public.work_artifact_defect_details defect
join public.work_artifacts artifact on artifact.current_revision_id = defect.revision_id
  and artifact.organization_id = defect.organization_id
where artifact.status <> 'voided' and defect.state <> 'resolved' and defect.due_date is not null;

-- Serialize changes from different tables for the same job. Reconsider only
-- that job. Removing a parking or cancelling a later visit can uncover a report.
create function app_private.index_visit_reviews(p_organization_id uuid, p_job_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if p_job_id is null then return; end if;
  -- The one-time backfill already holds the source tables against writes.
  -- Taking a transaction lock per historical job there can exhaust the lock pool.
  if pg_trigger_depth() > 0 then
    perform pg_advisory_xact_lock(hashtextextended('visit-review:' || p_job_id, 0));
  end if;
  delete from app_private.open_visit_reviews where job_id = p_job_id and organization_id = p_organization_id;
  insert into app_private.open_visit_reviews
  select id, p_organization_id, p_job_id, created_at
  from (
    -- Show the last capture, even if a different report reopened this visit.
    -- Reports without a visit are independent.
    select pending.id, pending.outcome, pending.created_at,
      row_number() over (visits order by pending.captured_at desc, pending.created_at desc, pending.id desc) as position,
      bool_or(pending.outcome <> 'done' and case when pending.maintenance_visit then exists (
        select 1 from public.maintenance_due_work due_work
        where due_work.organization_id = p_organization_id and due_work.job_id = job.id
          and due_work.status = 'visit_created'
      )
      else job.execution_version = pending.execution_version
        and not exists (
          select 1 from public.work_blockers parking
          where parking.job_id = job.id and parking.organization_id = p_organization_id
            and parking.kind = 'parking' and parking.state = 'open' and parking.created_at > pending.created_at
        )
        and not exists (
          select 1 from public.planning_occurrences visit
          where visit.job_id = job.id and visit.organization_id = p_organization_id
            and visit.status = 'scheduled' and visit.created_at > pending.created_at
        )
        and not exists (
          select 1 from public.planning_events moved
          join public.planning_occurrences visit on visit.id = moved.occurrence_id and visit.organization_id = p_organization_id
          where visit.job_id = job.id and moved.organization_id = p_organization_id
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
        ) end) over visits as waiting
    from public.job_visit_reports pending
    join public.jobs job on job.id = pending.job_id and job.organization_id = p_organization_id
    where pending.job_id = p_job_id and pending.organization_id = p_organization_id
    window visits as (partition by pending.visit_id, case when pending.visit_id is null then pending.id end)
  ) ranked
  where position = 1 and outcome <> 'done' and waiting;
end $$;
revoke all on function app_private.index_visit_reviews(uuid, uuid) from public, anon, authenticated, service_role;

create function app_private.refresh_visit_reviews() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_job uuid;
begin
  -- The report cascade removes the keys. Never lock each job on the way out.
  if tg_op <> 'INSERT' and old.organization_id::text = any (
    string_to_array(current_setting('app.deleting_organization_ids', true), ',')
  ) then return null; end if;
  if tg_table_name = 'jobs' then
    perform app_private.index_visit_reviews(new.organization_id, new.id);
  elsif tg_table_name = 'planning_events' then
    select job_id into v_job from public.planning_occurrences
    where id = new.occurrence_id and organization_id = new.organization_id;
    perform app_private.index_visit_reviews(new.organization_id, v_job);
  else
    if tg_op <> 'INSERT' and (tg_op = 'DELETE' or old.job_id is distinct from new.job_id) then
      perform app_private.index_visit_reviews(old.organization_id, old.job_id);
    end if;
    if tg_op <> 'DELETE' then
      perform app_private.index_visit_reviews(new.organization_id, new.job_id);
    end if;
  end if;
  return null;
end $$;
revoke all on function app_private.refresh_visit_reviews() from public, anon, authenticated, service_role;

create trigger refresh_visit_reviews after update of execution_version on public.jobs
  for each row when (old.execution_version is distinct from new.execution_version) execute function app_private.refresh_visit_reviews();
create trigger refresh_visit_reviews after insert or update of visit_id, created_at on public.job_visit_reports
  for each row execute function app_private.refresh_visit_reviews();
create trigger refresh_visit_reviews after insert or delete or update of job_id, status on public.maintenance_due_work
  for each row execute function app_private.refresh_visit_reviews();
create trigger refresh_visit_reviews after insert or delete or update of job_id, state, kind on public.work_blockers
  for each row execute function app_private.refresh_visit_reviews();
create trigger refresh_visit_reviews after insert or delete or update of job_id, status, created_at on public.planning_occurrences
  for each row execute function app_private.refresh_visit_reviews();
create trigger refresh_visit_reviews after insert on public.planning_events
  for each row execute function app_private.refresh_visit_reviews();
alter table public.jobs enable always trigger refresh_visit_reviews;
alter table public.job_visit_reports enable always trigger refresh_visit_reviews;
alter table public.maintenance_due_work enable always trigger refresh_visit_reviews;
alter table public.work_blockers enable always trigger refresh_visit_reviews;
alter table public.planning_occurrences enable always trigger refresh_visit_reviews;
alter table public.planning_events enable always trigger refresh_visit_reviews;
select app_private.index_visit_reviews(organization_id, job_id)
from (select distinct organization_id, job_id from public.job_visit_reports where outcome <> 'done') jobs;

create index order_extras_open_idx on public.order_extras (organization_id, created_at, id)
  where decision <> 'declined' and lead_state <> 'withdrawn' and price_status in ('unpriced', 'disputed');

-- Keep the service-only signatures and grants. Each set has its own error
-- boundary. JSON null fails validation even for the previous release. Never
-- turn a failed statement into [] or return the database error to a caller.
-- Log only the set and SQLSTATE. A cancelled statement (57014) bypasses
-- WHEN OTHERS and still fails the whole read.
-- The caller's identity and eligibility still have to succeed for the whole read.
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
declare
  v_maintenance_lookahead_days jsonb;
  v_requests jsonb;
  v_access_proposals jsonb;
  v_overdue_jobs jsonb;
  v_due_maintenance jsonb;
  v_configured_due_maintenance jsonb;
  v_order_extras jsonb;
  v_visit_reports jsonb;
begin
  begin
    v_maintenance_lookahead_days := to_jsonb(coalesce((
      select settings.maintenance_lookahead_days from public.organization_settings settings
      where settings.organization_id = p_organization_id
    ), 14));
  exception when others then
    raise warning 'attention set skipped: %, sqlstate %', 'maintenance_lookahead_days', sqlstate;
    v_maintenance_lookahead_days := null;
  end;
  begin
    v_requests := coalesce((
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
    ), '[]'::jsonb);
  exception when others then
    raise warning 'attention set skipped: %, sqlstate %', 'requests', sqlstate;
    v_requests := null;
  end;
  begin
    v_access_proposals := coalesce((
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
    ), '[]'::jsonb);
  exception when others then
    raise warning 'attention set skipped: %, sqlstate %', 'access_proposals', sqlstate;
    v_access_proposals := null;
  end;
  begin
    v_overdue_jobs := coalesce((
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
    ), '[]'::jsonb);
  exception when others then
    raise warning 'attention set skipped: %, sqlstate %', 'overdue_jobs', sqlstate;
    v_overdue_jobs := null;
  end;
  begin
    v_due_maintenance := to_jsonb(app_private.maintenance_attention_candidates(p_organization_id, p_limit, 14));
  exception when others then
    raise warning 'attention set skipped: %, sqlstate %', 'due_maintenance', sqlstate;
    v_due_maintenance := null;
  end;
  begin
    v_configured_due_maintenance := to_jsonb(app_private.maintenance_attention_candidates(
      p_organization_id, p_limit, coalesce((
        select settings.maintenance_lookahead_days from public.organization_settings settings
        where settings.organization_id = p_organization_id
      ), 14)
    ));
  exception when others then
    raise warning 'attention set skipped: %, sqlstate %', 'configured_due_maintenance', sqlstate;
    v_configured_due_maintenance := null;
  end;
  begin
    v_order_extras := coalesce((
      select jsonb_agg(to_jsonb(open_extra) order by open_extra.created_at, open_extra.id)
      from (
        select
          extra.id, extra.job_id, project.id as project_id, extra.price_status, extra.created_at,
          revision.title, job.job_number, job.title as job_title,
          project.project_number, project.name as project_name
        from (
          select * from public.order_extras
          where organization_id = p_organization_id and decision <> 'declined'
            and lead_state <> 'withdrawn' and price_status in ('unpriced', 'disputed')
          order by created_at, id limit p_limit + 1
        ) extra
        join public.work_artifact_revisions revision
          on revision.id = extra.evidence_revision_id and revision.organization_id is not distinct from p_organization_id
        left join public.jobs job on job.id = extra.job_id and job.organization_id is not distinct from p_organization_id
        left join public.projects project
          on project.id = coalesce(extra.project_id, job.project_id) and project.organization_id is not distinct from p_organization_id
        order by extra.created_at, extra.id
      ) open_extra
    ), '[]'::jsonb);
  exception when others then
    raise warning 'attention set skipped: %, sqlstate %', 'order_extras', sqlstate;
    v_order_extras := null;
  end;
  begin
    v_visit_reports := coalesce((
      select jsonb_agg(to_jsonb(open_report) order by open_report.created_at, open_report.id)
      from (
        select
          report.id, report.job_id, report.visit_id, report.outcome, report.open_point,
          report.not_possible_reason, report.note, report.captured_at, report.created_at,
          job.job_number, job.title as job_title, job.project_id,
          (
            select case when project.organization_id is not distinct from p_organization_id then project.project_number end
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
        from (
          select report_id from app_private.open_visit_reviews
          where organization_id = p_organization_id order by created_at, report_id limit p_limit + 1
        ) review
        join public.job_visit_reports report on report.id = review.report_id
          and report.organization_id is not distinct from p_organization_id
        join public.jobs job on job.id = report.job_id and job.organization_id is not distinct from p_organization_id
        left join public.profiles profile on profile.id = report.reported_by
        order by report.created_at, report.id
      ) open_report
    ), '[]'::jsonb);
  exception when others then
    raise warning 'attention set skipped: %, sqlstate %', 'visit_reports', sqlstate;
    v_visit_reports := null;
  end;
  return jsonb_build_object(
    'maintenance_lookahead_days', v_maintenance_lookahead_days,
    'requests', v_requests,
    'access_proposals', v_access_proposals,
    'overdue_jobs', v_overdue_jobs,
    'due_maintenance', v_due_maintenance,
    'configured_due_maintenance', v_configured_due_maintenance,
    'order_extras', v_order_extras,
    -- Per visit its latest report, while it is teilweise or nicht möglich and
    -- nothing settled it; a report on no visit is a review of its own.
    'visit_reports', v_visit_reports
  );
end;
$$;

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
declare
  v_ai_approvals jsonb;
  v_ai_memory_proposals jsonb;
  v_account_deletion_requests jsonb;
  v_field_sync_refusals jsonb;
begin
  begin
    v_ai_approvals := coalesce((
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
    ), '[]'::jsonb);
  exception when others then
    raise warning 'attention set skipped: %, sqlstate %', 'ai_approvals', sqlstate;
    v_ai_approvals := null;
  end;
  begin
    v_ai_memory_proposals := coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(waiting) order by waiting.expires_at, waiting.id)
      from (
        select proposal.id, proposal.document, proposal.change, proposal.expires_at
        from public.ai_memory_proposals proposal
        where proposal.organization_id = p_organization_id and proposal.expires_at > now()
        order by proposal.expires_at, proposal.id
        limit p_limit + 1
      ) waiting
    ), '[]'::jsonb);
  exception when others then
    raise warning 'attention set skipped: %, sqlstate %', 'ai_memory_proposals', sqlstate;
    v_ai_memory_proposals := null;
  end;
  begin
    v_account_deletion_requests := coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(waiting) order by waiting.requested_at, waiting.id)
      from (
        select request.id, request.user_id, request.requested_at, profile.first_name, profile.last_name
        from public.account_deletion_requests request
        join public.profiles profile on profile.id = request.user_id
        where request.organization_id = p_organization_id
          and app_private.p1_24_effective_access_state(p_organization_id, request.user_id) <> 'ended'
        order by request.requested_at, request.id
        limit p_limit + 1
      ) waiting
    ), '[]'::jsonb);
  exception when others then
    raise warning 'attention set skipped: %, sqlstate %', 'account_deletion_requests', sqlstate;
    v_account_deletion_requests := null;
  end;
  begin
    v_field_sync_refusals := coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(waiting) order by waiting.received_at, waiting.id)
      from (
        select refusal.id, refusal.kind, refusal.code, refusal.captured_at, refusal.received_at,
          profile.first_name, profile.last_name,
          job.id as job_id, job.job_number, job.title as job_title, project.id as project_id, project.project_number,
          refusal.kind like 'time.%'
            and public.decides_time_corrections(p_organization_id, p_user_id, refusal.user_id) as decides_corrections,
          correction.status as correction_status
        from (
          select open_refusal.*
          from public.field_sync_refusals open_refusal
          where open_refusal.settled_at is null
            and case when open_refusal.settled_at is null then open_refusal.organization_id end = p_organization_id
          order by open_refusal.received_at, open_refusal.id
          limit p_limit + 1
        ) refusal
        left join public.profiles profile on profile.id = refusal.user_id
        left join public.jobs job
          on job.id = refusal.job_id and job.organization_id is not distinct from p_organization_id
        left join public.projects project
          on project.id = job.project_id and project.organization_id is not distinct from p_organization_id
        left join lateral (
          select case when count(*) = 1 then min(candidate.status::text) end as status
          from (
            select request.status
            from public.time_correction_requests request
            join public.time_correction_request_revisions revision
              on revision.request_id = request.id and revision.revision = request.current_revision
            cross join lateral (
              select min((fact.value ->> 'timestamp')::timestamptz) as starts, max((fact.value ->> 'timestamp')::timestamptz) as ends
              from pg_catalog.jsonb_array_elements(revision.proposed_snapshot -> 'facts') fact
            ) proposed
            where refusal.kind = 'time.transition'
              and refusal.code in ('correction_required', 'outside_recording_window')
              and request.organization_id = p_organization_id
              and request.subject_employee_record_id = (
                select record.id from public.employee_records record
                where record.organization_id = p_organization_id and record.user_id = refusal.user_id
              )
              and request.created_at > refusal.received_at
              and request.requested_by = refusal.user_id
              -- A form takes minutes, the phone captures seconds.
              and pg_catalog.date_trunc('minute', refusal.captured_at)
                between pg_catalog.date_trunc('minute', proposed.starts) and proposed.ends
            -- The order serves the index by person and time, so what was filed before the refusal stays
            -- unread. A second match already means that none is named.
            order by request.created_at desc, request.id desc
            limit 2
          ) candidate
        ) correction on true
      ) waiting
    ), '[]'::jsonb);
  exception when others then
    raise warning 'attention set skipped: %, sqlstate %', 'field_sync_refusals', sqlstate;
    v_field_sync_refusals := null;
  end;
  return public.read_manager_attention_sets(p_organization_id, p_limit) || pg_catalog.jsonb_build_object(
    'ai_approvals', v_ai_approvals,
    'ai_memory_proposals', v_ai_memory_proposals,
    'account_deletion_requests', v_account_deletion_requests,
    'field_sync_refusals', v_field_sync_refusals
  );
end;
$$;

create or replace function public.read_attention_first_sets(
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
  v_dispatch_recipients jsonb;
  v_vacation_decisions jsonb;
  v_sickness_reports jsonb;
  v_artifacts jsonb;
  v_due_defects jsonb;
  v_time_entries_wait jsonb;
  v_time_corrections_wait jsonb;
  v_vacations_wait jsonb;
  v_handover_jobs jsonb;
  v_handover_projects jsonb;
  v_handover_candidates jsonb;
  v_open_absences jsonb;
  v_change_requests_wait jsonb;
  v_join_requests_wait jsonb;
  v_dispatch_challenges jsonb;
  v_parking_reviews jsonb;
  v_manager_user_ids jsonb;
  v_follow_ups jsonb;
  v_certification_ends jsonb;
  v_record uuid;
  v_sets jsonb;
begin
  select record.id into v_record
  from public.employee_records record
  where record.user_id = p_user_id and record.organization_id is not distinct from p_organization_id;
  begin
    v_dispatch_recipients := coalesce((
      select jsonb_agg(jsonb_build_object('revision_id', waiting.revision_id, 'dispatch_id', waiting.dispatch_id) order by waiting.position)
      from (
        select recipient.revision_id, recipient.dispatch_id, recipient.ordinality as position
        from public.list_pending_dispatch_recipients(p_organization_id, v_record) with ordinality recipient
        limit p_limit + 1
      ) waiting
    ), '[]'::jsonb);
  exception when others then
    raise warning 'attention set skipped: %, sqlstate %', 'dispatch_recipients', sqlstate;
    v_dispatch_recipients := null;
  end;
  begin
    v_vacation_decisions := coalesce((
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
    ), '[]'::jsonb);
  exception when others then
    raise warning 'attention set skipped: %, sqlstate %', 'vacation_decisions', sqlstate;
    v_vacation_decisions := null;
  end;
  begin
    v_sickness_reports := coalesce((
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
    ), '[]'::jsonb);
  exception when others then
    raise warning 'attention set skipped: %, sqlstate %', 'sickness_reports', sqlstate;
    v_sickness_reports := null;
  end;
  begin
    v_artifacts := coalesce((
      select jsonb_agg(to_jsonb(waiting) order by waiting.updated_at desc, waiting.id desc)
      from (
        select artifact.id, artifact.job_id, artifact.project_id, artifact.status, artifact.kind,
          artifact.current_revision_id, artifact.version, artifact.updated_at
        from public.work_artifacts artifact
        where artifact.organization_id = p_organization_id
          and artifact.status in ('submitted', 'correction_requested')
        limit p_limit + 1
      ) waiting
    ), '[]'::jsonb);
  exception when others then
    raise warning 'attention set skipped: %, sqlstate %', 'artifacts', sqlstate;
    v_artifacts := null;
  end;
  begin
    v_due_defects := coalesce((
      select jsonb_agg(to_jsonb(waiting) order by waiting.revision_id)
      from (
        select defect.revision_id, defect.due_date, defect.severity, defect.state, defect.responsible_employee_record_id
        from (
          select revision_id from app_private.open_defects
          where organization_id = p_organization_id and due_date <= p_today
          limit p_limit + 1
        ) due
        join public.work_artifact_defect_details defect on defect.revision_id = due.revision_id
          and defect.organization_id is not distinct from p_organization_id
      ) waiting
    ), '[]'::jsonb);
  exception when others then
    raise warning 'attention set skipped: %, sqlstate %', 'due_defects', sqlstate;
    v_due_defects := null;
  end;
  v_sets := jsonb_build_object(
    'own_record_id', v_record,
    'dispatch_recipients', v_dispatch_recipients,
    'vacation_decisions', v_vacation_decisions,
    'sickness_reports', v_sickness_reports,
    -- The organization's: which of them a field worker may see is row level security's answer to their own session.
    'artifacts', v_artifacts,
    'due_defects', v_due_defects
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
    begin
      v_time_entries_wait := to_jsonb(exists (
        select 1 from public.time_entries waiting
        where waiting.organization_id = p_organization_id and waiting.status = 'pending'
      ));
    exception when others then
      raise warning 'attention set skipped: %, sqlstate %', 'time_entries_wait', sqlstate;
      v_time_entries_wait := null;
    end;
    begin
      v_time_corrections_wait := to_jsonb(exists (
        select 1 from public.time_correction_requests waiting
        where waiting.organization_id = p_organization_id and waiting.status = 'submitted'
      ));
    exception when others then
      raise warning 'attention set skipped: %, sqlstate %', 'time_corrections_wait', sqlstate;
      v_time_corrections_wait := null;
    end;
    begin
      v_vacations_wait := to_jsonb(exists (
        select 1 from public.vacation_requests waiting
        where waiting.organization_id = p_organization_id and waiting.status = 'pending'
      ));
    exception when others then
      raise warning 'attention set skipped: %, sqlstate %', 'vacations_wait', sqlstate;
      v_vacations_wait := null;
    end;
    begin
      v_handover_jobs := coalesce((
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
      ), '[]'::jsonb);
    exception when others then
      raise warning 'attention set skipped: %, sqlstate %', 'handover_jobs', sqlstate;
      v_handover_jobs := null;
    end;
    begin
      v_handover_projects := coalesce((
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
      ), '[]'::jsonb);
    exception when others then
      raise warning 'attention set skipped: %, sqlstate %', 'handover_projects', sqlstate;
      v_handover_projects := null;
    end;
    begin
      v_handover_candidates := coalesce((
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
      ), '[]'::jsonb);
    exception when others then
      raise warning 'attention set skipped: %, sqlstate %', 'handover_candidates', sqlstate;
      v_handover_candidates := null;
    end;
    v_sets := v_sets || jsonb_build_object('approvals', jsonb_build_object(
      'time_entries_wait', v_time_entries_wait,
      'time_corrections_wait', v_time_corrections_wait,
      'vacations_wait', v_vacations_wait,
      'handover_jobs', v_handover_jobs,
      'handover_projects', v_handover_projects,
      -- The states their jobs are in, each once: whether that completes the project is the caller's rule.
      'handover_candidates', v_handover_candidates
    ));
  else
    v_sets := v_sets || jsonb_build_object('approvals', null);
  end if;
  if p_is_office then
    begin
      v_open_absences := to_jsonb(public.read_open_absences(p_organization_id, p_today));
    exception when others then
      raise warning 'attention set skipped: %, sqlstate %', 'open_absences', sqlstate;
      v_open_absences := null;
    end;
    begin
      v_change_requests_wait := to_jsonb(exists (
        select 1 from public.entry_change_requests waiting
        where waiting.organization_id = p_organization_id and waiting.status = 'pending'
      ));
    exception when others then
      raise warning 'attention set skipped: %, sqlstate %', 'change_requests_wait', sqlstate;
      v_change_requests_wait := null;
    end;
    begin
      v_join_requests_wait := to_jsonb(exists (
        select 1 from public.organization_join_requests waiting
        where waiting.organization_id = p_organization_id and waiting.status = 'pending'
      ));
    exception when others then
      raise warning 'attention set skipped: %, sqlstate %', 'join_requests_wait', sqlstate;
      v_join_requests_wait := null;
    end;
    begin
      v_dispatch_challenges := coalesce((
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
      ), '[]'::jsonb);
    exception when others then
      raise warning 'attention set skipped: %, sqlstate %', 'dispatch_challenges', sqlstate;
      v_dispatch_challenges := null;
    end;
    begin
      v_parking_reviews := coalesce((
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
      ), '[]'::jsonb);
    exception when others then
      raise warning 'attention set skipped: %, sqlstate %', 'parking_reviews', sqlstate;
      v_parking_reviews := null;
    end;
    begin
      v_manager_user_ids := coalesce((
        select jsonb_agg(member.user_id)
        from public.organization_members member
        where member.organization_id = p_organization_id and member.role in ('admin', 'buero')
          -- A suspended manager cannot act, so the others see their follow-ups.
          and app_private.p1_24_effective_access_state(member.organization_id, member.user_id, now()) = 'active'
      ), '[]'::jsonb);
    exception when others then
      raise warning 'attention set skipped: %, sqlstate %', 'manager_user_ids', sqlstate;
      v_manager_user_ids := null;
    end;
    begin
      v_follow_ups := coalesce((
        select jsonb_agg(to_jsonb(waiting) order by waiting.due_at, waiting.id)
        from (
          select follow_up.id, follow_up.client_id, follow_up.title, follow_up.due_at, follow_up.owner_user_id
          from public.client_follow_ups follow_up
          where follow_up.organization_id = p_organization_id
            and follow_up.status = 'open'
            and follow_up.due_at <= p_follow_ups_until
          limit p_limit + 1
        ) waiting
      ), '[]'::jsonb);
    exception when others then
      raise warning 'attention set skipped: %, sqlstate %', 'follow_ups', sqlstate;
      v_follow_ups := null;
    end;
    begin
      v_certification_ends := coalesce((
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
      ), '[]'::jsonb);
    exception when others then
      raise warning 'attention set skipped: %, sqlstate %', 'certification_ends', sqlstate;
      v_certification_ends := null;
    end;
    v_sets := v_sets || public.read_office_attention_sets(p_organization_id, p_user_id, p_limit) || jsonb_build_object(
      'open_absences', v_open_absences,
      'change_requests_wait', v_change_requests_wait,
      'join_requests_wait', v_join_requests_wait,
      'dispatch_challenges', v_dispatch_challenges,
      'parking_reviews', v_parking_reviews,
      'manager_user_ids', v_manager_user_ids,
      'follow_ups', v_follow_ups,
      -- Per certification its earliest end and its warning time: whether that is a notice is the caller's rule.
      'certification_ends', v_certification_ends
    );
  end if;
  return v_sets;
end;
$$;
