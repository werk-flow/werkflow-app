-- The office reviews per billing step what of a work is billable now, and the
-- next step sees what remains (werk-flow/werkflow-planning#392, E2a H1).
--
-- 1. billing_steps: one row per saved review of a job or project with an
--    order, numbered 1, 2, … per work. A correction is a new step that names
--    the step it corrects. billing_step_positions: the step's positions, each
--    with its source (an order line of the Auftragsumfang, or a job material
--    line), its quantity, billable or excluded with a reason, its frozen net
--    sale price, VAT rate and amount, and for material its kept cost. Both
--    are ledgers: no update, no delete outside an organization's teardown.
-- 2. save_billing_step: in one call it checks the actor, serialises the
--    organization's steps, refuses a step the page did not see the latest
--    state for, checks every source belongs to the work, writes the step and
--    its positions, refuses a total beyond what remains per source, and
--    writes the reviewed material into job_material_lines.billable_quantity
--    and is_billable (the E1 seam: E2a is their one writer from here on).
--    What remains of a source is its ordered quantity, or for material its
--    used quantity net of corrections, minus what every step handed on,
--    billable and excluded. The organization's advisory lock makes two steps
--    at the same time check one after the other, so nothing is handed on
--    twice, also from two works that share a material line.
-- 3. get_billing_review: the office's read of a work's sources with what
--    earlier steps handed on, and of its steps with their positions.
-- 4. record_inventory_movement: as in 20261204110000, without its writes of
--    billable_quantity, which now holds what the steps handed on as billable.
--    Every line's legacy value (taken minus returned) is reset to 0.
--
-- The amounts come from the server (lib/orders/billing-*.ts) by E1's line
-- rule; the database stores them and checks an order line's price is the
-- line's. A new material position's kept cost comes from the database: its
-- line's newest use, read under the line's lock with what remains, valued by
-- app_private.line_amount_cents, E1's line rule in SQL. Only the server reads
-- either table, with the service role: no signed-in role holds a grant on a
-- column of them, the kept cost included.
--
-- Expand-only: two new tables, two new public functions; record_inventory_movement
-- keeps its signature, result and grants, and a previous build's take or
-- return no longer moves the billable quantity it never showed in a decision.
--
-- Prevention: Tier 1 (the ledger guard, the checks under the organization's
-- lock, no client grant), Tier 2 supabase/tests/billing_steps.sql and
-- supabase/tests/billing_steps_concurrency.sql.

-- 1. The steps and their positions.
create table public.billing_steps (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  job_id uuid,
  project_id uuid,
  number integer not null,
  corrects_step_id uuid,
  attempt_key uuid not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint billing_steps_job_fk foreign key (job_id, organization_id)
    references public.jobs (id, organization_id) on delete cascade,
  constraint billing_steps_project_fk foreign key (project_id, organization_id)
    references public.projects (id, organization_id) on delete cascade,
  constraint billing_steps_corrects_fk foreign key (corrects_step_id, organization_id)
    references public.billing_steps (id, organization_id),
  constraint billing_steps_one_work check (num_nonnulls(job_id, project_id) = 1),
  constraint billing_steps_number_check check (number >= 1),
  constraint billing_steps_job_number_unique unique (job_id, number),
  constraint billing_steps_project_number_unique unique (project_id, number),
  constraint billing_steps_attempt_unique unique (organization_id, attempt_key),
  constraint billing_steps_id_organization_unique unique (id, organization_id)
);

create index billing_steps_organization_id_fk_idx on public.billing_steps (organization_id);
create index billing_steps_job_idx on public.billing_steps (job_id, organization_id) where job_id is not null;
create index billing_steps_project_idx on public.billing_steps (project_id, organization_id)
  where project_id is not null;
create index billing_steps_corrects_idx on public.billing_steps (corrects_step_id, organization_id);
create index billing_steps_created_by_idx on public.billing_steps (created_by);

create table public.billing_step_positions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  step_id uuid not null,
  -- The position's place in its step, from 1.
  position integer not null,
  -- auftragsumfang or material; time, travel, nachtrag and aufmass join later.
  source_kind text not null,
  order_line_id uuid references public.order_lines (id),
  material_line_id uuid references public.job_material_lines (id),
  name text not null,
  unit text not null,
  unit_label text not null,
  quantity numeric(12, 3) not null,
  decision text not null,
  exclusion_reason text,
  unit_price_cents bigint not null,
  price_quantity integer not null,
  tax_rate_basis_points integer not null,
  amount_cents bigint not null,
  -- What the position cost the company, and the cost per price quantity it was
  -- computed from, so a correction hands back at the same cost; null where its
  -- source has no cost (an order line) or the article had no purchase price.
  -- Office only.
  cost_cents bigint,
  cost_amount_cents bigint,
  cost_price_quantity integer,
  constraint billing_step_positions_step_fk foreign key (step_id, organization_id)
    references public.billing_steps (id, organization_id) on delete cascade,
  constraint billing_step_positions_position_unique unique (step_id, position),
  constraint billing_step_positions_position_check check (position >= 1),
  constraint billing_step_positions_source_check check (
    (source_kind = 'auftragsumfang' and order_line_id is not null and material_line_id is null)
    or (source_kind = 'material' and material_line_id is not null and order_line_id is null)
  ),
  constraint billing_step_positions_quantity_check check (quantity <> 0),
  constraint billing_step_positions_decision_check check (
    (decision = 'billable' and exclusion_reason is null)
    or (decision = 'excluded' and btrim(coalesce(exclusion_reason, '')) <> ''
      and char_length(exclusion_reason) <= 500)
  ),
  constraint billing_step_positions_cost_check check (
    (cost_cents is null) = (cost_amount_cents is null) and (cost_amount_cents is null) = (cost_price_quantity is null)
    and (cost_price_quantity is null or cost_price_quantity in (1, 10, 100, 1000))
  ),
  constraint billing_step_positions_price_check check (
    unit_price_cents >= 0 and price_quantity in (1, 10, 100, 1000)
    and tax_rate_basis_points in (0, 700, 1900)
  )
);

