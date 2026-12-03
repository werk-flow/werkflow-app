-- Work without an accepted offer records its Abrechnungsgrundlage
-- (werk-flow/werkflow-planning#389, E2a K13).
--
-- 1. work_charging_bases: the order baseline of a job or project that has no
--    order from an accepted offer, as numbered versions. A version is either
--    „nach Aufwand“ (the rates resolved for the work's Auftraggeber on the day
--    of the order, frozen as a snapshot) or „Festpreis“ (a net amount and a
--    text), with who ordered it, on which day, how and a note. A version never
--    changes; a change is the next version, with a reason, that names the one
--    it replaces.
-- 2. work_charging_inputs: what a „nach Aufwand“ snapshot is resolved from on a
--    day: the Auftraggeber's Kundenkondition of that day and every Leistung of
--    kind Arbeit or Anfahrt not yet archived that day, with its list price of
--    that day and the condition's own price for it. lib/orders/ resolves each rate by
--    lib/price-catalog/customer-conditions.ts; no SQL here computes a price.
-- 3. record_work_charging_basis: one call records a version under the work's
--    row lock, at the version the form was filled from, with a retry key. A
--    „nach Aufwand“ version is refused when the inputs it was resolved from
--    are no longer the ones of its day. It touches the work's row, which the
--    office's pages hear through Realtime.
-- 4. get_work_charging_bases: the office's read of a work's versions, newest
--    first, each naming who recorded it; a former member without their email.
-- 5. prevent_historic_work_delete: as in 20270701160000, and work holding a
--    charging basis is work with history.
--
-- Rates and amounts are office facts. The table is server-only: no client
-- role holds a grant, so a field worker reads no row. lib/orders/ establishes
-- identity, the manager role and the organization; the write function checks
-- the actor again.
--
-- Expand-only: a new table, three new functions and one replaced trigger
-- function with its signature.
--
-- Prevention: Tier 1 (the ledger guard, the checks, the lock, RLS and no
-- client grant), Tier 2 supabase/tests/work_charging_bases.sql.

-- 1. The versions.
create table public.work_charging_bases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  job_id uuid,
  project_id uuid,
  -- The one work reference, kept plain as in work_billing_parties.
  work_id uuid not null,
  -- 1 for a work's first version, one more for each change.
  version integer not null,
  -- The version this one replaces, and why; both null for the first.
  replaces_id uuid,
  reason text,
  -- nach_aufwand or festpreis.
  kind text not null,
  -- Festpreis: net cents and what the price covers.
  fixed_price_cents bigint,
  fixed_price_text text,
  -- Nach Aufwand: {condition: {id, version, validFrom} | null,
  -- materialDiscountTenths, rates: [{leistungId, kind, number, name, unit,
  -- unitLabel, taxRateBasisPoints, priceVersionId, listPriceCents,
  -- priceCents, source}]}, resolved on ordered_on; priceVersionId and
  -- listPriceCents are null where only the condition's own price applied. A
  -- snapshot: never joined for a price again.
  pricing jsonb,
  -- The ordering person's name as the office typed it, the day, the channel and a note.
  ordered_by_name text not null,
  ordered_on date not null,
  order_channel text not null,
  note text not null default '',
  attempt_key uuid not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  constraint work_charging_bases_one_work check (
    num_nonnulls(job_id, project_id) = 1 and work_id = coalesce(job_id, project_id)
  ),
  -- A deleted work takes its versions only in the organization's teardown:
  -- prevent_historic_work_delete refuses every other delete of it.
  constraint work_charging_bases_job_fk foreign key (job_id, organization_id)
    references public.jobs (id, organization_id) on delete cascade,
  constraint work_charging_bases_project_fk foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade,
  constraint work_charging_bases_replaces_fk foreign key (replaces_id, organization_id)
    references public.work_charging_bases (id, organization_id) on delete cascade,
  constraint work_charging_bases_id_organization_key unique (id, organization_id),
  constraint work_charging_bases_version_key unique (work_id, version),
  constraint work_charging_bases_attempt_key unique (organization_id, attempt_key),
  constraint work_charging_bases_version_check check (
    version >= 1 and (version = 1) = (replaces_id is null) and (version = 1) = (reason is null)
  ),
  constraint work_charging_bases_reason_check check (reason is null or length(btrim(reason)) between 1 and 2000),
  -- coalesce: a check passes on null, so a missing amount, text or snapshot must read false.
  constraint work_charging_bases_kind_check check (coalesce(
    (kind = 'festpreis' and fixed_price_cents between 0 and 100000000000
      and length(btrim(fixed_price_text)) between 1 and 2000 and pricing is null)
    or (kind = 'nach_aufwand' and fixed_price_cents is null and fixed_price_text is null
      and jsonb_typeof(pricing -> 'rates') = 'array'), false)
  ),
  constraint work_charging_bases_ordered_by_check check (length(btrim(ordered_by_name)) between 1 and 200),
  constraint work_charging_bases_channel_check check (
    order_channel in ('telefon', 'email', 'vor_ort', 'schriftlich')
  ),
  constraint work_charging_bases_note_check check (length(note) <= 2000)
);

