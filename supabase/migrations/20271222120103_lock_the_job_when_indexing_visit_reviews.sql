-- A visit move refreshes reviews before projecting the plan onto the job.
-- A work start already holds the job when it refreshes reviews. Use the same
-- row lock for both so neither waits for a second lock held by the other.
create or replace function app_private.index_visit_reviews(p_organization_id uuid, p_job_id uuid) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if p_job_id is null then return; end if;
  -- The one-time backfill already holds the source tables against writes.
  -- Taking a transaction lock per historical job there can exhaust the lock pool.
  if pg_trigger_depth() > 0 then
    perform 1 from public.jobs job
    where job.id = p_job_id and job.organization_id = p_organization_id
    for no key update;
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
