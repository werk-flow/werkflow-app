-- What the page for open items and the payments of an invoice need (werk-flow/werkflow-planning#1333).
--
-- 1. supplier_credit_set_offs: a supplier's credit note is set off against an open invoice of that supplier. One row
--    lowers both documents, so it is written and taken back on both at once. No money moves, so it is no entry of
--    invoice_payments, and the accounting export, which reads each of those as a payment, never sees it.
-- 2. supplier_invoice_balances counts it. Every reader and every payment check asks there.
-- 3. One call answers a page of open items, one the figures above it, one the invoices a credit note can be set off
--    against. An invoice's payments answer who recorded each entry and the agreed Skonto.
-- 4. A payment and its Skonto or reduction are recorded in one call.
-- All functions are for the server alone, recheck the actor and stay in app_private until a screen calls them.
-- Safe for the previous release: it calls none of the replaced functions, and their signatures stay.

create table public.supplier_credit_set_offs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  credit_note_id uuid not null,
  supplier_invoice_id uuid not null,
  amount_cents bigint not null check (amount_cents between 1 and 9007199254740991),
  reverses_id uuid,
  reason text check (reason ~ '[^[:space:]]'),
  recorded_by uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  attempt_key uuid not null,
  check (reverses_id is null or reason is not null),
  unique (organization_id, attempt_key),
  unique (id, organization_id),
  unique (reverses_id, organization_id),
  foreign key (credit_note_id, organization_id) references public.supplier_invoices (id, organization_id),
  foreign key (supplier_invoice_id, organization_id) references public.supplier_invoices (id, organization_id),
  foreign key (reverses_id, organization_id) references public.supplier_credit_set_offs (id, organization_id)
);
create index supplier_credit_set_offs_credit_note_idx on public.supplier_credit_set_offs (credit_note_id, organization_id);
create index supplier_credit_set_offs_invoice_idx on public.supplier_credit_set_offs (supplier_invoice_id, organization_id);
alter table public.supplier_credit_set_offs enable row level security;
revoke all on public.supplier_credit_set_offs from public, anon, authenticated, service_role;
grant select on public.supplier_credit_set_offs to service_role;
create trigger guard_event_ledger_history before update or delete on public.supplier_credit_set_offs
  for each row execute function app_private.guard_event_ledger_history();

-- As 20271222120015_record_supplier_invoice_payments.sql, whose comment explains the amounts. A set-off lowers the
-- open amount of the invoice and the credit of the credit note, so the sum over a supplier stays.
create or replace function app_private.supplier_invoice_balances(p_organization_id uuid, p_supplier_invoice_id uuid, p_today date)
returns table (
  supplier_invoice_id uuid, state text, kind text, supplier_id uuid, invoice_number text, due_date date, skonto_until date,
  days_overdue integer, owed_cents bigint, prepaid_cents bigint, paid_cents numeric, refunded_cents numeric,
  skonto_cents numeric, reduction_cents numeric, open_cents numeric, credit_cents numeric, held_cents numeric,
  held_credit_cents numeric
)
language plpgsql stable security invoker set search_path = '' as $$
begin
  return query
  select i.id, i.state, r.kind, r.supplier_id, r.invoice_number, r.due_date, r.skonto_until,
    case when i.state = 'approved' and stated.owed > 0 and balance.remaining > 0 and r.due_date < p_today
      then p_today - r.due_date else 0 end,
    stated.owed::bigint, stated.prepaid::bigint, amounts.paid, amounts.refunded, amounts.skonto, amounts.reduction,
    case when standing.is_held then 0 else greatest(balance.remaining, 0) end,
    case when standing.is_held then 0 else greatest(-balance.remaining, 0) end,
    case when not standing.is_held then 0 when balance.remaining is not null then greatest(balance.remaining, 0) end,
    case when not standing.is_held then 0 when balance.remaining is not null then greatest(-balance.remaining, 0) end
  from public.supplier_invoices i
  left join lateral (
    select revision.* from public.supplier_invoice_revisions revision
    where revision.supplier_invoice_id = i.id and revision.organization_id = p_organization_id
    order by revision.version desc limit 1
  ) r on true
  cross join lateral (
    -- A reversal repeats its entry's invoice, kind and amount, so it is subtracted, not searched for. The foreign key
    -- ties an entry to its invoice's organization. Asking for the organization here too would let the planner read
    -- all its entries for every invoice.
    select coalesce(sum(moved.cents) filter (where f.kind = 'payment'), 0) as paid,
      coalesce(sum(moved.cents) filter (where f.kind = 'refund'), 0) as refunded,
      coalesce(sum(moved.cents) filter (where f.kind = 'skonto'), 0) as skonto,
      coalesce(sum(moved.cents) filter (where f.kind = 'reduction'), 0) as reduction
    from public.invoice_payments f
    cross join lateral (select case when f.reverses_payment_id is null then f.amount_cents else -f.amount_cents end as cents) moved
    where f.supplier_invoice_id = i.id
  ) amounts
  cross join lateral (
    -- What an invoice owes less through a credit note, and what that credit note has left less.
    select coalesce(sum(case when (s.supplier_invoice_id = i.id) = (s.reverses_id is null) then s.amount_cents
      else -s.amount_cents end), 0) as cents
    from public.supplier_credit_set_offs s where s.supplier_invoice_id = i.id or s.credit_note_id = i.id
  ) set_off
  cross join lateral (select i.state in ('to_check', 'disputed') as is_held,
    case when i.state = 'rejected' then 0 when r.kind = 'credit_note' then -1 else 1 end as side) standing
  cross join lateral (select case standing.side when 0 then 0 else standing.side * r.gross_cents::numeric end as owed,
    standing.side * coalesce(r.prepaid_cents, 0)::numeric as prepaid) stated
  cross join lateral (select sign(stated.owed) * greatest(abs(stated.owed) - amounts.skonto - amounts.reduction, 0)
    - stated.prepaid - amounts.paid + amounts.refunded - set_off.cents as remaining) balance
  where i.organization_id = p_organization_id and (p_supplier_invoice_id is null or i.id = p_supplier_invoice_id);
