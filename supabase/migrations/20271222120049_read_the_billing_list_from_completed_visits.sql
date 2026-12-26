-- The billing list of the maintenance page (Wartung, „Abrechnung“) and its badge started from every
-- job the company ever had and asked two questions about each: was a visit completed, and is it
-- settled. With five years of history one read took about 59,000 database pages
-- (werk-flow/werkflow-planning#1346).
--
-- It now starts from the completed visits and reads the three facts that decide, each once and from an
-- index that holds them: the completed visits, the issued invoices and the billing decisions. The
-- names, contracts and devices are looked up for the shown page only. The read still passes every old
-- visit and invoice, by one index entry each. A state stored per visit would avoid that, but every
-- invoice, cancellation and decision would then have to keep it right.
--
-- What counts as settled does not change. The visits of a job are settled while the job has an issued
-- Rechnung (a correction counts, a Stornorechnung, an Anzahlungs-, Abschlags- or Schlussrechnung does
-- not) or a decision that nobody took back.

-- 1. The facts. Visits and invoices stand in the order in which they arise, so the entries newer than the
-- last vacuum share few table pages.
create index maintenance_due_work_completed_visits_idx
  on public.maintenance_due_work (organization_id, completed_on, job_id)
  where status = 'completed' and job_id is not null;
-- The condition is app_private.maintenance_invoice_settles_visit, spelled out: an index cannot hold a
-- function of the whole row. supabase/tests/maintenance_billing.sql compares both for every kind of invoice.
create index invoices_settling_idx
  on public.invoices (organization_id, issued_at, job_id)
  where status = 'ausgestellt' and cancels_invoice_id is null and kind = 'rechnung' and job_id is not null;
create index maintenance_billing_decisions_visits_idx
  on public.maintenance_billing_decisions (organization_id, job_id, kind);

-- 2. The read: same signature, rows, order and counts.
create or replace function public.read_maintenance_billing_page(
  p_organization_id uuid, p_search text, p_settled boolean, p_page integer, p_page_size integer,
  p_include_rows boolean default true
) returns jsonb language sql stable security invoker set search_path = '' as $$
  -- One visit per job. A reversal takes back exactly one decision of its own job, once
  -- (record_maintenance_billing_decision), so a decision stands while a job has more decisions than
  -- reversals. Grouping the facts instead of joining them costs the same whatever the planner expects.
  with visits as materialized (
    select fact.job_id, max(fact.completed_on) as visit_day,
      bool_or(fact.invoiced) or sum(fact.decided) > 0 as settled
    from (
      select w.job_id, w.completed_on, false as invoiced, 0 as decided from public.maintenance_due_work w
      where w.organization_id = p_organization_id and w.status = 'completed' and w.job_id is not null
      union all
      select i.job_id, null, true, 0 from public.invoices i
      where i.organization_id = p_organization_id and i.job_id is not null
        and i.status = 'ausgestellt' and i.cancels_invoice_id is null and i.kind = 'rechnung'
      union all
      select d.job_id, null, false, case when d.kind = 'reversal' then -1 else 1 end
      from public.maintenance_billing_decisions d where d.organization_id = p_organization_id
    ) fact group by fact.job_id having max(fact.completed_on) is not null
  ), found as (
    -- What the search finds, once as a set: a check per visit would look up every settled visit's customer and devices.
    select j.id as job_id from public.jobs j
    where j.organization_id = p_organization_id and (
      strpos(lower(coalesce(j.job_number, '')), lower(p_search)) > 0
      or strpos(lower(coalesce(j.location, '')), lower(p_search)) > 0
      or j.client_id in (select c.id from public.clients c
        where c.organization_id = p_organization_id and strpos(lower(c.name), lower(p_search)) > 0)
      or j.site_id in (select s.id from public.client_sites s
        where s.organization_id = p_organization_id and strpos(lower(s.name), lower(p_search)) > 0))
    union all
    select w.job_id from public.maintenance_due_work w
    where w.organization_id = p_organization_id and w.job_id is not null and w.status = 'completed' and (
      w.maintenance_plan_id in (select p.id from public.maintenance_plans p
        left join public.maintenance_coverages cov on cov.organization_id = p_organization_id and cov.id = p.maintenance_coverage_id
        where p.organization_id = p_organization_id
          and strpos(lower(concat_ws(' ', p.plan_number, cov.coverage_number, cov.reference)), lower(p_search)) > 0)
      or w.maintenance_plan_revision_id in (select re.maintenance_plan_revision_id from public.maintenance_plan_revision_equipment re
        join public.installed_equipment eq on eq.organization_id = p_organization_id and eq.id = re.equipment_id
        where re.organization_id = p_organization_id
          and strpos(lower(concat_ws(' ', eq.equipment_number, eq.name)), lower(p_search)) > 0))
  ), matches as materialized (
    select * from visits
    where (not settled or p_settled) and (coalesce(p_search, '') = '' or job_id in (select found.job_id from found))
  ), page as materialized (
    select * from matches where p_include_rows and settled = p_settled order by visit_day, job_id
    limit least(greatest(p_page_size, 1), 50) offset (greatest(p_page, 1) - 1)::bigint * least(greatest(p_page_size, 1), 50)
  ), hydrated as (
    -- Each shown row looks its details up by their own key, whatever the statistics say: `offset 0` keeps
    -- a lookup from becoming a scan, `is not distinct from` checks the organization without offering its index.
    select j.id as job_id, j.job_number, c.name as client_name, coalesce(s.name, j.location, '') as site_name,
      page.visit_day, page.settled, detail.plans, detail.outcomes, detail.equipment, detail.has_report,
      d.id as decision_id, d.kind as decision_kind, d.invoice_number as sykasoft_number, d.billing_day, d.reason,
      d.created_at as decided_at, d.actor_id,
      case when member.user_id is null then 'Ehemaliges Teammitglied'
        else coalesce(nullif(btrim(concat_ws(' ', actor.first_name, actor.last_name)), ''), 'Unbekannte Person') end as actor_name,
      inv.invoice_number as werkflow_invoice_number
    from page
    cross join lateral (select * from public.jobs j where j.organization_id is not distinct from p_organization_id and j.id = page.job_id offset 0) j
    left join lateral (select c.name from public.clients c where c.organization_id is not distinct from p_organization_id and c.id = j.client_id offset 0) c on true
    left join lateral (select s.name from public.client_sites s where s.organization_id is not distinct from p_organization_id and s.id = j.site_id offset 0) s on true
    left join lateral (
      select d.* from public.maintenance_billing_decisions d
      where d.organization_id is not distinct from p_organization_id and d.job_id = j.id and d.kind <> 'reversal'
        and not exists (select 1 from public.maintenance_billing_decisions r
          where r.organization_id is not distinct from p_organization_id and r.reverses_id = d.id offset 0)
      offset 0
    ) d on true
    left join lateral (select m.user_id from public.organization_members m where m.organization_id is not distinct from p_organization_id and m.user_id = d.actor_id offset 0) member on true
    left join lateral (select a.first_name, a.last_name from public.profiles a where a.id = member.user_id offset 0) actor on true
    left join lateral (
      select i.invoice_number from public.invoices i where i.organization_id is not distinct from p_organization_id
        and i.job_id = j.id and app_private.maintenance_invoice_settles_visit(i)
      order by i.issued_at, i.id limit 1
    ) inv on true
    cross join lateral (
      select string_agg(distinct concat_ws(' · ', p.plan_number, cov.coverage_number, cov.reference), ', ') as plans,
        array_agg(distinct w.scope_outcome::text) as outcomes,
        string_agg(distinct concat_ws(' ', eq.equipment_number, eq.name), ', ') as equipment,
        bool_or(exists(select 1 from public.maintenance_service_reports r
          join public.documents document on document.organization_id is not distinct from p_organization_id and document.id = r.document_id
          where r.organization_id is not distinct from p_organization_id and r.maintenance_due_work_id = w.id
            and document.deleted_at is null and document.filed_at is not null
            and document.metadata ->> 'contentHash' ~ '^[0-9a-f]{64}$')) as has_report
      from public.maintenance_due_work w
      join public.maintenance_plans p on p.organization_id is not distinct from p_organization_id and p.id = w.maintenance_plan_id
      left join public.maintenance_coverages cov on cov.organization_id is not distinct from p_organization_id and cov.id = p.maintenance_coverage_id
      left join public.maintenance_plan_revision_equipment re on re.organization_id is not distinct from p_organization_id and re.maintenance_plan_revision_id = w.maintenance_plan_revision_id
      left join public.installed_equipment eq on eq.organization_id is not distinct from p_organization_id and eq.id = re.equipment_id
      where w.organization_id is not distinct from p_organization_id and w.job_id = j.id and w.status = 'completed'
    ) detail
  ) select jsonb_build_object('total', (select count(*) from matches where settled = p_settled),
    'openCount', (select count(*) from matches where not settled),
    'rows', coalesce((select jsonb_agg(to_jsonb(hydrated) order by visit_day, job_id) from hydrated), '[]'::jsonb));
$$;
