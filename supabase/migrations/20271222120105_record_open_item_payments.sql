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

-- A bounced payment after a refund can leave more open than the invoice can still absorb as
-- Skonto or Nachlass. Carry that limit from the same balances, without another read per row.
-- Keep the old result type for figures and set-offs.
create function app_private.open_items_with_reducible_amount(p_organization_id uuid, p_side text, p_today date)
returns table (
  side text, id uuid, number text, kind text, status text, client_id uuid, recipient_client_id uuid, supplier_id uuid,
  due_date date, deadline date, days_overdue integer, owed_cents bigint, open_cents numeric, credit_cents numeric,
  skonto_until date, skonto_basis_points integer, reducible_cents numeric, skonto_cents numeric
)
language sql stable security invoker set search_path = '' as $$
  select 'customer', b.invoice_id, b.invoice_number, i.kind, i.status, i.client_id, b.recipient_client_id, null::uuid,
    b.due_date, case when b.owed_cents > 0 and b.open_cents > 0 then b.due_date end, b.days_overdue, b.owed_cents,
    b.open_cents, b.credit_cents, i.issue_date + i.discount_days, i.discount_basis_points,
    greatest(b.owed_cents - b.skonto_cents - b.reduction_cents, 0), b.skonto_cents
  from app_private.invoice_balances(p_organization_id, null, p_today, false, null, null, null) b
  join public.invoices i on i.id = b.invoice_id and i.organization_id = p_organization_id
  where p_side is distinct from 'supplier'
  union all
  select 'supplier', b.supplier_invoice_id, b.invoice_number, b.kind, b.state, null, null, b.supplier_id, b.due_date,
    case when b.owed_cents > 0 and b.open_cents > 0 then
      case when b.skonto_until >= p_today then b.skonto_until else b.due_date end end,
    b.days_overdue, b.owed_cents, b.open_cents, b.credit_cents, b.skonto_until, null,
    greatest(b.owed_cents - b.skonto_cents - b.reduction_cents, 0), b.skonto_cents
  from app_private.supplier_invoice_balances(p_organization_id, null, p_today) b
  where p_side is distinct from 'customer' and b.open_cents + b.credit_cents > 0;
$$;
revoke all on function app_private.open_items_with_reducible_amount(uuid, text, date) from public, anon, authenticated;
grant execute on function app_private.open_items_with_reducible_amount(uuid, text, date) to service_role;

create or replace function app_private.open_items(p_organization_id uuid, p_side text, p_today date)
returns table (
  side text, id uuid, number text, kind text, status text, client_id uuid, recipient_client_id uuid, supplier_id uuid,
  due_date date, deadline date, days_overdue integer, owed_cents bigint, open_cents numeric, credit_cents numeric,
  skonto_until date, skonto_basis_points integer
)
language sql stable security invoker set search_path = '' as $$
  select side, id, number, kind, status, client_id, recipient_client_id, supplier_id, due_date, deadline,
    days_overdue, owed_cents, open_cents, credit_cents, skonto_until, skonto_basis_points
  from app_private.open_items_with_reducible_amount(p_organization_id, p_side, p_today);
$$;

create or replace function public.list_open_item_page(
  p_actor_id uuid, p_organization_id uuid, p_side text, p_overdue_only boolean default false, p_search text default '',
  p_page integer default 1, p_page_size integer default 50, p_today date default null
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if p_side is null or p_side not in ('customer', 'supplier') or p_overdue_only is null or coalesce(p_page, 0) < 1
    or coalesce(p_page_size, 0) not between 1 and 100 then
    raise exception 'invalid_input';
  end if;
  return (
    with items as materialized (
      select * from app_private.open_items_with_reducible_amount(p_organization_id, p_side,
        coalesce(p_today, (clock_timestamp() at time zone 'Europe/Berlin')::date))
    ), matching as materialized (
      select items.*, customer.name as customer_name, supplier.name as supplier_name,
        case when recipient.id <> customer.id then recipient.name end as recipient_name,
        coalesce(nullif(btrim(recipient.phone), ''), nullif(btrim(customer.phone), ''), supplier.phone) as phone,
        row_number() over (order by items.credit_cents > 0, items.deadline, items.due_date, items.id) as place
      from items
      left join public.clients customer on customer.id = items.client_id and customer.organization_id = p_organization_id
      left join public.clients recipient
        on recipient.id = items.recipient_client_id and recipient.organization_id = p_organization_id
      left join public.inventory_suppliers supplier
        on supplier.id = items.supplier_id and supplier.organization_id = p_organization_id
      where (not p_overdue_only or items.days_overdue > 0) and (coalesce(p_search, '') = '' or strpos(lower(
        concat_ws(' ', items.number, customer.name, recipient.name, supplier.name)), lower(p_search)) > 0)
    ), page as materialized (
      select * from matching order by place limit p_page_size offset (p_page - 1)::bigint * p_page_size
    )
    select jsonb_build_object('total', (select count(*) from matching),
      'has_any', case p_side
        when 'customer' then exists (select 1 from public.invoices i
          where i.organization_id = p_organization_id and i.status in ('ausgestellt', 'storniert'))
        else exists (select 1 from public.supplier_invoice_events e
          where e.organization_id = p_organization_id and e.event_type = 'approved') end,
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object('id', page.id, 'number', page.number, 'kind', page.kind, 'status', page.status,
          'customer_name', page.customer_name, 'recipient_name', page.recipient_name, 'supplier_name', page.supplier_name,
          'phone', page.phone, 'due_date', page.due_date, 'deadline', page.deadline, 'days_overdue', page.days_overdue,
          'owed_cents', page.owed_cents, 'open_cents', page.open_cents, 'credit_cents', page.credit_cents,
          'reducible_cents', page.reducible_cents, 'skonto_cents', page.skonto_cents,
          'agreed_skonto', app_private.agreed_skonto(page.owed_cents, page.skonto_until, page.skonto_basis_points),
          'expected_credit_cents', (select coalesce(sum(expected.open_cents), 0)
            from app_private.expected_supplier_credit_balances(p_organization_id, page.id) expected),
          'set_off_invoice_count', case when page.owed_cents < 0 and page.credit_cents > 0 then (select count(*) from items other
            where other.supplier_id = page.supplier_id and other.owed_cents > 0 and other.open_cents > 0) else 0 end)
          order by page.place)
        from page), '[]')));
end $$;

-- The issued invoice reads one snapshot under the same office guard.
alter function app_private.get_invoice_payments(uuid, uuid, uuid, date) set schema public;
alter function app_private.reverse_invoice_payment(uuid, uuid, uuid, uuid, date, text) set schema public;
