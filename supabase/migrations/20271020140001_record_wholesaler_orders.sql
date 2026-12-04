-- Orders from a wholesaler („Bestellungen“), part 1 of werk-flow/werkflow-planning#735.
--
-- 1. inventory_purchase_orders records what the office ordered from one
--    supplier for one job, one project or one Lager: the supplier's order or
--    confirmation number, a „Kommission“ text, who created it and when, and a
--    state. warenkorb is a shop basket not yet ordered (the IDS basket of
--    werk-flow/werkflow-planning#736); a manual order starts as bestellt.
--    teilweise_geliefert and geliefert follow the goods receipt of part 2;
--    storniert ends an order before anything arrived. An order is history: it
--    is never deleted, and its supplier, job, project and Lager are kept: a
--    delete of one of them is refused (no action, checked at the end of the
--    statement, so an organization's teardown takes both sides). Every
--    reference is composite with organization_id. An order is not a document
--    WerkFlow sends.
-- 2. inventory_purchase_order_lines keeps each line as stated: the supplier's
--    article number, a short text, the quantity with the unit as written
--    (unit_text) and its code from the unit list (unit; null when the text
--    names no unit, which blocks the line and never becomes Stück), and the
--    net price in cents per price quantity. item_id is the own article the line
--    maps to, or null until the office picks one. quantity_in_base_unit is the
--    quantity in that article's base unit: the quantity itself in the base
--    unit, or converted through the supplier reference's purchase unit
--    („1 Rolle = 50 m“); null when the unit converts neither way.
-- 3. create_purchase_order writes an order and its lines in one call. A line
--    maps, in this order, to the article the caller names, the article whose
--    reference of this supplier carries the article number, or the supplier's
--    catalog article, adopted once through adopt_supplier_catalog_article;
--    else to none. A line of an order for a job or project that maps and
--    converts is planned there through plan_job_material, with the order line
--    as the source, so the job line names its order line through the existing
--    source columns. A repeat under the same operation id answers the first
--    order and creates nothing.
-- 4. cancel_purchase_order ends a warenkorb or bestellt order and removes the
--    lines it planned through remove_job_material_line, which releases their
--    reservations and keeps a line with movements as cancelled.
-- 5. A line planned from an order keeps its article (keep_ordered_material_article),
--    and a project whose job has an open order is not deleted, which would take
--    the job's planned lines (keep_projects_with_ordered_job_material).
-- 6. Both tables are server-only: RLS on, no client grant, service_role
--    reads; the definer functions below are the only writers. Each write
--    touches the organization's inventory_page_signals row, so other office
--    sessions read the change.

create table public.inventory_purchase_orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  supplier_id uuid not null,
  job_id uuid,
  project_id uuid,
  location_id uuid,
  supplier_order_number text check (supplier_order_number is null
    or (supplier_order_number = btrim(supplier_order_number) and length(supplier_order_number) between 1 and 100)),
  kommission text check (kommission is null
    or (kommission = btrim(kommission) and length(kommission) between 1 and 200)),
  state text not null check (state in (
    'warenkorb', 'bestellt', 'teilweise_geliefert', 'geliefert', 'storniert'
  )),
  operation_id uuid not null,
  -- The request as the caller sent it: a repeat under the same operation id must send the same.
  request jsonb not null,
  -- Attribution without a foreign key, as the inventory ledgers keep it.
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_by uuid,
  cancelled_at timestamptz,
  constraint inventory_purchase_orders_one_target check (num_nonnulls(job_id, project_id, location_id) = 1),
  constraint inventory_purchase_orders_cancellation check (
    (state = 'storniert') = (cancelled_at is not null) and (cancelled_by is null or cancelled_at is not null)
  ),
  unique (organization_id, operation_id),
  unique (id, organization_id),
  -- Every reference stays inside the organization (data-model.md, tenant boundary). No action,
  -- not restrict: an organization's teardown deletes both sides in one statement.
  foreign key (supplier_id, organization_id) references public.inventory_suppliers (id, organization_id),
  foreign key (job_id, organization_id) references public.jobs (id, organization_id),
  foreign key (project_id, organization_id) references public.projects (id, organization_id),
  foreign key (location_id, organization_id) references public.inventory_locations (id, organization_id)
);
create index inventory_purchase_orders_list_idx
  on public.inventory_purchase_orders (organization_id, created_at desc, id desc);
create index inventory_purchase_orders_state_idx
  on public.inventory_purchase_orders (organization_id, state, created_at desc);
create index inventory_purchase_orders_supplier_idx
  on public.inventory_purchase_orders (supplier_id, organization_id);
create index inventory_purchase_orders_job_idx on public.inventory_purchase_orders (job_id, organization_id)
  where job_id is not null;
create index inventory_purchase_orders_project_idx
  on public.inventory_purchase_orders (project_id, organization_id) where project_id is not null;
create index inventory_purchase_orders_location_idx
  on public.inventory_purchase_orders (location_id, organization_id) where location_id is not null;

create table public.inventory_purchase_order_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  order_id uuid not null,
  position integer not null check (position between 1 and 500),
  supplier_article_number text check (supplier_article_number is null
    or (supplier_article_number = btrim(supplier_article_number) and length(supplier_article_number) between 1 and 200)),
  item_id uuid,
  short_text text not null check (short_text = btrim(short_text) and length(short_text) between 1 and 500),
  quantity numeric(12,3) not null check (quantity > 0),
  unit_text text not null check (unit_text = btrim(unit_text) and length(unit_text) between 1 and 40),
  unit text check (unit is null or unit ~ '^[a-z_]{1,40}$'),
  quantity_in_base_unit numeric(12,3) check (quantity_in_base_unit is null or quantity_in_base_unit > 0),
  -- The article's base unit when the line was recorded: an unused article's unit can change later.
  base_unit text check (base_unit is null or base_unit ~ '^[a-z_]{1,40}$'),
  price_cents bigint check (price_cents is null or price_cents >= 0),
  price_quantity integer not null default 1 check (price_quantity in (1, 10, 100, 1000)),
  created_at timestamptz not null default now(),
  constraint inventory_purchase_order_lines_base_needs_article check (
    quantity_in_base_unit is null or (item_id is not null and unit is not null)
  ),
  constraint inventory_purchase_order_lines_base_unit check ((quantity_in_base_unit is null) = (base_unit is null)),
  unique (order_id, position),
  foreign key (order_id, organization_id) references public.inventory_purchase_orders (id, organization_id),
  foreign key (item_id, organization_id) references public.inventory_items (id, organization_id)
);
create index inventory_purchase_order_lines_org_idx on public.inventory_purchase_order_lines (organization_id);
create index inventory_purchase_order_lines_order_idx
  on public.inventory_purchase_order_lines (order_id, organization_id);
