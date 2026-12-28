-- A move writes its event before locking the job. A start already holds
-- the job when it changes the execution version. Take the per-job review
-- lock only after both paths have taken their business row locks.
-- Replace all six triggers in the migration transaction. The previous app
-- reads Aufgaben in a separate transaction and sees the same committed set.
-- The runner's implicit transaction needs LOCK inside a block. Once we
-- hold visits, never wait on a writer that might need a visit next.
do $$
begin
  lock table public.planning_occurrences in access exclusive mode;
  lock table public.jobs, public.job_visit_reports, public.maintenance_due_work,
    public.work_blockers, public.planning_events in access exclusive mode nowait;
end;
$$;

-- @destructive: after release 1481a597e3ceedeac1512d8250f46d936048b871: replace the same jobs events atomically at commit
drop trigger refresh_visit_reviews on public.jobs;
create constraint trigger refresh_visit_reviews after update of execution_version on public.jobs
  deferrable initially deferred
  for each row when (old.execution_version is distinct from new.execution_version) execute function app_private.refresh_visit_reviews();
alter table public.jobs enable always trigger refresh_visit_reviews;

-- @destructive: after release 1481a597e3ceedeac1512d8250f46d936048b871: replace the same job_visit_reports events atomically at commit
drop trigger refresh_visit_reviews on public.job_visit_reports;
create constraint trigger refresh_visit_reviews after insert or update of visit_id, created_at on public.job_visit_reports
  deferrable initially deferred
  for each row execute function app_private.refresh_visit_reviews();
alter table public.job_visit_reports enable always trigger refresh_visit_reviews;

-- @destructive: after release 1481a597e3ceedeac1512d8250f46d936048b871: replace the same maintenance_due_work events atomically at commit
drop trigger refresh_visit_reviews on public.maintenance_due_work;
create constraint trigger refresh_visit_reviews after insert or delete or update of job_id, status on public.maintenance_due_work
  deferrable initially deferred
  for each row execute function app_private.refresh_visit_reviews();
alter table public.maintenance_due_work enable always trigger refresh_visit_reviews;

-- @destructive: after release 1481a597e3ceedeac1512d8250f46d936048b871: replace the same work_blockers events atomically at commit
drop trigger refresh_visit_reviews on public.work_blockers;
create constraint trigger refresh_visit_reviews after insert or delete or update of job_id, state, kind on public.work_blockers
  deferrable initially deferred
  for each row execute function app_private.refresh_visit_reviews();
alter table public.work_blockers enable always trigger refresh_visit_reviews;

-- @destructive: after release 1481a597e3ceedeac1512d8250f46d936048b871: replace the same planning_occurrences events atomically at commit
drop trigger refresh_visit_reviews on public.planning_occurrences;
create constraint trigger refresh_visit_reviews after insert or delete or update of job_id, status, created_at on public.planning_occurrences
  deferrable initially deferred
  for each row execute function app_private.refresh_visit_reviews();
alter table public.planning_occurrences enable always trigger refresh_visit_reviews;

-- @destructive: after release 1481a597e3ceedeac1512d8250f46d936048b871: replace the same planning_events events atomically at commit
drop trigger refresh_visit_reviews on public.planning_events;
create constraint trigger refresh_visit_reviews after insert on public.planning_events
  deferrable initially deferred
  for each row execute function app_private.refresh_visit_reviews();
alter table public.planning_events enable always trigger refresh_visit_reviews;
