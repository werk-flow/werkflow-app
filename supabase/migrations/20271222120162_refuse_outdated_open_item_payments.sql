-- Two people could record the same transfer, or the same part of a refund, from pages opened before either entry
-- (werk-flow/werkflow-planning#1587). The office now records both through one function that compares the amount its
-- page showed. Safe for the previous release: record_invoice_payment and record_supplier_invoice_payment, which it
-- calls, stay as they are.

-- Locks an issued or a supplier invoice until the transaction ends, then reads what is open on it, negative for a
-- credit. An amount held while a supplier invoice is checked or disputed counts, as in record_payment_with_rest.
-- Security definer, because the server role may not lock a supplier invoice. So it checks the actor itself, whoever
-- calls it.
create function app_private.lock_open_item_balance(
  p_organization_id uuid, p_actor_id uuid, p_invoice_id uuid, p_supplier_invoice_id uuid
)
returns numeric language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  -- Else a wait for another session would end with the old snapshot and miss the entry that session wrote.
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'read_committed_required'; end if;
  if p_invoice_id is not null then
    perform 1 from public.invoices i where i.id = p_invoice_id and i.organization_id = p_organization_id for update;
    if not found then raise exception 'invoice_not_found'; end if;
    return (select b.open_cents - b.credit_cents
      from app_private.invoice_balances(p_organization_id, p_invoice_id, null, false, 1, null, null) b);
  end if;
  perform 1 from public.supplier_invoices i
  where i.id = p_supplier_invoice_id and i.organization_id = p_organization_id for update;
  if not found then raise exception 'supplier_invoice_not_found'; end if;
  return (select b.open_cents - b.credit_cents + b.held_cents - b.held_credit_cents
    from app_private.supplier_invoice_balances(p_organization_id, p_supplier_invoice_id, null) b);
end $$;
revoke all on function app_private.lock_open_item_balance(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.lock_open_item_balance(uuid, uuid, uuid, uuid) to service_role;

-- Records a payment or a refund on an issued or a supplier invoice and answers the entry. p_expected_balance_cents is
-- what the caller's page showed: the open amount, negative for a credit. An overpaid invoice has nothing open, so the
-- open amount alone would let two people record one more transfer twice. Refusals: open_amount_changed,
-- read_committed_required, and those of record_invoice_payment and record_supplier_invoice_payment.
create function public.record_open_item_payment(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_invoice_id uuid, p_supplier_invoice_id uuid,
  p_kind text, p_amount_cents bigint, p_payment_date date, p_expected_balance_cents bigint
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
  v_id uuid;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  -- The expected balance is no part of the claimed request: a repeat answers the saved entry whatever is open by then.
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'record_open_item_payment',
    jsonb_build_array(p_invoice_id, p_supplier_invoice_id, p_kind, p_amount_cents, p_payment_date));
  if not v_first then
    return (select f.id from public.invoice_payments f
      where f.organization_id = p_organization_id and f.attempt_key = p_attempt_key);
  end if;
  if (p_kind in ('payment', 'refund')) is not true then raise exception 'invalid_input'; end if;
  if app_private.lock_open_item_balance(p_organization_id, p_actor_id, p_invoice_id, p_supplier_invoice_id)
    is distinct from p_expected_balance_cents then
    raise exception 'open_amount_changed';
  end if;
  insert into public.invoice_payments (organization_id, invoice_id, supplier_invoice_id, kind, amount_cents,
    payment_date, recorded_by, attempt_key)
  values (p_organization_id, p_invoice_id, p_supplier_invoice_id, p_kind, p_amount_cents, p_payment_date, p_actor_id,
    p_attempt_key)
  returning id into v_id;
  return v_id;
exception when check_violation or not_null_violation then raise exception 'invalid_input';
end $$;
revoke all on function public.record_open_item_payment(uuid, uuid, uuid, uuid, uuid, text, bigint, date, bigint)
  from public, anon, authenticated;
grant execute on function public.record_open_item_payment(uuid, uuid, uuid, uuid, uuid, text, bigint, date, bigint)
  to service_role;