create index inventory_purchase_order_lines_item_idx
  on public.inventory_purchase_order_lines (item_id, organization_id) where item_id is not null;

alter table public.inventory_purchase_orders enable row level security;
alter table public.inventory_purchase_order_lines enable row level security;
revoke all on table public.inventory_purchase_orders from public, anon, authenticated, service_role;
revoke all on table public.inventory_purchase_order_lines from public, anon, authenticated, service_role;
grant select on table public.inventory_purchase_orders to service_role;
grant select on table public.inventory_purchase_order_lines to service_role;

-- Other office sessions refresh through the organization's published signal row.
create function app_private.signal_inventory_orders(p_organization_id uuid)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.inventory_page_signals (organization_id) values (p_organization_id)
  on conflict (organization_id) do update set updated_at = excluded.updated_at
  where public.inventory_page_signals.updated_at is distinct from excluded.updated_at;
$$;
revoke all on function app_private.signal_inventory_orders(uuid) from public, anon, authenticated, service_role;

-- Records an order and its lines; see point 3 above. p_state is warenkorb or
-- bestellt. p_lines is an array of
-- {itemId?, catalogArticleId?, supplierArticleNumber?, shortText?, quantity, unitText, unit?, priceCents?, priceQuantity?}.
-- Refusals: not_authorized, invalid_input, supplier_not_found, job_not_found,
-- project_not_found, location_not_found, work_cancelled, item_not_found,
-- catalog_article_not_found, item_archived (an adopted article is archived),
-- work_changed (the job moved to another project meanwhile),
-- unit_changed (a chosen article no longer counts in the line's unit; detail:
-- the position), order_line_quantity_too_large (the quantity in base units
-- exceeds what a line keeps; detail: the position),
-- purchase_order_idempotency_conflict.
create function public.create_purchase_order(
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
  return v_order_id;
end;
$$;
revoke all on function public.create_purchase_order(uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_purchase_order(uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, jsonb)
  to service_role;

-- A line planned from an order keeps its article: the order names it, and
-- cancelling the order removes the line. Every writer is refused.
create function app_private.keep_ordered_material_article()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.item_id <> old.item_id and old.source_kind = 'purchase_order_line' then
    raise exception 'material_line_ordered';
  end if;
  return new;
end;
$$;
revoke all on function app_private.keep_ordered_material_article() from public, anon, authenticated, service_role;
create trigger keep_ordered_material_article
before update of item_id on public.job_material_lines
for each row execute function app_private.keep_ordered_material_article();

-- Deleting a project detaches its jobs and takes their material lines. A job
-- with an open order keeps its project and the lines the order planned, also
-- once the office removed them, so the project stays; an organization's
-- teardown passes.
create function app_private.keep_projects_with_ordered_job_material()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.organization_id::text = any (
    pg_catalog.string_to_array(pg_catalog.current_setting('app.deleting_organization_ids', true), ',')
  ) then return old; end if;
  if exists (
    select 1 from public.inventory_purchase_orders purchase_order
    join public.jobs job on job.id = purchase_order.job_id
    where job.project_id = old.id and purchase_order.organization_id = old.organization_id
      and purchase_order.state <> 'storniert'
  ) then
    raise exception 'work_with_history_cannot_be_deleted';
  end if;
  return old;
end;
$$;
revoke all on function app_private.keep_projects_with_ordered_job_material()
  from public, anon, authenticated, service_role;
create trigger keep_projects_with_ordered_job_material
before delete on public.projects
for each row execute function app_private.keep_projects_with_ordered_job_material();

-- Ends a warenkorb or bestellt order and removes the lines it planned; a
-- cancelled order again changes nothing. Refusals: not_authorized,
-- order_not_found, order_not_cancellable, work_changed (the job moved to
-- another project meanwhile), and remove_job_material_line's
-- material_use_recorded when material of a planned line was used.
create function public.cancel_purchase_order(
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
  return 'storniert';
end;
$$;
revoke all on function public.cancel_purchase_order(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.cancel_purchase_order(uuid, uuid, uuid) to service_role;
