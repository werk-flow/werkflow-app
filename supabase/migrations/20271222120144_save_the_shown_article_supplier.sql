-- Save over the reference the form showed (werk-flow/werkflow-planning#1522).
-- The released app still calls save_inventory_item_supplier without a snapshot.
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
  p_expected_supplier_id uuid,
  p_expected_supplier_article_number text,
  p_expected_purchase_unit text,
  p_expected_pack_quantity numeric,
  p_expected_base_quantity numeric,
  p_expected_is_preferred boolean,
  p_shown_reference_ids uuid[],
  p_shown_preferred_id uuid
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_supplier_id uuid := p_supplier_id;
  v_reference public.inventory_item_suppliers;
  v_preferred_id uuid;
  v_number text := nullif(btrim(p_supplier_article_number), '');
  v_unit text;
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
  -- A supplier can have several article numbers. On add, check a matching
  -- number first (a possible repeat), then any entry absent when the form opened.
  select ref.* into v_reference from public.inventory_item_suppliers ref
  where ref.organization_id = p_organization_id and ref.item_id = p_item_id
    and (ref.id = p_reference_id or (
      p_reference_id is null and ref.supplier_id = v_supplier_id
      and (ref.supplier_article_number is not distinct from v_number
        or ref.id <> all(coalesce(p_shown_reference_ids, '{}')))
    ))
  order by (ref.supplier_article_number is not distinct from v_number) desc
  limit 1 for update;

  if found then
    -- A lost answer can leave the requested values in place. Return the same
    -- id without touching the article or moving the preferred mark again.
    if row(v_reference.supplier_id, v_reference.supplier_article_number, v_reference.purchase_unit,
           v_reference.pack_quantity, v_reference.base_quantity, v_reference.is_preferred)
      is not distinct from row(v_supplier_id, v_number, p_purchase_unit,
           p_pack_quantity, p_base_quantity, p_is_preferred) then
      return v_reference.id;
    end if;
    if p_reference_id is null and v_reference.id = any(p_shown_reference_ids) then
      raise exception 'supplier_reference_taken';
    end if;
    if p_reference_id is null or
      row(v_reference.supplier_id, v_reference.supplier_article_number, v_reference.purchase_unit,
          v_reference.pack_quantity, v_reference.base_quantity, v_reference.is_preferred)
      is distinct from row(p_expected_supplier_id, p_expected_supplier_article_number, p_expected_purchase_unit,
          p_expected_pack_quantity, p_expected_base_quantity, p_expected_is_preferred) then
      raise exception 'supplier_reference_changed';
    end if;
  elsif p_reference_id is not null then
    raise exception 'supplier_reference_not_found';
  end if;

  -- The preferred mark moves only from the reference the form showed. An only
  -- reference gets the mark too, so a list emptied meanwhile also counts.
  select ref.id into v_preferred_id from public.inventory_item_suppliers ref
  where ref.organization_id = p_organization_id and ref.item_id = p_item_id and ref.is_preferred;
  if (p_is_preferred or v_preferred_id is null) and v_preferred_id is distinct from p_shown_preferred_id then
    raise exception 'supplier_reference_changed';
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
  uuid, uuid, uuid, text, uuid, uuid, text, text, text, numeric, numeric, boolean,
  uuid, text, text, numeric, numeric, boolean, uuid[], uuid
) from public, anon, authenticated;
grant execute on function public.save_shown_inventory_item_supplier(
  uuid, uuid, uuid, text, uuid, uuid, text, text, text, numeric, numeric, boolean,
  uuid, text, text, numeric, numeric, boolean, uuid[], uuid
) to service_role;
