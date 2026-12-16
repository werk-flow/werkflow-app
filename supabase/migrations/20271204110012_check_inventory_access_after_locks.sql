-- Stock and order writes check access again after their last lock
-- (werk-flow/werkflow-planning#846).
--
-- Each of these functions checked the caller's access once, at the
-- transaction's start time, and then waited for rows another call held. A
-- scheduled suspension that fell due during that wait went unseen, and the
-- write went through. Each now checks once more at clock_timestamp() before it
-- returns, as app_private.lock_person_memory does after its lock since
-- 20271204110002_check_person_note_access_after_lock.sql. Only the end is after
-- every wait: the orders' change signal, their last statement, waits for its
-- own row. A refusal rolls the write back.
-- book_goods_receipt also loses its first check at the transaction's start
-- time, which app_private.lock_inventory_manager had already answered.
--
-- Everything else in the bodies stays, and so do the signatures, the owner
-- and the grants.

create or replace function public.transfer_inventory_stock(
  p_organization_id uuid, p_actor_id uuid, p_item_id uuid,
  p_from_location_id uuid, p_to_location_id uuid, p_quantity numeric,
  p_note text, p_operation_id uuid
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_location uuid;
  v_from numeric(12,3);
  v_to numeric(12,3);
  v_quantity numeric(12,3);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_booked public.inventory_movements%rowtype;
  v_peer public.inventory_movements%rowtype;
begin
  perform 1 from public.organization_members member
    where member.organization_id = p_organization_id and member.user_id = p_actor_id
      and member.role in ('admin', 'buero', 'employee') for share;
  if not found or not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  if p_quantity is null or p_quantity::text in ('NaN', 'Infinity', '-Infinity')
    or p_quantity <= 0 or p_quantity >= 1000000000 or p_quantity <> round(p_quantity, 3) then
    raise exception 'quantity_required';
  end if;
  v_quantity := p_quantity;
  if p_operation_id is null or p_item_id is null or p_from_location_id is null or p_to_location_id is null
    or length(v_note) > 2000 then raise exception 'invalid_input'; end if;
  if p_from_location_id = p_to_location_id then raise exception 'same_location'; end if;

  -- Share the operation namespace with take, return and use, before stock locks.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_organization_id::text || ':material_operation:' || p_operation_id::text, 0));
  select * into v_booked from public.inventory_movements movement
    where movement.organization_id = p_organization_id and movement.operation_id = p_operation_id;
  if found then
    select * into v_peer from public.inventory_movements movement
      where movement.organization_id = p_organization_id and movement.transfer_id = v_booked.transfer_id
        and movement.movement_type = 'transfer_in';
    if v_booked.movement_type = 'transfer_out' and v_booked.transfer_id = p_operation_id
      and v_booked.item_id = p_item_id and v_booked.actor_id = p_actor_id
      and v_booked.location_id = p_from_location_id and v_peer.location_id = p_to_location_id
      and v_booked.quantity_delta = -v_quantity and v_booked.reason is not distinct from v_note then
      return v_booked.transfer_id;
    end if;
    raise exception 'material_idempotency_conflict';
  end if;
  if exists (select 1 from public.job_material_use_events event
    where event.organization_id = p_organization_id and event.operation_id = p_operation_id) then
    raise exception 'material_idempotency_conflict';
  end if;

  perform 1 from public.inventory_items item where item.organization_id = p_organization_id
    and item.id = p_item_id and item.is_active and item.track_quantity for share;
  if not found then raise exception 'item_not_found'; end if;
  -- Lock metadata and stock in the same fixed order, including missing rows.
  for v_location in select location_id from unnest(array[p_from_location_id, p_to_location_id]) location_id
    order by location_id loop
    perform 1 from public.inventory_locations location where location.organization_id = p_organization_id
      and location.id = v_location and location.is_active for share;
    if not found then raise exception 'location_not_found'; end if;
    insert into public.inventory_stock_levels (organization_id, item_id, location_id, quantity_on_hand)
      values (p_organization_id, p_item_id, v_location, 0)
      on conflict (organization_id, item_id, location_id) do nothing;
    perform 1 from public.inventory_stock_levels stock where stock.organization_id = p_organization_id
      and stock.item_id = p_item_id and stock.location_id = v_location for update;
  end loop;
  select stock.quantity_on_hand into v_from from public.inventory_stock_levels stock
    where stock.organization_id = p_organization_id and stock.item_id = p_item_id and stock.location_id = p_from_location_id;
  select stock.quantity_on_hand into v_to from public.inventory_stock_levels stock
    where stock.organization_id = p_organization_id and stock.item_id = p_item_id and stock.location_id = p_to_location_id;
  if v_from < v_quantity then raise exception 'stock_would_go_negative'; end if;
  if v_to + v_quantity >= 1000000000 then raise exception 'quantity_required'; end if;

  update public.inventory_stock_levels stock set quantity_on_hand = case when stock.location_id = p_from_location_id
      then v_from - v_quantity else v_to + v_quantity end, updated_at = now()
    where stock.organization_id = p_organization_id and stock.item_id = p_item_id
      and stock.location_id in (p_from_location_id, p_to_location_id);
  -- Only the outgoing row carries operation_id, which stays unique across all movements.
  insert into public.inventory_movements (organization_id, item_id, location_id, movement_type,
    quantity_delta, quantity_before, quantity_after, actor_id, reason, operation_id, transfer_id)
  values (p_organization_id, p_item_id, p_from_location_id, 'transfer_out', -v_quantity,
      v_from, v_from - v_quantity, p_actor_id, v_note, p_operation_id, p_operation_id),
    (p_organization_id, p_item_id, p_to_location_id, 'transfer_in', v_quantity,
      v_to, v_to + v_quantity, p_actor_id, v_note, null, p_operation_id);
  -- Again after every wait: a scheduled suspension can fall due meanwhile.
  if not app_private.p1_24_has_effective_access(
    p_organization_id, p_actor_id, p_at => pg_catalog.clock_timestamp()
  ) then
    raise exception 'not_authorized';
  end if;
  return p_operation_id;