create index billing_step_positions_step_idx on public.billing_step_positions (step_id, organization_id);
-- One position per source and decision in a step, so a correction names exactly what it hands back.
create unique index billing_step_positions_source_unique on public.billing_step_positions
  (step_id, coalesce(order_line_id, material_line_id), decision);
create index billing_step_positions_organization_id_fk_idx on public.billing_step_positions (organization_id);
create index billing_step_positions_order_line_idx on public.billing_step_positions (order_line_id)
  where order_line_id is not null;
create index billing_step_positions_material_line_idx on public.billing_step_positions (material_line_id)
  where material_line_id is not null;

-- The server reads and writes both; no signed-in role reads a row or a column.
alter table public.billing_steps enable row level security;
revoke all on table public.billing_steps from public, anon, authenticated, service_role;
grant select, insert on table public.billing_steps to service_role;
alter table public.billing_step_positions enable row level security;
revoke all on table public.billing_step_positions from public, anon, authenticated, service_role;
grant select, insert on table public.billing_step_positions to service_role;

-- A step never changes: no update, no delete but a foreign key's set null or cascade.
create trigger guard_event_ledger_history before update or delete on public.billing_steps
  for each row execute function app_private.guard_event_ledger_history();
create trigger guard_event_ledger_history before update or delete on public.billing_step_positions
  for each row execute function app_private.guard_event_ledger_history();

-- What every step handed on of each source of the organization, billable and
-- excluded apart. Material's available quantity is its use events' sum, so a
-- correction event lowers it.
create function app_private.billing_source_totals(p_organization_id uuid, p_order_line_ids uuid[],
  p_material_line_ids uuid[])
