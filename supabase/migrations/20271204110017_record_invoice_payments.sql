-- A payment is its own history entry; a refund is money paid back. Only the invoice reference depends on
-- the side of the transaction. A reversal points to the original payment.
create table public.invoice_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  invoice_id uuid not null,
  amount_cents bigint not null check (amount_cents between 1 and 9007199254740991),
  payment_date date not null check (isfinite(payment_date)),
  kind text not null check (kind in ('payment', 'skonto', 'reduction', 'refund')),
  note text,
  reverses_payment_id uuid,
  recorded_by uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  attempt_key uuid not null,
  check ((kind <> 'reduction' and reverses_payment_id is null) or coalesce(note, '') ~ '[^[:space:]]'),
  unique (organization_id, attempt_key),
  unique (id, organization_id),
  unique (reverses_payment_id, organization_id),
  foreign key (invoice_id, organization_id) references public.invoices (id, organization_id),
  foreign key (reverses_payment_id, organization_id) references public.invoice_payments (id, organization_id)
);
create index invoice_payments_invoice_idx
  on public.invoice_payments (invoice_id, organization_id, recorded_at, id);
alter table public.invoice_payments enable row level security;
revoke all on public.invoice_payments from public, anon, authenticated, service_role;
grant select on public.invoice_payments to service_role;
grant insert (organization_id, invoice_id, amount_cents, payment_date, kind, note,
  reverses_payment_id, recorded_by, attempt_key) on public.invoice_payments to service_role;

create trigger guard_event_ledger_history before update or delete on public.invoice_payments
  for each row execute function app_private.guard_event_ledger_history();

-- Hold the invoice against cancel_invoice. A mistaken payment can still be
-- reversed after cancellation, and its money paid back. If that payment then
-- bounces, the customer owes the refund: a cancelled invoice takes money up to
-- that claim. Both limits are read after the lock. Check direct server inserts
-- at the same boundary.
create function app_private.check_invoice_payment()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_invoice public.invoices;
  v_open numeric;
  v_credit numeric;
begin
  perform app_private.lock_office_actor(new.organization_id, new.recorded_by);
  select * into v_invoice from public.invoices i
  where i.organization_id = new.organization_id and i.id = new.invoice_id for update;
  if not found then raise exception 'invoice_not_found'; end if;
  if new.reverses_payment_id is null then
    if v_invoice.cancels_invoice_id is not null or (v_invoice.status <> 'ausgestellt'
      and not (new.kind in ('payment', 'refund') and v_invoice.status = 'storniert')) then
      raise exception 'invoice_not_issued';
    end if;
    select balance.open_cents, balance.credit_cents into strict v_open, v_credit
    from app_private.invoice_balances(new.organization_id, new.invoice_id, new.payment_date, false, 1, null, null) balance;
    if new.kind = 'refund' and new.amount_cents > v_credit then
      raise exception 'refund_exceeds_credit';
    end if;
    if new.kind = 'payment' and v_invoice.status = 'storniert' and new.amount_cents > v_open then
      raise exception 'payment_exceeds_claim';
    end if;
  elsif not exists (
    select 1 from public.invoice_payments original
    where original.organization_id = new.organization_id and original.id = new.reverses_payment_id
      and original.invoice_id = new.invoice_id and original.reverses_payment_id is null
      and original.kind = new.kind and original.amount_cents = new.amount_cents
  ) then
    raise exception 'payment_not_reversible';
  end if;
  return new;
end $$;
revoke all on function app_private.check_invoice_payment() from public, anon, authenticated, service_role;
create trigger check_invoice_payment before insert on public.invoice_payments
  for each row execute function app_private.check_invoice_payment();

