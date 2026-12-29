-- The first reason an approved document cannot reopen, in the trigger's order. An expectation can
-- need both a receipt reversal and a decision about its open remainder. A manual link never blocks.
create function app_private.supplier_invoice_reopen_blocker(p_organization_id uuid, p_supplier_invoice_id uuid)
returns jsonb language sql stable strict security invoker set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('code', 'credit_still_expected',
        'expected_credit_ids', jsonb_agg(b.expected_credit_id order by b.expected_credit_id),
        'open_expected_credit_ids', coalesce(jsonb_agg(b.expected_credit_id order by b.expected_credit_id)
          filter (where b.open_cents > 0), '[]'))
      from app_private.expected_supplier_credit_balances(p_organization_id, p_supplier_invoice_id) b
      where b.open_cents + b.received_cents > 0 having count(*) > 0),
    (select jsonb_build_object('code', 'credit_note_in_use', 'entry_ids', jsonb_agg(entry.id order by entry.id))
      from public.supplier_expected_credit_entries entry
      where entry.organization_id = p_organization_id and entry.credit_note_id = p_supplier_invoice_id
        and entry.reverses_id is null
        and not exists (select 1 from public.supplier_expected_credit_entries reversal
          where reversal.organization_id = p_organization_id and reversal.reverses_id = entry.id)
      having count(*) > 0),
    (select jsonb_build_object('code', 'supplier_invoice_set_off', 'entry_ids', jsonb_agg(entry.id order by entry.id))
      from public.supplier_credit_set_offs entry
      where entry.organization_id = p_organization_id
        and p_supplier_invoice_id in (entry.credit_note_id, entry.supplier_invoice_id)
        and entry.reverses_id is null
        and not exists (select 1 from public.supplier_credit_set_offs reversal
          where reversal.organization_id = p_organization_id and reversal.reverses_id = entry.id)
      having count(*) > 0));
$$;
revoke all on function app_private.supplier_invoice_reopen_blocker(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.supplier_invoice_reopen_blocker(uuid, uuid) to service_role;

create or replace function app_private.guard_supplier_invoice_credits()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_code text := app_private.supplier_invoice_reopen_blocker(new.organization_id, new.id) ->> 'code';
begin
  if v_code is not null then raise exception '%', v_code; end if;
  return new;
end $$;

-- One snapshot for the blocker, every manual link (even without lines) and receipts on either side.
-- The payment reader already returns the set-offs and their reversals.
create function public.get_supplier_invoice_reversals(
  p_actor_id uuid, p_organization_id uuid, p_supplier_invoice_id uuid
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_detail jsonb;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if p_supplier_invoice_id is null then raise exception 'invalid_input'; end if;

  select jsonb_build_object(
    'reopen_blocker', app_private.supplier_invoice_reopen_blocker(p_organization_id, i.id),
    'order_links', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', link.id, 'order_id', link.order_id, 'order_number', purchase.supplier_order_number,
        'recorded_at', link.recorded_at, 'recorded_by_name', app_private.person_name(link.recorded_by),
        'reversal', case when r.id is not null then jsonb_build_object(
          'id', r.id, 'reverses_id', r.reverses_id, 'recorded_at', r.recorded_at,
          'recorded_by_name', app_private.person_name(r.recorded_by), 'reason', r.reason) end)
        order by link.recorded_at, link.id), '[]')
      from public.supplier_invoice_orders link
      join public.inventory_purchase_orders purchase
        on purchase.organization_id = p_organization_id and purchase.id = link.order_id
      left join public.supplier_invoice_orders r
        on r.organization_id = p_organization_id and r.reverses_id = link.id
      where link.organization_id = p_organization_id and link.supplier_invoice_id = i.id and link.reverses_id is null),
    'assignments', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', entry.id, 'amount_cents', entry.amount_cents, 'expected_credit_id', credit.id,
        'expected_at', credit.recorded_at, 'expected_reason', credit.reason,
        'supplier_invoice_id', credit.supplier_invoice_id, 'invoice_number', invoice.invoice_number,
        'credit_note_id', entry.credit_note_id, 'credit_note_number', note.invoice_number,
        'recorded_at', entry.recorded_at, 'recorded_by_name', app_private.person_name(entry.recorded_by),
        'reversal', case when r.id is not null then jsonb_build_object(
          'id', r.id, 'reverses_id', r.reverses_id, 'recorded_at', r.recorded_at,
          'recorded_by_name', app_private.person_name(r.recorded_by), 'reason', r.reason) end)
        order by entry.recorded_at, entry.id), '[]')
      from public.supplier_expected_credit_entries entry
      join public.supplier_expected_credits credit
        on credit.organization_id = p_organization_id and credit.id = entry.expected_credit_id
      left join public.supplier_expected_credit_entries r
        on r.organization_id = p_organization_id and r.reverses_id = entry.id
      cross join lateral app_private.current_supplier_invoice_revision(p_organization_id, credit.supplier_invoice_id) invoice
      cross join lateral app_private.current_supplier_invoice_revision(p_organization_id, entry.credit_note_id) note
      where entry.organization_id = p_organization_id and entry.kind = 'received' and entry.reverses_id is null
        and i.id in (credit.supplier_invoice_id, entry.credit_note_id))
  ) into v_detail
  from public.supplier_invoices i where i.organization_id = p_organization_id and i.id = p_supplier_invoice_id;
  if not found then raise exception 'supplier_invoice_not_found'; end if;
  return v_detail;
