-- Goods receipt („Wareneingang“) of orders from a wholesaler, part 2 of
-- werk-flow/werkflow-planning#735 (werk-flow/werkflow-planning#769).
--
-- 1. An order line counts what arrived in received_quantity_in_base_unit. A
--    trigger keeps it at or below the ordered quantity in base units, so no
--    writer books more than ordered; only a line that maps and converts
--    receives anything. A trigger, not a CHECK, so the previous release's
--    writes stay valid during the release.
-- 2. inventory_goods_receipts records one delivery, or one sheet of it: the
--    order, when it arrived, the delivery note's number and „Kommission“ as
--    the note states them, an optional source (a read delivery note), who
--    booked it and when. inventory_goods_receipt_lines keeps per line the
--    quantity and unit as stated, the quantity in base units, and where it
--    went: a Lager with the stock_in movement that booked it, or the job
--    material line that took it. Both are append-only, server-only ledgers.
-- 3. book_goods_receipt books a receipt in one call, all lines or none. A Lager
--    line books a stock_in movement through record_inventory_movement (stock
--    row lock, no negative stock, append-only movement); its receipt line names
--    the movement, so the movement names the order line. A line without a Lager
--    on an order for a job or project goes straight onto the job: the job line
--    the order planned counts it as taken, without a Lager, so use and return
--    follow as after a take. If that line then holds more reservations than it
--    still needs, the excess is released first; a delivery is never refused for
--    a reservation. The order's state follows the received quantities.
-- 4. It is callable inside another function's transaction with a source
--    reference (KI-18, werk-flow/werkflow-planning#544): it never commits,
--    takes only transaction-scoped locks, and every refusal is a named
--    exception that rolls the caller back. A repeat under the same operation
--    id, or of the same source, books once; another person's repeat under
--    the operation id is refused.
-- 5. The caller names the order lines it showed with what they had received;
--    a receipt against lines that changed since is refused.

alter table public.inventory_purchase_order_lines
  add column received_quantity_in_base_unit numeric(12,3) not null default 0;

-- No writer receives more than ordered, or anything on a line that does not count in base units.
create function app_private.refuse_receipt_beyond_order()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.received_quantity_in_base_unit < 0 or (new.received_quantity_in_base_unit > 0
    and (new.quantity_in_base_unit is null or new.received_quantity_in_base_unit > new.quantity_in_base_unit))
  then
    raise exception 'receipt_exceeds_order';
  end if;
  return new;
end;
$$;
revoke all on function app_private.refuse_receipt_beyond_order() from public, anon, authenticated, service_role;
create trigger refuse_receipt_beyond_order
before insert or update of received_quantity_in_base_unit, quantity_in_base_unit on public.inventory_purchase_order_lines
for each row execute function app_private.refuse_receipt_beyond_order();

create table public.inventory_goods_receipts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  order_id uuid not null,
  operation_id uuid not null,
  -- The request as the caller sent it: a repeat under the same operation id or source must send the same.
  request jsonb not null,
  -- A read delivery note (KI-18), books once per organization.
  source_kind text check (source_kind is null or source_kind ~ '^[a-z_]{1,40}$'),
  source_id uuid,
  delivered_at timestamptz not null,
  delivery_note_number text check (delivery_note_number is null
    or (delivery_note_number = btrim(delivery_note_number) and length(delivery_note_number) between 1 and 100)),
  kommission text check (kommission is null
    or (kommission = btrim(kommission) and length(kommission) between 1 and 200)),
  -- Attribution without a foreign key, as the inventory ledgers keep it.
  created_by uuid not null,
  created_at timestamptz not null default now(),
  constraint inventory_goods_receipts_source check ((source_kind is null) = (source_id is null)),
  unique (organization_id, operation_id),
  unique (organization_id, source_kind, source_id),
  unique (id, organization_id),
  foreign key (order_id, organization_id) references public.inventory_purchase_orders (id, organization_id)
);
create index inventory_goods_receipts_order_idx
  on public.inventory_goods_receipts (order_id, organization_id, created_at);