end $$;

-- As 20271222120011_compare_supplier_invoices_with_their_orders.sql, also for a set-off that stands: it was checked
-- against the approved values of both documents, so neither leaves its approval before the set-off is taken back.
create or replace function app_private.guard_supplier_invoice_credits()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if exists (select 1 from app_private.expected_supplier_credit_balances(new.organization_id, new.id) balance
    where balance.open_cents + balance.received_cents > 0) then
    raise exception 'credit_still_expected';
  end if;
  if exists (select 1 from public.supplier_expected_credit_entries entry
    where entry.organization_id = new.organization_id and entry.credit_note_id = new.id and entry.reverses_id is null
      and not exists (select 1 from public.supplier_expected_credit_entries reversal
        where reversal.organization_id = new.organization_id and reversal.reverses_id = entry.id)) then
    raise exception 'credit_note_in_use';
  end if;
  if exists (select 1 from public.supplier_credit_set_offs entry
    where entry.organization_id = new.organization_id and new.id in (entry.credit_note_id, entry.supplier_invoice_id)
      and entry.reverses_id is null
      and not exists (select 1 from public.supplier_credit_set_offs reversal
        where reversal.organization_id = new.organization_id and reversal.reverses_id = entry.id)) then
    raise exception 'supplier_invoice_set_off';
  end if;
  return new;
end $$;