end $$;
revoke all on function public.get_supplier_invoice_reversals(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.get_supplier_invoice_reversals(uuid, uuid, uuid) to service_role;

-- Bind the document to the attempt here. The private write steps own the locks, reason check,
-- already-reversed refusal and audit insert. The original's document relationship is immutable.
create function public.unlink_supplier_invoice_order(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_supplier_invoice_id uuid, p_link_id uuid, p_reason text
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if num_nulls(p_attempt_key, p_supplier_invoice_id, p_link_id) > 0 then raise exception 'invalid_input'; end if;
  if not exists (select 1 from public.supplier_invoice_orders link
    where link.organization_id = p_organization_id and link.id = p_link_id
      and link.supplier_invoice_id = p_supplier_invoice_id and link.reverses_id is null) then
    raise exception 'link_not_found';
  end if;
  if not app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'unlink_supplier_invoice_order',
    jsonb_build_array(p_supplier_invoice_id, p_link_id, p_reason)) then
    select id into strict v_id from public.supplier_invoice_orders
    where organization_id = p_organization_id and attempt_key = p_attempt_key;
    return v_id;
  end if;
  return app_private.write_supplier_invoice_order(p_actor_id, p_organization_id, p_attempt_key, null, null,
    p_link_id, p_reason);
end $$;
revoke all on function public.unlink_supplier_invoice_order(uuid, uuid, uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.unlink_supplier_invoice_order(uuid, uuid, uuid, uuid, uuid, text) to service_role;

create function public.reverse_expected_supplier_credit_entry(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_supplier_invoice_id uuid, p_entry_id uuid, p_reason text
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if num_nulls(p_attempt_key, p_supplier_invoice_id, p_entry_id) > 0 then raise exception 'invalid_input'; end if;
  if not exists (select 1 from public.supplier_expected_credit_entries entry
    join public.supplier_expected_credits credit
      on credit.organization_id = p_organization_id and credit.id = entry.expected_credit_id
    where entry.organization_id = p_organization_id and entry.id = p_entry_id
      and entry.kind = 'received' and entry.reverses_id is null
      and p_supplier_invoice_id in (credit.supplier_invoice_id, entry.credit_note_id)) then
    raise exception 'entry_not_found';
  end if;
  if not app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'reverse_expected_supplier_credit_entry',
    jsonb_build_array(p_supplier_invoice_id, p_entry_id, p_reason)) then
    select id into strict v_id from public.supplier_expected_credit_entries
    where organization_id = p_organization_id and attempt_key = p_attempt_key;
    return v_id;
  end if;
  return app_private.write_expected_supplier_credit_entry(p_actor_id, p_organization_id, p_attempt_key, null, null,
    null, null, null, p_reason, p_entry_id);
end $$;
revoke all on function public.reverse_expected_supplier_credit_entry(uuid, uuid, uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.reverse_expected_supplier_credit_entry(uuid, uuid, uuid, uuid, uuid, text) to service_role;

create function public.reverse_supplier_credit_set_off(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_supplier_invoice_id uuid, p_set_off_id uuid, p_reason text
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if num_nulls(p_attempt_key, p_supplier_invoice_id, p_set_off_id) > 0 then raise exception 'invalid_input'; end if;
  if not exists (select 1 from public.supplier_credit_set_offs entry
    where entry.organization_id = p_organization_id and entry.id = p_set_off_id and entry.reverses_id is null
      and p_supplier_invoice_id in (entry.supplier_invoice_id, entry.credit_note_id)) then
    raise exception 'set_off_not_found';
  end if;
  if not app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'reverse_supplier_credit_set_off',
    jsonb_build_array(p_supplier_invoice_id, p_set_off_id, p_reason)) then
    select id into strict v_id from public.supplier_credit_set_offs
    where organization_id = p_organization_id and attempt_key = p_attempt_key;
    return v_id;
  end if;
  return app_private.write_supplier_credit_set_off(p_actor_id, p_organization_id, p_attempt_key, null, null, null,
    p_set_off_id, p_reason);
end $$;
revoke all on function public.reverse_supplier_credit_set_off(uuid, uuid, uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.reverse_supplier_credit_set_off(uuid, uuid, uuid, uuid, uuid, text) to service_role;