returns table (source_kind text, source_id uuid, available numeric, billable numeric, excluded numeric)
language sql stable security invoker set search_path = '' as $$
  select 'auftragsumfang', line.id, line.quantity,
    coalesce(sum(position.quantity) filter (where position.decision = 'billable'), 0),
    coalesce(sum(position.quantity) filter (where position.decision = 'excluded'), 0)
  from public.order_lines line
  left join public.billing_step_positions position
    on position.organization_id = p_organization_id and position.order_line_id = line.id
  where line.organization_id = p_organization_id and line.id = any (p_order_line_ids)
  group by line.id, line.quantity
  union all
  select 'material', line.id,
    (select coalesce(sum(event.quantity), 0) from public.job_material_use_events event
      where event.organization_id = p_organization_id and event.job_material_line_id = line.id),
    coalesce(sum(position.quantity) filter (where position.decision = 'billable'), 0),
    coalesce(sum(position.quantity) filter (where position.decision = 'excluded'), 0)
  from public.job_material_lines line
  left join public.billing_step_positions position
    on position.organization_id = p_organization_id and position.material_line_id = line.id
  where line.organization_id = p_organization_id and line.id = any (p_material_line_ids)
  group by line.id;
$$;
revoke all on function app_private.billing_source_totals(uuid, uuid[], uuid[]) from public, anon, authenticated;
grant execute on function app_private.billing_source_totals(uuid, uuid[], uuid[]) to service_role;

-- E1's line rule (lib/inventory/line-amount.ts): quantity × amount ÷ price
-- quantity, rounded half away from zero to the cent once, in exact numeric
-- arithmetic. supabase/tests/billing_steps.sql runs line-amount.test.ts's table.
create function app_private.line_amount_cents(p_quantity numeric, p_amount_cents bigint, p_price_quantity integer)
returns bigint language sql immutable strict set search_path = '' as $$
  select (sign(p_quantity * p_amount_cents)
    * div(abs(p_quantity * p_amount_cents) * 2000 + p_price_quantity * 1000, p_price_quantity * 2000))::bigint;
$$;
revoke all on function app_private.line_amount_cents(numeric, bigint, integer) from public, anon, authenticated;
grant execute on function app_private.line_amount_cents(numeric, bigint, integer) to service_role;

-- How far a handed-on total lies outside 0 … available, in either sign: a
-- credit line's available quantity is negative.
create function app_private.billing_overshoot(p_total numeric, p_available numeric)
returns numeric language sql immutable set search_path = '' as $$
  select greatest(p_total - greatest(p_available, 0), least(p_available, 0) - p_total, 0);
$$;
revoke all on function app_private.billing_overshoot(numeric, numeric) from public, anon, authenticated;
grant execute on function app_private.billing_overshoot(numeric, numeric) to service_role;

