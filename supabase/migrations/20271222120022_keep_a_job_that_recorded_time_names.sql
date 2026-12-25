-- A job that recorded time names is not deleted. Work events kept such a job
-- so far, but only an inserted time entry or segment writes one. An approved
-- Zeitkorrektur stores its times in its own snapshot, and a change of an entry's
-- job updates a row, so neither left an event. After the deletion the time
-- belonged to no job: it was missing from every job's hours and from billing.
--
-- 1. prevent_historic_work_delete also refuses a job that is named by a time
--    entry, by the times of an approved correction, or by the current revision
--    of a request that still waits for its decision. Every approved correction
--    counts, also one a later correction replaced: which ones are in force is
--    worked out in TypeScript, and a kept job loses no time.
-- 2. A correction names its job in JSON, without a foreign key, so filing one
--    did not hold the job against a deletion at the same moment. A new revision
--    now locks its jobs as a foreign key would. A deletion waits for it and then
--    sees it; a revision that comes second finds the job gone and is refused.
--    A job that no longer exists stays allowed if the time being corrected names
--    it, so such a day can still be corrected. A job of another organization is
--    refused, also if that time names it.
--
-- Expand-only: the same trigger function, otherwise as in
-- 20271003125000_record_the_charging_basis_of_work_without_an_offer.sql, and one new trigger.

create or replace function app_private.prevent_historic_work_delete()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if pg_trigger_depth() > 1 and old.organization_id::text = any (
    string_to_array(current_setting('app.deleting_organization_ids', true), ',')
  ) then return old; end if;

  if tg_table_name = 'jobs' and (
    exists (select 1 from public.work_execution_events event where event.job_id = old.id)
    or exists (select 1 from public.work_blockers blocker where blocker.job_id = old.id)
    or exists (select 1 from public.work_dependencies dependency
      where dependency.dependent_job_id = old.id or dependency.predecessor_job_id = old.id)
    or exists (select 1 from public.work_artifacts artifact where artifact.job_id = old.id)
    or exists (select 1 from public.work_request_entries entry where entry.job_id = old.id)
    or exists (select 1 from public.work_leads lead where lead.job_id = old.id)
    or exists (select 1 from public.orders work_order where work_order.job_id = old.id)
    or exists (select 1 from public.work_charging_bases basis where basis.job_id = old.id)
    or exists (select 1 from public.time_entries entry where entry.job_id = old.id)
    -- One statement reads both, so an approval that commits meanwhile is seen as one or the other.
    or exists (
      select 1
      from public.time_correction_applications application
      cross join lateral jsonb_array_elements(application.applied_snapshot -> 'facts') fact
      where application.organization_id = old.organization_id
        and (fact ->> 'jobId')::uuid = old.id
    )
    or exists (
      select 1
      from public.time_correction_requests request
      join public.time_correction_request_revisions revision
        on revision.request_id = request.id and revision.revision = request.current_revision
      cross join lateral jsonb_array_elements(revision.proposed_snapshot -> 'facts') fact
      where request.organization_id = old.organization_id
        and request.status in ('submitted', 'clarification_required')
        and (fact ->> 'jobId')::uuid = old.id
    )
  ) then raise exception 'work_with_history_cannot_be_deleted'; end if;

  if tg_table_name = 'projects' and (
    exists (select 1 from public.work_execution_events event where event.project_id = old.id)
    or exists (select 1 from public.work_blockers blocker where blocker.project_id = old.id)
    or exists (select 1 from public.work_dependencies dependency
      where dependency.dependent_project_id = old.id or dependency.predecessor_project_id = old.id)
    or exists (select 1 from public.work_artifacts artifact where artifact.project_id = old.id)
    or exists (select 1 from public.work_request_entries entry where entry.project_id = old.id)
    or exists (select 1 from public.work_leads lead where lead.project_id = old.id)
    or exists (select 1 from public.orders work_order where work_order.project_id = old.id)
    or exists (select 1 from public.work_charging_bases basis where basis.project_id = old.id)
  ) then raise exception 'work_with_history_cannot_be_deleted'; end if;
  return old;
end;
$$;

create function app_private.hold_time_correction_jobs()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_named uuid[] := array(
    select distinct (fact ->> 'jobId')::uuid
    from jsonb_array_elements(new.proposed_snapshot -> 'facts') fact
    where fact ->> 'jobId' is not null
  );
  v_held uuid[];
begin
  v_held := array(
    select job.id from public.jobs job
    where job.organization_id = new.organization_id and job.id = any(v_named)
    order by job.id
    for key share
  );
  if exists (
    select 1 from unnest(v_named) named(job_id)
    where named.job_id <> all(v_held)
      and (
        exists (select 1 from public.jobs job where job.id = named.job_id)
        or not exists (
          select 1 from jsonb_array_elements(new.before_snapshot -> 'facts') fact
          where (fact ->> 'jobId')::uuid = named.job_id
        )
      )
  ) then raise exception 'time_correction_stale_source'; end if;
  return new;
end;
$$;

revoke all on function app_private.hold_time_correction_jobs()
  from public, anon, authenticated, service_role;

create trigger hold_time_correction_jobs
before insert on public.time_correction_request_revisions
for each row execute function app_private.hold_time_correction_jobs();
