-- Two people could set off parts of the same credit, or settle parts of the same invoice, from pages opened before
-- either entry (werk-flow/werkflow-planning#1589). The office now sets a credit off through a function that compares
-- both amounts its page showed. Safe for the previous release: set_off_supplier_credit, which an app build
-- from before this function calls, stays as it is.

-- Sets a supplier's credit off against an open invoice of that supplier and answers the entry. p_expected_credit_cents
-- and p_expected_open_cents are what the caller's page showed. Refusals: open_amount_changed, read_committed_required,
-- and those of set_off_supplier_credit.
create function public.set_off_shown_supplier_credit(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_credit_note_id uuid, p_supplier_invoice_id uuid,
  p_amount_cents bigint, p_expected_credit_cents bigint, p_expected_open_cents bigint
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
  v_open numeric;
  v_credit numeric;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  -- The expected amounts are no part of the claimed request: a repeat answers the saved entry whatever is open by then.
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'set_off_shown_supplier_credit', jsonb_build_array(p_credit_note_id, p_supplier_invoice_id, p_amount_cents));
  if not v_first then
    return (select entry.id from public.supplier_credit_set_offs entry
      where entry.organization_id = p_organization_id and entry.attempt_key = p_attempt_key);
  end if;
  -- What is owed first, then the credit, as write_supplier_credit_set_off locks them. In the other order two calls
  -- could wait for each other.
  v_open := app_private.lock_open_item_balance(p_organization_id, p_actor_id, null, p_supplier_invoice_id);
  v_credit := app_private.lock_open_item_balance(p_organization_id, p_actor_id, null, p_credit_note_id);
  if v_open is distinct from p_expected_open_cents or v_credit is distinct from -p_expected_credit_cents then
    raise exception 'open_amount_changed';
  end if;
  return app_private.write_supplier_credit_set_off(p_actor_id, p_organization_id, p_attempt_key, p_credit_note_id,
    p_supplier_invoice_id, p_amount_cents);
end $$;
revoke all on function public.set_off_shown_supplier_credit(uuid, uuid, uuid, uuid, uuid, bigint, bigint, bigint)
  from public, anon, authenticated;
grant execute on function public.set_off_shown_supplier_credit(uuid, uuid, uuid, uuid, uuid, bigint, bigint, bigint)
  to service_role;