-- 2. Saves the billing step of the job or project p_work_id (p_kind 'job' or
-- 'project') as p_actor_id, while the work holds p_expected_steps steps.
-- p_positions is an array of {sourceKind, sourceId, quantity, decision,
-- reason, unitPriceCents, priceQuantity, taxRateBasisPoints, amountCents,
-- unitLabel}; an order line's name, unit and label come from the line, a
-- material line's name and unit from its article. A new material position
-- keeps the cost of its line's newest use, read here under the line's lock; an
-- order line keeps none. A correction names the work's step
-- p_corrects_step_id and hands back, as negative quantities at that step's
-- prices, what it handed on; its positions also carry costCents,
-- costAmountCents and costPriceQuantity, the frozen cost basis of the
-- position they hand back.
-- The answer is {stepId, number, replay}. A call under the attempt key of an
-- earlier step answers it with replay true and writes nothing.
-- Refusals: invalid_input, not_authorized, work_not_found, work_without_order,
-- billing_changed (another step was saved meanwhile), step_not_found,
-- step_is_correction (the named step is a correction itself),
-- source_not_found, quantity_exceeds_remaining.
create function public.save_billing_step(
  p_actor_id uuid,
  p_organization_id uuid,
  p_kind text,
  p_work_id uuid,
  p_expected_steps integer,
  p_attempt_key uuid,
  p_corrects_step_id uuid,
  p_positions jsonb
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
begin
  if p_actor_id is null or p_organization_id is null or p_work_id is null or p_attempt_key is null
    or p_expected_steps is null or p_kind is null or p_kind not in ('job', 'project')
    or jsonb_typeof(p_positions) is distinct from 'array' or jsonb_array_length(p_positions) = 0
    or jsonb_array_length(p_positions) > 1000
  then
    raise exception 'invalid_input';
  end if;
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  -- One step at a time per organization: every total below is read after the previous step committed.
  perform pg_advisory_xact_lock(hashtextextended('billing_step:' || p_organization_id::text, 0));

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
  -- line of one of its orders at its own price, or a material line booked on it. A correction
  -- also reaches a material line its step holds that has moved to other work since.
  with input as (
    select item.ordinality, item.value ->> 'sourceKind' as source_kind,
      (item.value ->> 'sourceId')::uuid as source_id, (item.value ->> 'quantity')::numeric(12, 3) as quantity,
      item.value ->> 'decision' as decision, nullif(btrim(item.value ->> 'reason'), '') as reason,
      (item.value ->> 'unitPriceCents')::bigint as unit_price_cents,
      (item.value ->> 'priceQuantity')::integer as price_quantity,
      (item.value ->> 'taxRateBasisPoints')::integer as tax_rate_basis_points,
      (item.value ->> 'amountCents')::bigint as amount_cents, (item.value ->> 'costCents')::bigint as cost_cents,
      (item.value ->> 'costAmountCents')::bigint as cost_amount_cents,
      (item.value ->> 'costPriceQuantity')::integer as cost_price_quantity, item.value ->> 'unitLabel' as unit_label
    from jsonb_array_elements(p_positions) with ordinality item(value, ordinality)
  ),
  resolved as (
    select input.*, line.id as order_line_id, null::uuid as material_line_id, line.name, line.unit,
      line.unit_label as source_unit_label, null::bigint as kept_cost_amount_cents,
      null::integer as kept_cost_price_quantity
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
    -- Material counts in the unit its uses were recorded in, also after its article's unit changed.
    -- A correction hands back at the cost basis it names, which the check below holds to the corrected
    -- position's; a new position keeps its line's newest use's cost, as the line's lock holds it.
    select input.*, null::uuid, line.id, item.name,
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
  )
  insert into public.billing_step_positions (organization_id, step_id, position, source_kind, order_line_id,
    material_line_id, name, unit, unit_label, quantity, decision, exclusion_reason, unit_price_cents,
    price_quantity, tax_rate_basis_points, amount_cents, cost_cents, cost_amount_cents, cost_price_quantity)
  select p_organization_id, v_step_id, resolved.ordinality, resolved.source_kind, resolved.order_line_id,
    resolved.material_line_id, resolved.name, resolved.unit, coalesce(resolved.source_unit_label, resolved.unit),
    resolved.quantity, resolved.decision, resolved.reason, resolved.unit_price_cents, resolved.price_quantity,
    resolved.tax_rate_basis_points, resolved.amount_cents,
    case
      when resolved.kept_cost_amount_cents is null or resolved.kept_cost_price_quantity is null then null
      when p_corrects_step_id is null then app_private.line_amount_cents(resolved.quantity,
        resolved.kept_cost_amount_cents, resolved.kept_cost_price_quantity)
      else resolved.cost_cents
    end,
    case when resolved.kept_cost_price_quantity is not null then resolved.kept_cost_amount_cents end,
    case when resolved.kept_cost_amount_cents is not null then resolved.kept_cost_price_quantity end
  from resolved;
  get diagnostics v_inserted = row_count;
  if v_inserted <> jsonb_array_length(p_positions) then raise exception 'source_not_found'; end if;

  -- A step hands on in the sign of what remains.
  if p_corrects_step_id is null and exists (
    select 1 from public.billing_step_positions position
    join app_private.billing_source_totals(p_organization_id,
      array[position.order_line_id], array[position.material_line_id]) total
      on total.source_id = coalesce(position.order_line_id, position.material_line_id)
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
            and coalesce(corrected.order_line_id, corrected.material_line_id)
              = coalesce(position.order_line_id, position.material_line_id)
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
      group by coalesce(position.order_line_id, position.material_line_id), position.decision
      having app_private.billing_overshoot(sum(position.quantity),
        coalesce(sum(position.quantity) filter (where position.step_id = p_corrects_step_id), 0)) > 0)
  ) then
    raise exception 'quantity_exceeds_remaining';
  end if;
  -- Nothing beyond what remains: per source, the total and each decision's total stay within
  -- 0 … available, or move closer to it when a correction event lowered the available quantity.
  if exists (
    with touched as (
      select array_agg(distinct position.order_line_id) filter (where position.order_line_id is not null) as orders,
        array_agg(distinct position.material_line_id) filter (where position.material_line_id is not null) as materials
      from public.billing_step_positions position
      where position.organization_id = p_organization_id and position.step_id = v_step_id
    ),
    this_step as (
      select coalesce(position.order_line_id, position.material_line_id) as source_id,
        coalesce(sum(position.quantity) filter (where position.decision = 'billable'), 0) as billable,
        coalesce(sum(position.quantity) filter (where position.decision = 'excluded'), 0) as excluded
      from public.billing_step_positions position
      where position.organization_id = p_organization_id and position.step_id = v_step_id
      group by 1
    )
    select 1
    from touched
    cross join lateral app_private.billing_source_totals(p_organization_id, coalesce(touched.orders, '{}'),
      coalesce(touched.materials, '{}')) total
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
revoke all on function public.save_billing_step(uuid, uuid, text, uuid, integer, uuid, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_billing_step(uuid, uuid, text, uuid, integer, uuid, uuid, jsonb)
  to service_role;

-- 3. The billing review of the job or project p_work_id for the office:
-- {orders: [{id, offerId, offerNumber, lines: [{id, number, name, quantity, unit,
-- unitLabel, unitPriceCents, priceQuantity, taxRateBasisPoints, billable,
-- excluded}]}], material: [{lineId, billable, excluded, fromOrder,
-- articleBillable}] for the material lines booked on it (fromOrder: planned
-- from an order line), steps: [{id, number, correctsStepId, createdAt,
-- createdBy, positions: [...]}]}. Handed-on totals count every step of the
-- organization, so a line a job's and its project's review share counts once.
create function public.get_billing_review(p_organization_id uuid, p_kind text, p_work_id uuid)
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
  material_sources as (
    select line.id, line.source_kind = 'order_line' as from_order, item.is_billable
    from public.job_material_lines line
    join public.inventory_items item on item.organization_id = p_organization_id and item.id = line.item_id
    where line.organization_id = p_organization_id and line.status <> 'cancelled'
      and ((p_kind = 'job' and line.job_id = p_work_id) or (p_kind = 'project' and line.project_id = p_work_id))
  ),
  totals as (
    select * from app_private.billing_source_totals(p_organization_id,
      coalesce((select array_agg(id) from order_sources), '{}'),
      coalesce((select array_agg(id) from material_sources), '{}'))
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
    'material', (
      select coalesce(jsonb_agg(jsonb_build_object('lineId', total.source_id,
          'billable', total.billable::text, 'excluded', total.excluded::text,
          'fromOrder', coalesce(source.from_order, false), 'articleBillable', source.is_billable)), '[]'::jsonb)
      from totals total join material_sources source on source.id = total.source_id
      where total.source_kind = 'material'),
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
                'sourceId', coalesce(position.order_line_id, position.material_line_id),
                'name', position.name, 'quantity', position.quantity::text, 'unit', position.unit,
                'unitLabel', position.unit_label, 'decision', position.decision,
                'exclusionReason', position.exclusion_reason, 'unitPriceCents', position.unit_price_cents,
                'priceQuantity', position.price_quantity, 'taxRateBasisPoints', position.tax_rate_basis_points,
                'amountCents', position.amount_cents, 'costCents', position.cost_cents,
                'costAmountCents', position.cost_amount_cents, 'costPriceQuantity', position.cost_price_quantity)
              order by position.position), '[]'::jsonb)
            from public.billing_step_positions position
            where position.organization_id = p_organization_id and position.step_id = step.id)
        ) order by step.number), '[]'::jsonb)
      from steps step)
  );