end $$;

create or replace function public.set_job_material_reservation(
  p_organization_id uuid,
  p_actor_id uuid,
  p_line_id uuid,
  p_item_id uuid,
  p_location_id uuid,
  p_quantity numeric
) returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quantity numeric(12,3);
  v_item uuid;
  v_line public.job_material_lines;
  v_on_hand numeric(12,3);
  v_current public.inventory_reservations;
  v_line_elsewhere numeric(12,3);
  v_place_others numeric(12,3);
  v_open numeric(12,3);
  v_item_usable boolean;
  v_location_usable boolean;
begin
  perform 1 from public.organization_members member
    where member.organization_id = p_organization_id and member.user_id = p_actor_id
      and member.role in ('admin', 'buero') for share;
  if not found or not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  if p_quantity is null or p_quantity::text in ('NaN', 'Infinity', '-Infinity')
    or p_quantity < 0 or p_quantity >= 1000000000 or p_quantity <> round(p_quantity, 3) then
    raise exception 'quantity_required';
  end if;
  v_quantity := p_quantity;

  select * into v_line from public.job_material_lines line
  where line.id = p_line_id and line.organization_id = p_organization_id;
  if not found then raise exception 'line_not_found'; end if;
  v_item := v_line.item_id;
  if v_item is distinct from p_item_id then raise exception 'material_line_item_changed'; end if;
  -- The work first: a running cancellation holds it, and this then sees it cancelled.
  if v_line.job_id is not null then
    perform 1 from public.jobs job
    where job.id = v_line.job_id and job.organization_id = p_organization_id for share;
  else
    perform 1 from public.projects project
    where project.id = v_line.project_id and project.organization_id = p_organization_id for share;
  end if;
  -- Locked as before, so an archive waits for this booking; an archived article
  -- or Lager can still lower and release a hold, only raising one needs them active.
  select item.is_active and item.track_quantity into v_item_usable from public.inventory_items item
  where item.organization_id = p_organization_id and item.id = v_item for share;
  select location.is_active into v_location_usable from public.inventory_locations location
  where location.organization_id = p_organization_id and location.id = p_location_id for share;
  if v_location_usable is null then raise exception 'location_not_found'; end if;

  -- Stock row, then line, then the article's reservations: the order of record_inventory_movement.
  select stock.quantity_on_hand into v_on_hand from public.inventory_stock_levels stock
  where stock.organization_id = p_organization_id and stock.item_id = v_item
    and stock.location_id = p_location_id
  for update;
  select * into v_line from public.job_material_lines line
  where line.id = p_line_id and line.organization_id = p_organization_id
  for no key update;
  if not found or v_line.status = 'cancelled' then raise exception 'line_not_found'; end if;
  if v_line.item_id <> v_item then raise exception 'material_line_item_changed'; end if;
  if exists (
    select 1 from public.jobs job where job.id = v_line.job_id and job.execution_state = 'cancelled'
  ) or (v_line.job_id is null and exists (
    select 1 from public.projects project
    where project.id = v_line.project_id and project.execution_state_override = 'cancelled'
  )) then
    raise exception 'work_cancelled';
  end if;
  perform app_private.lock_item_reservations(p_organization_id, v_item);

  select * into v_current from public.inventory_reservations reservation
  where reservation.job_material_line_id = p_line_id and reservation.location_id = p_location_id
  for update;
  if coalesce(v_current.quantity, 0) = v_quantity then return v_quantity; end if;

  if v_quantity > coalesce(v_current.quantity, 0) then
    if not coalesce(v_item_usable, false) then raise exception 'item_not_found'; end if;
    if not v_location_usable then raise exception 'location_not_found'; end if;
    v_open := greatest(0, v_line.planned_quantity - v_line.taken_quantity);
    select coalesce(sum(reservation.quantity), 0) into v_line_elsewhere
    from public.inventory_reservations reservation
    where reservation.job_material_line_id = p_line_id and reservation.location_id <> p_location_id;
    if v_line_elsewhere + v_quantity > v_open then
      raise exception 'reservation_exceeds_plan' using detail = (v_open - v_line_elsewhere)::text;
    end if;
    select coalesce(sum(reservation.quantity), 0) into v_place_others
    from public.inventory_reservations reservation
    where reservation.organization_id = p_organization_id and reservation.item_id = v_item
      and reservation.location_id = p_location_id and reservation.job_material_line_id <> p_line_id;
    if v_place_others + v_quantity > coalesce(v_on_hand, 0) then
      raise exception 'reservation_exceeds_stock'
        using detail = greatest(0, coalesce(v_on_hand, 0) - v_place_others)::text;
    end if;
    insert into public.inventory_reservations (organization_id, job_material_line_id, item_id, location_id, quantity)
    values (p_organization_id, p_line_id, v_item, p_location_id, v_quantity)
    on conflict (job_material_line_id, location_id)
    do update set quantity = excluded.quantity, updated_at = now();
    insert into public.inventory_reservation_events (organization_id, job_material_line_id, item_id,
      location_id, kind, quantity_delta, quantity_after, actor_id)
    values (p_organization_id, p_line_id, v_item, p_location_id, 'reserved',
      v_quantity - coalesce(v_current.quantity, 0), v_quantity, p_actor_id);
  else
    perform app_private.lower_inventory_reservation(v_current, v_current.quantity - v_quantity,
      'released', p_actor_id, null);
  end if;
  -- The line is published: other sessions read the new availability.
  update public.job_material_lines line set updated_at = now() where line.id = p_line_id;
  -- Again after every wait: a scheduled suspension can fall due meanwhile.
  if not app_private.p1_24_has_effective_access(
    p_organization_id, p_actor_id, p_at => pg_catalog.clock_timestamp()
  ) then
    raise exception 'not_authorized';
  end if;
  return v_quantity;