create table public.inventory_goods_receipt_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  receipt_id uuid not null,
  order_line_id uuid not null,
  position integer not null check (position between 1 and 500),
  -- As stated: in the order's unit, in the base unit, or as the delivery note writes it.
  quantity numeric(12,3) not null check (quantity > 0),
  unit text not null check (unit ~ '^[a-z_]{1,40}$'),
  unit_text text check (unit_text is null or (unit_text = btrim(unit_text) and length(unit_text) between 1 and 40)),
  quantity_in_base_unit numeric(12,3) not null check (quantity_in_base_unit > 0),
  location_id uuid,
  movement_id uuid,
  job_material_line_id uuid,
  constraint inventory_goods_receipt_lines_one_place check (
    num_nonnulls(location_id, job_material_line_id) = 1 and (location_id is null) = (movement_id is null)
  ),
  unique (receipt_id, position),
  foreign key (receipt_id, organization_id) references public.inventory_goods_receipts (id, organization_id),
  -- Kept inside the receipt's order, and so its organization, by validate_goods_receipt_line.
  foreign key (order_line_id) references public.inventory_purchase_order_lines (id),
  foreign key (location_id, organization_id) references public.inventory_locations (id, organization_id),
  foreign key (movement_id, organization_id) references public.inventory_movements (id, organization_id),
  foreign key (job_material_line_id, organization_id) references public.job_material_lines (id, organization_id)
);
create index inventory_goods_receipt_lines_org_idx on public.inventory_goods_receipt_lines (organization_id);
create index inventory_goods_receipt_lines_receipt_idx
  on public.inventory_goods_receipt_lines (receipt_id, organization_id);
create index inventory_goods_receipt_lines_order_line_idx
  on public.inventory_goods_receipt_lines (order_line_id, organization_id);
create index inventory_goods_receipt_lines_location_idx
  on public.inventory_goods_receipt_lines (location_id, organization_id) where location_id is not null;
create index inventory_goods_receipt_lines_movement_idx
  on public.inventory_goods_receipt_lines (movement_id, organization_id) where movement_id is not null;
create index inventory_goods_receipt_lines_material_idx
  on public.inventory_goods_receipt_lines (job_material_line_id, organization_id)
  where job_material_line_id is not null;

alter table public.inventory_goods_receipts enable row level security;
alter table public.inventory_goods_receipt_lines enable row level security;
revoke all on table public.inventory_goods_receipts from public, anon, authenticated, service_role;
revoke all on table public.inventory_goods_receipt_lines from public, anon, authenticated, service_role;
grant select on table public.inventory_goods_receipts to service_role;
grant select on table public.inventory_goods_receipt_lines to service_role;

-- A receipt line names a line of its receipt's order (data-model.md, tenant boundary).
create function app_private.validate_goods_receipt_line()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.inventory_goods_receipts receipt
    join public.inventory_purchase_order_lines line on line.order_id = receipt.order_id
    where receipt.id = new.receipt_id and line.id = new.order_line_id
      and line.organization_id = new.organization_id
  ) then
    raise exception 'order_line_not_found';
  end if;
  return new;
end;
$$;
revoke all on function app_private.validate_goods_receipt_line() from public, anon, authenticated, service_role;
create trigger validate_goods_receipt_line
before insert on public.inventory_goods_receipt_lines
for each row execute function app_private.validate_goods_receipt_line();

create trigger guard_inventory_goods_receipts_append_only
before update or delete on public.inventory_goods_receipts
for each row execute function app_private.guard_inventory_ledger_append_only();
create trigger guard_inventory_goods_receipt_lines_append_only
before update or delete on public.inventory_goods_receipt_lines
for each row execute function app_private.guard_inventory_ledger_append_only();

