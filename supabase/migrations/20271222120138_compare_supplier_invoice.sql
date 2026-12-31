-- Keep invoker rights, empty search paths and service_role grants. The row reader and reversal stay private.
alter function app_private.get_supplier_invoice_comparison(uuid, uuid, uuid, jsonb) set schema public;
alter function app_private.list_orders_for_supplier_invoice(uuid, uuid, uuid, text, integer, integer) set schema public;
alter function app_private.link_supplier_invoice_order(uuid, uuid, uuid, uuid, uuid) set schema public;

create or replace function public.link_supplier_invoice_order(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_supplier_invoice_id uuid, p_order_id uuid
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if not app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'link_supplier_invoice_order', jsonb_build_array(p_supplier_invoice_id, p_order_id)) then
    select link.id into strict v_id from public.supplier_invoice_orders link
    where link.organization_id = p_organization_id and link.attempt_key = p_attempt_key;
    return v_id;
  end if;
  return app_private.write_supplier_invoice_order(p_actor_id, p_organization_id, p_attempt_key,
    p_supplier_invoice_id, p_order_id);
end $$;

-- Both a link and its reversal append a row. Refresh comparisons in other office sessions without publishing the ledger.
create constraint trigger signal_open_item_change after insert on public.supplier_invoice_orders
  deferrable initially deferred for each row execute function app_private.signal_open_item_change();
