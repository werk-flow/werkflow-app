-- A Wartungsvertrag covers one Anlage, a house or a customer with several
-- houses (werk-flow/werkflow-planning#473). The record stays
-- `maintenance_coverages`; its plans keep their own interval.
--
-- * `site_id` becomes optional: empty means the contract covers every
--   Einsatzort of its customer. `create_maintenance_coverage` already writes an
--   empty `siteId` as null.
-- * A plan's contract belongs to the plan's customer, at the plan's Einsatzort
--   or at none. The plan check takes a share lock on the contract, so a
--   concurrent change of the contract's Einsatzort waits or is seen.
-- * A contract's Einsatzort or customer changes only while every plan of the
--   contract lies there. No writer changes them yet; the trigger keeps the
--   rule for the one that will.
-- * `set_maintenance_plan_coverage` sets or clears a plan's contract with the
--   plan's version check and its history event in one call. Its core,
--   `app_private.change_maintenance_plan_coverage`, locks the plan itself, so
--   the equipment replacement can clear a carried plan's contract in its own
--   call should the owner decide that a replaced device gets a new contract.
-- * `search_coverage_options` offers, for a site, that site's contracts and
--   the customer-wide ones of its customer.
-- * The three older steps the new entry reaches lose their direct grant to
--   `service_role`, which no caller uses.
--
-- Expand-only, but not rollback-safe for one read (migration rule 6): the
-- previous release looks up a contract's Einsatzort by id, so its whole Wartung
-- workspace read fails while the contract page holds a customer-wide contract,
-- and so does its contract picker. Only this release creates one;
-- docs/technical/enforcement-ladder-backlog.md, „Rollback-tolerant reads“.

alter type public.maintenance_plan_event_type add value if not exists 'coverage_changed';

alter table public.maintenance_coverages alter column site_id drop not null;

create or replace function app_private.validate_maintenance_coverage()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.site_id is not null and not exists (
    select 1 from public.client_sites site
    where site.id = new.site_id
      and site.organization_id = new.organization_id
      and site.client_id = new.client_id
  ) then raise exception 'maintenance_coverage_site_mismatch'; end if;

  -- A contract may narrow to one Einsatzort, or move to another customer, only
  -- while each of its plans lies there.
  if tg_op = 'UPDATE'
     and (new.site_id is distinct from old.site_id or new.client_id is distinct from old.client_id)
     and exists (
       select 1 from public.maintenance_plans plan
       where plan.organization_id = new.organization_id
         and plan.maintenance_coverage_id = new.id
         and (plan.client_id <> new.client_id or plan.site_id <> new.site_id)
     ) then raise exception 'maintenance_coverage_plan_site_mismatch'; end if;
  return new;
end;
$$;

create or replace function app_private.validate_maintenance_plan()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.client_sites site
    where site.id = new.site_id
      and site.organization_id = new.organization_id
      and site.client_id = new.client_id
  ) then raise exception 'maintenance_plan_site_mismatch'; end if;

  if new.maintenance_coverage_id is not null then
    -- The share lock holds the contract's customer and Einsatzort until this
    -- transaction ends; a concurrent change of either is checked afterwards
    -- against this plan (validate_maintenance_coverage).
    perform 1 from public.maintenance_coverages coverage
    where coverage.id = new.maintenance_coverage_id
      and coverage.organization_id = new.organization_id
      and coverage.client_id = new.client_id
      and (coverage.site_id is null or coverage.site_id = new.site_id)
    for share;
    if not found then raise exception 'maintenance_plan_coverage_mismatch'; end if;
  end if;

  if new.current_revision_id is not null and not exists (
    select 1 from public.maintenance_plan_revisions revision
    where revision.id = new.current_revision_id
      and revision.organization_id = new.organization_id
      and revision.maintenance_plan_id = new.id
  ) then raise exception 'maintenance_plan_revision_mismatch'; end if;
  return new;
end;
$$;

-- Sets or clears a plan's contract under the plan's row lock and version
-- check, and records the change with both snapshots. The public entry below
-- checks the actor and the request key first; the equipment replacement can
-- call it for a carried plan in its own transaction.
create function app_private.change_maintenance_plan_coverage(
  p_organization_id uuid,
  p_maintenance_plan_id uuid,
  p_expected_version bigint,
  p_maintenance_coverage_id uuid,
  p_actor_id uuid,
  p_request_operation text,
  p_idempotency_key uuid,
  p_request_payload jsonb
)
returns public.maintenance_plans
language plpgsql
set search_path = ''
as $$
declare
  v_plan public.maintenance_plans%rowtype;
  v_before jsonb;
begin
  select * into v_plan from public.maintenance_plans plan
  where plan.id = p_maintenance_plan_id and plan.organization_id = p_organization_id
  for update;
  if not found then raise exception 'maintenance_plan_not_found'; end if;
  if v_plan.version is distinct from p_expected_version then
    raise exception 'maintenance_stale_version';
  end if;
  -- An archived plan is always terminated (maintenance_plans_archive_shape).
  if v_plan.status = 'terminated' then
    raise exception 'maintenance_plan_coverage_change_not_allowed';
  end if;
  -- The same contract again changes nothing and records nothing.
  if v_plan.maintenance_coverage_id is not distinct from p_maintenance_coverage_id then
    return v_plan;
  end if;
  v_before := app_private.maintenance_plan_snapshot(p_maintenance_plan_id, p_organization_id);
  perform set_config('app.maintenance_write', 'true', true);
  update public.maintenance_plans plan set
    maintenance_coverage_id = p_maintenance_coverage_id,
    version = plan.version + 1, updated_by = p_actor_id, updated_at = now()
  where plan.id = p_maintenance_plan_id and plan.organization_id = p_organization_id
  returning * into v_plan;
  perform set_config('app.maintenance_write', 'false', true);
  perform app_private.record_maintenance_plan_event(
    p_organization_id, p_maintenance_plan_id, 'coverage_changed', p_actor_id, null,
    p_request_operation, p_idempotency_key, p_request_payload, v_before,
    app_private.maintenance_plan_snapshot(p_maintenance_plan_id, p_organization_id)
  );
  return v_plan;