-- Books what arrived of one order; see points 3 and 4 above. p_lines is an array of
-- {orderLineId? | supplierArticleNumber?, quantity, unit, unitText?, locationId?}:
-- the order line by id or by the wholesaler's article number on it; the quantity
-- in unit, a code from the unit list that is the line's base unit or its order
-- unit (null with a unitText: the note's unit maps to none); locationId the Lager,
-- or null for the order's own Lager, or straight onto the job of a job's or
-- project's order. p_expected_received_lines is an array of {orderLineId,
-- receivedBaseQuantity}: the lines the caller showed, each booked line among
-- them, with the received quantity it showed. p_kommission is the note's „geliefert im … der …“ and must
-- match the order's. Refusals: not_authorized, invalid_input, order_not_found,
-- order_not_receivable, receipt_kommission_mismatch, order_line_not_found and
-- order_line_ambiguous (detail: the position), order_line_unmapped,
-- receipt_unit_unknown, receipt_unit_mismatch and receipt_unit_changed (detail: the position),
-- receipt_exceeds_order (detail: the order line and what is still open),
-- location_not_found, item_archived, item_not_tracked, work_changed,
-- work_cancelled, material_line_not_found, material_line_cancelled,
-- receipt_order_changed, goods_receipt_idempotency_conflict, goods_receipt_source_conflict.
create function public.book_goods_receipt(
  p_organization_id uuid,
  p_actor_id uuid,
  p_order_id uuid,
  p_operation_id uuid,
  p_lines jsonb,
  p_expected_received_lines jsonb,
  p_delivered_at timestamptz default null,
  p_delivery_note_number text default null,
  p_kommission text default null,
  p_source_kind text default null,
  p_source_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request jsonb;
  v_existing public.inventory_goods_receipts;
  v_order public.inventory_purchase_orders;
  v_receipt_id uuid;
  v_line jsonb;
  v_position integer := 0;
  v_order_line public.inventory_purchase_order_lines;
  v_quantity numeric;
  v_unit text;
  v_base numeric;
  v_prior numeric;
  v_location_id uuid;
  v_resolved jsonb := '[]'::jsonb;
  v_entry record;
  v_project_id uuid;
  v_work_state text;
  v_item public.inventory_items;
  v_material public.job_material_lines;
  v_reservation public.inventory_reservations;
  v_excess numeric(12,3);
  v_cut numeric(12,3);
  v_movement_id uuid;
  -- Any run of whitespace, tabs too, counts as one space.
  v_kommission text := nullif(btrim(regexp_replace(coalesce(p_kommission, ''), '\s+', ' ', 'g')), '');
  v_uuid constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
begin
  if p_order_id is null or p_operation_id is null
    or (p_source_kind is null) <> (p_source_id is null)
    or (p_source_kind is not null and p_source_kind !~ '^[a-z_]{1,40}$')
    or p_lines is null or jsonb_typeof(p_lines) <> 'array'
    or jsonb_array_length(p_lines) not between 1 and 500
    or p_expected_received_lines is null or jsonb_typeof(p_expected_received_lines) <> 'array'
    or jsonb_array_length(p_expected_received_lines) not between 1 and 500
    or length(btrim(coalesce(p_delivery_note_number, ''))) > 100 or length(v_kommission) > 200
  then
    raise exception 'invalid_input';
  end if;
  if exists (select 1 from jsonb_array_elements(p_expected_received_lines) shown
    where jsonb_typeof(shown) <> 'object' or coalesce(shown ->> 'orderLineId', '') !~ v_uuid
      or jsonb_typeof(shown -> 'receivedBaseQuantity') is distinct from 'number')
  then
    raise exception 'invalid_input';
  end if;
  -- The shown ids spelled as the database spells them, so an id in capitals names its line.
  p_expected_received_lines := (select jsonb_agg(jsonb_build_object(
      'orderLineId', (shown.value ->> 'orderLineId')::uuid, 'receivedBaseQuantity', shown.value -> 'receivedBaseQuantity')
      order by shown.ordinality)
    from jsonb_array_elements(p_expected_received_lines) with ordinality shown(value, ordinality));

  perform app_private.lock_inventory_manager(p_organization_id, p_actor_id);
  if not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;

  -- A repeat answers the first receipt when the same person sent exactly the same; two
  -- concurrent calls wait for each other here. Checked before any live state, which may have changed since.
  -- Not app_private.claim_write_attempt: service_role executes it, and a definer reaches no
  -- step any role executes (security.md, "Add a privileged function", point 1 (a)).
  -- The time in UTC, so a retry from a session in another time zone sends the same request.
  v_request := jsonb_build_object('orderId', p_order_id, 'lines', p_lines,
    'expectedReceivedLines', p_expected_received_lines,
    'deliveredAt', p_delivered_at at time zone 'UTC',
    'deliveryNoteNumber', p_delivery_note_number, 'kommission', p_kommission,
    'sourceKind', p_source_kind, 'sourceId', p_source_id);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_organization_id::text || ':goods_receipt:' || p_operation_id::text, 0));
  select * into v_existing from public.inventory_goods_receipts receipt
  where receipt.organization_id = p_organization_id and receipt.operation_id = p_operation_id;
  if found then
    if v_existing.request = v_request and v_existing.created_by = p_actor_id then return v_existing.id; end if;
    raise exception 'goods_receipt_idempotency_conflict';
  end if;
  if p_source_id is not null then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
      p_organization_id::text || ':goods_receipt_source:' || p_source_kind || ':' || p_source_id::text, 0));
    select * into v_existing from public.inventory_goods_receipts receipt
    where receipt.organization_id = p_organization_id and receipt.source_kind = p_source_kind
      and receipt.source_id = p_source_id;
    if found then
      if v_existing.request = v_request then return v_existing.id; end if;
      raise exception 'goods_receipt_source_conflict';
    end if;
  end if;

  -- The order row serializes its receipts and its cancellation; every writer of its lines'
  -- received quantities holds it.
  select * into v_order from public.inventory_purchase_orders purchase_order
  where purchase_order.id = p_order_id and purchase_order.organization_id = p_organization_id
  for no key update;
  if not found then raise exception 'order_not_found'; end if;
  if v_order.state not in ('bestellt', 'teilweise_geliefert') then raise exception 'order_not_receivable'; end if;
  if v_kommission is not null and v_order.kommission is not null
    and lower(v_kommission) <> lower(btrim(regexp_replace(v_order.kommission, '\s+', ' ', 'g')))
  then
    raise exception 'receipt_kommission_mismatch';
  end if;
  -- The caller's amounts answer what its lines had received when it showed them; under the
  -- order lock, every line it showed must still have received exactly that.
  if p_expected_received_lines is distinct from (
    select coalesce(jsonb_agg(jsonb_build_object('orderLineId', line.id,
      'receivedBaseQuantity', line.received_quantity_in_base_unit) order by shown.ordinality), '[]'::jsonb)
    from jsonb_array_elements(p_expected_received_lines) with ordinality shown(value, ordinality)
    join public.inventory_purchase_order_lines line
      on line.id = (shown.value ->> 'orderLineId')::uuid
      and line.order_id = v_order.id and line.organization_id = p_organization_id)
  then
    raise exception 'receipt_order_changed';
  end if;

  -- Each line resolves to its order line, its quantity in base units and its place.
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_position := v_position + 1;
    if jsonb_typeof(v_line) <> 'object'
      or jsonb_typeof(v_line -> 'quantity') is distinct from 'number'
      or (v_line ->> 'orderLineId' is not null and v_line ->> 'orderLineId' !~ v_uuid)
      or (v_line ->> 'locationId' is not null and v_line ->> 'locationId' !~ v_uuid)
      or (v_line ->> 'orderLineId' is null and nullif(btrim(coalesce(v_line ->> 'supplierArticleNumber', '')), '') is null)
      or (v_line ->> 'unit' is null and v_line ->> 'unitText' is null)
      or length(btrim(coalesce(v_line ->> 'unitText', ''))) > 40
    then
      raise exception 'invalid_input';
    end if;
    v_quantity := (v_line ->> 'quantity')::numeric;
    if v_quantity <= 0 or v_quantity >= 1000000000 or v_quantity <> round(v_quantity, 3) then
      raise exception 'invalid_input';
    end if;

    if v_line ->> 'orderLineId' is not null then
      select * into v_order_line from public.inventory_purchase_order_lines line
      where line.id = (v_line ->> 'orderLineId')::uuid and line.order_id = v_order.id
        and line.organization_id = p_organization_id;
      if not found then raise exception 'order_line_not_found' using detail = v_position::text; end if;
    else
      -- The wholesaler's article number, as the delivery note prints it, names one line of the order.
      if (select count(*) from public.inventory_purchase_order_lines line
          where line.order_id = v_order.id and line.organization_id = p_organization_id
            and line.supplier_article_number = btrim(v_line ->> 'supplierArticleNumber')) > 1 then
        raise exception 'order_line_ambiguous' using detail = v_position::text;
      end if;
      select * into v_order_line from public.inventory_purchase_order_lines line
      where line.order_id = v_order.id and line.organization_id = p_organization_id
        and line.supplier_article_number = btrim(v_line ->> 'supplierArticleNumber');
      if not found then raise exception 'order_line_not_found' using detail = v_position::text; end if;
    end if;
    if not p_expected_received_lines @> jsonb_build_array(jsonb_build_object('orderLineId', v_order_line.id)) then
      raise exception 'receipt_order_changed';
    end if;
    if v_order_line.quantity_in_base_unit is null then
      raise exception 'order_line_unmapped' using detail = v_position::text;
    end if;

    -- The unit the caller mapped from the note's unit text; an unmapped unit is never Stück.
    v_unit := nullif(btrim(coalesce(v_line ->> 'unit', '')), '');
    if v_unit is null then raise exception 'receipt_unit_unknown' using detail = v_position::text; end if;
    if v_unit = v_order_line.base_unit then
      v_base := v_quantity;
    elsif v_unit = v_order_line.unit then
      -- Rounded on the running total in the order unit, earlier receipts and lines of this one
      -- included, so split deliveries of a pack that holds a fraction add up to the ordered base.
      select coalesce(sum(receipt_line.quantity), 0) into v_prior
      from public.inventory_goods_receipt_lines receipt_line
      where receipt_line.order_line_id = v_order_line.id and receipt_line.organization_id = p_organization_id
        and receipt_line.unit = v_order_line.unit;
      v_prior := v_prior + coalesce((select sum((entry ->> 'quantity')::numeric)
        from jsonb_array_elements(v_resolved) entry
        where (entry ->> 'orderLineId')::uuid = v_order_line.id and entry ->> 'unit' = v_order_line.unit), 0);
      -- More packs than ordered is refused even where the base quantity rounds back into the order.
      if v_prior + v_quantity > v_order_line.quantity then
        raise exception 'receipt_exceeds_order' using detail = jsonb_build_object(
          'orderLineId', v_order_line.id, 'position', v_position,
          'open', v_order_line.quantity_in_base_unit - v_order_line.received_quantity_in_base_unit)::text;
      end if;
      v_base := round((v_prior + v_quantity) * v_order_line.quantity_in_base_unit / v_order_line.quantity, 3)
        - round(v_prior * v_order_line.quantity_in_base_unit / v_order_line.quantity, 3);
    else
      raise exception 'receipt_unit_mismatch' using detail = v_position::text;
    end if;
    if v_base <= 0 then raise exception 'invalid_input'; end if;

    v_location_id := coalesce((v_line ->> 'locationId')::uuid, v_order.location_id);
    v_resolved := v_resolved || jsonb_build_object('position', v_position, 'orderLineId', v_order_line.id,
      'itemId', v_order_line.item_id, 'quantity', v_quantity, 'unit', v_unit,
      'unitText', nullif(btrim(coalesce(v_line ->> 'unitText', '')), ''), 'base', v_base,
      'locationId', v_location_id);
  end loop;

  -- Straight onto the job: the work first and shared, as a take and a cancellation lock it, a
  -- job's project before the job; a job moved to another project meanwhile is refused.
  if exists (select 1 from jsonb_array_elements(v_resolved) entry where entry ->> 'locationId' is null) then
    -- The state is read by the statement that locks it, so a running cancellation is seen.
    if v_order.job_id is not null then
      v_project_id := (select job.project_id from public.jobs job where job.id = v_order.job_id);
      perform 1 from public.projects project
      where project.organization_id = p_organization_id and project.id = v_project_id
      for key share;
      select job.execution_state into v_work_state from public.jobs job
      where job.id = v_order.job_id and job.organization_id = p_organization_id
        and job.project_id is not distinct from v_project_id
      for share;
      if not found then raise exception 'work_changed'; end if;
    else
      -- Without an override the project's state follows its jobs, so they are locked as well:
      -- the cancellation of its last running job is seen.
      perform 1 from public.projects project
      where project.id = v_order.project_id and project.organization_id = p_organization_id
      for share;
      perform 1 from public.jobs job
      where job.project_id = v_order.project_id and job.organization_id = p_organization_id
      order by job.id
      for share;
      v_work_state := app_private.resolve_project_execution_state(v_order.project_id);
    end if;
    if v_work_state = 'cancelled' then raise exception 'work_cancelled'; end if;
  end if;

  insert into public.inventory_goods_receipts (organization_id, order_id, operation_id, request, source_kind,
    source_id, delivered_at, delivery_note_number, kommission, created_by)
  values (p_organization_id, v_order.id, p_operation_id, v_request, p_source_kind, p_source_id,
    coalesce(p_delivered_at, now()), nullif(btrim(coalesce(p_delivery_note_number, '')), ''), v_kommission,
    p_actor_id)
  returning id into v_receipt_id;

  -- In article order, then Lager before job: two receipts that share articles lock their stock
  -- rows and the articles' reservation locks in one order and never wait on each other in a cycle.
  for v_entry in
    select * from jsonb_to_recordset(v_resolved) as entry("position" integer, "orderLineId" uuid,
      "itemId" uuid, quantity numeric, unit text, "unitText" text, base numeric, "locationId" uuid)
    order by entry."itemId", entry."locationId" nulls last, entry."position"
  loop
    -- Read again per entry: one receipt may split a line between a Lager and the job.
    select * into v_order_line from public.inventory_purchase_order_lines line where line.id = v_entry."orderLineId";
    if v_order_line.received_quantity_in_base_unit + v_entry.base > v_order_line.quantity_in_base_unit then
      raise exception 'receipt_exceeds_order' using detail = jsonb_build_object(
        'orderLineId', v_entry."orderLineId", 'position', v_entry."position",
        'open', v_order_line.quantity_in_base_unit - v_order_line.received_quantity_in_base_unit)::text;
    end if;

    v_movement_id := null;
    v_material := null;
    if v_entry."locationId" is not null then
      perform 1 from public.inventory_locations location
      where location.id = v_entry."locationId" and location.organization_id = p_organization_id
        and location.is_active;
      if not found then raise exception 'location_not_found'; end if;
      -- Shared, so a unit change waits and then finds the movement (guard_inventory_item_unit).
      -- An order for a Lager plans no job line, so the article's unit may have changed since
      -- the order; the line's base quantity would then count in another unit.
      select * into v_item from public.inventory_items item
      where item.id = v_entry."itemId" and item.organization_id = p_organization_id
      for share;
      if not v_item.is_active then raise exception 'item_archived'; end if;
      if not v_item.track_quantity then raise exception 'item_not_tracked'; end if;
      if v_item.unit is distinct from v_order_line.base_unit then
        raise exception 'receipt_unit_changed' using detail = v_entry."position"::text;
      end if;
      -- Changes no reservation: more stock only widens what is free.
      select booked.movement_id into v_movement_id
      from public.record_inventory_movement(p_organization_id, p_actor_id, v_entry."itemId",
        v_entry."locationId", 'stock_in', v_entry.base, null, null, null, null, 'Wareneingang', null) booked;
    else
      -- Every line of this article the receipt books onto the work, in one order, before the
      -- article's reservation lock: a reservation holds its line and then waits for that lock.
      perform 1 from public.job_material_lines material
      where material.organization_id = p_organization_id and material.source_kind = 'purchase_order_line'
        and material.source_id in (
          select (entry ->> 'orderLineId')::uuid from jsonb_array_elements(v_resolved) entry
          where (entry ->> 'itemId')::uuid = v_entry."itemId" and entry ->> 'locationId' is null)
      order by material.id
      for no key update;
      select * into v_material from public.job_material_lines material
      where material.organization_id = p_organization_id and material.source_kind = 'purchase_order_line'
        and material.source_id = v_entry."orderLineId"
      for no key update;
      if not found then raise exception 'material_line_not_found'; end if;
      if v_material.status = 'cancelled' then raise exception 'material_line_cancelled'; end if;
      -- What the line holds beyond what it still needs is released, newest first, before
      -- taken_quantity rises past it (guard_reserved_job_material_line).
      perform app_private.lock_item_reservations(p_organization_id, v_material.item_id);
      select coalesce(sum(reservation.quantity), 0)
        - greatest(0, v_material.planned_quantity - v_material.taken_quantity - v_entry.base)
        into v_excess
      from public.inventory_reservations reservation where reservation.job_material_line_id = v_material.id;
      if v_excess > 0 then
        for v_reservation in
          select * from public.inventory_reservations reservation
          where reservation.job_material_line_id = v_material.id
          order by reservation.reserved_at desc, reservation.id desc
          for update
        loop
          v_cut := least(v_reservation.quantity, v_excess);
          perform app_private.lower_inventory_reservation(v_reservation, v_cut, 'released', p_actor_id, null);
          v_excess := v_excess - v_cut;
          exit when v_excess <= 0;
        end loop;
      end if;
      -- Taken without a Lager; billing (is_billable, billable_quantity) stays E2a's.
      update public.job_material_lines material
      set taken_quantity = material.taken_quantity + v_entry.base,
          status = case
            when material.planned_quantity > 0
              and material.taken_quantity + v_entry.base >= material.planned_quantity then 'taken'
            else 'partially_taken'
          end
      where material.id = v_material.id;
    end if;

    update public.inventory_purchase_order_lines line
    set received_quantity_in_base_unit = line.received_quantity_in_base_unit + v_entry.base
    where line.id = v_entry."orderLineId";
    insert into public.inventory_goods_receipt_lines (organization_id, receipt_id, order_line_id, position,
      quantity, unit, unit_text, quantity_in_base_unit, location_id, movement_id, job_material_line_id)
    values (p_organization_id, v_receipt_id, v_entry."orderLineId", v_entry."position", v_entry.quantity,
      v_entry.unit, v_entry."unitText", v_entry.base, v_entry."locationId", v_movement_id, v_material.id);
  end loop;

  -- The state follows the received quantities: every line in full is geliefert, else teilweise.
  update public.inventory_purchase_orders purchase_order
  set state = case when exists (
        select 1 from public.inventory_purchase_order_lines line
        where line.order_id = v_order.id
          and (line.quantity_in_base_unit is null or line.received_quantity_in_base_unit < line.quantity_in_base_unit)
      ) then 'teilweise_geliefert' else 'geliefert' end,
      updated_at = now()
  where purchase_order.id = v_order.id;
  perform app_private.signal_inventory_orders(p_organization_id);
  return v_receipt_id;
end;
$$;
revoke all on function public.book_goods_receipt(uuid, uuid, uuid, uuid, jsonb, jsonb, timestamptz, text, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.book_goods_receipt(uuid, uuid, uuid, uuid, jsonb, jsonb, timestamptz, text, text, text, uuid)
  to service_role;