-- Writes a set-off, or takes the set-off p_reverses_id back with a reason. The one writer of the table, also for a
-- function that approves or settles a credit note in the same transaction: it passes its own retry key.
create function app_private.write_supplier_credit_set_off(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_credit_note_id uuid, p_supplier_invoice_id uuid,
  p_amount_cents bigint, p_reverses_id uuid default null, p_reason text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_entry public.supplier_credit_set_offs;
  v_credit record;
  v_invoice record;
begin
  -- Holds the actor's membership and access until the transaction ends.
  if coalesce(app_private.effective_member_role(p_organization_id, p_actor_id) not in ('admin', 'buero'), true) then
    raise exception 'not_authorized';
  end if;
  -- Else a wait for another session would end with the old snapshot and miss what it left.
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'read_committed_required'; end if;
  v_entry.credit_note_id := p_credit_note_id;
  v_entry.supplier_invoice_id := p_supplier_invoice_id;
  v_entry.amount_cents := p_amount_cents;
  if p_reverses_id is not null then
    select * into v_entry from public.supplier_credit_set_offs entry
    where entry.id = p_reverses_id and entry.organization_id = p_organization_id and entry.reverses_id is null;
    if not found then raise exception 'set_off_not_found'; end if;
    if coalesce(p_reason, '') !~ '[^[:space:]]' then raise exception 'reason_required'; end if;
  end if;

  -- What is owed first, then the credit, whatever order the caller named them in. An expected credit is settled in
  -- the same order (write_expected_supplier_credit_entry), so no two calls wait for each other.
  perform 1 from public.supplier_invoices i
  cross join lateral app_private.supplier_invoice_balances(p_organization_id, i.id, null) b
  where i.organization_id = p_organization_id and i.id in (v_entry.credit_note_id, v_entry.supplier_invoice_id)
  order by b.owed_cents desc, i.id for update of i;

  if p_reverses_id is null then
    select b.* into v_credit from app_private.supplier_invoice_balances(p_organization_id, p_credit_note_id, null) b
    where b.supplier_invoice_id = p_credit_note_id;
    if not found then raise exception 'supplier_invoice_not_found'; end if;
    select b.* into v_invoice from app_private.supplier_invoice_balances(p_organization_id, p_supplier_invoice_id, null) b
    where b.supplier_invoice_id = p_supplier_invoice_id;
    if not found then raise exception 'supplier_invoice_not_found'; end if;
    if v_credit.state <> 'approved' then raise exception 'credit_note_not_approved'; end if;
    if v_invoice.state <> 'approved' then raise exception 'supplier_invoice_not_approved'; end if;
    if v_credit.owed_cents >= 0 then raise exception 'not_a_credit_note'; end if;
    if v_invoice.owed_cents <= 0 then raise exception 'supplier_invoice_is_credit_note'; end if;
    if v_credit.supplier_id is distinct from v_invoice.supplier_id then raise exception 'supplier_mismatch'; end if;
    if p_amount_cents > least(v_credit.credit_cents, v_invoice.open_cents) then
      raise exception 'set_off_exceeds_open';
    end if;
  elsif exists (select 1 from public.supplier_credit_set_offs reversal
    where reversal.organization_id = p_organization_id and reversal.reverses_id = p_reverses_id) then
    raise exception 'set_off_not_found';
  end if;
  insert into public.supplier_credit_set_offs (organization_id, credit_note_id, supplier_invoice_id, amount_cents,
    reverses_id, reason, recorded_by, attempt_key)
  values (p_organization_id, v_entry.credit_note_id, v_entry.supplier_invoice_id, v_entry.amount_cents, p_reverses_id,
    case when p_reverses_id is not null then p_reason end, p_actor_id, p_attempt_key)
  returning * into v_entry;
  return v_entry.id;
exception
  when check_violation or not_null_violation or unique_violation then raise exception 'invalid_input';
end $$;
revoke all on function app_private.write_supplier_credit_set_off(uuid, uuid, uuid, uuid, uuid, bigint, uuid, text)
  from public, anon, authenticated;
grant execute on function app_private.write_supplier_credit_set_off(uuid, uuid, uuid, uuid, uuid, bigint, uuid, text)
  to service_role;

-- Sets an approved credit note off against an approved invoice of the same supplier, by at most what is open on both,
-- and answers the entry. An invoice with a negative total is a credit note here; the credit of an overpaid invoice is
-- not. Refusals: not_authorized, attempt_changed, invalid_input, read_committed_required, supplier_invoice_not_found,
-- credit_note_not_approved, supplier_invoice_not_approved, not_a_credit_note, supplier_invoice_is_credit_note,
-- supplier_mismatch, set_off_exceeds_open.
create function app_private.set_off_supplier_credit(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_credit_note_id uuid, p_supplier_invoice_id uuid,
  p_amount_cents bigint
)
returns uuid language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'set_off_supplier_credit',
    jsonb_build_array(p_credit_note_id, p_supplier_invoice_id, p_amount_cents)) then
    return app_private.write_supplier_credit_set_off(p_actor_id, p_organization_id, p_attempt_key, p_credit_note_id,
      p_supplier_invoice_id, p_amount_cents);
  end if;
  return (select entry.id from public.supplier_credit_set_offs entry
    where entry.organization_id = p_organization_id and entry.attempt_key = p_attempt_key);
end $$;
revoke all on function app_private.set_off_supplier_credit(uuid, uuid, uuid, uuid, uuid, bigint)
  from public, anon, authenticated;
grant execute on function app_private.set_off_supplier_credit(uuid, uuid, uuid, uuid, uuid, bigint) to service_role;

