-- A repeated create of an article answers the saved one, and a changed one under the same key is refused
-- with attempt_changed (werk-flow/werkflow-planning#1544). Until now a save whose answer was lost created
-- the article and its opening stock again when the office pressed once more.
--
-- Expand-only: save_inventory_item stays for edits and for tabs that send no key.
--
-- Prevention: Tier 2, supabase/tests/inventory_atomic_writes.sql and, for two sessions at once,
-- supabase/tests/inventory_item_units_concurrency.sql.

alter table public.inventory_items add column attempt_key uuid;

-- @destructive: after release d27943a0454a155cf7f48911a8c8db8a2eff6e36: that build never writes attempt_key, and null keys never collide
alter table public.inventory_items
  add constraint inventory_items_org_attempt_key_unique unique (organization_id, attempt_key);

-- Creates an article once per attempt key, as save_inventory_item does. Lock order: the actor's membership,
-- the key's claim, then what save_inventory_item locks. An identical call at the same time waits at the
-- claim. A refused create takes its claim back. Refusals beside those of save_inventory_item:
-- attempt_changed, and item_not_found when the article was deleted since.
create function public.create_inventory_item_once(
  p_organization_id uuid,
  p_actor_id uuid,
  p_attempt_key uuid,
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
  v_first boolean;
  v_item public.inventory_items;
begin
  perform app_private.lock_inventory_manager(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt_step(p_organization_id, p_actor_id, p_attempt_key,
    'create_inventory_item_once', jsonb_build_array(
      p_item, p_supplier_name, p_barcode, p_initial_location_id, p_initial_quantity));
  if not v_first then
    select * into v_item from public.inventory_items item
    where item.organization_id = p_organization_id and item.attempt_key = p_attempt_key;
    if not found then raise exception 'item_not_found'; end if;
    return v_item;
  end if;

  v_item := public.save_inventory_item(p_organization_id, p_actor_id, null, p_item, p_supplier_name,
    p_barcode, p_initial_location_id, p_initial_quantity);
  update public.inventory_items item set attempt_key = p_attempt_key
  where item.organization_id = p_organization_id and item.id = v_item.id
  returning * into v_item;
  return v_item;
end;
$$;
revoke all on function public.create_inventory_item_once(uuid, uuid, uuid, jsonb, text, text, uuid, numeric)
  from public, anon, authenticated;
grant execute on function public.create_inventory_item_once(uuid, uuid, uuid, jsonb, text, text, uuid, numeric)
  to service_role;
