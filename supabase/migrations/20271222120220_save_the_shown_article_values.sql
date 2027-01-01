-- An article edit includes the opened value of each changed field. A repeat writes nothing.
-- Previous releases and creates omit _expected and still save the full item.
-- The manager lock comes first. The article lock serializes edits with the other saves of its
-- primary barcode, supplier references and prices. Check a sent category before writing.
create or replace function public.save_inventory_item(
  p_organization_id uuid,
  p_actor_id uuid,
  p_item_id uuid,
  p_item jsonb,
  p_supplier_name text,
  p_barcode text,
  p_initial_location_id uuid,
  p_initial_quantity numeric
)
returns public.inventory_items
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_expected jsonb := p_item -> '_expected';
  v_fields public.inventory_items;
  v_primary text;
  v_current jsonb;
  v_sent jsonb;
  v_quantity numeric := coalesce(p_initial_quantity, 0);
  v_supplier_id uuid;
  v_item public.inventory_items;
begin
  perform app_private.lock_inventory_manager(p_organization_id, p_actor_id);
  if v_quantity < 0 or (p_item_id is not null and v_quantity > 0) then
    raise exception 'invalid_input';
  end if;
  if v_quantity > 0 and p_initial_location_id is null then
    raise exception 'location_required_for_initial_stock';
  end if;

  if v_expected is not null then
    if p_item_id is null then
      raise exception 'invalid_input';
    end if;
    select * into v_item from public.inventory_items item
    where item.id = p_item_id and item.organization_id = p_organization_id
    for update;
    if not found then
      raise exception 'item_not_found';
    end if;

    p_item := p_item - '_expected';
    if jsonb_typeof(v_expected) <> 'object' or p_supplier_name is not null
      or p_item - array['item_type', 'name', 'description', 'category_id', 'unit', 'internal_sku',
        'manufacturer', 'is_billable', 'global_minimum_stock', 'global_target_stock',
        'track_individual_assets', 'notes'] <> '{}'::jsonb then
      raise exception 'invalid_input';
    end if;
    p_barcode := nullif(btrim(p_barcode, E' \t\r\n'), '');
    v_sent := p_item;
    if p_barcode is not null then
      v_sent := v_sent || jsonb_build_object('primary_barcode', p_barcode);
      select barcode.barcode_value into v_primary from public.inventory_item_barcodes barcode
      where barcode.organization_id = p_organization_id and barcode.item_id = p_item_id and barcode.is_primary;
    end if;
    if not (v_expected ?& array(select jsonb_object_keys(v_sent)))
      or not (v_sent ?& array(select jsonb_object_keys(v_expected))) then
      raise exception 'invalid_input';
    end if;

    -- Populate both records from the locked row so omitted fields match and quantities have
    -- the column's scale before shows_same_values compares their text.
    v_fields := jsonb_populate_record(v_item, p_item);
    v_current := to_jsonb(v_item) || jsonb_build_object('primary_barcode', v_primary);
    -- Exact, so a save that only removes outer blanks is written.
    if v_current = to_jsonb(v_fields) || jsonb_build_object('primary_barcode', p_barcode) then
      return v_item;
    end if;
    if not app_private.shows_same_values(v_current,
      to_jsonb(jsonb_populate_record(v_item, v_expected))
        || jsonb_build_object('primary_barcode', v_expected -> 'primary_barcode')) then
      raise exception 'item_changed';
    end if;
  else
    v_fields := jsonb_populate_record(null::public.inventory_items, coalesce(p_item, '{}'::jsonb));
  end if;

  if p_item ? 'category_id' and v_fields.category_id is not null then
    perform 1 from public.inventory_categories category
    where category.id = v_fields.category_id and category.organization_id = p_organization_id
    for share;
    if not found then
      raise exception 'category_not_found';
    end if;
  end if;
  if v_expected is null then
    if v_fields.supplier_id is not null then
      perform 1 from public.inventory_suppliers supplier
      where supplier.id = v_fields.supplier_id and supplier.organization_id = p_organization_id
      for share;
      if not found then
        raise exception 'supplier_not_found';
      end if;
      v_supplier_id := v_fields.supplier_id;
    else
      v_supplier_id := app_private.ensure_inventory_supplier(p_organization_id, p_supplier_name);
    end if;
  end if;
  if p_initial_location_id is not null then
    perform 1 from public.inventory_locations location
    where location.id = p_initial_location_id and location.organization_id = p_organization_id
    for share;
    if not found then
      raise exception 'location_not_found';
    end if;
  end if;

  if p_item_id is null then
    insert into public.inventory_items (
      organization_id, item_type, name, description, category_id, unit, internal_sku, manufacturer,
      is_billable, global_minimum_stock, global_target_stock, track_quantity, track_individual_assets,
      notes, created_by
    ) values (
      p_organization_id, v_fields.item_type, v_fields.name, v_fields.description, v_fields.category_id,
      v_fields.unit, v_fields.internal_sku, v_fields.manufacturer, v_fields.is_billable,
      v_fields.global_minimum_stock, v_fields.global_target_stock, v_fields.track_quantity,
      v_fields.track_individual_assets, v_fields.notes, p_actor_id
    )
    returning * into v_item;
  else
    -- A legacy edit takes the article lock after checking its references, as before.
    if v_expected is null then
      select * into v_item from public.inventory_items item
      where item.id = p_item_id and item.organization_id = p_organization_id
      for update;
      if not found then
        raise exception 'item_not_found';
      end if;
    end if;
    if v_item.unit is distinct from v_fields.unit and exists (
      select 1 from public.inventory_item_suppliers ref
      where ref.item_id = v_item.id and ref.purchase_unit is not null
    ) then
      raise exception 'unit_has_pack_sizes';
    end if;
    update public.inventory_items item
    set item_type = v_fields.item_type,
        name = v_fields.name,
        description = v_fields.description,
        category_id = v_fields.category_id,
        unit = v_fields.unit,
        internal_sku = v_fields.internal_sku,
        manufacturer = v_fields.manufacturer,
        is_billable = v_fields.is_billable,
        global_minimum_stock = v_fields.global_minimum_stock,
        global_target_stock = v_fields.global_target_stock,
        track_quantity = v_fields.track_quantity,
        track_individual_assets = v_fields.track_individual_assets,
        notes = v_fields.notes
    where item.id = p_item_id and item.organization_id = p_organization_id
    returning * into v_item;
    if v_item.id is null then
      raise exception 'item_not_found';
    end if;
    -- A changed unit leaves the prices of the earlier unit as history.
    perform app_private.sync_inventory_item_price_columns(p_organization_id, array[v_item.id]);
  end if;

  perform app_private.apply_inventory_item_save_terms(
    p_organization_id, p_actor_id, v_item.id, p_item, v_supplier_id, 'manual'
  );

  perform app_private.attach_primary_inventory_barcode(p_organization_id, v_item.id, p_barcode);

  if v_quantity > 0 then
    perform public.record_inventory_movement(
      p_organization_id, p_actor_id, v_item.id, p_initial_location_id, 'initial_count', v_quantity,
      null, null, null, null, 'Erstbestand beim Anlegen'
    );
  end if;

  select item.* into v_item from public.inventory_items item where item.id = v_item.id;
  return v_item;
end;
$$;
