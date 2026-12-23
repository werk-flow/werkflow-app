-- list_job_entries_page and list_handover_candidate_projects read the work
-- they show, not the organization's history (werk-flow/werkflow-planning#1098).
--
-- The list materialized every job of the organization with its search text,
-- number parts and customer, for each section it was asked for. Now a section
-- reads its own rows from an index on the section, and only what the query
-- needs of them: the customer's name for a search or the customer sort, a
-- number's parts for the number sort, the assigned people for the page.
--
-- Counting the archive stays proportional to the archive, for a caller that
-- asks for it: the screen shows its number. Without a filter that count comes
-- from the index alone. An employee's archive starts from their own
-- assignments, and stays proportional to those.
--
-- Signature, result, owner, security and grants stay as before. The body moves
-- from SQL to PL/pgSQL for one reason: a SQL function plans its query on every
-- call, which took longer than running it. PL/pgSQL keeps the plan per
-- connection. JIT is off, because the planner's cost estimate for a jsonb of
-- unknown length would compile the query on every call.
--
-- The plan must not depend on statistics, which are young on a new stack and
-- after a bulk change. So each lookup leaves the planner one way to a row:
-- - `offset 0` keeps it a lookup per row, never a scan of the other side.
-- - `is not distinct from` checks the organization or the employee without
--   offering their indexes.
-- - The section indexes hold the organization and the section in one key.
-- - Sequential scans are off: a kept plan would go on scanning a table that
--   was small when the connection planned it.
--
-- Proven by supabase/tests/operational_list_pages.sql and hot_read_volume.sql.

-- With the organization and the state in separate columns, a planner without good statistics prices
-- every index of the organization the same and may walk its history; one key leaves no choice.
-- The functions below repeat the expressions; PostgreSQL uses an index only while both are the same.

-- A job outside a project, by organization and section. The included columns let a count skip the table;
-- the condition keeps a read that does not ask for the key from scanning them.
create index jobs_list_section_idx on public.jobs ((
  case when project_id is null then organization_id::text || case
    when status = 'geparkt' then 'parked'
    when coalesce(execution_state, case status when 'fertig' then 'execution_complete'::public.work_execution_state else 'not_started' end)
      in ('execution_complete', 'handed_over', 'cancelled') then 'archived'
    else 'active' end end
)) include (id, organization_id, project_id, status, execution_state) where (
  case when project_id is null then organization_id::text || case
    when status = 'geparkt' then 'parked'
    when coalesce(execution_state, case status when 'fertig' then 'execution_complete'::public.work_execution_state else 'not_started' end)
      in ('execution_complete', 'handed_over', 'cancelled') then 'archived'
    else 'active' end end
) is not null;

-- A project, by organization and the section its own columns decide, or 'by_jobs' when its jobs do.
create index projects_list_section_idx on public.projects ((
  organization_id::text || case
    when status_override = 'geparkt' then 'parked'
    when execution_state_override in ('execution_complete', 'handed_over', 'cancelled') then 'archived'
    when execution_state_override is not null then 'active'
    when status_override is null then 'by_jobs'
    when status_override = 'abgeschlossen' then 'archived'
    else 'active' end
));

-- An open project's organization, for the handover candidates: a handed-over project carries an
-- override and has no key. The body looks up each project's jobs; its join read every job as well.
create index projects_open_organization_idx on public.projects ((
  case when execution_state_override is null then organization_id end
)) include (id, organization_id, execution_state_override);

create or replace function public.list_handover_candidate_projects(
  p_organization_id uuid
) returns table (project_id uuid)
language sql stable security invoker set search_path = '' set enable_seqscan = off as $$
  select candidate.id
  from (
    select project.id
    from public.projects project
    where case when project.execution_state_override is null then project.organization_id end = p_organization_id
      and exists (
        select 1 from public.jobs job
        where job.project_id = project.id
          and job.organization_id is not distinct from p_organization_id
          and (
            job.execution_state in ('execution_complete', 'handed_over', 'cancelled')
            or (job.execution_state is null and job.status = 'fertig')
          )
        offset 0
      )
    -- Sorted outside: for the order alone the planner would walk every company's projects by id.
    offset 0
  ) candidate
  order by candidate.id
