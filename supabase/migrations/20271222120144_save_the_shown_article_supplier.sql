-- Save over the references the form showed (werk-flow/werkflow-planning#1522).
-- The released app still calls save_inventory_item_supplier without them.
-- Keep that signature and behavior until the replacement ships.
create function public.save_shown_inventory_item_supplier(
  p_organization_id uuid,
  p_actor_id uuid,
  p_item_id uuid,
  p_unit text,
  p_reference_id uuid,
  p_supplier_id uuid,
  p_supplier_name text,
  p_supplier_article_number text,
  p_purchase_unit text,
  p_pack_quantity numeric,
  p_base_quantity numeric,
  p_is_preferred boolean,
  p_shown_references jsonb
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_supplier_id uuid := p_supplier_id;
  v_number text := nullif(btrim(p_supplier_article_number), '');
  v_unit text;
  v_current jsonb;
  v_shown jsonb;
  v_is_preferred boolean;
  v_saved_id uuid;
begin
  perform app_private.lock_inventory_manager(p_organization_id, p_actor_id);
  -- The article row lock serializes every change of its references and of its unit.
  select item.unit into v_unit from public.inventory_items item
  where item.id = p_item_id and item.organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'item_not_found';
  end if;
  if v_unit is distinct from p_unit then
    raise exception 'unit_changed';
  end if;
  if v_supplier_id is not null then
    perform 1 from public.inventory_suppliers supplier
    where supplier.id = v_supplier_id and supplier.organization_id = p_organization_id
    for share;
    if not found then
      raise exception 'supplier_not_found';
    end if;
  else
    v_supplier_id := app_private.ensure_inventory_supplier(p_organization_id, p_supplier_name);
    if v_supplier_id is null then
      raise exception 'supplier_required';
    end if;
  end if;

  select coalesce(jsonb_object_agg(ref.id, jsonb_build_object(
    'supplierId', ref.supplier_id, 'supplierArticleNumber', ref.supplier_article_number,
    'purchaseUnit', ref.purchase_unit, 'packQuantity', ref.pack_quantity,
    'baseQuantity', ref.base_quantity, 'isPreferred', ref.is_preferred)), '{}')
  into v_current from public.inventory_item_suppliers ref
  where ref.organization_id = p_organization_id and ref.item_id = p_item_id;
  select coalesce(jsonb_object_agg(ref ->> 'id', ref - 'id'), '{}')
  into v_shown from jsonb_array_elements(p_shown_references) ref;

  if v_current is distinct from v_shown then
    -- A lost answer can leave this save in place. Its reference then holds the
    -- requested values, with the mark an article's only reference gets anyway.
    v_is_preferred := p_is_preferred or not exists (
      select 1 from jsonb_each(v_shown) ref
      where (ref.value ->> 'isPreferred')::boolean and ref.key is distinct from p_reference_id::text
    );
    select ref.id into v_saved_id from public.inventory_item_suppliers ref
    where ref.organization_id = p_organization_id and ref.item_id = p_item_id
      and (ref.id = p_reference_id or (p_reference_id is null and not v_shown ? ref.id::text))
      and row(ref.supplier_id, ref.supplier_article_number, ref.purchase_unit,
              ref.pack_quantity, ref.base_quantity, ref.is_preferred)
        is not distinct from row(v_supplier_id, v_number, p_purchase_unit,
              p_pack_quantity, p_base_quantity, v_is_preferred)
    limit 1;
    if found then
      return v_saved_id;
    end if;
    if p_reference_id is not null and not v_current ? p_reference_id::text then
      raise exception 'supplier_reference_not_found';
    end if;
    raise exception 'supplier_reference_changed';
  end if;
  -- The unique index does not cover references without an article number.
  if p_reference_id is null and exists (
    select 1 from public.inventory_item_suppliers ref
    where ref.organization_id = p_organization_id and ref.item_id = p_item_id
      and ref.supplier_id = v_supplier_id and ref.supplier_article_number is not distinct from v_number
  ) then
    raise exception 'supplier_reference_taken';
  end if;

  update public.inventory_items item set updated_at = now()
  where item.id = p_item_id and item.organization_id = p_organization_id;
  return app_private.write_inventory_item_supplier(
    p_organization_id, p_item_id, p_reference_id, v_supplier_id, v_number,
    p_purchase_unit, p_pack_quantity, p_base_quantity, p_is_preferred
  );
end;
$$;

revoke all on function public.save_shown_inventory_item_supplier(
  uuid, uuid, uuid, text, uuid, uuid, text, text, text, numeric, numeric, boolean, jsonb
) from public, anon, authenticated;
grant execute on function public.save_shown_inventory_item_supplier(
  uuid, uuid, uuid, text, uuid, uuid, text, text, text, numeric, numeric, boolean, jsonb
) to service_role;