create index work_charging_bases_job_idx
  on public.work_charging_bases (job_id, organization_id) where job_id is not null;
create index work_charging_bases_project_idx
  on public.work_charging_bases (project_id, organization_id) where project_id is not null;
create index work_charging_bases_replaces_idx
  on public.work_charging_bases (replaces_id, organization_id) where replaces_id is not null;
create index work_charging_bases_organization_idx on public.work_charging_bases (organization_id);
create index work_charging_bases_created_by_idx on public.work_charging_bases (created_by);

-- A version never changes, also for privileged roles; the cascade of a
-- deleted work or organization and a deleted account's author still apply.
create trigger guard_event_ledger_history before update or delete on public.work_charging_bases
  for each row execute function app_private.guard_event_ledger_history();

-- The server reads and writes; no signed-in role reads a row or a column.
alter table public.work_charging_bases enable row level security;
revoke all on table public.work_charging_bases from public, anon, authenticated, service_role;
grant select, insert on table public.work_charging_bases to service_role;

-- 2. What a „nach Aufwand“ snapshot of p_client_id's work on p_on_date is
-- resolved from: the customer's version of that day (null without a customer
-- or a version) and every Leistung of kind Arbeit or Anfahrt that was not yet
-- archived on that day and has a list price or the version's own price that
-- day, by kind and name. A Leistung list is the office's own catalog, bounded
-- by its entries.
create function app_private.work_charging_inputs(p_organization_id uuid, p_client_id uuid, p_on_date date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with day_condition as (
    select condition.* from public.client_price_conditions condition
    where condition.organization_id = p_organization_id
      and condition.id = app_private.client_price_condition_on_day(p_organization_id, p_client_id, p_on_date)
  )
  select jsonb_build_object(
    'condition', (select jsonb_build_object(
        'id', condition.id,
        'version', condition.version,
        'validFrom', condition.valid_from,
        'materialDiscountTenths', condition.material_discount_tenths,
        'arbeitDiscountTenths', condition.arbeit_discount_tenths,
        'anfahrtDiscountTenths', condition.anfahrt_discount_tenths)
      from day_condition condition),
    'leistungen', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', leistung.id,
          'kind', leistung.kind,
          'number', leistung.leistung_number,
          'name', leistung.name,
          'unit', leistung.unit,
          'taxRateBasisPoints', leistung.tax_rate_basis_points,
          'priceVersionId', price.id,
          'listPriceCents', price.sale_price_cents,
          'ownPriceCents', own.sale_price_cents)
        order by leistung.kind, lower(leistung.name), leistung.id)
      from public.leistungen leistung
      left join lateral (
        select version.id, version.sale_price_cents from public.leistung_price_versions version
        where version.organization_id = p_organization_id and version.leistung_id = leistung.id
          and version.valid_from <= p_on_date
        order by version.valid_from desc, version.created_at desc, version.id desc
        limit 1
      ) price on true
      left join lateral (
        select own_price.sale_price_cents from public.client_price_condition_leistungen own_price
        join day_condition condition on condition.id = own_price.condition_id
        where own_price.organization_id = p_organization_id and own_price.leistung_id = leistung.id
      ) own on true
      where leistung.organization_id = p_organization_id and leistung.kind in ('arbeit', 'anfahrt')
        and (leistung.archived_at is null
          or (leistung.archived_at at time zone 'Europe/Berlin')::date > p_on_date)
        and (price.id is not null or own.sale_price_cents is not null)
    ), '[]'::jsonb)
  );
