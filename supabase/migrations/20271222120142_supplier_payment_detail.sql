-- No released caller uses these private names. Keep the invoker rights and service-only grants.
alter function app_private.get_supplier_invoice_payments(uuid, uuid, uuid, date) set schema public;
alter function app_private.list_set_off_invoices(uuid, uuid, uuid) set schema public;
alter function app_private.set_off_supplier_credit(uuid, uuid, uuid, uuid, uuid, bigint) set schema public;

-- Make the replay path explicit. The private writer still locks both documents and checks both balances.
create or replace function public.set_off_supplier_credit(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_credit_note_id uuid, p_supplier_invoice_id uuid,
  p_amount_cents bigint
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if not app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'set_off_supplier_credit',
    jsonb_build_array(p_credit_note_id, p_supplier_invoice_id, p_amount_cents)) then
    select entry.id into strict v_id from public.supplier_credit_set_offs entry
    where entry.organization_id = p_organization_id and entry.attempt_key = p_attempt_key;
    return v_id;
  end if;
  return app_private.write_supplier_credit_set_off(p_actor_id, p_organization_id, p_attempt_key, p_credit_note_id,
    p_supplier_invoice_id, p_amount_cents);
end $$;
