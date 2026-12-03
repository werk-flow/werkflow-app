-- E2c owns invoice eligibility for visit settlement. Corrections count; Stornorechnungen do not.
create function app_private.maintenance_invoice_settles_visit(p_invoice public.invoices)
-- Defer composite-field lookup until use: kind is added by a later-version main migration.
returns boolean language plpgsql immutable security invoker set search_path = '' as $$
begin
  return p_invoice.status = 'ausgestellt' and p_invoice.cancels_invoice_id is null
    and p_invoice.kind = 'rechnung';
end;
$$;
revoke all on function app_private.maintenance_invoice_settles_visit(public.invoices) from public, anon, authenticated;
grant execute on function app_private.maintenance_invoice_settles_visit(public.invoices) to service_role;

-- Office settlement of completed maintenance jobs; no invoice or price writes.
create table public.maintenance_billing_decisions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  job_id uuid not null,
  foreign key (job_id, organization_id) references public.jobs(id, organization_id) deferrable initially deferred,
  kind text not null check (kind in ('in_sykasoft_abgerechnet', 'nicht_abzurechnen', 'reversal')),
  invoice_number text check (length(invoice_number) between 1 and 60),
  billing_day date,
  reason text check (length(btrim(reason)) between 3 and 1000),
  reverses_id uuid,
  actor_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  idempotency_key uuid not null,
  unique (organization_id, idempotency_key),
  unique (id, organization_id),
  foreign key (reverses_id, organization_id) references public.maintenance_billing_decisions(id, organization_id),
  check (
    (kind = 'in_sykasoft_abgerechnet' and billing_day is not null and reason is null and reverses_id is null)
    or (kind = 'nicht_abzurechnen' and reason is not null and invoice_number is null and billing_day is null and reverses_id is null)
    or (kind = 'reversal' and reason is not null and reverses_id is not null and invoice_number is null and billing_day is null)
  )
);
create index maintenance_billing_decisions_job_idx on public.maintenance_billing_decisions(job_id, organization_id);
create index maintenance_billing_decisions_actor_idx on public.maintenance_billing_decisions(actor_id);
create unique index maintenance_billing_decisions_reversal_idx on public.maintenance_billing_decisions(reverses_id, organization_id) where reverses_id is not null;
alter table public.maintenance_billing_decisions enable row level security;
revoke all on public.maintenance_billing_decisions from public, anon, authenticated, service_role;
grant select on public.maintenance_billing_decisions to service_role;
create trigger maintenance_billing_immutable before update or delete on public.maintenance_billing_decisions
for each row execute function app_private.guard_event_ledger_history();

create function public.record_maintenance_billing_decision(
  p_organization_id uuid, p_actor_id uuid, p_job_id uuid, p_idempotency_key uuid,
  p_kind text, p_invoice_number text default null, p_billing_day date default null,
  p_reason text default null, p_reverses_id uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_existing public.maintenance_billing_decisions%rowtype;
  v_standing uuid;
  v_id uuid;
begin
  -- Hold personnel access and membership through every lock wait and the write.
  perform pg_catalog.pg_advisory_xact_lock_shared(pg_catalog.hashtextextended(
    p_organization_id::text || ':p1-24-access:' || record.id::text, 0
  )) from public.employee_records record
    where record.organization_id = p_organization_id and record.user_id = p_actor_id;
  perform 1 from public.organization_members member
    where member.organization_id = p_organization_id and member.user_id = p_actor_id for share;
  if not app_private.maintenance_actor_is_manager(p_organization_id, p_actor_id) then
    raise exception 'maintenance_not_authorized';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_organization_id::text || ':maintenance_billing:' || p_idempotency_key::text, 0));
  select * into v_existing from public.maintenance_billing_decisions
    where organization_id = p_organization_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.job_id is distinct from p_job_id or v_existing.actor_id is distinct from p_actor_id
      or v_existing.kind is distinct from p_kind
      or v_existing.invoice_number is distinct from nullif(btrim(p_invoice_number), '')
      or v_existing.billing_day is distinct from p_billing_day
      or v_existing.reason is distinct from nullif(btrim(p_reason), '')
      or v_existing.reverses_id is distinct from p_reverses_id then
      raise exception 'maintenance_billing_idempotency_conflict';
    end if;
    return v_existing.id;
  end if;
  perform 1 from public.jobs where organization_id = p_organization_id and id = p_job_id for update;
  if not found or not exists (
    select 1 from public.maintenance_due_work where organization_id = p_organization_id
      and job_id = p_job_id and status = 'completed' and completed_on is not null
  ) then raise exception 'maintenance_billing_visit_not_found'; end if;
  select d.id into v_standing from public.maintenance_billing_decisions d
    where d.organization_id = p_organization_id and d.job_id = p_job_id and d.kind <> 'reversal'
      and not exists (select 1 from public.maintenance_billing_decisions r
        where r.organization_id = p_organization_id and r.reverses_id = d.id);
  if p_kind = 'reversal' then
    if v_standing is null or v_standing is distinct from p_reverses_id then
      raise exception 'maintenance_billing_stale';
    end if;
  elsif v_standing is not null or exists (
    select 1 from public.invoices invoice where invoice.organization_id = p_organization_id and invoice.job_id = p_job_id
      and app_private.maintenance_invoice_settles_visit(invoice)
  ) then raise exception 'maintenance_billing_stale'; end if;
  insert into public.maintenance_billing_decisions (
    organization_id, job_id, kind, invoice_number, billing_day, reason, reverses_id, actor_id, idempotency_key
  ) values (p_organization_id, p_job_id, p_kind, nullif(btrim(p_invoice_number), ''), p_billing_day,
    nullif(btrim(p_reason), ''), p_reverses_id, p_actor_id, p_idempotency_key) returning id into v_id;
  -- The published root signals a fresh read without publishing the ledger.
  update public.jobs set updated_at = clock_timestamp() where organization_id = p_organization_id and id = p_job_id;
  return v_id;
