-- Seek moves in either direction, including additions to jobs with no recorded time.
create index time_correction_applications_jobs_idx on public.time_correction_applications using gin
  ((coalesce(before_snapshot->'facts', '[]') || coalesce(applied_snapshot->'facts', '[]')) jsonb_path_ops);
create index time_correction_sources_org_revision_idx
  on public.time_correction_request_sources (organization_id, request_id, revision);

create function public.read_job_time_correction_applications(
  p_organization_id uuid, p_job_ids uuid[], p_user_ids uuid[] default null,
  p_from timestamptz default null, p_to timestamptz default null
) returns setof public.time_correction_applications
language sql stable security invoker set search_path = '' as $$
  with recursive hits as (
    select distinct a.id, a.request_id, a.revision, a.facts
    from (select distinct unnest(p_job_ids) as job_id) j
    join lateral (
      -- OFFSET 0 keeps the seeks by job, day and source from becoming scans of the whole organization.
      select id, organization_id, request_id, revision,
        coalesce(before_snapshot->'facts', '[]') || coalesce(applied_snapshot->'facts', '[]') as facts
      from public.time_correction_applications
      where (coalesce(before_snapshot->'facts', '[]') || coalesce(applied_snapshot->'facts', '[]'))
        @> jsonb_build_array(jsonb_build_object('jobId', j.job_id))
      offset 0
    ) a on a.organization_id = p_organization_id
  ), facts as (
    select h.request_id, h.revision, r.user_id, (f->>'timestamp')::timestamptz as instant, f->>'entryType' as kind
    from hits h cross join lateral jsonb_array_elements(h.facts) f
    join public.employee_records r on r.organization_id = p_organization_id
      and r.id = (f->>'employeeRecordId')::uuid and r.user_id = (f->>'userId')::uuid
    where (f->>'jobId')::uuid = any(p_job_ids)
  ), origins(request_id, revision, user_id) as (
    -- An edit of an edit can still run on the original live segment.
    select request_id, revision, user_id from facts
    union
    select a.request_id, a.revision, o.user_id from origins o
    join lateral (select * from public.time_correction_request_sources
      where request_id = o.request_id and revision = o.revision offset 0) s on s.organization_id = p_organization_id
    join public.time_correction_applications a on a.organization_id = s.organization_id and a.id = s.correction_application_id
  ), segments as (
    select t.employee_record_id, t.started_at, t.ended_at, null::uuid as corrected_user
    from public.time_segments t where t.organization_id = p_organization_id and t.job_id = any(p_job_ids)
    union all
    select t.employee_record_id, t.started_at, t.ended_at, o.user_id from origins o
    join lateral (select * from public.time_correction_request_sources
      where request_id = o.request_id and revision = o.revision offset 0) s on s.organization_id = p_organization_id
    join public.time_segments t on t.organization_id = s.organization_id and t.id = s.time_segment_id
  ), days(user_id, day) as (
    -- A legacy start belongs to just one day. Midnight ends close the preceding day.
    select user_id, ((instant - case when kind in ('clock_out','break_end') then interval '1 microsecond'
      else interval '0' end) at time zone 'Europe/Berlin')::date
    from (
      select user_id, instant, kind from facts
      union all
      select user_id, timestamp, entry_type from public.time_entries
      where organization_id = p_organization_id and job_id = any(p_job_ids)
        and status != 'rejected' and entry_type in ('clock_in','break_end')
    ) starts
    union
    select person, local_day::date from segments t
    join public.employee_records r on r.organization_id = p_organization_id and r.id = t.employee_record_id
    cross join lateral unnest(array[r.user_id, t.corrected_user]) person
    cross join lateral generate_series(
      date_trunc('day', greatest(t.started_at, p_from) at time zone 'Europe/Berlin'),
      (least(t.ended_at, coalesce(p_to, statement_timestamp())) - interval '1 microsecond') at time zone 'Europe/Berlin',
      interval '1 day') local_day
  ), windows as (
    select user_id, day::timestamp at time zone 'Europe/Berlin' as lo,
      (day+1)::timestamp at time zone 'Europe/Berlin' as hi
    from days where user_id is not null and (p_user_ids is null or user_id = any(p_user_ids))
  ), neighbours as (
    -- Include sources even when the before snapshot omitted the worker or the job.
    select s.request_id, s.revision from windows w
    cross join lateral (select id, organization_id from public.time_entries where organization_id = p_organization_id
      and user_id = w.user_id and timestamp between w.lo and w.hi and status != 'rejected' offset 0) e
    join lateral (select * from public.time_correction_request_sources where time_entry_id = e.id offset 0) s
      on s.organization_id = e.organization_id
    union all
    select s.request_id, s.revision from windows w
    join public.employee_records r on r.organization_id = p_organization_id and r.user_id = w.user_id
    cross join lateral (select id, organization_id from public.time_segments where organization_id = r.organization_id
      and employee_record_id = r.id and started_at < w.hi and (ended_at is null or ended_at > w.lo) offset 0) t
    join lateral (select * from public.time_correction_request_sources where time_segment_id = t.id offset 0) s
      on s.organization_id = t.organization_id
  ), seeds as (
    select id from hits
    union all
    select a.id from neighbours n join lateral (select * from public.time_correction_applications
      where request_id = n.request_id and revision = n.revision offset 0) a on a.organization_id = p_organization_id
    union all
    select span.application_id from windows w
    cross join lateral (select application_id from public.time_correction_application_spans
      where organization_id = p_organization_id and user_id = w.user_id
        and span && tstzrange(w.lo, w.hi, '[]') offset 0) span
  ), related(id) as (
    -- Earlier corrections identify the sources. Later ones suppress them, even on deletion.
    select id from seeds
    union
    select edge.id from related parent cross join lateral (
      select s.correction_application_id as id from public.time_correction_applications a
      join public.time_correction_request_sources s on s.organization_id = a.organization_id
        and (s.request_id, s.revision) = (a.request_id, a.revision)
      where a.organization_id = p_organization_id and a.id = parent.id and s.correction_application_id is not null
      union all
      select a.id from public.time_correction_request_sources s
      join public.time_correction_applications a on a.organization_id = s.organization_id
        and (a.request_id, a.revision) = (s.request_id, s.revision)
      where s.organization_id = p_organization_id and s.correction_application_id = parent.id
    ) edge
  )
  select a.* from related candidate
  join lateral (select * from public.time_correction_applications where id = candidate.id offset 0) a
    on a.organization_id = p_organization_id
  -- The job window covers all history. Seek this application's spans before testing that window.
  where exists (
    select from (select * from public.time_correction_application_spans where application_id = a.id offset 0) span
    where span.organization_id = a.organization_id and (p_user_ids is null or span.user_id = any(p_user_ids))
      and span.span && tstzrange(p_from, p_to, '[]'));
$$;
revoke all on function public.read_job_time_correction_applications(uuid,uuid[],uuid[],timestamptz,timestamptz)
  from public, anon, authenticated;
grant execute on function public.read_job_time_correction_applications(uuid,uuid[],uuid[],timestamptz,timestamptz)
  to service_role;