$$;
revoke all on function public.get_billing_review(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.get_billing_review(uuid, text, uuid) to service_role;

-- 4. Books one stock movement as in 20261204110000; a take or a return no
-- longer writes billable_quantity, which the billing steps own.
create or replace function public.record_inventory_movement(
  p_organization_id uuid,
  p_actor_id uuid,
  p_item_id uuid,
  p_location_id uuid,
  p_movement_type text,
  p_quantity_delta numeric,
  p_job_id uuid default null,
  p_project_id uuid default null,
  p_job_material_line_id uuid default null,
  p_import_batch_id uuid default null,
  p_reason text default null,
  p_operation_id uuid default null
)
returns table (movement_id uuid, quantity_before numeric, quantity_after numeric)
language plpgsql
security definer
set search_path = ''
as $$
declare
  before_quantity numeric(12,3);
  after_quantity numeric(12,3);
  new_movement_id uuid;
  absolute_delta numeric(12,3);
  line_item uuid;
  line_taken numeric(12,3);
  line_returned numeric(12,3);
  line_used numeric(12,3);
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_booked public.inventory_movements%rowtype;
begin
  if p_quantity_delta is null or p_quantity_delta = 0 then
    raise exception 'quantity delta must be non-zero';
  end if;

  if p_movement_type not in ('initial_count', 'stock_in', 'stock_out', 'job_take', 'job_return', 'correction', 'transfer_in', 'transfer_out') then
    raise exception 'invalid movement type';
  end if;

  if not exists (
    select 1 from public.organization_members om
    where om.organization_id = p_organization_id
      and om.user_id = p_actor_id
  ) then
    raise exception 'actor is not a member of organization';
  end if;

  if p_operation_id is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      p_organization_id::text || ':material_operation:' || p_operation_id::text, 0
    ));
    select * into v_booked from public.inventory_movements movement
    where movement.organization_id = p_organization_id and movement.operation_id = p_operation_id;
    if found then
      if v_booked.actor_id = p_actor_id
        and v_booked.item_id = p_item_id
        and v_booked.location_id = p_location_id
        and v_booked.movement_type = p_movement_type
        and v_booked.quantity_delta = p_quantity_delta::numeric(12,3)
        and v_booked.job_id is not distinct from p_job_id
        -- A job's project is the server's reading of the job, which a move since may have changed.
        and (p_job_id is not null or v_booked.project_id is not distinct from p_project_id)
        and v_booked.job_material_line_id is not distinct from p_job_material_line_id
        and v_booked.import_batch_id is not distinct from p_import_batch_id
        and v_booked.reason is not distinct from v_reason
      then
        movement_id := v_booked.id;
        quantity_before := v_booked.quantity_before;
        quantity_after := v_booked.quantity_after;
        return next;
        return;
      end if;
      raise exception 'material_idempotency_conflict';
    end if;
    if exists (
      select 1 from public.job_material_use_events event
      where event.organization_id = p_organization_id and event.operation_id = p_operation_id
    ) then
      raise exception 'material_idempotency_conflict';
    end if;
  end if;

  if not exists (
    select 1 from public.inventory_items item
    where item.id = p_item_id
      and item.organization_id = p_organization_id
      and item.is_active = true
      and item.track_quantity = true
  ) then
    raise exception 'inventory item is not available for stock movement';
  end if;

  if not exists (
    select 1 from public.inventory_locations location
    where location.id = p_location_id
      and location.organization_id = p_organization_id
      and location.is_active = true
  ) then
    raise exception 'inventory location is not available for stock movement';
  end if;

  insert into public.inventory_stock_levels (organization_id, item_id, location_id, quantity_on_hand)
  values (p_organization_id, p_item_id, p_location_id, 0)
  on conflict (organization_id, item_id, location_id) do nothing;

  select stock.quantity_on_hand
    into before_quantity
  from public.inventory_stock_levels stock
  where stock.organization_id = p_organization_id
    and stock.item_id = p_item_id
    and stock.location_id = p_location_id
  for update;

  if p_job_material_line_id is not null then
    select line.item_id, line.taken_quantity, line.returned_quantity, line.used_quantity
      into line_item, line_taken, line_returned, line_used
    from public.job_material_lines line
    where line.id = p_job_material_line_id
      and line.organization_id = p_organization_id
    for no key update;

    if found and line_item <> p_item_id then
      raise exception 'material_line_item_changed';
    end if;
  end if;

  after_quantity := before_quantity + p_quantity_delta;

  if after_quantity < 0 then
    raise exception 'inventory stock cannot go below zero';
  end if;

  update public.inventory_stock_levels stock
  set quantity_on_hand = after_quantity,
      updated_at = now()
  where stock.organization_id = p_organization_id
    and stock.item_id = p_item_id
    and stock.location_id = p_location_id;

  insert into public.inventory_movements (
    organization_id,
    item_id,
    location_id,
    movement_type,
    quantity_delta,
    quantity_before,
    quantity_after,
    job_id,
    project_id,
    job_material_line_id,
    import_batch_id,
    actor_id,
    reason,
    operation_id
  ) values (
    p_organization_id,
    p_item_id,
    p_location_id,
    p_movement_type,
    p_quantity_delta,
    before_quantity,
    after_quantity,
    p_job_id,
    p_project_id,
    p_job_material_line_id,
    p_import_batch_id,
    p_actor_id,
    v_reason,
    p_operation_id
  )
  returning id into new_movement_id;

  if p_job_material_line_id is not null then
    absolute_delta := abs(p_quantity_delta);

    if p_movement_type = 'job_take' then
      update public.job_material_lines line
      set taken_quantity = line.taken_quantity + absolute_delta,
          status = case
            when line.planned_quantity > 0 and line.taken_quantity + absolute_delta >= line.planned_quantity then 'taken'
            else 'partially_taken'
          end
      where line.id = p_job_material_line_id
        and line.organization_id = p_organization_id;
    elsif p_movement_type = 'job_return' then
      -- Used material is built in: only what is neither used nor returned comes back.
      if line_returned + line_used + absolute_delta > line_taken then
        raise exception 'return_exceeds_taken';
      end if;

      update public.job_material_lines line
      set returned_quantity = line.returned_quantity + absolute_delta,
          status = case
            when line.taken_quantity <= line.returned_quantity + absolute_delta then 'returned'
            else 'partially_taken'
          end
      where line.id = p_job_material_line_id
        and line.organization_id = p_organization_id;
    end if;
  end if;

  movement_id := new_movement_id;
  quantity_before := before_quantity;
  quantity_after := after_quantity;
  return next;
end;
$$;

-- The legacy value (taken minus returned) never was a decision; no step has handed anything on
-- yet. is_billable keeps the article's default until a step decides the line.
update public.job_material_lines line set billable_quantity = 0 where line.billable_quantity <> 0;