end $$;
revoke all on function public.record_maintenance_billing_decision(uuid,uuid,uuid,uuid,text,text,date,text,uuid) from public, anon, authenticated;
grant execute on function public.record_maintenance_billing_decision(uuid,uuid,uuid,uuid,text,text,date,text,uuid) to service_role;

create function public.reverse_maintenance_billing_decision(
  p_organization_id uuid, p_actor_id uuid, p_job_id uuid, p_idempotency_key uuid, p_decision_id uuid, p_reason text
) returns uuid language sql security invoker set search_path = '' as $$
  select public.record_maintenance_billing_decision(p_organization_id, p_actor_id, p_job_id,
    p_idempotency_key, 'reversal', null, null, p_reason, p_decision_id);
$$;
revoke all on function public.reverse_maintenance_billing_decision(uuid,uuid,uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.reverse_maintenance_billing_decision(uuid,uuid,uuid,uuid,uuid,text) to service_role;

-- One visit per job; search and counts precede the page boundary.
create function public.read_maintenance_billing_page(
  p_organization_id uuid, p_search text, p_settled boolean, p_page integer, p_page_size integer,
  p_include_rows boolean default true
) returns jsonb language sql stable security invoker set search_path = '' as $$
  with standing as not materialized (
    select d.* from public.maintenance_billing_decisions d
    where d.organization_id = p_organization_id and d.kind <> 'reversal'
      and not exists (select 1 from public.maintenance_billing_decisions r
        where r.organization_id = p_organization_id and r.reverses_id = d.id)
  ), matches as materialized (
    select j.id as job_id, visit.visit_day,
      (exists(select 1 from standing d where d.job_id = j.id)
        or exists(select 1 from public.invoices i where i.organization_id = p_organization_id
          and i.job_id = j.id and app_private.maintenance_invoice_settles_visit(i))) as settled
    from public.jobs j
    join lateral (
      select max(w.completed_on) as visit_day from public.maintenance_due_work w
      where w.organization_id = p_organization_id and w.job_id = j.id and w.status = 'completed'
    ) visit on visit.visit_day is not null
    where j.organization_id = p_organization_id and (
      coalesce(p_search, '') = ''
      or strpos(lower(coalesce(j.job_number, '')), lower(p_search)) > 0
      or exists(select 1 from public.clients c where c.organization_id = p_organization_id and c.id = j.client_id
        and strpos(lower(c.name), lower(p_search)) > 0)
      or exists(select 1 from public.client_sites s where s.organization_id = p_organization_id and s.id = j.site_id
        and strpos(lower(s.name), lower(p_search)) > 0)
      or strpos(lower(coalesce(j.location, '')), lower(p_search)) > 0
      or exists(select 1 from public.maintenance_due_work w
        join public.maintenance_plans p on p.organization_id = p_organization_id and p.id = w.maintenance_plan_id
        left join public.maintenance_coverages cov on cov.organization_id = p_organization_id and cov.id = p.maintenance_coverage_id
        where w.organization_id = p_organization_id and w.job_id = j.id and w.status = 'completed'
          and strpos(lower(concat_ws(' ', p.plan_number, cov.coverage_number, cov.reference)), lower(p_search)) > 0)
      or exists(select 1 from public.maintenance_due_work w
        join public.maintenance_plan_revision_equipment re on re.organization_id = p_organization_id and re.maintenance_plan_revision_id = w.maintenance_plan_revision_id
        join public.installed_equipment eq on eq.organization_id = p_organization_id and eq.id = re.equipment_id
        where w.organization_id = p_organization_id and w.job_id = j.id and w.status = 'completed'
          and strpos(lower(concat_ws(' ', eq.equipment_number, eq.name)), lower(p_search)) > 0)
    )
  ), page as materialized (
    select * from matches where p_include_rows and settled = p_settled order by visit_day, job_id
    limit least(greatest(p_page_size, 1), 50) offset (greatest(p_page, 1) - 1)::bigint * least(greatest(p_page_size, 1), 50)
  ), hydrated as (
    select j.id as job_id, j.job_number, c.name as client_name, coalesce(s.name, j.location, '') as site_name,
      page.visit_day, page.settled, detail.plans, detail.outcomes, detail.equipment, detail.has_report,
      d.id as decision_id, d.kind as decision_kind, d.invoice_number as sykasoft_number, d.billing_day, d.reason,
      d.created_at as decided_at, d.actor_id,
      case when member.user_id is null then 'Ehemaliges Teammitglied'
        else coalesce(nullif(btrim(concat_ws(' ', actor.first_name, actor.last_name)), ''), 'Unbekannte Person') end as actor_name,
      inv.invoice_number as werkflow_invoice_number
    from page
    join public.jobs j on j.organization_id = p_organization_id and j.id = page.job_id
    left join public.clients c on c.organization_id = p_organization_id and c.id = j.client_id
    left join public.client_sites s on s.organization_id = p_organization_id and s.id = j.site_id
    left join standing d on d.job_id = j.id
    left join public.organization_members member on member.organization_id = p_organization_id and member.user_id = d.actor_id
    left join public.profiles actor on actor.id = member.user_id
    left join lateral (
      select i.invoice_number from public.invoices i where i.organization_id = p_organization_id
        and i.job_id = j.id and app_private.maintenance_invoice_settles_visit(i)
      order by i.issued_at, i.id limit 1
    ) inv on true
    join lateral (
      select string_agg(distinct concat_ws(' · ', p.plan_number, cov.coverage_number, cov.reference), ', ') as plans,
        array_agg(distinct w.scope_outcome::text) as outcomes,
        string_agg(distinct concat_ws(' ', eq.equipment_number, eq.name), ', ') as equipment,
        bool_or(exists(select 1 from public.maintenance_service_reports r
          join public.documents document on document.organization_id = p_organization_id and document.id = r.document_id
          where r.organization_id = p_organization_id and r.maintenance_due_work_id = w.id
            and document.deleted_at is null and document.filed_at is not null
            and document.metadata ->> 'contentHash' ~ '^[0-9a-f]{64}$')) as has_report
      from public.maintenance_due_work w
      join public.maintenance_plans p on p.organization_id = p_organization_id and p.id = w.maintenance_plan_id
      left join public.maintenance_coverages cov on cov.organization_id = p_organization_id and cov.id = p.maintenance_coverage_id
      left join public.maintenance_plan_revision_equipment re on re.organization_id = p_organization_id and re.maintenance_plan_revision_id = w.maintenance_plan_revision_id
      left join public.installed_equipment eq on eq.organization_id = p_organization_id and eq.id = re.equipment_id
      where w.organization_id = p_organization_id and w.job_id = j.id and w.status = 'completed'
    ) detail on true
  ) select jsonb_build_object('total', (select count(*) from matches where settled = p_settled),
    'openCount', (select count(*) from matches where not settled),
    'rows', coalesce((select jsonb_agg(to_jsonb(hydrated) order by visit_day, job_id) from hydrated), '[]'::jsonb));
$$;
revoke all on function public.read_maintenance_billing_page(uuid,text,boolean,integer,integer,boolean) from public, anon, authenticated;
grant execute on function public.read_maintenance_billing_page(uuid,text,boolean,integer,integer,boolean) to service_role;
