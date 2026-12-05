-- The billing review lists each released change of a work's orders beside
-- the orders' own lines (werk-flow/werkflow-planning#753, E2a H1d).
--
-- 1. billing_step_positions: a position's source may be a line of a change
--    (order_change_lines, 20271020130000), source kind `nachtrag`, of the
--    position's own organization (a composite key). source_key names it by
--    the line's id, as it names an order line.
-- 2. billing_order_changes: the changes of a work's orders that are billable
--    now: the Nachtrag stands released and agreed for the revision its
--    Nachtragsangebot priced (order_change_state) and is not withdrawn. A
--    disputed, declined or withdrawn Nachtrag's change is not billable.
--    billing_line_totals: billing_source_totals of 20271001090000 and what
--    every step handed on of each change line.
-- 3. save_billing_step, rebuilt from 20271001190000: a new position may name
--    a priced line of a billable change of the work at the line's own price,
--    with its text and unit, and no cost; a correction also reaches a change
--    line the step it corrects holds, so a Nachtrag disputed after a step is
--    handed back at the frozen price. The Nachtrag rows of the named lines are
--    held before anything else the step locks, as decide_order_extra takes
--    them, so a change stays billable until the step commits. What remains of
--    a change line is its quantity minus what every step handed on, checked
--    with the order lines under the organization's lock.
-- 4. get_billing_review, rebuilt from 20271001190000: `changes`, each
--    billable change with its Nachtragsangebot's number, the Nachweis title it
--    priced and its priced lines with what steps handed on; material planned
--    from a change line is part of an order's price, as material planned from
--    an order line; a change position's sourceId is its line's id.
--
-- The amounts come from the server by E1's line rule, as in 20271001090000:
-- no SQL here prices a line. Only the server reads either table, with the
-- service role.
--
-- Expand-only: a new nullable column with its key, a unique index on a
-- primary key and its organization, a source_key that keeps its value for
-- every existing row, a wider source check, two new private functions; both
-- public functions keep their signatures, and get_billing_review's answer
-- only gains a key.
--
-- Prevention: Tier 1 (the checks under the organization's lock, no client
-- grant), Tier 2 supabase/tests/billing_order_changes.sql.

-- 1. A change line on a position.
-- @destructive: after release 7a6be1e7d: id is the primary key, so every existing row already holds a unique pair
create unique index order_change_lines_id_organization_unique on public.order_change_lines (id, organization_id);
alter table public.billing_step_positions add column change_line_id uuid;
-- A position's change line is one of its own organization.
-- @destructive: after release 7a6be1e7d: the key binds only the new column, which every existing row leaves null
alter table public.billing_step_positions add constraint billing_step_positions_change_line_fk
  foreign key (change_line_id, organization_id) references public.order_change_lines (id, organization_id);
alter table public.billing_step_positions
  alter column source_key set expression as (
    coalesce(order_line_id::text, material_line_id::text, change_line_id::text,
      source_kind || ':' || time_job_id::text || ':' || time_user_id::text)
  );

-- @destructive: after release 7a6be1e7d: the rule is replaced by a wider one in the next statement, which keeps every row a previous build writes
alter table public.billing_step_positions drop constraint billing_step_positions_source_check;
-- @destructive: after release 7a6be1e7d: the wider rule keeps every row a previous build writes; it only admits a change line
alter table public.billing_step_positions add constraint billing_step_positions_source_check check (
  (source_kind = 'auftragsumfang' and order_line_id is not null and material_line_id is null
    and change_line_id is null and time_job_id is null and time_user_id is null)
  or (source_kind = 'material' and material_line_id is not null and order_line_id is null
    and change_line_id is null and time_job_id is null and time_user_id is null)
  or (source_kind = 'nachtrag' and change_line_id is not null and order_line_id is null
    and material_line_id is null and time_job_id is null and time_user_id is null)
  or (source_kind in ('time', 'travel') and time_job_id is not null and time_user_id is not null
    and order_line_id is null and material_line_id is null and change_line_id is null and unit = 'hour')
) not valid;

create index billing_step_positions_change_line_idx on public.billing_step_positions (change_line_id, organization_id)
  where change_line_id is not null;

