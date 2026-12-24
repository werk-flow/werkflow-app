-- The job picker at clock-in and the customer search stop reading what they do not show
-- (werk-flow/werkflow-planning#1217). Signatures, results, order, owners, security and grants stay.
--
-- 1. search_clock_job_options built every job of the organization with its project, its customer, the
--    caller's assignment and visit, and only then dropped the finished ones. Now it starts from the open
--    jobs (jobs_open_organization_created_idx) and looks the rest up per open job: the caller's
--    assignment, the job's own visits, and the names only for a search or a row it returns. A visit is
--    found through its job, because no index knows which visits of a person are still to come.
--    An employee's visits are read for their own jobs only.
--
--    The plan must not depend on statistics, which are young on a new stack and after an import:
--    - `offset 0` keeps a lookup per row, never a scan of the other side.
--    - `is not distinct from` checks the organization or the person without offering an index that
--      would walk the company's or the person's past.
--    - Sequential scans are off, and so is JIT, whose cost estimate would compile a short query.
--
-- 2. The customer list and the header search compared the phone digits of every customer and contact,
--    also when somebody searched for a name. The digits rule is a function call per row, and it cost
--    more than the search itself. Now the search is judged once: it can match a phone number only if it
--    matches itself. The list also takes the matched Objekte of the customers it shows once, instead of
--    walking every matched Objekt of the organization twice per customer.
--
--    A "contains" search still reads each customer, contact and Objekt of the organization once.
--
-- Proven by supabase/tests/entity_option_search.sql, global_search_matches.sql, client_site_roles.sql
-- and hot_read_volume.sql.

create or replace function public.search_clock_job_options(
  p_organization_id uuid,
  p_user_id uuid,
  p_is_manager boolean,
  p_today date,
  p_day_start timestamptz,
  p_day_end timestamptz,
  p_search text default '',
  p_limit integer default 50,
  p_selected_id uuid default null
) returns jsonb language sql stable security invoker set search_path = '' set jit = off set enable_seqscan = off as $$
  with caller as materialized (
    select record.id as record_id from public.employee_records record
    where record.user_id = p_user_id and record.organization_id is not distinct from p_organization_id
  ), visible as not materialized (
    -- Read twice, each time from an index: the open jobs, and the selected job in whatever state.
    select job.id, job.organization_id, job.title, job.description, job.job_number, job.status, job.project_id,
      job.client_id, visit.today as planned_today, visit.next_date,
      case
        when mine.own and coalesce(job.execution_state::text, case when job.status = 'in_bearbeitung' then 'in_progress' end)
          = 'in_progress' then 'in_progress'
        when visit.today then 'today'
        when visit.next_date is not null then 'upcoming'
        when mine.own then 'own'
        else 'other'
      end as picker_group
    from public.jobs job
    cross join lateral (
      select exists (
        select 1 from public.job_assignments assignment
        where assignment.job_id = job.id
          and assignment.user_id is not distinct from p_user_id
          and assignment.organization_id is not distinct from p_organization_id
        offset 0
      ) as own offset 0
    ) mine
    cross join lateral (
      -- The caller's scheduled visits of this job from today on: whether one falls on
      -- today's Berlin date, and the Berlin date of the first one after it.
      select
        coalesce(bool_or(
          (occurrence.time_kind = 'timed' and occurrence.start_at < p_day_end and occurrence.end_at > p_day_start)
          or (occurrence.time_kind = 'all_day' and occurrence.start_date <= p_today and occurrence.end_date_exclusive > p_today)
        ), false) as today,
        min(
          case when occurrence.time_kind = 'timed'
            then (occurrence.start_at at time zone 'Europe/Berlin')::date
            else occurrence.start_date
          end
        ) filter (where
          (occurrence.time_kind = 'timed' and occurrence.start_at >= p_day_end)
          or (occurrence.time_kind = 'all_day' and occurrence.start_date > p_today)
        ) as next_date
      from public.planning_occurrences occurrence
      where (coalesce(p_is_manager, false) or mine.own)
        and occurrence.job_id = job.id
        and occurrence.organization_id is not distinct from p_organization_id
        and occurrence.entry_kind = 'job_visit'
        and occurrence.status = 'scheduled'
        and (
          (occurrence.time_kind = 'timed' and occurrence.end_at > p_day_start)
          or (occurrence.time_kind = 'all_day' and occurrence.end_date_exclusive > p_today)
        )
        and exists (
          select 1 from public.planning_occurrence_assignments assignment
          where assignment.occurrence_id = occurrence.id
            and assignment.employee_record_id = (select record_id from caller)
            and assignment.organization_id is not distinct from p_organization_id
          offset 0
        )
    ) visit
    where job.organization_id is not distinct from p_organization_id
      and (coalesce(p_is_manager, false) or mine.own)
  ), matching as materialized (
    select visible.*,
      case picker_group
        when 'in_progress' then 0 when 'today' then 1 when 'upcoming' then 2 when 'own' then 3 else 4
      end as picker_rank
    from visible
    where organization_id = p_organization_id
      and status in ('nicht_bearbeitet', 'in_bearbeitung')
      and case when coalesce(p_search, '') = '' then true else
        strpos(lower(concat_ws(' ', title, description, job_number,
          (select project.name from public.projects project
            where project.id = visible.project_id and project.organization_id is not distinct from p_organization_id),
          (select client.name from public.clients client
            where client.id = visible.client_id and client.organization_id is not distinct from p_organization_id)
        )), lower(p_search)) > 0
      end
  ), page as (
    select * from matching
    order by picker_rank, case when picker_group = 'upcoming' then next_date end nulls last, title, id
    limit least(greatest(coalesce(p_limit, 50), 1), 1000) + 1
  ), choices as (
    select * from page
    order by picker_rank, case when picker_group = 'upcoming' then next_date end nulls last, title, id
    limit least(greatest(coalesce(p_limit, 50), 1), 1000)
  ), shown as (
    select entry.*, jsonb_build_object(
      'id', entry.id, 'title', entry.title, 'description', entry.description, 'jobNumber', entry.job_number, 'status', entry.status,
      'projectName', (select project.name from public.projects project
        where project.id = entry.project_id and project.organization_id is not distinct from p_organization_id),
      'clientName', (select client.name from public.clients client
        where client.id = entry.client_id and client.organization_id is not distinct from p_organization_id),
      'plannedToday', entry.planned_today, 'group', entry.picker_group, 'nextVisitDate', entry.next_date) as item
    from (
      select true as listed, choices.* from choices
      union all
      select false, visible.*, null from visible where id = p_selected_id
    ) entry
  ) select jsonb_build_object(
    'options', coalesce((select jsonb_agg(item
      order by picker_rank, case when picker_group = 'upcoming' then next_date end nulls last, title, id)
      from shown where listed), '[]'),
    'hasMore', (select count(*) > least(greatest(coalesce(p_limit, 50), 1), 1000) from page),
    'selected', (select item from shown where not listed)
  );
$$;

create or replace function app_private.customer_search_contacts(p_organization_id uuid, p_search text)
returns table (id uuid, client_id uuid)
language sql
stable
set search_path to ''
as $$
  with search as materialized (
    select app_private.phone_matches_search(p_search, p_search) as names_a_phone
  )
  select contact.id, contact.client_id from public.client_contacts contact
  where coalesce(p_search, '') <> '' and contact.organization_id = p_organization_id and contact.is_active
    and (
      strpos(lower(concat_ws(' ', contact.name, contact.email, contact.phone)), lower(p_search)) > 0
      or case when (select names_a_phone from search) then app_private.phone_matches_search(contact.phone, p_search) else false end
    );
$$;

create or replace function public.list_customer_page(
  p_organization_id uuid, p_search text, p_page integer, p_page_size integer, p_archived boolean
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with search as materialized (
    select app_private.phone_matches_search(p_search, p_search) as names_a_phone
  ), matched_sites as materialized (
    select matched.id, matched.client_id from app_private.customer_search_sites(p_organization_id, p_search) matched
  ), site_parties as materialized (
    select matched.id as site_id, matched.client_id from matched_sites matched
    union
    select role.site_id, role.holder_client_id from public.client_site_roles role
    join matched_sites matched on matched.id = role.site_id
    where role.organization_id = p_organization_id
      and (role.ends_on is null or role.ends_on >= (now() at time zone 'Europe/Berlin')::date)
  ), matched_contacts as materialized (
    select matched.id, matched.client_id from app_private.customer_search_contacts(p_organization_id, p_search) matched
  ), matching as materialized (
    select c.id, c.name from public.clients c
    where c.organization_id = p_organization_id and (c.archived_at is not null) = p_archived and (
      coalesce(p_search, '') = '' or
      strpos(lower(concat_ws(' ', c.name, c.customer_number, c.source_number, c.email, c.phone, c.address)), lower(p_search)) > 0 or
      case when (select names_a_phone from search) then app_private.phone_matches_search(c.phone, p_search) else false end or
      exists (select 1 from matched_contacts contact where contact.client_id = c.id) or
      exists (select 1 from site_parties party where party.client_id = c.id)
    )
  ), page as (
    select id, name from matching order by name collate "de-DE-x-icu", id
    limit least(greatest(p_page_size, 1), 100) offset (greatest(p_page, 1)::bigint - 1) * least(greatest(p_page_size, 1), 100)
  ), page_parties as materialized (
    select party.site_id, party.client_id from site_parties party where party.client_id in (select id from page)
  ) select jsonb_build_object(
    'total', (select count(*) from matching),
    'clients', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', client.id, 'organizationId', client.organization_id,
        'name', client.name, 'clientType', client.client_type,
        'customerNumber', client.customer_number, 'sourceNumber', client.source_number,
        'invoiceEmail', client.invoice_email, 'invoiceDelivery', client.invoice_delivery,
        'email', client.email, 'phone', client.phone, 'address', client.address, 'notes', client.notes,
        'createdAt', client.created_at, 'updatedAt', client.updated_at,
        'matchedSiteTotal', (select count(*) from page_parties party where party.client_id = page.id),
        'matchedSites', coalesce((
          select jsonb_agg(shown.site order by shown.name collate "de-DE-x-icu", shown.id)
          from (
            select site.id, site.name, jsonb_build_object(
              'id', site.id, 'name', site.name, 'street', site.street,
              'postalCode', site.postal_code, 'city', site.city, 'sourceNumber', site.source_number,
              'clientId', owner.id, 'clientName', owner.name,
              'roles', coalesce((
                select jsonb_agg(jsonb_build_object(
                  'role', role.role, 'holderClientId', holder.id, 'holderName', holder.name
                ) order by role.role)
                from public.client_site_roles role
                join public.clients holder on holder.id = role.holder_client_id and holder.organization_id = p_organization_id
                where role.organization_id = p_organization_id and role.site_id = site.id
                  and (role.starts_on is null or role.starts_on <= (now() at time zone 'Europe/Berlin')::date)
                  and (role.ends_on is null or role.ends_on >= (now() at time zone 'Europe/Berlin')::date)
              ), '[]'),
              'equipment', coalesce((
                select jsonb_agg(jsonb_build_object(
                  'id', item.id, 'name', item.name, 'equipmentNumber', item.equipment_number
                ) order by item.name collate "de-DE-x-icu", item.id)
                from (
                  select equipment.id, equipment.name, equipment.equipment_number
                  from public.installed_equipment equipment
                  where equipment.organization_id = p_organization_id and equipment.site_id = site.id
                    and equipment.archived_at is null and equipment.voided_at is null
                  order by equipment.name collate "de-DE-x-icu", equipment.id
                  limit 5
                ) item
              ), '[]'),
              'equipmentTotal', (
                select count(*) from public.installed_equipment equipment
                where equipment.organization_id = p_organization_id and equipment.site_id = site.id
                  and equipment.archived_at is null and equipment.voided_at is null
              )
            ) as site
            from page_parties party
            join public.client_sites site on site.id = party.site_id and site.organization_id = p_organization_id
            join public.clients owner on owner.id = site.client_id and owner.organization_id = p_organization_id
            where party.client_id = page.id
            order by site.name collate "de-DE-x-icu", site.id
            limit 3
          ) shown
        ), '[]')
      ) order by page.name collate "de-DE-x-icu", page.id)
      from page join public.clients client on client.id = page.id
      where client.organization_id = p_organization_id
    ), '[]')
  );
$$;