end;
$$;

-- „Vertrag zuordnen“: sets a plan's Wartungsvertrag, or clears it with null.
create function public.set_maintenance_plan_coverage(
  p_organization_id uuid,
  p_maintenance_plan_id uuid,
  p_expected_version bigint,
  p_maintenance_coverage_id uuid,
  p_actor_id uuid,
  p_idempotency_key uuid
)
returns public.maintenance_plans
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.maintenance_plan_events%rowtype;
  v_plan public.maintenance_plans%rowtype;
  v_payload jsonb := jsonb_build_object('maintenanceCoverageId', p_maintenance_coverage_id);
begin
  perform app_private.assert_maintenance_manager(p_organization_id, p_actor_id);
  perform app_private.lock_maintenance_operation(p_organization_id, 'plan_coverage_set', p_idempotency_key);
  select * into v_existing from public.maintenance_plan_events event
  where event.organization_id = p_organization_id
    and event.request_operation = 'plan_coverage_set'
    and event.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.maintenance_plan_id <> p_maintenance_plan_id
       or v_existing.request_payload <> v_payload then
      raise exception 'maintenance_idempotency_conflict';
    end if;
    select * into strict v_plan from public.maintenance_plans plan
    where plan.id = p_maintenance_plan_id and plan.organization_id = p_organization_id;
    return v_plan;
  end if;
  return app_private.change_maintenance_plan_coverage(
    p_organization_id, p_maintenance_plan_id, p_expected_version, p_maintenance_coverage_id,
    p_actor_id, 'plan_coverage_set', p_idempotency_key, v_payload
  );
end;
$$;

-- A site's contracts and the customer-wide ones of its customer.
create or replace function public.search_coverage_options(
  p_organization_id uuid,
  p_search text default '',
  p_client_id uuid default null,
  p_site_id uuid default null,
  p_offset integer default 0
)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with matching as materialized (
    select coverage.id, coverage.coverage_number, coverage.reference, coverage.client_id, coverage.site_id,
      coverage.coverage_number !~ '^[A-Z]+-[0-9]{4}-[0-9]+$' as number_unmatched,
      substring(coverage.coverage_number from '^([A-Z]+)-[0-9]{4}-[0-9]+$') as number_prefix,
      substring(coverage.coverage_number from '^[A-Z]+-([0-9]{4})-[0-9]+$')::integer as number_year,
      substring(coverage.coverage_number from '^[A-Z]+-[0-9]{4}-([0-9]+)$')::numeric as number_sequence
    from public.maintenance_coverages coverage
    where coverage.organization_id = p_organization_id
      and (p_client_id is null or coverage.client_id = p_client_id)
      and (
        p_site_id is null
        or coverage.site_id = p_site_id
        -- A customer-wide contract only of the site's own customer.
        or (coverage.site_id is null and coverage.client_id = (
          select site.client_id from public.client_sites site
          where site.id = p_site_id and site.organization_id = p_organization_id
        ))
      )
      and (
        coalesce(p_search, '') = ''
        or strpos(lower(concat_ws(' ', coverage.coverage_number, coverage.reference)), lower(p_search)) > 0
      )
  ), page as (
    select * from matching
    order by number_unmatched, number_prefix, number_year, number_sequence, coverage_number, id
    limit 51 offset greatest(coalesce(p_offset, 0), 0)
  ), choices as (
    select * from page
    order by number_unmatched, number_prefix, number_year, number_sequence, coverage_number, id
    limit 50
  ) select jsonb_build_object(
    'options', coalesce((select jsonb_agg(
      jsonb_build_object('id', id, 'coverageNumber', coverage_number, 'reference', reference,
        'clientId', client_id, 'siteId', site_id)
      order by number_unmatched, number_prefix, number_year, number_sequence, coverage_number, id) from choices), '[]'),
    'hasMore', (select count(*) > 50 from page)
  );
$$;

-- No role executes a step a definer entry reaches (docs/technical/security.md,
-- "Add a privileged function"). The three older steps the new entry reaches
-- lose their direct grant, which only definer functions use.
revoke all on function app_private.change_maintenance_plan_coverage(
  uuid, uuid, bigint, uuid, uuid, text, uuid, jsonb
) from public, anon, authenticated, service_role;
revoke all on function app_private.assert_maintenance_manager(uuid, uuid) from service_role;
revoke all on function app_private.lock_maintenance_operation(uuid, text, uuid) from service_role;
revoke all on function app_private.record_maintenance_plan_event(
  uuid, uuid, public.maintenance_plan_event_type, uuid, text, text, uuid, jsonb, jsonb, jsonb
) from service_role;
revoke all on function public.set_maintenance_plan_coverage(uuid, uuid, bigint, uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.set_maintenance_plan_coverage(uuid, uuid, bigint, uuid, uuid, uuid)
  to service_role;
revoke all on function public.search_coverage_options(uuid, text, uuid, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.search_coverage_options(uuid, text, uuid, uuid, integer) to service_role;