-- Takes a set-off back on both documents and answers the row that does. Refusals: not_authorized, attempt_changed,
-- invalid_input, read_committed_required, reason_required, set_off_not_found (also one taken back before).
create function app_private.reverse_supplier_credit_set_off(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_set_off_id uuid, p_reason text
)
returns uuid language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if p_set_off_id is null then raise exception 'invalid_input'; end if;
  if app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'reverse_supplier_credit_set_off',
    jsonb_build_array(p_set_off_id, p_reason)) then
    return app_private.write_supplier_credit_set_off(p_actor_id, p_organization_id, p_attempt_key, null, null, null,
      p_set_off_id, p_reason);
  end if;
  return (select entry.id from public.supplier_credit_set_offs entry
    where entry.organization_id = p_organization_id and entry.attempt_key = p_attempt_key);
end $$;
revoke all on function app_private.reverse_supplier_credit_set_off(uuid, uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function app_private.reverse_supplier_credit_set_off(uuid, uuid, uuid, uuid, text) to service_role;

-- Records a payment that leaves a rest, and the rest as Skonto or as a reduction with its reason in p_rest_note, on an
-- issued or on a supplier invoice. p_expected_open_cents is the open amount the caller saw; the rest is what is left
-- of it, so the invoice is settled afterwards. Answers the payment's entry. Refusals: not_authorized, attempt_changed,
-- invalid_input (also for a rest above what the invoice is still over: after a refund whose payment bounced, more can
-- be open, and Skonto settles none of that), read_committed_required, open_amount_changed, and those of
-- record_invoice_payment and record_supplier_invoice_payment.
create function app_private.record_payment_with_rest(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_invoice_id uuid, p_supplier_invoice_id uuid,
  p_amount_cents bigint, p_payment_date date, p_expected_open_cents bigint, p_rest_kind text, p_rest_note text default null
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
  v_rest bigint;
  v_reducible numeric;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if not app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'record_payment_with_rest',
    jsonb_build_array(p_invoice_id, p_supplier_invoice_id, p_amount_cents, p_payment_date, p_expected_open_cents,
      p_rest_kind, p_rest_note)) then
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
revoke all on function app_private.record_payment_with_rest(uuid, uuid, uuid, uuid, uuid, bigint, date, bigint, text, text)
  from public, anon, authenticated;
grant execute on function app_private.record_payment_with_rest(uuid, uuid, uuid, uuid, uuid, bigint, date, bigint, text, text)
  to service_role;

-- The Skonto agreed for an amount owed: its last day, its percentage and its amount, or null without one. A supplier
-- states a day and no percentage, so there both others are null: unknown, not zero. PostgreSQL round(numeric) rounds
-- half away from zero, as the invoice's own amounts are (invoice_tax_cases).
create function app_private.agreed_skonto(p_owed_cents bigint, p_until date, p_basis_points integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select case when p_owed_cents > 0 and p_until is not null then jsonb_build_object('until', p_until,
    'basis_points', p_basis_points, 'amount_cents', round(p_owed_cents::numeric * p_basis_points / 10000)) end;
$$;
revoke all on function app_private.agreed_skonto(bigint, date, integer) from public, anon, authenticated;
grant execute on function app_private.agreed_skonto(bigint, date, integer) to service_role;

create function app_private.person_name(p_user_id uuid)
returns text language sql stable security invoker set search_path = '' as $$
  select nullif(btrim(concat_ws(' ', person.first_name, person.last_name)), '')
  from public.profiles person where person.id = p_user_id;
$$;
revoke all on function app_private.person_name(uuid) from public, anon, authenticated;
grant execute on function app_private.person_name(uuid) to service_role;

-- Every payment entry of one invoice, the first one first, with the name of the person who recorded it.
create function app_private.invoice_payment_entries(p_organization_id uuid, p_invoice_id uuid, p_supplier_invoice_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(f) || jsonb_build_object('recorded_by_name', app_private.person_name(f.recorded_by))
    order by f.recorded_at, f.id), '[]')
  from public.invoice_payments f
  where f.organization_id = p_organization_id
    and (f.invoice_id = p_invoice_id or f.supplier_invoice_id = p_supplier_invoice_id);
$$;
revoke all on function app_private.invoice_payment_entries(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.invoice_payment_entries(uuid, uuid, uuid) to service_role;

-- As 20271222120002_record_invoice_payments.sql, with `agreed_skonto` and the name of each entry's author.
create or replace function app_private.get_invoice_payments(
  p_actor_id uuid, p_organization_id uuid, p_invoice_id uuid, p_today date default null
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_detail jsonb;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if p_invoice_id is null then raise exception 'invalid_input'; end if;
  -- One statement keeps the totals and the facts in the same snapshot.
  select to_jsonb(b) || jsonb_build_object(
    'agreed_skonto', app_private.agreed_skonto(b.owed_cents, i.issue_date + i.discount_days, i.discount_basis_points),
    'facts', app_private.invoice_payment_entries(p_organization_id, b.invoice_id, null)) into v_detail
  from app_private.invoice_balances(p_organization_id, p_invoice_id,
    coalesce(p_today, (clock_timestamp() at time zone 'Europe/Berlin')::date), false, 1, null, null) b
  join public.invoices i on i.id = b.invoice_id and i.organization_id = p_organization_id;
  if not found then raise exception 'invoice_not_found'; end if;
  return v_detail;
end $$;

-- As 20271222120015_record_supplier_invoice_payments.sql, with `agreed_skonto`, the name of each entry's author and
-- `set_offs`: every set-off of the document with the document on its other side. `set_off_cents` is what of them
-- stands. Refusals: not_authorized, invalid_input, supplier_invoice_not_found.
create or replace function app_private.get_supplier_invoice_payments(
  p_actor_id uuid, p_organization_id uuid, p_supplier_invoice_id uuid, p_today date default null
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_detail jsonb;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if p_supplier_invoice_id is null then raise exception 'invalid_input'; end if;
  -- One statement keeps the totals and the facts in the same snapshot.
  select to_jsonb(b) || jsonb_build_object('agreed_skonto', app_private.agreed_skonto(b.owed_cents, b.skonto_until, null),
    'facts', app_private.invoice_payment_entries(p_organization_id, null, b.supplier_invoice_id),
    'set_off_cents', set_off.cents, 'set_offs', set_off.entries) into v_detail
  from app_private.supplier_invoice_balances(p_organization_id, p_supplier_invoice_id,
    coalesce(p_today, (clock_timestamp() at time zone 'Europe/Berlin')::date)) b
  cross join lateral (
    select coalesce(sum(case when entry.reverses_id is null then entry.amount_cents else -entry.amount_cents end), 0) as cents,
      coalesce(jsonb_agg(jsonb_build_object('id', entry.id, 'amount_cents', entry.amount_cents,
        'reverses_id', entry.reverses_id, 'reason', entry.reason, 'recorded_at', entry.recorded_at,
        'recorded_by_name', app_private.person_name(entry.recorded_by), 'other_document_id', other.id,
        'other_document_kind', other_values.kind, 'other_document_number', other_values.invoice_number)
        order by entry.recorded_at, entry.id), '[]') as entries
    from public.supplier_credit_set_offs entry
    cross join lateral (select case entry.credit_note_id when b.supplier_invoice_id then entry.supplier_invoice_id
      else entry.credit_note_id end as id) other
    left join lateral app_private.current_supplier_invoice_revision(p_organization_id, other.id) other_values on true
    where entry.organization_id = p_organization_id
      and b.supplier_invoice_id in (entry.credit_note_id, entry.supplier_invoice_id)
  ) set_off;
  if not found then raise exception 'supplier_invoice_not_found'; end if;
  return v_detail;
end $$;

-- Every open item of one side, 'customer' or 'supplier', or of both for null: an amount to come in or to pay, or a
-- credit. A supplier's invoice to check or disputed is none. A rejected one is while money recorded on it is to come
-- back. `deadline` is the day the office acts by: a supplier's last day for Skonto until it has passed, then the due
-- day. A credit and an amount to claim back have none.
create function app_private.open_items(p_organization_id uuid, p_side text, p_today date)
returns table (
  side text, id uuid, number text, kind text, status text, client_id uuid, recipient_client_id uuid, supplier_id uuid,
  due_date date, deadline date, days_overdue integer, owed_cents bigint, open_cents numeric, credit_cents numeric,
  skonto_until date, skonto_basis_points integer
)
language sql stable security invoker set search_path = '' as $$
  select 'customer', b.invoice_id, b.invoice_number, i.kind, i.status, i.client_id, b.recipient_client_id, null::uuid,
    b.due_date, case when b.owed_cents > 0 and b.open_cents > 0 then b.due_date end, b.days_overdue, b.owed_cents,
    b.open_cents, b.credit_cents, i.issue_date + i.discount_days, i.discount_basis_points
  from app_private.invoice_balances(p_organization_id, null, p_today, false, null, null, null) b
  join public.invoices i on i.id = b.invoice_id and i.organization_id = p_organization_id
  where p_side is distinct from 'supplier'
  union all
  select 'supplier', b.supplier_invoice_id, b.invoice_number, b.kind, b.state, null, null, b.supplier_id, b.due_date,
    case when b.owed_cents > 0 and b.open_cents > 0 then
      case when b.skonto_until >= p_today then b.skonto_until else b.due_date end end,
    b.days_overdue, b.owed_cents, b.open_cents, b.credit_cents, b.skonto_until, null
  from app_private.supplier_invoice_balances(p_organization_id, null, p_today) b
  where p_side is distinct from 'customer' and b.open_cents + b.credit_cents > 0;
$$;
revoke all on function app_private.open_items(uuid, text, date) from public, anon, authenticated;
grant execute on function app_private.open_items(uuid, text, date) to service_role;

-- One page of a side's open items whose number or name holds p_search, how many there are, and whether the side ever
-- had an issued or approved invoice. The nearest deadline is first, then what has none, then the credits. `phone` is
-- the recipient's, or the customer's when the recipient has none. `expected_credit_cents` is the credit the office
-- still expects for the invoice. `set_off_invoice_count` is how many invoices a credit note can be set off against.
-- Refusals: not_authorized, invalid_input.
create function app_private.list_open_item_page(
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
      select * from app_private.open_items(p_organization_id, p_side,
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
          'agreed_skonto', app_private.agreed_skonto(page.owed_cents, page.skonto_until, page.skonto_basis_points),
          'expected_credit_cents', (select coalesce(sum(expected.open_cents), 0)
            from app_private.expected_supplier_credit_balances(p_organization_id, page.id) expected),
          'set_off_invoice_count', case when page.owed_cents < 0 and page.credit_cents > 0 then (select count(*) from items other
            where other.supplier_id = page.supplier_id and other.owed_cents > 0 and other.open_cents > 0) else 0 end)
          order by page.place)
        from page), '[]')));
