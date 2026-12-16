-- Two people change two visits of one job at the same moment. Each projection
-- read the other's visit as it was before, so cancelling both left the job
-- planned for a cancelled visit. The projection now locks the job first.
-- Only that lock is new.
create or replace function app_private.project_plan_onto_job(p_organization_id uuid, p_job_id uuid, p_actor_id uuid, p_employee_record_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_previous_marker text := current_setting('app.planning_projection_write', true);
  v_first record;
  v_planned_date date;
  v_planned_time time;
begin
  -- The later of two visit changes waits here, then reads the visits as the
  -- earlier one left them.
  perform 1 from public.jobs job
  where job.id = p_job_id and job.organization_id = p_organization_id
  for no key update;

  perform set_config('app.planning_projection_write', 'true', true);

  -- Every person with a login on a visit of the job is on the job's team.
  insert into public.job_assignments (job_id, user_id, assigned_by)
  select distinct p_job_id, employee.user_id, p_actor_id
  from public.employee_records employee
  where employee.id = any (coalesce(p_employee_record_ids, '{}'::uuid[]))
    and employee.organization_id = p_organization_id
    and employee.user_id is not null
  on conflict (job_id, user_id) do nothing;

  -- The job's schedule is its first scheduled visit, or empty without one.
  select occurrence.start_at, occurrence.start_date, occurrence.end_at
  into v_first
  from public.planning_occurrences occurrence
  where occurrence.organization_id = p_organization_id
    and occurrence.job_id = p_job_id
    and occurrence.status = 'scheduled'
  order by coalesce(occurrence.start_at, occurrence.start_date::timestamptz)
  limit 1;

  if found then
    v_planned_date := coalesce((v_first.start_at at time zone 'Europe/Berlin')::date, v_first.start_date);
    v_planned_time := (v_first.start_at at time zone 'Europe/Berlin')::time;
  end if;

  update public.jobs job
  set planned_date = v_planned_date,
      planned_time = v_planned_time,
      estimated_duration_minutes = case
        when v_first.start_at is null or v_first.end_at is null then job.estimated_duration_minutes
        else greatest(1, extract(epoch from (v_first.end_at - v_first.start_at))::integer / 60)
      end,
      updated_at = now()
  where job.id = p_job_id
    and job.organization_id = p_organization_id
    and (
      job.planned_date is distinct from v_planned_date
      or job.planned_time is distinct from v_planned_time
      or (
        v_first.start_at is not null and v_first.end_at is not null
        and job.estimated_duration_minutes is distinct from
          greatest(1, extract(epoch from (v_first.end_at - v_first.start_at))::integer / 60)
      )
    );

  perform set_config('app.planning_projection_write', coalesce(v_previous_marker, ''), true);
end;
$function$;
