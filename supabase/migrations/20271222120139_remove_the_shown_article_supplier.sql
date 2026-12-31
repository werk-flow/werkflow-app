-- Removing a supplier from an article removes the supplier that was shown
-- (werk-flow/werkflow-planning#1508).
--
-- save_inventory_item_supplier can change the supplier and the article number
-- of an existing reference. The removal named the reference only, so a
-- confirmation for one supplier could remove the one that replaced it.
-- The caller now names what it showed, and a changed reference is refused.
--
-- The previous release calls remove_inventory_item_supplier, so that one stays
-- as it is until no served build uses it.

-- Removes one supplier reference while it still names the shown supplier and
-- article number; the oldest remaining one becomes preferred when the removed
-- one was. Refusals: not_authorized, supplier_reference_not_found,
-- supplier_reference_changed.
create function public.remove_shown_inventory_item_supplier(
  p_organization_id uuid,
  p_actor_id uuid,
  p_reference_id uuid,
  p_expected_supplier_id uuid,
  p_expected_supplier_article_number text
)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_reference public.inventory_item_suppliers;
begin
  perform app_private.lock_inventory_manager(p_organization_id, p_actor_id);
  -- The article row lock serializes every change of its references.
  update public.inventory_items item set updated_at = now()
  where item.organization_id = p_organization_id
    and item.id = (
      select ref.item_id from public.inventory_item_suppliers ref
      where ref.id = p_reference_id and ref.organization_id = p_organization_id
    );
  select * into v_reference from public.inventory_item_suppliers ref
  where ref.id = p_reference_id and ref.organization_id = p_organization_id
  for update;
  if not found then
    raise exception 'supplier_reference_not_found';
  end if;
  if v_reference.supplier_id is distinct from p_expected_supplier_id
    or v_reference.supplier_article_number is distinct from p_expected_supplier_article_number then
    raise exception 'supplier_reference_changed';
  end if;
  delete from public.inventory_item_suppliers ref
  where ref.id = p_reference_id and ref.organization_id = p_organization_id;
  perform app_private.settle_inventory_item_suppliers(p_organization_id, v_reference.item_id);
end;
$$;

revoke all on function public.remove_shown_inventory_item_supplier(uuid, uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.remove_shown_inventory_item_supplier(uuid, uuid, uuid, uuid, text) to service_role;