end $$;
revoke all on function app_private.list_open_item_page(uuid, uuid, text, boolean, text, integer, integer, date)
  from public, anon, authenticated;
grant execute on function app_private.list_open_item_page(uuid, uuid, text, boolean, text, integer, integer, date) to service_role;

-- The figures above the list, `customer` and `supplier` from one moment: what is open and what of it is overdue, each
-- without taking credits off, and how many items the list holds. Refusal: not_authorized.
create function app_private.get_open_item_figures(p_actor_id uuid, p_organization_id uuid, p_today date default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  return (
    select jsonb_object_agg(figures.side, to_jsonb(figures) - 'side') from (
      select listed.side, coalesce(sum(item.open_cents), 0) as open_cents,
        coalesce(sum(item.open_cents) filter (where item.days_overdue > 0), 0) as overdue_cents,
        count(item.id) as item_count, count(item.id) filter (where item.days_overdue > 0) as overdue_count
      from (values ('customer'), ('supplier')) listed (side)
      left join app_private.open_items(p_organization_id, null,
        coalesce(p_today, (clock_timestamp() at time zone 'Europe/Berlin')::date)) item on item.side = listed.side
      group by listed.side
    ) figures);
end $$;
revoke all on function app_private.get_open_item_figures(uuid, uuid, date) from public, anon, authenticated;
grant execute on function app_private.get_open_item_figures(uuid, uuid, date) to service_role;

-- The open invoices an approved credit note can be set off against. The first is the one to propose: an invoice whose
-- expected credit it settled (`is_linked`), else the one due first. Empty for a document without credit to set off.
-- Refusal: not_authorized.
create function app_private.list_set_off_invoices(p_actor_id uuid, p_organization_id uuid, p_credit_note_id uuid)
returns table (supplier_invoice_id uuid, invoice_number text, due_date date, open_cents numeric, is_linked boolean)
language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  return query
  with items as materialized (select * from app_private.open_items(p_organization_id, 'supplier', null))
  select item.id, item.number, item.due_date, item.open_cents, link.is_linked
  from items credit
  join items item on item.supplier_id = credit.supplier_id and item.owed_cents > 0 and item.open_cents > 0
  cross join lateral (select exists (select 1
    from app_private.expected_supplier_credit_balances(p_organization_id, item.id) expected
    where credit.id = any (expected.credit_note_ids)) as is_linked) link
  where credit.id = p_credit_note_id and credit.owed_cents < 0 and credit.credit_cents > 0
  order by link.is_linked desc, item.due_date, item.id;
end $$;
revoke all on function app_private.list_set_off_invoices(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.list_set_off_invoices(uuid, uuid, uuid) to service_role;
