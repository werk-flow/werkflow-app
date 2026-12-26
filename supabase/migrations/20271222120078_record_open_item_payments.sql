-- Only the office actions call these functions. Moving them preserves their service_role-only grants,
-- empty search path and lock_office_actor check. Earlier releases use none of the private names.
alter function app_private.record_invoice_payment(uuid, uuid, uuid, uuid, text, bigint, date, text)
  set schema public;
alter function app_private.record_supplier_invoice_payment(uuid, uuid, uuid, uuid, text, bigint, date, text)
  set schema public;
alter function app_private.record_payment_with_rest(uuid, uuid, uuid, uuid, uuid, bigint, date, bigint, text, text)
  set schema public;

-- As in the two simple payments, claim the key in its own statement after the actor check.
-- Replacing the body keeps the permissions of the function we just moved.
create or replace function public.record_payment_with_rest(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_invoice_id uuid, p_supplier_invoice_id uuid,
  p_amount_cents bigint, p_payment_date date, p_expected_open_cents bigint, p_rest_kind text, p_rest_note text default null
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
  v_first boolean;
  v_rest bigint;
  v_reducible numeric;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'record_payment_with_rest',
    jsonb_build_array(p_invoice_id, p_supplier_invoice_id, p_amount_cents, p_payment_date, p_expected_open_cents,
      p_rest_kind, p_rest_note));
  if not v_first then
    return (select f.id from public.invoice_payments f
      where f.organization_id = p_organization_id and f.attempt_key = p_attempt_key);
  end if;
  if (p_rest_kind in ('skonto', 'reduction') and p_amount_cents < p_expected_open_cents
    and isfinite(p_payment_date)) is not true then
    raise exception 'invalid_input';
  end if;
  -- The entry's check locks the invoice, so the rest is read after every payment before this one. An older snapshot
  -- would miss them, and the check of an issued invoice does not refuse one.
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'read_committed_required'; end if;
  insert into public.invoice_payments (organization_id, invoice_id, supplier_invoice_id, kind, amount_cents,
    payment_date, recorded_by, attempt_key)
  values (p_organization_id, p_invoice_id, p_supplier_invoice_id, 'payment', p_amount_cents, p_payment_date, p_actor_id,
    p_attempt_key)
  returning id into v_id;
  if p_invoice_id is not null then
    select b.open_cents, b.owed_cents - b.skonto_cents - b.reduction_cents into v_rest, v_reducible
    from app_private.invoice_balances(p_organization_id, p_invoice_id, p_payment_date, false, 1, null, null) b;
  else
    select b.open_cents + b.held_cents, b.owed_cents - b.skonto_cents - b.reduction_cents into v_rest, v_reducible
    from app_private.supplier_invoice_balances(p_organization_id, p_supplier_invoice_id, null) b;
  end if;
  if v_rest is distinct from p_expected_open_cents - p_amount_cents then raise exception 'open_amount_changed'; end if;
  if v_rest > v_reducible then raise exception 'invalid_input'; end if;
  -- The caller's key is the payment's. Only the claim above answers a repeat, so the rest has a key of its own.
  insert into public.invoice_payments (organization_id, invoice_id, supplier_invoice_id, kind, amount_cents,
    payment_date, note, recorded_by, attempt_key)
  values (p_organization_id, p_invoice_id, p_supplier_invoice_id, p_rest_kind, v_rest, p_payment_date, p_rest_note,
    p_actor_id, gen_random_uuid());
  return v_id;
exception when check_violation or not_null_violation then raise exception 'invalid_input';
end $$;