$$;

create or replace function public.list_job_entries_page(p_organization_id uuid, p_user_id uuid, p_is_manager boolean, p_queries jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET jit TO off
 SET plan_cache_mode TO force_generic_plan
 SET enable_seqscan TO off
AS $function$
begin return (
  with queries as materialized (
    select key section, coalesce(value->>'status','alle') status, coalesce(value->>'entryType','alle') entry_type,
      lower(coalesce(value->>'search','')) search,
      array(select jsonb_array_elements_text(value->'clientIds')) client_ids,
      array(select jsonb_array_elements_text(value->'employeeIds')) employee_ids,
      coalesce(value->>'dateFrom','') date_from, coalesce(value->>'dateTo','') date_to,
      coalesce((value->>'undated')::boolean,false) undated, coalesce((value->>'withClient')::boolean,false) with_client,
      value->>'sort' sort, value->>'direction'='asc' ascending, value->>'direction'<>'asc' descending,
      coalesce((value->>'enabled')::boolean,true) enabled,
      least(greatest(coalesce((value->>'pageSize')::int,50),1),100) page_size,
      greatest(coalesce((value->>'page')::bigint,1),1) page,
      -- Without a filter the total is the section's count. A key missing here counts as a filter: slower, never wrong.
      not value - array['page','pageSize','sort','direction','enabled'] <@ '{"search":"","status":"alle","entryType":"alle","clientIds":[],"employeeIds":[],"dateFrom":"","dateTo":"","undated":false,"withClient":false}' filtered
    from jsonb_each(p_queries)
  ), visible_jobs as not materialized (
    select j.*,
      case when j.project_id is null then j.organization_id::text || case
        when j.status = 'geparkt' then 'parked'
        when coalesce(j.execution_state, case j.status when 'fertig' then 'execution_complete'::public.work_execution_state else 'not_started' end)
          in ('execution_complete', 'handed_over', 'cancelled') then 'archived'
        else 'active' end end list_key,
      case when j.status = 'geparkt' then 'parked' else coalesce(j.execution_state::text,
        case j.status when 'nicht_bearbeitet' then 'not_started' when 'in_bearbeitung' then 'in_progress' else 'execution_complete' end) end unified_status
    from public.jobs j where j.organization_id is not distinct from p_organization_id
      and (p_is_manager or exists(select 1 from public.job_assignments a where a.job_id = j.id and a.user_id is not distinct from p_user_id and a.organization_id is not distinct from p_organization_id offset 0))
  ), organization_projects as not materialized (
    select p.*, own.section own_section, p.organization_id::text || own.section list_key
    from public.projects p
    cross join lateral (select case
      when p.status_override = 'geparkt' then 'parked'
      when p.execution_state_override in ('execution_complete', 'handed_over', 'cancelled') then 'archived'
      when p.execution_state_override is not null then 'active'
      when p.status_override is null then 'by_jobs'
      when p.status_override = 'abgeschlossen' then 'archived'
      else 'active' end section) own
    where p.organization_id is not distinct from p_organization_id
  )
  select coalesce(jsonb_object_agg(q.section, result.page),'{}')
  from queries q cross join lateral (
    -- An employee's archive starts from their own assignments: checking every archived job costs more.
    with own_jobs as materialized (
      select j.* from (select a.job_id from public.job_assignments a where a.user_id = p_user_id and a.organization_id is not distinct from p_organization_id offset 0) own
      cross join lateral (select * from visible_jobs j where j.id = own.job_id offset 0) j
      where not p_is_manager and q.section = 'archived'
    ), single_jobs as not materialized (
      select j.* from visible_jobs j
      where j.list_key = p_organization_id::text || q.section and (p_is_manager or q.section <> 'archived')
      union all
      select * from own_jobs where list_key = p_organization_id::text || q.section
    ), section_projects as not materialized (
      select p.*, null::uuid[] own_job_ids from unnest(array[q.section, 'by_jobs']) wanted(section)
      cross join lateral (select * from organization_projects o where o.list_key = p_organization_id::text || wanted.section offset 0) p
      where p_is_manager or q.section <> 'archived'
      union all
      select p.*, own.job_ids from (select project_id, array_agg(id) job_ids from own_jobs group by project_id) own
      cross join lateral (select * from organization_projects o where o.id = own.project_id offset 0) p
      where p.own_section in (q.section, 'by_jobs')
    ), project_entries as materialized (
      select p.id, 'project' kind, p.client_id, p.planned_start_date entry_date, p.created_at, p.project_number number,
        p.name title, p.description, concat_ws(' ',p.name,p.project_number,p.description) search_text,
        case when q.section = 'parked' then 'parked' else coalesce(p.execution_state_override::text,
          case effective.status when 'nicht_begonnen' then 'not_started' when 'in_bearbeitung' then 'in_progress' else 'execution_complete' end) end unified_status,
        case effective.status when 'nicht_begonnen' then 0 when 'in_bearbeitung' then 1 when 'abgeschlossen' then 2 else 3 end status_sort,
        -1 priority_sort, work.*
      from section_projects p
      cross join lateral (
        select count(*) total, count(*) filter(where j.status = 'fertig') completed,
          count(*) filter(where j.status = 'in_bearbeitung') in_progress, count(*) filter(where j.status = 'geparkt') parked,
          array_agg(j.id) job_ids,
          coalesce(bool_or(q.search <> '' and strpos(lower(concat_ws(' ',j.title,j.job_number,j.source_number,j.description,j.location)), q.search) > 0),false) job_found,
          coalesce(bool_or(j.client_id::text = any(q.client_ids)),false) job_of_client
        from (
          select * from visible_jobs j where j.project_id = p.id and (p_is_manager or q.section <> 'archived')
            -- A count alone needs a project's jobs only where they decide its section or whether the caller sees it.
            and (p.own_section = 'by_jobs' or not p_is_manager or q.enabled or q.filtered)
          union all
          select j.* from unnest(p.own_job_ids) own(job_id) cross join lateral (select * from visible_jobs j where j.id = own.job_id offset 0) j
        ) j
      ) work
      cross join lateral (select coalesce(p.status_override::text, case when work.total=0 then 'nicht_begonnen' when work.parked=work.total then 'geparkt' when work.completed=work.total then 'abgeschlossen' when work.completed>0 or work.in_progress>0 then 'in_bearbeitung' else 'nicht_begonnen' end) status) effective
      where (p.own_section <> 'by_jobs' or case effective.status when 'geparkt' then 'parked' when 'abgeschlossen' then 'archived' else 'active' end = q.section)
        and (p_is_manager or work.total > 0)
    ), counts as (
      select count(*) total, count(*) filter(where unified_status='not_started') not_started,
        count(*) filter(where unified_status='in_progress') in_progress, count(*) filter(where unified_status='interrupted') interrupted
      from (select j.unified_status from single_jobs j
        union all select unified_status from project_entries) entries
    ), matching as materialized (
      select e.*, client.name client_name
      from (
        select j.id, 'standalone-job' kind, j.client_id, j.planned_date entry_date, j.created_at, j.job_number number,
          j.title, j.description, concat_ws(' ',j.title,j.job_number,j.source_number,j.description,j.location) search_text, j.unified_status,
          case j.status when 'nicht_bearbeitet' then 0 when 'in_bearbeitung' then 1 when 'fertig' then 2 else 3 end status_sort,
          case j.priority when 'niedrig' then 0 when 'mittel' then 1 else 2 end priority_sort,
          0::bigint total, 0::bigint completed, 0::bigint in_progress, 0::bigint parked, array[j.id] job_ids, false job_found, false job_of_client
        from single_jobs j
        union all select * from project_entries
      ) e
      -- One lookup per entry, only when the query needs it. A plain join lets the planner walk every customer.
      cross join lateral (select case when q.search <> '' or q.sort = 'kunde' then
        (select c.name from public.clients c where c.id = e.client_id and c.organization_id is not distinct from p_organization_id) end name offset 0) client
      where (q.enabled or q.filtered)
        and (q.status = 'alle' or e.unified_status = q.status)
        and (q.entry_type = 'alle' or (q.entry_type = 'jobs' and e.kind = 'standalone-job') or (q.entry_type = 'projekte' and e.kind = 'project'))
        and (q.search = '' or e.job_found or strpos(lower(concat_ws(' ',e.search_text,client.name)), q.search) > 0)
        and (q.client_ids = '{}' or e.job_of_client or e.client_id::text = any(q.client_ids))
        and (q.employee_ids = '{}' or exists(select 1 from unnest(e.job_ids) assigned(job_id)
          cross join lateral (select a.user_id from public.job_assignments a where a.job_id = assigned.job_id and a.organization_id is not distinct from p_organization_id offset 0) a
          where a.user_id::text = any(q.employee_ids)))
        and (e.entry_date is null or q.date_from = '' or e.entry_date >= q.date_from::date)
        and (e.entry_date is null or q.date_to = '' or e.entry_date <= q.date_to::date)
        and (not q.undated or e.entry_date is null)
        and (not q.with_client or e.client_id is not null)
    ), page as (
      select * from (
        select e.id, e.kind, e.job_ids, e.total, e.completed, e.in_progress, e.parked, e.entry_date, e.created_at, e.status_sort, e.priority_sort,
          coalesce(e.number,'') number, coalesce(nullif(btrim(e.title),''),e.description,'') title, coalesce(e.client_name,'') client_name
        from matching e
      ) m where q.enabled order by
        case when q.sort='datum' and q.ascending then m.entry_date end asc nulls last,
        case when q.sort='datum' and q.descending then m.entry_date end desc nulls last,
        case when q.sort='nr' and q.ascending then m.number !~ '^[A-Z]+-[0-9]{4}-[0-9]+$' end asc,
        case when q.sort='nr' and q.ascending then substring(m.number from '^([A-Z]+)-[0-9]{4}-[0-9]+$') end asc,
        case when q.sort='nr' and q.ascending then substring(m.number from '^[A-Z]+-([0-9]{4})-[0-9]+$')::integer end asc,
        case when q.sort='nr' and q.ascending then substring(m.number from '^[A-Z]+-[0-9]{4}-([0-9]+)$')::numeric end asc,
        case when q.sort='nr' and q.descending then m.number !~ '^[A-Z]+-[0-9]{4}-[0-9]+$' end desc,
        case when q.sort='nr' and q.descending then substring(m.number from '^([A-Z]+)-[0-9]{4}-[0-9]+$') end desc,
        case when q.sort='nr' and q.descending then substring(m.number from '^[A-Z]+-([0-9]{4})-[0-9]+$')::integer end desc,
        case when q.sort='nr' and q.descending then substring(m.number from '^[A-Z]+-[0-9]{4}-([0-9]+)$')::numeric end desc,
        case when q.ascending then case q.sort when 'nr' then m.number when 'bezeichnung' then m.title when 'kunde' then m.client_name end end collate "de-DE-x-icu" asc,
        case when q.descending then case q.sort when 'nr' then m.number when 'bezeichnung' then m.title when 'kunde' then m.client_name end end collate "de-DE-x-icu" desc,
        case when q.ascending then case q.sort when 'status' then m.status_sort when 'prioritaet' then m.priority_sort end end asc,
        case when q.descending then case q.sort when 'status' then m.status_sort when 'prioritaet' then m.priority_sort end end desc,
        m.created_at desc, m.id
      limit q.page_size offset (q.page-1)*q.page_size
    )
    select jsonb_build_object(
      'sectionTotal', counts.total,
      'statusCounts', jsonb_build_object('alle',counts.total,'not_started',counts.not_started,'in_progress',counts.in_progress,'interrupted',counts.interrupted),
      'total', case when q.filtered then (select count(*) from matching) else counts.total end,
      'entries', (select coalesce(jsonb_agg(jsonb_build_object('id',id,'type',kind,'jobCount',total,'completedJobCount',completed,'inProgressJobCount',in_progress,'parkedJobCount',parked,
        'assignedUserIds',coalesce((select jsonb_agg(distinct a.user_id) from unnest(page.job_ids) assigned(job_id)
          cross join lateral (select a.user_id from public.job_assignments a where a.job_id = assigned.job_id and a.organization_id is not distinct from p_organization_id offset 0) a),'[]'))),'[]') from page)
    ) page from counts
  ) result
); end $function$;