create function app_private.record_invoice_payment(
  p_actor_id uuid, p_organization_id uuid, p_invoice_id uuid, p_attempt_key uuid,
  p_kind text, p_amount_cents bigint, p_payment_date date, p_note text default null
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
  v_id uuid;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'record_invoice_payment',
    jsonb_build_array(p_invoice_id, p_kind, p_amount_cents, p_payment_date, p_note));
  if not v_first then
    select id into strict v_id from public.invoice_payments
    where organization_id = p_organization_id and attempt_key = p_attempt_key;
    return v_id;
  end if;
  if p_kind is null or p_kind not in ('payment','skonto','reduction','refund')
    or p_amount_cents is null or p_amount_cents not between 1 and 9007199254740991
    or p_payment_date is null or not isfinite(p_payment_date)
    or (p_kind = 'reduction' and coalesce(p_note, '') !~ '[^[:space:]]') then
    raise exception 'invalid_input';
  end if;
  insert into public.invoice_payments (organization_id, invoice_id, kind, amount_cents, payment_date,
    note, recorded_by, attempt_key)
  values (p_organization_id, p_invoice_id, p_kind, p_amount_cents, p_payment_date, p_note, p_actor_id, p_attempt_key)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function app_private.record_invoice_payment(uuid,uuid,uuid,uuid,text,bigint,date,text)
  from public, anon, authenticated;
grant execute on function app_private.record_invoice_payment(uuid,uuid,uuid,uuid,text,bigint,date,text) to service_role;

create function app_private.reverse_invoice_payment(
  p_actor_id uuid, p_organization_id uuid, p_payment_id uuid, p_attempt_key uuid,
  p_payment_date date, p_reason text
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
  v_id uuid;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'reverse_invoice_payment',
    jsonb_build_array(p_payment_id, p_payment_date, p_reason));
  if not v_first then
    select id into strict v_id from public.invoice_payments
    where organization_id = p_organization_id and attempt_key = p_attempt_key;
    return v_id;
  end if;
  if coalesce(p_reason, '') !~ '[^[:space:]]' or p_payment_date is null or not isfinite(p_payment_date) then
    raise exception 'invalid_input';
  end if;
  insert into public.invoice_payments (organization_id, invoice_id, kind, amount_cents, payment_date,
    note, reverses_payment_id, recorded_by, attempt_key)
  select p_organization_id, original.invoice_id, original.kind, original.amount_cents, p_payment_date,
    p_reason, original.id, p_actor_id, p_attempt_key
  from public.invoice_payments original
  where original.organization_id = p_organization_id and original.id = p_payment_id
    and original.reverses_payment_id is null
  on conflict (reverses_payment_id, organization_id) do nothing
  returning id into v_id;
  if not found then raise exception 'payment_not_reversible'; end if;
  return v_id;
end $$;
revoke all on function app_private.reverse_invoice_payment(uuid,uuid,uuid,uuid,date,text) from public, anon, authenticated;
grant execute on function app_private.reverse_invoice_payment(uuid,uuid,uuid,uuid,date,text) to service_role;

