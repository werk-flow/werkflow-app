-- An open „Abrechnung prüfen“ reloads on every saved billing step of its work
-- (werk-flow/werkflow-planning#800).
--
-- The review's live refresh listens to published tables (jobs, projects,
-- job_material_lines, time and Nachweis tables). A step that hands on only
-- order lines, Nachtrag lines or a Festpreis part wrote no published row, so
-- another session's open review kept the old remaining quantities until a
-- reload; its save was refused with billing_changed („Lade die Seite neu“).
-- billing_steps stays an unpublished ledger without a client grant: the
-- realtime doc publishes no ledger.
--
-- 1. billing_review_signals: one row per organization, a timestamp that tells
--    an open billing review to read again, as werkflow_billing_page_signals
--    does for the billing page. It carries no business meaning: a step leaves
--    the work's row, and so the updated_at that ages and orders an Übergabe
--    (lib/attention/handover-tasks.ts), untouched. Admin and Büro read it; no
--    client writes it. An organization's deletion skips the per-row notice.
-- 2. save_billing_step, rebuilt from 20271105120000 (main's newest body):
--    every new step touches its organization's signal row last, in the same
--    call, and answers its id and stamp, so the saving tab knows its own echo.
--    Only a step writes the row, under the organization's billing lock, so the
--    row lock waits for nothing else. A repeated press answers its first step
--    before this and writes nothing. The signature stays the released one, and
--    the previous build reads only stepId and number.
--
-- Prevention: Tier 2, supabase/tests/billing_steps.sql (a job's step of order
-- lines alone touches the signal and leaves the job's row alone, the signal's
-- readers) and supabase/tests/billing_charging_basis.sql (a project's).
create table public.billing_review_signals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations (id) on delete cascade,
  updated_at timestamptz not null default now()
);

alter table public.billing_review_signals enable row level security;

create policy billing_review_signals_office_select on public.billing_review_signals
  for select to authenticated
  using (organization_id in (select app_private.get_user_admin_or_manager_org_ids((select auth.uid()))));

revoke all on table public.billing_review_signals from public, anon, authenticated, service_role;
grant select on table public.billing_review_signals to authenticated, service_role;
grant insert, update on table public.billing_review_signals to service_role;

-- Every version carries its transaction's start time, so the saving tab knows its own echo
-- (TRANSACTION_STAMPED_TABLES in lib/realtime/tables.ts).
create trigger billing_review_signals_updated_at before update on public.billing_review_signals
  for each row execute function public.update_updated_at_column();

create unique index billing_review_signals_replident_idx
  on public.billing_review_signals (id, organization_id);
alter table public.billing_review_signals
  replica identity using index billing_review_signals_replident_idx;
alter publication supabase_realtime add table public.billing_review_signals;
-- An organization's deletion skips the per-row notice (20270111100001).
create trigger emit_realtime_deletion after delete on public.billing_review_signals
  for each row
  when (not coalesce(old.organization_id::text = any (pg_catalog.string_to_array(
    pg_catalog.current_setting('app.deleting_organization_ids', true), ',')), false))
  execute function app_private.emit_realtime_deletion();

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
  v_has_order boolean;
  v_superseded boolean;
  v_signal_id uuid;
  v_updated_at timestamptz;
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

  -- The work's row, and a job's project's, in key-share mode: a new charging basis version and an
  -- offer's conversion take the row they change for update, so the newest version and the orders of
  -- the work and its project stay as read until this step commits. Job before project, as
  -- record_work_charging_basis locks them.
  if p_kind = 'job' then
    perform 1 from public.jobs job where job.organization_id = p_organization_id and job.id = p_work_id
    for key share;
  else
    perform 1 from public.projects project
    where project.organization_id = p_organization_id and project.id = p_work_id
    for key share;
  end if;
  if not found then raise exception 'work_not_found'; end if;
  if p_kind = 'job' then
    perform 1 from public.projects project
    where project.organization_id = p_organization_id
      and project.id = (select job.project_id from public.jobs job
        where job.organization_id = p_organization_id and job.id = p_work_id)
    for key share;
  end if;
  v_has_order := exists (
    select 1 from public.orders work_order
    where work_order.organization_id = p_organization_id
      and ((p_kind = 'job' and work_order.job_id = p_work_id)
        or (p_kind = 'project' and work_order.project_id = p_work_id)));
  -- A job of a project with an order is covered by the project's Auftragsumfang, which supersedes
  -- the job's own charging basis (20271003125000).
  v_superseded := p_kind = 'job' and exists (
    select 1 from public.orders work_order
    join public.jobs job on job.organization_id = p_organization_id and job.id = p_work_id
    where work_order.organization_id = p_organization_id and work_order.project_id = job.project_id);
  -- A new step on work without an order of its own needs its own charging basis, not superseded.
  -- A correction hands back what a step of the work holds, also once an order superseded its basis.
  if p_corrects_step_id is null and not v_has_order and (v_superseded or not exists (
    select 1 from public.work_charging_bases basis
    where basis.organization_id = p_organization_id
      and ((p_kind = 'job' and basis.job_id = p_work_id) or (p_kind = 'project' and basis.project_id = p_work_id))
  )) then
    raise exception 'work_without_order';
  end if;
  -- Every position of a new step on the charging basis names the version the office reviewed, whose
  -- rates prefilled its prices: a version recorded since refuses the step.
  -- A step reviewed on the charging basis is refused as well once an order of the work superseded it.
  if p_corrects_step_id is null and exists (
    select 1 from jsonb_array_elements(p_positions) item(value)
    where case when v_has_order then item.value ? 'basisVersion'
      else item.value ->> 'basisVersion' is distinct from (
        select max(basis.version)::text from public.work_charging_bases basis
        where basis.organization_id = p_organization_id and basis.work_id = p_work_id) end
  ) then
    raise exception 'basis_changed';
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
      case when item.value ->> 'sourceKind' in ('auftragsumfang', 'material', 'nachtrag', 'festpreis')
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
      null::uuid as resolved_time_job_id, null::uuid as charging_basis_id, line.name, line.unit, line.unit_label as source_unit_label,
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
    select input.*, null::uuid, null::uuid, line.id, null::uuid, null::uuid, line.name, line.unit, line.unit_label,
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
    select input.*, null::uuid, line.id, null::uuid, null::uuid, null::uuid, item.name,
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
    select input.*, null::uuid, null::uuid, null::uuid, job.id, null::uuid, input.input_name, 'hour', input.unit_label,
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
    union all
    -- The Festpreis of the work's charging basis, with its text, as a Pauschale. A new part names
    -- the newest version of work without an order; a correction the version of a part it hands back.
    select input.*, null::uuid, null::uuid, null::uuid, null::uuid, basis.id, basis.fixed_price_text, 'flat_rate',
      input.unit_label, null::bigint, null::integer
    from input
    join public.work_charging_bases basis on basis.organization_id = p_organization_id
      and basis.id = input.source_id and basis.kind = 'festpreis'
      and ((p_kind = 'job' and basis.job_id = p_work_id) or (p_kind = 'project' and basis.project_id = p_work_id))
    where input.source_kind = 'festpreis'
      and case when p_corrects_step_id is null then not v_has_order and not v_superseded and basis.version = (
          select max(newest.version) from public.work_charging_bases newest
          where newest.organization_id = p_organization_id and newest.work_id = p_work_id)
        else exists (
          select 1 from public.billing_step_positions corrected
          where corrected.organization_id = p_organization_id and corrected.step_id = p_corrects_step_id
            and corrected.charging_basis_id = basis.id) end
  )
  insert into public.billing_step_positions (organization_id, step_id, position, source_kind, order_line_id,
    material_line_id, change_line_id, time_job_id, time_user_id, charging_basis_id, name, unit, unit_label, quantity, decision,
    exclusion_reason, unit_price_cents, price_quantity, tax_rate_basis_points, amount_cents, cost_amount_cents,
    cost_price_quantity)
  select p_organization_id, v_step_id, resolved.ordinality, resolved.source_kind, resolved.order_line_id,
    resolved.material_line_id, resolved.change_line_id, resolved.resolved_time_job_id,
    case when resolved.resolved_time_job_id is not null then resolved.time_user_id end, resolved.charging_basis_id, resolved.name,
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
  -- The Festpreis is billed at most once in total: a new step hands on a part of more than 0, and
  -- what every step of the work handed on of it, billable and excluded, of every version, stays
  -- within the newest version's amount. A correction hands a part back and only lowers that total.
  if p_corrects_step_id is null and exists (
    select 1 from public.billing_step_positions position
    where position.organization_id = p_organization_id and position.step_id = v_step_id
      and position.source_kind = 'festpreis'
  ) then
    if exists (
      select 1 from public.billing_step_positions position
      where position.organization_id = p_organization_id and position.step_id = v_step_id
        and position.source_kind = 'festpreis' and (position.quantity <> 1 or position.unit_price_cents = 0)
    ) then
      raise exception 'invalid_input';
    end if;
    if (
      select sum(position.amount_cents) from public.billing_step_positions position
      join public.billing_steps step on step.organization_id = p_organization_id and step.id = position.step_id
      where position.organization_id = p_organization_id and position.source_kind = 'festpreis'
        and ((p_kind = 'job' and step.job_id = p_work_id) or (p_kind = 'project' and step.project_id = p_work_id))
    ) > (
      select basis.fixed_price_cents from public.work_charging_bases basis
      where basis.organization_id = p_organization_id and basis.work_id = p_work_id
      order by basis.version desc limit 1
    ) then
      raise exception 'quantity_exceeds_remaining';
    end if;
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

  -- Every open review of the organization reads again on this signal, also after a step of order
  -- lines, Nachtrag lines or a Festpreis part alone (werk-flow/werkflow-planning#800). The work's
  -- row stays as it is: its updated_at ages and orders an Übergabe.
  insert into public.billing_review_signals (organization_id) values (p_organization_id)
  on conflict (organization_id) do update set updated_at = excluded.updated_at
  returning id, updated_at into v_signal_id, v_updated_at;

  -- The signal's id and stamp let the saving tab know the Realtime echo of its own write.
  return jsonb_build_object('stepId', v_step_id, 'number', v_count + 1, 'replay', false,
    'signalId', v_signal_id, 'updatedAt', v_updated_at);
end;
$$;
revoke all on function public.save_billing_step(uuid, uuid, text, uuid, integer, uuid, uuid, jsonb, bigint)
  from public, anon, authenticated;
grant execute on function public.save_billing_step(uuid, uuid, text, uuid, integer, uuid, uuid, jsonb, bigint)
  to service_role;