end;
$$;

create or replace function public.remove_job_material_line(
  p_organization_id uuid,
  p_actor_id uuid,
  p_line_id uuid
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line public.job_material_lines;
  v_reservation public.inventory_reservations;
  v_outcome text;
begin
  perform 1 from public.organization_members member
    where member.organization_id = p_organization_id and member.user_id = p_actor_id
      and member.role in ('admin', 'buero') for share;
  if not found or not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  -- The work before the line, as a deletion of the work and a take lock them:
  -- a job's deletion that already holds this line's article then never waits
  -- for this line while this waits for the article.
  select * into v_line from public.job_material_lines line
  where line.id = p_line_id and line.organization_id = p_organization_id;
  if not found then raise exception 'line_not_found'; end if;
  -- A job's line also carries its project, whose deletion takes the line along.
  perform 1 from public.jobs job
  where job.id = v_line.job_id and job.organization_id = p_organization_id for key share;
  perform 1 from public.projects project
  where project.id = v_line.project_id and project.organization_id = p_organization_id for key share;
  select * into v_line from public.job_material_lines line
  where line.id = p_line_id and line.organization_id = p_organization_id and line.status <> 'cancelled'
  for update;
  if not found then raise exception 'line_not_found'; end if;
  -- Used material is built in and stays on its line, also once corrected back to 0.
  if v_line.used_quantity > 0 or exists (
    select 1 from public.job_material_use_events event where event.job_material_line_id = p_line_id
  ) then
    raise exception 'material_use_recorded';
  end if;
  perform app_private.lock_item_reservations(p_organization_id, v_line.item_id);
  for v_reservation in
    select * from public.inventory_reservations reservation
    where reservation.job_material_line_id = p_line_id
    order by reservation.location_id
    for update
  loop
    perform app_private.lower_inventory_reservation(v_reservation, v_reservation.quantity,
      'line_removed', p_actor_id, null);
  end loop;
  if v_line.taken_quantity > 0 or v_line.returned_quantity > 0 then
    update public.job_material_lines line set status = 'cancelled', updated_at = now()
    where line.id = p_line_id;
    v_outcome := 'cancelled';
  else
    delete from public.job_material_lines line where line.id = p_line_id;
    v_outcome := 'deleted';
  end if;
  -- Again after every wait: a scheduled suspension can fall due meanwhile.
  if not app_private.p1_24_has_effective_access(
    p_organization_id, p_actor_id, p_at => pg_catalog.clock_timestamp()
  ) then
    raise exception 'not_authorized';
  end if;
  return v_outcome;
end;
$$;

create or replace function public.create_purchase_order(
  p_organization_id uuid,
  p_actor_id uuid,
  p_operation_id uuid,
  p_supplier_id uuid,
  p_job_id uuid,
  p_project_id uuid,
  p_location_id uuid,
  p_state text,
  p_supplier_order_number text,
  p_kommission text,
  p_lines jsonb
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_existing public.inventory_purchase_orders;
  v_line jsonb;
  v_position integer := 0;
  v_item public.inventory_items;
  v_item_id uuid;
  v_catalog public.inventory_supplier_catalog_articles;
  v_article_number text;
  v_short_text text;
  -- Unconstrained, so a quantity with more than three decimals is refused, not rounded.
  v_quantity numeric;
  v_request jsonb;
  v_job_project uuid;
  v_locked_project uuid;
  v_unit_text text;
  v_unit text;
  -- Unconstrained, so a conversion past the column's range is refused by name, not by overflow.
  v_base numeric;
  v_reference public.inventory_item_suppliers;
  v_price_cents bigint;
  v_price_quantity integer;
  v_line_id uuid;
begin
  if p_operation_id is null or p_supplier_id is null
    or num_nonnulls(p_job_id, p_project_id, p_location_id) <> 1
    or p_state is null or p_state not in ('warenkorb', 'bestellt')
    or p_lines is null or jsonb_typeof(p_lines) <> 'array'
    or jsonb_array_length(p_lines) not between 1 and 500
  then
    raise exception 'invalid_input';
  end if;

  perform 1 from public.organization_members member
    where member.organization_id = p_organization_id and member.user_id = p_actor_id
      and member.role in ('admin', 'buero') for share;
  if not found or not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;

  -- A repeat answers the first order when it sent exactly the same; two concurrent calls wait
  -- for each other here. Checked before any live state, which may have changed since.
  v_request := jsonb_build_object('supplierId', p_supplier_id, 'jobId', p_job_id, 'projectId', p_project_id,
    'locationId', p_location_id, 'state', p_state, 'supplierOrderNumber', p_supplier_order_number,
    'kommission', p_kommission, 'lines', p_lines);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_organization_id::text || ':purchase_order:' || p_operation_id::text, 0));
  select * into v_existing from public.inventory_purchase_orders purchase_order
  where purchase_order.organization_id = p_organization_id and purchase_order.operation_id = p_operation_id;
  if found then
    if v_existing.request = v_request then return v_existing.id; end if;
    raise exception 'purchase_order_idempotency_conflict';
  end if;

  perform 1 from public.inventory_suppliers supplier
  where supplier.id = p_supplier_id and supplier.organization_id = p_organization_id;
  if not found then raise exception 'supplier_not_found'; end if;

  -- The work first and shared, as plan_job_material and a cancellation lock it: a job's project
  -- before the job, the order a project's deletion takes, and the job's project rechecked after.
  if p_job_id is not null then
    select project.id into v_locked_project from public.projects project
    where project.organization_id = p_organization_id and project.id = (
      select job.project_id from public.jobs job where job.id = p_job_id and job.organization_id = p_organization_id)
    for key share;
    select job.project_id into v_job_project from public.jobs job
    where job.id = p_job_id and job.organization_id = p_organization_id
    for share;
    if not found then raise exception 'job_not_found'; end if;
    if v_job_project is distinct from v_locked_project then raise exception 'work_changed'; end if;
    if exists (select 1 from public.jobs job where job.id = p_job_id and job.execution_state = 'cancelled') then
      raise exception 'work_cancelled';
    end if;
  elsif p_project_id is not null then
    perform 1 from public.projects project
    where project.id = p_project_id and project.organization_id = p_organization_id for share;
    if not found then raise exception 'project_not_found'; end if;
    if exists (
      select 1 from public.projects project
      where project.id = p_project_id and project.execution_state_override = 'cancelled'
    ) then
      raise exception 'work_cancelled';
    end if;
  else
    perform 1 from public.inventory_locations location
    where location.id = p_location_id and location.organization_id = p_organization_id
      and location.is_active
    for share;
    if not found then raise exception 'location_not_found'; end if;
  end if;

  insert into public.inventory_purchase_orders (organization_id, supplier_id, job_id, project_id,
    location_id, supplier_order_number, kommission, state, operation_id, request, created_by)
  values (p_organization_id, p_supplier_id, p_job_id, p_project_id, p_location_id,
    nullif(btrim(coalesce(p_supplier_order_number, '')), ''), nullif(btrim(coalesce(p_kommission, '')), ''),
    p_state, p_operation_id, v_request, p_actor_id)
  returning id into v_order_id;

  -- Catalog rows in id order: adopting one holds its row to the end, so two orders that name the
  -- same catalog articles in another order never wait on each other in a cycle.
  perform 1 from public.inventory_supplier_catalog_articles catalog
  where catalog.organization_id = p_organization_id and catalog.id in (
    select (line ->> 'catalogArticleId')::uuid from jsonb_array_elements(p_lines) line
    where jsonb_typeof(line) = 'object' and line ->> 'catalogArticleId' is not null)
  order by catalog.id
  for update;
  -- Adoption claims each EAN as a barcode of the organization; claims in EAN order keep two
  -- orders that adopt rows with the same EANs from waiting on each other in a cycle.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_organization_id::text || ':barcode:' || claim.ean, 0))
  from (
    select distinct catalog.ean from public.inventory_supplier_catalog_articles catalog
    where catalog.organization_id = p_organization_id and catalog.ean is not null and catalog.id in (
      select (line ->> 'catalogArticleId')::uuid from jsonb_array_elements(p_lines) line
      where jsonb_typeof(line) = 'object' and line ->> 'catalogArticleId' is not null)
    order by catalog.ean
  ) claim;

  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_position := v_position + 1;
    if jsonb_typeof(v_line) <> 'object'
      or jsonb_typeof(v_line -> 'quantity') is distinct from 'number'
      or jsonb_typeof(v_line -> 'unitText') is distinct from 'string'
    then
      raise exception 'invalid_input';
    end if;
    v_quantity := (v_line ->> 'quantity')::numeric;
    if v_quantity <= 0 or v_quantity >= 1000000000 or v_quantity <> round(v_quantity, 3) then
      raise exception 'invalid_input';
    end if;
    v_unit_text := btrim(v_line ->> 'unitText');
    v_unit := nullif(btrim(coalesce(v_line ->> 'unit', '')), '');
    v_article_number := nullif(btrim(coalesce(v_line ->> 'supplierArticleNumber', '')), '');
    v_short_text := nullif(btrim(coalesce(v_line ->> 'shortText', '')), '');
    v_price_cents := (v_line ->> 'priceCents')::bigint;
    v_price_quantity := coalesce((v_line ->> 'priceQuantity')::integer, 1);
    v_item_id := null;
    v_item := null;
    v_reference := null;

    if v_line ? 'itemId' and v_line ->> 'itemId' is not null then
      select item.* into v_item from public.inventory_items item
      where item.id = (v_line ->> 'itemId')::uuid and item.organization_id = p_organization_id
        and item.is_active
      -- Held until commit, so the unit the line counts in cannot change under it.
      for share;
      if not found then raise exception 'item_not_found'; end if;
    elsif v_line ? 'catalogArticleId' and v_line ->> 'catalogArticleId' is not null then
      select catalog.* into v_catalog from public.inventory_supplier_catalog_articles catalog
      where catalog.id = (v_line ->> 'catalogArticleId')::uuid
        and catalog.organization_id = p_organization_id and catalog.supplier_id = p_supplier_id;
      if not found then raise exception 'catalog_article_not_found'; end if;
      v_item_id := (public.adopt_supplier_catalog_article(p_organization_id, p_actor_id, v_catalog.id)
        ->> 'item_id')::uuid;
      select item.* into v_item from public.inventory_items item where item.id = v_item_id for share;
      v_article_number := coalesce(v_article_number, v_catalog.article_number);
      v_short_text := coalesce(v_short_text, left(btrim(v_catalog.name || ' ' || v_catalog.name_addition), 500));
    elsif v_article_number is not null then
      select item.* into v_item from public.inventory_item_suppliers reference
      join public.inventory_items item on item.id = reference.item_id
      where reference.organization_id = p_organization_id and reference.supplier_id = p_supplier_id
        and reference.supplier_article_number = v_article_number and item.is_active
      for share of item;
    end if;

    v_base := null;
    if v_item.id is not null then
      v_short_text := coalesce(v_short_text, v_item.name);
      -- The reference the line names converts it; without a number, only the supplier's one reference does.
      if v_article_number is not null then
        select reference.* into v_reference from public.inventory_item_suppliers reference
        where reference.organization_id = p_organization_id and reference.item_id = v_item.id
          and reference.supplier_id = p_supplier_id and reference.supplier_article_number = v_article_number;
      else
        -- One statement, one snapshot: the reference only when it is the supplier's only one.
        select reference.* into v_reference from public.inventory_item_suppliers reference
        where reference.organization_id = p_organization_id and reference.item_id = v_item.id
          and reference.supplier_id = p_supplier_id
          and not exists (
            select 1 from public.inventory_item_suppliers other
            where other.organization_id = p_organization_id and other.item_id = v_item.id
              and other.supplier_id = p_supplier_id and other.id <> reference.id)
        for share of reference;
      end if;
      v_article_number := coalesce(v_article_number, v_reference.supplier_article_number);
      if v_unit is not null and v_unit = v_item.unit then
        v_base := v_quantity;
      elsif v_unit is not null and v_reference.purchase_unit = v_unit then
        v_base := round(v_quantity * v_reference.base_quantity / v_reference.pack_quantity, 3);
        if v_base <= 0 then v_base := null; end if;
      end if;
      if v_base >= 1000000000 then
        raise exception 'order_line_quantity_too_large' using detail = v_position::text;
      end if;
    end if;
    if v_short_text is null then raise exception 'invalid_input'; end if;
    -- An article the caller chose counts in the unit the caller showed, or the line is refused.
    -- baseUnit is the unit the caller showed the article in; it must still be the article's.
    if v_line ->> 'itemId' is not null
      and (v_base is null or v_item.unit is distinct from coalesce(v_line ->> 'baseUnit', v_item.unit)) then
      raise exception 'unit_changed' using detail = v_position::text;
    end if;

    -- A code is kept only where the line counts in it, the article's unit or its reference's
    -- purchase unit; the unit list keeps one database owner (app_private.guard_inventory_item_unit).
    if v_base is null then v_unit := null; end if;

    insert into public.inventory_purchase_order_lines (organization_id, order_id, position,
      supplier_article_number, item_id, short_text, quantity, unit_text, unit, quantity_in_base_unit, base_unit,
      price_cents, price_quantity)
    values (p_organization_id, v_order_id, v_position, v_article_number, v_item.id,
      left(v_short_text, 500), v_quantity, v_unit_text, v_unit, v_base,
      case when v_base is not null then v_item.unit end, v_price_cents, v_price_quantity)
    returning id into v_line_id;

    if v_base is not null and (p_job_id is not null or p_project_id is not null) then
      perform public.plan_job_material(p_organization_id, p_actor_id, p_job_id,
        case when p_job_id is null then p_project_id end, v_item.id, v_base, null, null,
        'purchase_order_line', v_line_id);
    end if;
  end loop;

  perform app_private.signal_inventory_orders(p_organization_id);
  -- Again after every wait: a scheduled suspension can fall due meanwhile.
  if not app_private.p1_24_has_effective_access(
    p_organization_id, p_actor_id, p_at => pg_catalog.clock_timestamp()
  ) then
    raise exception 'not_authorized';
  end if;
  return v_order_id;