$$;
revoke all on function app_private.work_charging_inputs(uuid, uuid, date) from public, anon, authenticated;
grant execute on function app_private.work_charging_inputs(uuid, uuid, date) to service_role;

-- The Auftraggeber of the job or project p_work_id: its current billing
-- parties' customer, else the work's own customer.
create function app_private.work_charging_client(p_organization_id uuid, p_kind text, p_work_id uuid)
returns uuid language sql stable security invoker set search_path = '' as $$
  select coalesce(
    (app_private.current_work_billing_parties(p_organization_id, p_work_id)).client_id,
    case p_kind
      when 'job' then (select job.client_id from public.jobs job
        where job.organization_id = p_organization_id and job.id = p_work_id)
      else (select project.client_id from public.projects project
        where project.organization_id = p_organization_id and project.id = p_work_id)
    end);
$$;
revoke all on function app_private.work_charging_client(uuid, text, uuid) from public, anon, authenticated;
grant execute on function app_private.work_charging_client(uuid, text, uuid) to service_role;

-- The inputs of the organization's job or project (p_kind 'job' or
-- 'project') on p_on_date; null for no such work.
create function public.get_work_charging_inputs(
  p_organization_id uuid, p_kind text, p_work_id uuid, p_on_date date
) returns jsonb language sql stable security invoker set search_path = '' as $$
  select app_private.work_charging_inputs(p_organization_id,
    app_private.work_charging_client(p_organization_id, p_kind, p_work_id), p_on_date)
  where (p_kind = 'job' and exists (select 1 from public.jobs job
      where job.organization_id = p_organization_id and job.id = p_work_id))
    or (p_kind = 'project' and exists (select 1 from public.projects project
      where project.organization_id = p_organization_id and project.id = p_work_id));
$$;
revoke all on function public.get_work_charging_inputs(uuid, text, uuid, date) from public, anon, authenticated;
grant execute on function public.get_work_charging_inputs(uuid, text, uuid, date) to service_role;