-- The issued gross already includes every instalment deduction and allowance.
-- Only cash or a negative total makes a refund payable. Reductions cannot
-- produce a negative price. The due date belongs to the issued amount: money to
-- claim back on a cancelled or negative invoice is open but never overdue.
create function app_private.invoice_balances(
  p_organization_id uuid, p_invoice_id uuid, p_today date, p_overdue_only boolean,
  p_limit integer, p_after_due_date date, p_after_invoice_id uuid
)
returns table (
  invoice_id uuid, invoice_number text, recipient_client_id uuid, due_date date, days_overdue integer,
  owed_cents bigint, paid_cents numeric, refunded_cents numeric, skonto_cents numeric, reduction_cents numeric,
  open_cents numeric, credit_cents numeric
)
language plpgsql stable security invoker set search_path = '' as $$
begin
  return query
  with issued as (
    select i.id, i.invoice_number, i.recipient_client_id, i.issue_date + i.payment_due_days as due,
      case when i.status = 'ausgestellt' and i.cancels_invoice_id is null then i.gross_cents else 0 end as owed
    from public.invoices i
    where i.organization_id = p_organization_id and i.status in ('ausgestellt','storniert')
      and (p_invoice_id is null or i.id = p_invoice_id)
      and (p_after_due_date is null or (i.issue_date + i.payment_due_days, i.id) > (p_after_due_date, p_after_invoice_id))
  )
  select i.id, i.invoice_number, i.recipient_client_id, i.due,
    case when i.owed > 0 and balance.remaining > 0 then greatest(p_today - i.due, 0) else 0 end,
    i.owed, amounts.paid, amounts.refunded, amounts.skonto, amounts.reduction, greatest(balance.remaining, 0), greatest(-balance.remaining, 0)
  from issued i
  cross join lateral (
    select coalesce(sum(f.amount_cents) filter (where f.kind = 'payment'), 0) as paid,
      coalesce(sum(f.amount_cents) filter (where f.kind = 'refund'), 0) as refunded,
      coalesce(sum(f.amount_cents) filter (where f.kind = 'skonto'), 0) as skonto,
      coalesce(sum(f.amount_cents) filter (where f.kind = 'reduction'), 0) as reduction
    from public.invoice_payments f
    where f.organization_id = p_organization_id and f.invoice_id = i.id and f.reverses_payment_id is null
      and not exists (select 1 from public.invoice_payments reversal
        where reversal.organization_id = p_organization_id and reversal.reverses_payment_id = f.id)
  ) amounts
  cross join lateral (select greatest(i.owed - amounts.skonto - amounts.reduction, least(i.owed, 0))
    - amounts.paid + amounts.refunded as remaining) balance
  where (p_invoice_id is not null or balance.remaining <> 0)
    and (not p_overdue_only or (i.owed > 0 and balance.remaining > 0 and i.due < p_today))
  order by i.due, i.id
  limit p_limit;
end $$;
revoke all on function app_private.invoice_balances(uuid,uuid,date,boolean,integer,date,uuid)
  from public, anon, authenticated;
grant execute on function app_private.invoice_balances(uuid,uuid,date,boolean,integer,date,uuid) to service_role;

create function app_private.list_open_receivables(
  p_actor_id uuid, p_organization_id uuid, p_overdue_only boolean default false, p_limit integer default 50,
  p_after_due_date date default null, p_after_invoice_id uuid default null, p_today date default null
)
returns table (
  invoice_id uuid, invoice_number text, recipient_client_id uuid, due_date date, days_overdue integer,
  owed_cents bigint, paid_cents numeric, refunded_cents numeric, skonto_cents numeric, reduction_cents numeric,
  open_cents numeric, credit_cents numeric
)
language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if p_limit is null or p_limit not between 1 and 200 or p_overdue_only is null
    or (p_after_due_date is null) <> (p_after_invoice_id is null) then
    raise exception 'invalid_input';
  end if;
  return query select * from app_private.invoice_balances(p_organization_id, null,
    coalesce(p_today, (clock_timestamp() at time zone 'Europe/Berlin')::date),
    p_overdue_only, p_limit, p_after_due_date, p_after_invoice_id);
end $$;
revoke all on function app_private.list_open_receivables(uuid,uuid,boolean,integer,date,uuid,date)
  from public, anon, authenticated;
grant execute on function app_private.list_open_receivables(uuid,uuid,boolean,integer,date,uuid,date) to service_role;

create function app_private.get_invoice_payments(
  p_actor_id uuid, p_organization_id uuid, p_invoice_id uuid, p_today date default null
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_detail jsonb;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if p_invoice_id is null then raise exception 'invalid_input'; end if;
  -- One statement keeps the totals and the facts in the same snapshot.
  select to_jsonb(b) || jsonb_build_object('facts', coalesce((
    select jsonb_agg(f order by f.recorded_at, f.id) from public.invoice_payments f
    where f.organization_id = p_organization_id and f.invoice_id = b.invoice_id
  ), '[]'::jsonb)) into v_detail
  from app_private.invoice_balances(p_organization_id, p_invoice_id,
    coalesce(p_today, (clock_timestamp() at time zone 'Europe/Berlin')::date), false, 1, null, null) b;
  if not found then raise exception 'invoice_not_found'; end if;
  return v_detail;
end $$;
revoke all on function app_private.get_invoice_payments(uuid,uuid,uuid,date) from public, anon, authenticated;
grant execute on function app_private.get_invoice_payments(uuid,uuid,uuid,date) to service_role;