end;
$$;

create or replace function public.cancel_purchase_order(
  p_organization_id uuid,
  p_actor_id uuid,
  p_order_id uuid
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.inventory_purchase_orders;
  v_line_id uuid;
  v_project_id uuid;
begin
  perform 1 from public.organization_members member
    where member.organization_id = p_organization_id and member.user_id = p_actor_id
      and member.role in ('admin', 'buero') for share;
  if not found or not app_private.p1_24_has_effective_access(p_organization_id, p_actor_id) then
    raise exception 'not_authorized';
  end if;
  select * into v_order from public.inventory_purchase_orders purchase_order
  where purchase_order.id = p_order_id and purchase_order.organization_id = p_organization_id
  -- Serializes cancellations of the order, while a delete's key check on it can still pass.
  for no key update;
  if not found then raise exception 'order_not_found'; end if;
  if v_order.state = 'storniert' then return v_order.state; end if;
  if v_order.state not in ('warenkorb', 'bestellt') then raise exception 'order_not_cancellable'; end if;

  -- The project, then the job, then every planned line, before any article lock: the order a
  -- project's deletion takes, and a reservation holding one of the lines waits here instead of
  -- for an article lock this cancellation already holds. A job moved meanwhile is refused.
  v_project_id := coalesce(v_order.project_id,
    (select job.project_id from public.jobs job where job.id = v_order.job_id));
  perform 1 from public.projects project
  where project.organization_id = p_organization_id and project.id = v_project_id
  for key share;
  if v_order.job_id is not null then
    perform 1 from public.jobs job
    where job.id = v_order.job_id and job.organization_id = p_organization_id
      and job.project_id is not distinct from v_project_id
    for share;
    if not found then raise exception 'work_changed'; end if;
  end if;
  perform 1 from public.job_material_lines material
  where material.organization_id = p_organization_id and material.source_kind = 'purchase_order_line'
    and material.source_id in (
      select line.id from public.inventory_purchase_order_lines line where line.order_id = v_order.id)
  order by material.id
  for update;

  for v_line_id in
    select material.id from public.inventory_purchase_order_lines line
    join public.job_material_lines material
      on material.organization_id = line.organization_id
      and material.source_kind = 'purchase_order_line' and material.source_id = line.id
    where line.order_id = v_order.id and material.status <> 'cancelled'
    -- One order for every cancellation: two orders of the same articles never wait on each other in a cycle.
    order by material.item_id, material.id
  loop
    perform public.remove_job_material_line(p_organization_id, p_actor_id, v_line_id);
  end loop;

  update public.inventory_purchase_orders purchase_order
  set state = 'storniert', cancelled_by = p_actor_id, cancelled_at = now(), updated_at = now()
  where purchase_order.id = v_order.id;
  perform app_private.signal_inventory_orders(p_organization_id);
  -- Again after every wait: a scheduled suspension can fall due meanwhile.
  if not app_private.p1_24_has_effective_access(
    p_organization_id, p_actor_id, p_at => pg_catalog.clock_timestamp()
  ) then
    raise exception 'not_authorized';
  end if;
  return 'storniert';
end;
$$;

create or replace function public.book_goods_receipt(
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
  -- Again after every wait: a scheduled suspension can fall due meanwhile.
  if not app_private.p1_24_has_effective_access(
    p_organization_id, p_actor_id, p_at => pg_catalog.clock_timestamp()
  ) then
    raise exception 'not_authorized';
  end if;
  return v_receipt_id;
end;
$$;