-- 3. Records the next version of the charging basis of the job or project
-- p_work_id (p_work_kind 'job' or 'project'), whose newest version is
-- p_expected_version (0 for none). p_kind 'festpreis' takes
-- p_fixed_price_cents and p_fixed_price_text; 'nach_aufwand' takes
-- p_pricing, resolved by lib/orders/ from get_work_charging_inputs on
-- p_ordered_on. A version after the first needs p_reason. The answer is
-- {basisId, version, workId, updatedAt, replay}, updatedAt the work's
-- transaction stamp; a call under the attempt key of an earlier
-- version answers it with replay true and writes nothing.
-- Refusals: invalid_input, not_authorized, work_not_found, work_has_order
-- (the work's or its project's baseline is an accepted offer), basis_changed (another version
-- was recorded since), prices_changed (the day's condition or a rate is no
-- longer the one p_pricing was resolved from).
create function public.record_work_charging_basis(
  p_actor_id uuid,
  p_organization_id uuid,
  p_work_kind text,
  p_work_id uuid,
  p_expected_version integer,
  p_attempt_key uuid,
  p_kind text,
  p_ordered_by_name text,
  p_ordered_on date,
  p_order_channel text,
  p_note text,
  p_fixed_price_cents bigint default null,
  p_fixed_price_text text default null,
  p_pricing jsonb default null,
  p_reason text default null
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_earlier public.work_charging_bases;
  v_current public.work_charging_bases;
  v_inputs jsonb;
  v_id uuid;
  v_updated_at timestamptz;
begin
  if p_actor_id is null or p_organization_id is null or p_work_id is null or p_attempt_key is null
    or p_expected_version is null or p_expected_version < 0 or p_work_kind is null
    or p_work_kind not in ('job', 'project') or p_ordered_on is null
    or p_ordered_on > (now() at time zone 'Europe/Berlin')::date
    or (p_kind = 'nach_aufwand' and (jsonb_typeof(p_pricing) is distinct from 'object'
      or jsonb_typeof(p_pricing -> 'materialDiscountTenths') is distinct from 'number'))
    or (p_expected_version > 0 and btrim(coalesce(p_reason, '')) = '')
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if p_work_kind = 'job' then
    select job.updated_at into v_updated_at from public.jobs job
    where job.organization_id = p_organization_id and job.id = p_work_id
    for update;
  else
    select project.updated_at into v_updated_at from public.projects project
    where project.organization_id = p_organization_id and project.id = p_work_id
    for update;
  end if;
  if not found then raise exception 'work_not_found'; end if;

  -- Under the work's row lock an earlier record under this key has committed.
  select * into v_earlier from public.work_charging_bases basis
  where basis.organization_id = p_organization_id and basis.attempt_key = p_attempt_key;
  if found then
    if v_earlier.work_id <> p_work_id then raise exception 'invalid_input'; end if;
    return jsonb_build_object('basisId', v_earlier.id, 'version', v_earlier.version, 'workId', p_work_id,
      'updatedAt', v_earlier.created_at, 'replay', true);
  end if;

  -- Conversion locks its offer, then either its job or its project, never
  -- a project's child jobs. Locking job then parent here has no reverse edge.
  if p_work_kind = 'job' then
    perform 1 from public.projects project
    where project.organization_id = p_organization_id
      and project.id = (select job.project_id from public.jobs job
        where job.organization_id = p_organization_id and job.id = p_work_id)
    for update;
  end if;

  -- A job of a project with an order is covered by the project's Auftragsumfang.
  if exists (
    select 1 from public.orders work_order
    where work_order.organization_id = p_organization_id
      and (work_order.job_id = p_work_id or work_order.project_id = p_work_id
        or work_order.project_id = (select job.project_id from public.jobs job
          where p_work_kind = 'job' and job.organization_id = p_organization_id and job.id = p_work_id))
  ) then
    raise exception 'work_has_order';
  end if;
  select * into v_current from public.work_charging_bases basis
  where basis.organization_id = p_organization_id and basis.work_id = p_work_id
  order by basis.version desc
  limit 1;
  if coalesce(v_current.version, 0) <> p_expected_version then raise exception 'basis_changed'; end if;

  if p_kind = 'nach_aufwand' then
    if jsonb_typeof(p_pricing -> 'rates') is distinct from 'array' or exists (
      select 1 from jsonb_array_elements(p_pricing -> 'rates') rate
      where jsonb_typeof(rate -> 'priceCents') is distinct from 'number'
        or (rate ->> 'priceCents')::numeric not between 0 and 100000000
        or (rate ->> 'priceCents')::numeric % 1 <> 0
    ) then
      raise exception 'invalid_input';
    end if;
    -- A condition and a price version never change, so the same condition
    -- id is the same discounts and own prices. Each rate's Leistung fields and
    -- price version must be the day's too: a Leistung added, archived,
    -- repriced or edited since makes the snapshot stale.
    v_inputs := app_private.work_charging_inputs(p_organization_id,
      app_private.work_charging_client(p_organization_id, p_work_kind, p_work_id), p_ordered_on);
    if (p_pricing #>> '{condition,id}') is distinct from (v_inputs #>> '{condition,id}')
      or (p_pricing ->> 'materialDiscountTenths')::integer
        is distinct from coalesce((v_inputs #>> '{condition,materialDiscountTenths}')::integer, 0)
      or (select coalesce(jsonb_agg(jsonb_build_object('id', rate -> 'leistungId', 'kind', rate -> 'kind',
            'number', rate -> 'number', 'name', rate -> 'name', 'unit', rate -> 'unit',
            'taxRateBasisPoints', rate -> 'taxRateBasisPoints', 'priceVersionId', rate -> 'priceVersionId',
            'listPriceCents', rate -> 'listPriceCents') order by rate ->> 'leistungId'), '[]'::jsonb)
          from jsonb_array_elements(p_pricing -> 'rates') rate)
        is distinct from (select coalesce(jsonb_agg(leistung - 'ownPriceCents' order by leistung ->> 'id'), '[]'::jsonb)
          from jsonb_array_elements(v_inputs -> 'leistungen') leistung)
    then
      raise exception 'prices_changed';
    end if;
  end if;

  insert into public.work_charging_bases (
    organization_id, job_id, project_id, work_id, version, replaces_id, reason, kind,
    fixed_price_cents, fixed_price_text, pricing, ordered_by_name, ordered_on, order_channel, note,
    attempt_key, created_by, created_at
  ) values (
    p_organization_id,
    case when p_work_kind = 'job' then p_work_id end,
    case when p_work_kind = 'project' then p_work_id end,
    p_work_id, p_expected_version + 1, v_current.id,
    case when p_expected_version > 0 then btrim(p_reason) end,
    p_kind,
    case when p_kind = 'festpreis' then p_fixed_price_cents end,
    case when p_kind = 'festpreis' then btrim(p_fixed_price_text) end,
    case when p_kind = 'nach_aufwand' then p_pricing end,
    btrim(coalesce(p_ordered_by_name, '')), p_ordered_on, p_order_channel, btrim(coalesce(p_note, '')),
    p_attempt_key, p_actor_id, now()
  )
  returning id into v_id;

  -- The work's row is the published owning root of its office pages.
  if p_work_kind = 'job' then
    update public.jobs job set updated_at = now()
    where job.organization_id = p_organization_id and job.id = p_work_id
    returning job.updated_at into v_updated_at;
  else
    update public.projects project set updated_at = now()
    where project.organization_id = p_organization_id and project.id = p_work_id
    returning project.updated_at into v_updated_at;
  end if;
  return jsonb_build_object('basisId', v_id, 'version', p_expected_version + 1, 'workId', p_work_id,
    'updatedAt', v_updated_at, 'replay', false);
exception
  when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'invalid_input';
end;
$$;
revoke all on function public.record_work_charging_basis(
  uuid, uuid, text, uuid, integer, uuid, text, text, date, text, text, bigint, text, jsonb, text
) from public, anon, authenticated;
grant execute on function public.record_work_charging_basis(
  uuid, uuid, text, uuid, integer, uuid, text, text, date, text, text, bigint, text, jsonb, text
) to service_role;

-- 4. The versions of the organization's job or project p_work_id, newest
-- first, each with who recorded it; a version's count grows only by the
-- office's own changes.
create function public.get_work_charging_bases(p_organization_id uuid, p_kind text, p_work_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', basis.id,
      'version', basis.version,
      'replacesId', basis.replaces_id,
      'reason', basis.reason,
      'kind', basis.kind,
      'fixedPriceCents', basis.fixed_price_cents,
      'fixedPriceText', basis.fixed_price_text,
      'pricing', basis.pricing,
      'orderedByName', basis.ordered_by_name,
      'orderedOn', basis.ordered_on,
      'orderChannel', basis.order_channel,
      'note', basis.note,
      'recordedAt', basis.created_at,
      -- A former member stays named, without their current email.
      'recordedBy', (select jsonb_build_object('firstName', profile.first_name,
          'lastName', profile.last_name,
          'email', case when exists (select 1 from public.organization_members member
            where member.organization_id = p_organization_id and member.user_id = profile.id)
            then profile.email end)
        from public.profiles profile where profile.id = basis.created_by)
    ) order by basis.version desc), '[]'::jsonb)
  from public.work_charging_bases basis
  where basis.organization_id = p_organization_id
    and ((p_kind = 'job' and basis.job_id = p_work_id) or (p_kind = 'project' and basis.project_id = p_work_id));
$$;
revoke all on function public.get_work_charging_bases(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.get_work_charging_bases(uuid, text, uuid) to service_role;

-- 5. As in 20270701160000; work holding a charging basis is work with history.
create or replace function app_private.prevent_historic_work_delete()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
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
$function$;