-- 2. The changes of the job or project p_work_id (p_kind 'job' or 'project') that are billable now:
-- each accepted Nachtragsangebot of one of its orders whose Nachtrag stands released and agreed for
-- the revision it priced, and is not withdrawn.
create function app_private.billing_order_changes(p_organization_id uuid, p_kind text, p_work_id uuid)
returns table (acceptance_id uuid, offer_number text, title text, created_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select change.id, change_offer.offer_number, revision.title, change.created_at
  from public.orders work_order
  join public.order_extra_offers link
    on link.organization_id = p_organization_id and link.order_id = work_order.id
  join public.order_extras extra
    on extra.organization_id = p_organization_id and extra.id = link.order_extra_id
  join public.offer_acceptances change
    on change.organization_id = p_organization_id and change.offer_id = link.offer_id
  join public.offers change_offer
    on change_offer.organization_id = p_organization_id and change_offer.id = link.offer_id
  join public.work_artifact_revisions revision
    on revision.organization_id = p_organization_id and revision.id = link.evidence_revision_id
  cross join lateral app_private.order_change_state(p_organization_id, link.order_extra_id,
    link.evidence_revision_id) state
  where work_order.organization_id = p_organization_id
    and ((p_kind = 'job' and work_order.job_id = p_work_id)
      or (p_kind = 'project' and work_order.project_id = p_work_id))
    and state.decision = 'released' and state.price_status = 'agreed' and extra.lead_state <> 'withdrawn';
$$;
revoke all on function app_private.billing_order_changes(uuid, text, uuid) from public, anon, authenticated;
grant execute on function app_private.billing_order_changes(uuid, text, uuid) to service_role;

-- What every step handed on of the order, material and change lines named, billable and excluded
-- apart, beside what each holds.
create function app_private.billing_line_totals(p_organization_id uuid, p_order_line_ids uuid[],
  p_material_line_ids uuid[], p_change_line_ids uuid[])
returns table (source_kind text, source_id uuid, available numeric, billable numeric, excluded numeric)
language sql stable security invoker set search_path = '' as $$
  select * from app_private.billing_source_totals(p_organization_id, p_order_line_ids, p_material_line_ids)
  union all
  select 'nachtrag', line.id, line.quantity,
    coalesce(sum(position.quantity) filter (where position.decision = 'billable'), 0),
    coalesce(sum(position.quantity) filter (where position.decision = 'excluded'), 0)
  from public.order_change_lines line
  left join public.billing_step_positions position
    on position.organization_id = p_organization_id and position.change_line_id = line.id
  where line.organization_id = p_organization_id and line.id = any (p_change_line_ids)
  group by line.id, line.quantity;
$$;
revoke all on function app_private.billing_line_totals(uuid, uuid[], uuid[], uuid[]) from public, anon, authenticated;
grant execute on function app_private.billing_line_totals(uuid, uuid[], uuid[], uuid[]) to service_role;

-- 3. Saves the billing step of the job or project p_work_id (p_kind 'job' or
-- 'project') as p_actor_id, while the work holds p_expected_steps steps.
-- p_positions is an array of {sourceKind, sourceId, quantity, decision,
-- reason, unitPriceCents, priceQuantity, taxRateBasisPoints, amountCents,
-- unitLabel}; an order or change line's name, unit and label come from the
-- line, a material line's name and unit from its article. A `nachtrag`
-- position names a priced line of a billable change of the work
-- (billing_order_changes) at the line's own price. A time or travel position
-- names `jobId:userId` as its sourceId and carries its name, `available` (the
-- person's approved hours on the job as the server read them at
-- p_time_revision) and `rateLeistungId` (the Leistung that priced it, or
-- null). A new material position keeps the cost per price quantity of its
-- line's newest use, read here under the line's lock; a new time position the
-- cost rate of its Leistung on the Berlin day; an order or change line keeps
-- none. A correction names the work's step p_corrects_step_id and hands back,
-- as negative quantities at that step's prices, what it handed on; its
-- positions also carry costAmountCents and costPriceQuantity, the frozen cost
-- basis of the position they hand back.
-- The answer is {stepId, number, replay}. A call under the attempt key of an
-- earlier step answers it with replay true and writes nothing.
-- Refusals: invalid_input, not_authorized, work_not_found, work_without_order,
-- billing_changed (another step was saved meanwhile), time_changed (recorded
-- time changed since the server read it), step_not_found, step_is_correction
-- (the named step is a correction itself), source_not_found,
-- quantity_exceeds_remaining.
create or replace function public.save_billing_step(
  p_actor_id uuid,
  p_organization_id uuid,
  p_kind text,
  p_work_id uuid,
  p_expected_steps integer,
  p_attempt_key uuid,
  p_corrects_step_id uuid,
  p_positions jsonb,
  p_time_revision bigint default null
)
returns jsonb
language plpgsql
security invoker
set search_path to ''
as $$
declare
  v_earlier public.billing_steps;
  v_step_id uuid;
  v_count integer;
  v_inserted integer;
  v_has_time boolean;
begin
  if p_actor_id is null or p_organization_id is null or p_work_id is null or p_attempt_key is null
    or p_expected_steps is null or p_kind is null or p_kind not in ('job', 'project')
    or jsonb_typeof(p_positions) is distinct from 'array' or jsonb_array_length(p_positions) = 0
    or jsonb_array_length(p_positions) > 1000
  then
    raise exception 'invalid_input';
  end if;
  v_has_time := exists (
    select 1 from jsonb_array_elements(p_positions) item(value)
    where item.value ->> 'sourceKind' in ('time', 'travel'));
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  -- One step at a time per organization: every total below is read after the previous step committed.
  perform pg_advisory_xact_lock(hashtextextended('billing_step:' || p_organization_id::text, 0));

  -- A Nachtrag's decision and price change under its row lock (decide_order_extra), before it plans
  -- material: held here first, so each change named below stays as billable as read until this step
  -- commits.
  perform 1 from public.order_extras extra
  where extra.organization_id = p_organization_id and extra.id in (
    select link.order_extra_id from public.order_change_lines line
    join public.offer_acceptances change on change.organization_id = p_organization_id
      and change.id = line.acceptance_id
    join public.order_extra_offers link on link.organization_id = p_organization_id
      and link.offer_id = change.offer_id
    where line.organization_id = p_organization_id and line.id in (
      select case when item.value ->> 'sourceKind' = 'nachtrag' then (item.value ->> 'sourceId')::uuid end
      from jsonb_array_elements(p_positions) item(value)))
  order by extra.id
  for share;

  -- A use or its correction changes a material line under its row lock: taken in a fixed order
  -- here, so every used quantity read below stays as read until this step commits.
  perform 1 from public.job_material_lines line
  where line.organization_id = p_organization_id and line.id in (
    select (item.value ->> 'sourceId')::uuid from jsonb_array_elements(p_positions) item(value)
    where item.value ->> 'sourceKind' = 'material')
  order by line.id
  for no key update;

  select * into v_earlier from public.billing_steps step
  where step.organization_id = p_organization_id and step.attempt_key = p_attempt_key;
  if found then
    if coalesce(v_earlier.job_id, v_earlier.project_id) <> p_work_id then raise exception 'invalid_input'; end if;
    return jsonb_build_object('stepId', v_earlier.id, 'number', v_earlier.number, 'replay', true);
  end if;

  -- The approved hours each new time position carries are those of p_time_revision: refused once
  -- any time changed since, and held as they are until this step commits.
  if v_has_time and p_corrects_step_id is null
    and app_private.lock_time_timeline_revision(p_organization_id) is distinct from p_time_revision
  then
    raise exception 'time_changed';
  end if;

  if p_kind = 'job' then
    perform 1 from public.jobs job where job.organization_id = p_organization_id and job.id = p_work_id;
  else
    perform 1 from public.projects project
    where project.organization_id = p_organization_id and project.id = p_work_id;
  end if;
  if not found then raise exception 'work_not_found'; end if;
  if not exists (
    select 1 from public.orders work_order
    where work_order.organization_id = p_organization_id
      and ((p_kind = 'job' and work_order.job_id = p_work_id)
        or (p_kind = 'project' and work_order.project_id = p_work_id))
  ) then
    raise exception 'work_without_order';
  end if;
  select count(*) into v_count from public.billing_steps step
  where step.organization_id = p_organization_id
    and ((p_kind = 'job' and step.job_id = p_work_id) or (p_kind = 'project' and step.project_id = p_work_id));
  if v_count <> p_expected_steps then raise exception 'billing_changed'; end if;
  if p_corrects_step_id is not null and not exists (
    select 1 from public.billing_steps step
    where step.organization_id = p_organization_id and step.id = p_corrects_step_id
      and coalesce(step.job_id, step.project_id) = p_work_id
  ) then
    raise exception 'step_not_found';
  end if;
  -- A correction names an original step: correcting a correction would value a part of a part.
  if exists (
    select 1 from public.billing_steps step
    where step.organization_id = p_organization_id and step.id = p_corrects_step_id
      and step.corrects_step_id is not null
  ) then
    raise exception 'step_is_correction';
  end if;

  insert into public.billing_steps (organization_id, job_id, project_id, number, corrects_step_id,
    attempt_key, created_by)
  values (p_organization_id, case when p_kind = 'job' then p_work_id end,
    case when p_kind = 'project' then p_work_id end, v_count + 1, p_corrects_step_id, p_attempt_key, p_actor_id)
  returning id into v_step_id;

  -- Each position takes its text and unit from its source, which must be the work's: an order
  -- line of one of its orders or a line of a billable change of them, each at its own price, a
  -- material line booked on it, or a person's time on one of its jobs. A correction also reaches a
  -- source its step holds that has moved to other work or whose change is no longer billable since.
  with input as (
    select item.ordinality, item.value ->> 'sourceKind' as source_kind,
      case when item.value ->> 'sourceKind' in ('auftragsumfang', 'material', 'nachtrag')
        then (item.value ->> 'sourceId')::uuid end as source_id,
      case when item.value ->> 'sourceKind' in ('time', 'travel')
        then split_part(item.value ->> 'sourceId', ':', 1)::uuid end as time_job_id,
      case when item.value ->> 'sourceKind' in ('time', 'travel')
        then nullif(split_part(item.value ->> 'sourceId', ':', 2), '')::uuid end as time_user_id,
      (item.value ->> 'quantity')::numeric(12, 3) as quantity,
      item.value ->> 'decision' as decision, nullif(btrim(item.value ->> 'reason'), '') as reason,
      (item.value ->> 'unitPriceCents')::bigint as unit_price_cents,
      (item.value ->> 'priceQuantity')::integer as price_quantity,
      (item.value ->> 'taxRateBasisPoints')::integer as tax_rate_basis_points,
      (item.value ->> 'amountCents')::bigint as amount_cents,
      (item.value ->> 'costAmountCents')::bigint as cost_amount_cents,
      (item.value ->> 'costPriceQuantity')::integer as cost_price_quantity, item.value ->> 'unitLabel' as unit_label,
      nullif(btrim(item.value ->> 'name'), '') as input_name,
      (item.value ->> 'rateLeistungId')::uuid as rate_leistung_id
    from jsonb_array_elements(p_positions) with ordinality item(value, ordinality)
  ),
  billable_changes as (
    select change.acceptance_id from app_private.billing_order_changes(p_organization_id, p_kind, p_work_id) change
  ),
  resolved as (
    select input.*, line.id as order_line_id, null::uuid as material_line_id, null::uuid as change_line_id,
      null::uuid as resolved_time_job_id, line.name, line.unit, line.unit_label as source_unit_label,
      null::bigint as kept_cost_amount_cents, null::integer as kept_cost_price_quantity
    from input
    join public.order_lines line on line.organization_id = p_organization_id and line.id = input.source_id
      and line.kind = 'free' and line.quantity is not null
      and line.unit_price_cents = input.unit_price_cents and line.price_quantity = input.price_quantity
      and line.tax_rate_basis_points = input.tax_rate_basis_points
    join public.orders work_order on work_order.organization_id = p_organization_id
      and work_order.id = line.order_id
      and ((p_kind = 'job' and work_order.job_id = p_work_id)
        or (p_kind = 'project' and work_order.project_id = p_work_id))
    where input.source_kind = 'auftragsumfang'
    union all
    -- A change line at its own price, while its change is billable; no cost, as an order line.
    select input.*, null::uuid, null::uuid, line.id, null::uuid, line.name, line.unit, line.unit_label,
      null::bigint, null::integer
    from input
    join public.order_change_lines line on line.organization_id = p_organization_id and line.id = input.source_id
      and line.kind = 'free' and line.quantity is not null
      and line.unit_price_cents = input.unit_price_cents and line.price_quantity = input.price_quantity
      and line.tax_rate_basis_points = input.tax_rate_basis_points
    where input.source_kind = 'nachtrag'
      and (line.acceptance_id in (select billable_changes.acceptance_id from billable_changes)
        or exists (
          select 1 from public.billing_step_positions corrected
          where corrected.organization_id = p_organization_id and corrected.step_id = p_corrects_step_id
            and corrected.change_line_id = line.id))
    union all
    -- Material counts in the unit its uses were recorded in, also after its article's unit changed.
    -- A correction hands back at the cost basis it names, which the check below holds to the corrected
    -- position's; a new position keeps its line's newest use's cost basis, as the line's lock holds it.
    select input.*, null::uuid, line.id, null::uuid, null::uuid, item.name,
      coalesce((select event.unit from public.job_material_use_events event
        where event.organization_id = p_organization_id and event.job_material_line_id = line.id
        order by event.created_at, event.id limit 1), item.unit),
      input.unit_label,
      case when p_corrects_step_id is null then newest_use.cost_amount_cents else input.cost_amount_cents end,
      case when p_corrects_step_id is null then newest_use.cost_price_quantity else input.cost_price_quantity end
    from input
    join public.job_material_lines line on line.organization_id = p_organization_id
      and line.id = input.source_id and line.status <> 'cancelled'
      and ((p_kind = 'job' and line.job_id = p_work_id) or (p_kind = 'project' and line.project_id = p_work_id)
        or exists (
          select 1 from public.billing_step_positions corrected
          where corrected.organization_id = p_organization_id and corrected.step_id = p_corrects_step_id
            and corrected.material_line_id = line.id))
    join public.inventory_items item on item.organization_id = p_organization_id and item.id = line.item_id
    left join lateral (
      select event.cost_amount_cents, event.cost_price_quantity from public.job_material_use_events event
      where event.organization_id = p_organization_id and event.job_material_line_id = line.id
        and event.quantity > 0
      order by event.created_at desc, event.id desc limit 1
    ) newest_use on true
    where input.source_kind = 'material'
    union all
    -- A person's time or travel on a job of the work, in hours, named by the server. A new position
    -- keeps its Leistung's cost rate of the Berlin day, read under the step's lock.
    select input.*, null::uuid, null::uuid, null::uuid, job.id, input.input_name, 'hour', input.unit_label,
      case when p_corrects_step_id is null then rate.cost_rate_cents::bigint else input.cost_amount_cents end,
      case when p_corrects_step_id is null then case when rate.cost_rate_cents is not null then 1 end
        else input.cost_price_quantity end
    from input
    join public.jobs job on job.organization_id = p_organization_id and job.id = input.time_job_id
      and ((p_kind = 'job' and job.id = p_work_id) or (p_kind = 'project' and job.project_id = p_work_id)
        or exists (
          select 1 from public.billing_step_positions corrected
          where corrected.organization_id = p_organization_id and corrected.step_id = p_corrects_step_id
            and corrected.source_kind = input.source_kind and corrected.time_job_id = job.id
            and corrected.time_user_id = input.time_user_id))
    left join lateral (
      select price.cost_rate_cents
      from public.leistung_prices_on_day(p_organization_id, array[input.rate_leistung_id],
        (now() at time zone 'Europe/Berlin')::date) price
    ) rate on input.rate_leistung_id is not null
    where input.source_kind in ('time', 'travel') and input.time_user_id is not null
      and input.input_name is not null and char_length(input.input_name) <= 300
  )
  insert into public.billing_step_positions (organization_id, step_id, position, source_kind, order_line_id,
    material_line_id, change_line_id, time_job_id, time_user_id, name, unit, unit_label, quantity, decision,
    exclusion_reason, unit_price_cents, price_quantity, tax_rate_basis_points, amount_cents, cost_amount_cents,
    cost_price_quantity)
  select p_organization_id, v_step_id, resolved.ordinality, resolved.source_kind, resolved.order_line_id,
    resolved.material_line_id, resolved.change_line_id, resolved.resolved_time_job_id,
    case when resolved.resolved_time_job_id is not null then resolved.time_user_id end, resolved.name,
    resolved.unit, coalesce(resolved.source_unit_label, resolved.unit),
    resolved.quantity, resolved.decision, resolved.reason, resolved.unit_price_cents, resolved.price_quantity,
    resolved.tax_rate_basis_points, resolved.amount_cents,
    case when resolved.kept_cost_price_quantity is not null then resolved.kept_cost_amount_cents end,
    case when resolved.kept_cost_amount_cents is not null then resolved.kept_cost_price_quantity end
  from resolved;
  get diagnostics v_inserted = row_count;
  if v_inserted <> jsonb_array_length(p_positions) then raise exception 'source_not_found'; end if;

  -- A step hands on in the sign of what remains.
  if p_corrects_step_id is null and exists (
    select 1 from public.billing_step_positions position
    join app_private.billing_line_totals(p_organization_id, array[position.order_line_id],
      array[position.material_line_id], array[position.change_line_id]) total
      on total.source_id = coalesce(position.order_line_id, position.material_line_id, position.change_line_id)
    where position.organization_id = p_organization_id and position.step_id = v_step_id
      and sign(position.quantity) <> sign(total.available)
  ) then
    raise exception 'quantity_exceeds_remaining';
  end if;
  -- A correction only hands back, at the price, VAT rate and cost of a position of the step it
  -- names, and per source and decision never more than that step handed on less what earlier
  -- corrections of it handed back.
  if p_corrects_step_id is not null and (
    exists (
      select 1 from public.billing_step_positions position
      where position.organization_id = p_organization_id and position.step_id = v_step_id
        and not exists (
          select 1 from public.billing_step_positions corrected
          where corrected.organization_id = p_organization_id and corrected.step_id = p_corrects_step_id
            and corrected.source_kind = position.source_kind and corrected.decision = position.decision
            and corrected.source_key = position.source_key
            and corrected.unit_price_cents = position.unit_price_cents
            and corrected.price_quantity = position.price_quantity
            and corrected.tax_rate_basis_points = position.tax_rate_basis_points
            and corrected.cost_amount_cents is not distinct from position.cost_amount_cents
            and corrected.cost_price_quantity is not distinct from position.cost_price_quantity
            and sign(corrected.quantity) = -sign(position.quantity)))
    or exists (
      select 1 from public.billing_step_positions position
      join public.billing_steps step on step.organization_id = p_organization_id and step.id = position.step_id
      where position.organization_id = p_organization_id
        and (position.step_id = p_corrects_step_id or step.corrects_step_id = p_corrects_step_id)
      group by position.source_key, position.decision
      having app_private.billing_overshoot(sum(position.quantity),
        coalesce(sum(position.quantity) filter (where position.step_id = p_corrects_step_id), 0)) > 0)
  ) then
    raise exception 'quantity_exceeds_remaining';
  end if;
  -- Neither a credit nor a correction of time takes back more than the steps hold: per source, a
  -- decision's total, and billed time's per frozen price, stay at or above 0. So a credit and a
  -- correction never take back the same hours or cents, and a credit only at a price that was billed.
  if v_has_time and exists (
    select 1 from public.billing_step_positions position
    where position.organization_id = p_organization_id and position.source_key in (
      select touched.source_key from public.billing_step_positions touched
      where touched.organization_id = p_organization_id and touched.step_id = v_step_id
        and touched.source_kind in ('time', 'travel'))
    group by grouping sets ((position.source_key, position.decision),
      (position.source_key, position.decision, position.unit_price_cents, position.price_quantity,
        position.tax_rate_basis_points))
    having (sum(position.quantity) < 0
      and (grouping(position.unit_price_cents) = 1 or position.decision = 'billable'))
      or (grouping(position.unit_price_cents) = 0 and position.decision = 'billable'
        and sum(position.amount_cents) < 0)
  ) then
    raise exception 'quantity_exceeds_remaining';
  end if;
  -- Nothing beyond what remains: per source, the total and each decision's total stay within
  -- 0 … available, or move closer to it when a correction event lowered the available quantity.
  if exists (
    with touched as (
      select array_agg(distinct position.order_line_id) filter (where position.order_line_id is not null) as orders,
        array_agg(distinct position.material_line_id) filter (where position.material_line_id is not null) as materials,
        array_agg(distinct position.change_line_id) filter (where position.change_line_id is not null) as changes
      from public.billing_step_positions position
      where position.organization_id = p_organization_id and position.step_id = v_step_id
    ),
    this_step as (
      select coalesce(position.order_line_id, position.material_line_id, position.change_line_id) as source_id,
        coalesce(sum(position.quantity) filter (where position.decision = 'billable'), 0) as billable,
        coalesce(sum(position.quantity) filter (where position.decision = 'excluded'), 0) as excluded
      from public.billing_step_positions position
      where position.organization_id = p_organization_id and position.step_id = v_step_id
      group by 1
    )
    select 1
    from touched
    cross join lateral app_private.billing_line_totals(p_organization_id, coalesce(touched.orders, '{}'),
      coalesce(touched.materials, '{}'), coalesce(touched.changes, '{}')) total
    join this_step on this_step.source_id = total.source_id
    where app_private.billing_overshoot(total.billable + total.excluded, total.available)
        > app_private.billing_overshoot(total.billable + total.excluded - this_step.billable - this_step.excluded,
          total.available)
      or app_private.billing_overshoot(total.billable, total.available)
        > app_private.billing_overshoot(total.billable - this_step.billable, total.available)
      or app_private.billing_overshoot(total.excluded, total.available)
        > app_private.billing_overshoot(total.excluded - this_step.excluded, total.available)
  ) then
    raise exception 'quantity_exceeds_remaining';
  end if;
  -- Approved time: one approved total per source, never negative. A new step hands on in the sign
  -- of what remains, at most all of it: a Zeitkorrektur that lowered the approved time leaves a
  -- negative remainder, handed on as a credit. Each decision's total moves only toward 0 … approved
  -- and never below 0, so a credit takes back what was billed, and an exclusion what was excluded.
  if p_corrects_step_id is null and v_has_time then
    if exists (
      select 1 from public.billing_step_positions position
      join jsonb_array_elements(p_positions) with ordinality item(value, ordinality)
        on item.ordinality = position.position
      where position.organization_id = p_organization_id and position.step_id = v_step_id
        and position.source_kind in ('time', 'travel')
      group by position.source_key
      having count(distinct item.value ->> 'available') <> 1
        or count(item.value ->> 'available') <> count(*)
        or min((item.value ->> 'available')::numeric(12, 3)) < 0
    ) then
      raise exception 'invalid_input';
    end if;
    if exists (
      with this_step as (
        select position.source_key, min((item.value ->> 'available')::numeric(12, 3)) as available,
          sum(position.quantity) as quantity,
          coalesce(sum(position.quantity) filter (where position.decision = 'billable'), 0) as billable,
          coalesce(sum(position.quantity) filter (where position.decision = 'excluded'), 0) as excluded
        from public.billing_step_positions position
        join jsonb_array_elements(p_positions) with ordinality item(value, ordinality)
          on item.ordinality = position.position
        where position.organization_id = p_organization_id and position.step_id = v_step_id
          and position.source_kind in ('time', 'travel')
        group by position.source_key
      ),
      earlier as (
        select position.source_key,
          coalesce(sum(position.quantity) filter (where position.decision = 'billable'), 0) as billable,
          coalesce(sum(position.quantity) filter (where position.decision = 'excluded'), 0) as excluded
        from public.billing_step_positions position
        where position.organization_id = p_organization_id and position.step_id <> v_step_id
          and position.source_key in (select this_step.source_key from this_step)
        group by position.source_key
      )
      select 1
      from this_step
      left join earlier on earlier.source_key = this_step.source_key
      cross join lateral (select this_step.available - coalesce(earlier.billable, 0)
        - coalesce(earlier.excluded, 0) as remaining) open
      where exists (
          select 1 from public.billing_step_positions position
          where position.organization_id = p_organization_id and position.step_id = v_step_id
            and position.source_key = this_step.source_key and sign(position.quantity) <> sign(open.remaining))
        or abs(this_step.quantity) > abs(open.remaining)
        or app_private.billing_overshoot(coalesce(earlier.billable, 0) + this_step.billable, this_step.available)
          > app_private.billing_overshoot(coalesce(earlier.billable, 0), this_step.available)
        or app_private.billing_overshoot(coalesce(earlier.excluded, 0) + this_step.excluded, this_step.available)
          > app_private.billing_overshoot(coalesce(earlier.excluded, 0), this_step.available)
        -- A credit takes back no more of a decision than steps handed on as it.
        or coalesce(earlier.billable, 0) + this_step.billable < 0
        or coalesce(earlier.excluded, 0) + this_step.excluded < 0
    ) then
      raise exception 'quantity_exceeds_remaining';
    end if;
  end if;

  -- The reviewed material on its line: what the steps handed on as billable, and whether the
  -- office excluded all it decided so far.
  update public.job_material_lines line set
    billable_quantity = greatest(total.billable, 0),
    is_billable = total.billable > 0 or total.excluded = 0
  from app_private.billing_source_totals(p_organization_id, '{}', (
    select array_agg(distinct position.material_line_id) from public.billing_step_positions position
    where position.organization_id = p_organization_id and position.step_id = v_step_id
      and position.material_line_id is not null
  )) total
  where line.organization_id = p_organization_id and line.id = total.source_id;

  return jsonb_build_object('stepId', v_step_id, 'number', v_count + 1, 'replay', false);
end;
$$;

-- 4. The billing review of the job or project p_work_id for the office, as in
-- 20271001190000: {orders, material, timeJobs, time, steps} and now changes:
-- [{id, offerNumber, title, lines}], each billable change of the
-- work's orders (billing_order_changes) in the order it was accepted, with its
-- Nachtragsangebot's number, the Nachweis title it priced and its priced
-- lines in the shape of an order's, with what every step handed on. Material
-- planned from an order or change line is `fromOrder`. A change position's
-- sourceId is its line's id.
create or replace function public.get_billing_review(p_organization_id uuid, p_kind text, p_work_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with work_orders as (
    select work_order.id, work_order.created_at, work_order.offer_id, offer.offer_number
    from public.orders work_order
    join public.offers offer on offer.id = work_order.offer_id and offer.organization_id = p_organization_id
    where work_order.organization_id = p_organization_id
      and ((p_kind = 'job' and work_order.job_id = p_work_id)
        or (p_kind = 'project' and work_order.project_id = p_work_id))
  ),
  order_sources as (
    select line.* from public.order_lines line
    join work_orders on work_orders.id = line.order_id
    where line.organization_id = p_organization_id and line.kind = 'free' and line.quantity is not null
  ),
  billable_changes as (
    select * from app_private.billing_order_changes(p_organization_id, p_kind, p_work_id)
  ),
  change_sources as (
    select line.* from public.order_change_lines line
    join billable_changes change on change.acceptance_id = line.acceptance_id
    where line.organization_id = p_organization_id and line.kind = 'free' and line.quantity is not null
  ),
  material_sources as (
    select line.id, line.source_kind in ('order_line', 'order_change_line') as from_order, item.is_billable
    from public.job_material_lines line
    join public.inventory_items item on item.organization_id = p_organization_id and item.id = line.item_id
    where line.organization_id = p_organization_id and line.status <> 'cancelled'
      and ((p_kind = 'job' and line.job_id = p_work_id) or (p_kind = 'project' and line.project_id = p_work_id))
  ),
  totals as (
    select * from app_private.billing_line_totals(p_organization_id,
      coalesce((select array_agg(id) from order_sources), '{}'),
      coalesce((select array_agg(id) from material_sources), '{}'),
      coalesce((select array_agg(id) from change_sources), '{}'))
  ),
  time_jobs as (
    select job.id, job.job_number, job.title from public.jobs job
    where job.organization_id = p_organization_id
      and ((p_kind = 'job' and job.id = p_work_id) or (p_kind = 'project' and job.project_id = p_work_id))
  ),
  time_positions as (
    select position.*, step.created_at as step_created_at, step.number as step_number
    from public.billing_step_positions position
    join public.billing_steps step on step.organization_id = p_organization_id and step.id = position.step_id
    join time_jobs on time_jobs.id = position.time_job_id
    where position.organization_id = p_organization_id and position.source_kind in ('time', 'travel')
  ),
  -- What every step holds billed of a time source at each price, its credits and corrections
  -- included; a price billed most recently first.
  time_prices as (
    select position.source_kind, position.time_job_id, position.time_user_id, position.unit_price_cents,
      position.price_quantity, position.tax_rate_basis_points, sum(position.quantity) as held,
      max(position.step_created_at) filter (where position.quantity > 0) as billed_at,
      max(position.step_number) filter (where position.quantity > 0) as billed_number
    from time_positions position
    where position.decision = 'billable'
    group by position.source_kind, position.time_job_id, position.time_user_id, position.unit_price_cents,
      position.price_quantity, position.tax_rate_basis_points
  ),
  time_totals as (
    select position.source_kind, position.time_job_id, position.time_user_id,
      coalesce(sum(position.quantity) filter (where position.decision = 'billable'), 0) as billable,
      coalesce(sum(position.quantity) filter (where position.decision = 'excluded'), 0) as excluded,
      (select jsonb_build_object('unitPriceCents', price.unit_price_cents, 'priceQuantity', price.price_quantity,
          'taxRateBasisPoints', price.tax_rate_basis_points, 'held', price.held::text)
        from time_prices price
        where price.source_kind = position.source_kind and price.time_job_id = position.time_job_id
          and price.time_user_id = position.time_user_id and price.held > 0 and price.billed_at is not null
        order by price.billed_at desc, price.billed_number desc, price.unit_price_cents desc
        limit 1) as last_price
    from time_positions position
    group by position.source_kind, position.time_job_id, position.time_user_id
  ),
  steps as (
    select step.* from public.billing_steps step
    where step.organization_id = p_organization_id
      and ((p_kind = 'job' and step.job_id = p_work_id) or (p_kind = 'project' and step.project_id = p_work_id))
  )
  select jsonb_build_object(
    'orders', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', work_orders.id,
          'offerId', work_orders.offer_id,
          'offerNumber', work_orders.offer_number,
          'lines', (
            select coalesce(jsonb_agg(jsonb_build_object(
                'id', line.id, 'number', line.number, 'name', line.name, 'quantity', line.quantity::text,
                'unit', line.unit, 'unitLabel', line.unit_label, 'unitPriceCents', line.unit_price_cents,
                'priceQuantity', line.price_quantity, 'taxRateBasisPoints', line.tax_rate_basis_points,
                'billable', total.billable::text, 'excluded', total.excluded::text)
              order by line.position), '[]'::jsonb)
            from order_sources line
            join totals total on total.source_kind = 'auftragsumfang' and total.source_id = line.id
            where line.order_id = work_orders.id)
        ) order by work_orders.created_at, work_orders.id), '[]'::jsonb)
      from work_orders),
    'changes', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', change.acceptance_id,
          'offerNumber', change.offer_number,
          'title', change.title,
          'lines', (
            select coalesce(jsonb_agg(jsonb_build_object(
                'id', line.id, 'number', line.number, 'name', line.name, 'quantity', line.quantity::text,
                'unit', line.unit, 'unitLabel', line.unit_label, 'unitPriceCents', line.unit_price_cents,
                'priceQuantity', line.price_quantity, 'taxRateBasisPoints', line.tax_rate_basis_points,
                'billable', total.billable::text, 'excluded', total.excluded::text)
              order by line.position), '[]'::jsonb)
            from change_sources line
            join totals total on total.source_kind = 'nachtrag' and total.source_id = line.id
            where line.acceptance_id = change.acceptance_id)
        ) order by change.created_at, change.acceptance_id), '[]'::jsonb)
      from billable_changes change),
    'material', (
      select coalesce(jsonb_agg(jsonb_build_object('lineId', total.source_id,
          'billable', total.billable::text, 'excluded', total.excluded::text,
          'fromOrder', coalesce(source.from_order, false), 'articleBillable', source.is_billable)), '[]'::jsonb)
      from totals total join material_sources source on source.id = total.source_id
      where total.source_kind = 'material'),
    'timeJobs', (
      select coalesce(jsonb_agg(jsonb_build_object('id', job.id, 'number', job.job_number, 'title', job.title)
        order by job.job_number, job.id), '[]'::jsonb)
      from time_jobs job),
    'time', (
      select coalesce(jsonb_agg(jsonb_build_object('kind', total.source_kind, 'jobId', total.time_job_id,
          'userId', total.time_user_id, 'billable', total.billable::text, 'excluded', total.excluded::text,
          'lastPrice', total.last_price)
        order by total.time_job_id, total.time_user_id, total.source_kind), '[]'::jsonb)
      from time_totals total),
    'steps', (
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', step.id,
          'number', step.number,
          'correctsStepId', step.corrects_step_id,
          'createdAt', step.created_at,
          'createdBy', (select jsonb_build_object('firstName', profile.first_name,
              'lastName', profile.last_name, 'email', profile.email)
            from public.profiles profile where profile.id = step.created_by),
          'positions', (
            select coalesce(jsonb_agg(jsonb_build_object(
                'id', position.id, 'sourceKind', position.source_kind,
                'sourceId', coalesce(position.order_line_id::text, position.material_line_id::text,
                  position.change_line_id::text, position.time_job_id::text || ':' || position.time_user_id::text),
                'name', position.name, 'quantity', position.quantity::text, 'unit', position.unit,
                'unitLabel', position.unit_label, 'decision', position.decision,
                'exclusionReason', position.exclusion_reason, 'unitPriceCents', position.unit_price_cents,
                'priceQuantity', position.price_quantity, 'taxRateBasisPoints', position.tax_rate_basis_points,
                'amountCents', position.amount_cents, 'costAmountCents', position.cost_amount_cents,
                'costPriceQuantity', position.cost_price_quantity)
              order by position.position), '[]'::jsonb)
            from public.billing_step_positions position
            where position.organization_id = p_organization_id and position.step_id = step.id)
        ) order by step.number), '[]'::jsonb)
      from steps step)
  );
$$;
