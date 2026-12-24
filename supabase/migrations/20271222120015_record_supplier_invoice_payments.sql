-- What the company owes its suppliers (werk-flow/werkflow-planning#1065).
--
-- 1. invoice_payments takes a supplier invoice as its second, exclusive reference. The kinds mean the same from
--    the other side: a payment is money the company paid, a refund money the supplier paid back.
-- 2. A version of a supplier invoice keeps the amount already paid that the document states (BT-113) and the last
--    day of its Skonto.
-- 3. Only an approved invoice is open and only an approved credit counts. Before that the same amounts are held.
--    A claim against a supplier has its own column and is never a negative amount owed.
-- 4. What E3-1 answers for issued invoices stays: invoice_balances and its readers are not touched.
-- 5. The functions stay in app_private until a screen calls them.

alter table public.supplier_invoice_revisions add column prepaid_cents bigint, add column skonto_until date;
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build has no supplier invoices
alter table public.supplier_invoice_revisions
  add constraint supplier_invoice_revisions_prepaid_cents_check
    check (prepaid_cents between -9007199254740991 and 9007199254740991) not valid,
  add constraint supplier_invoice_revisions_skonto_until_check check (isfinite(skonto_until)) not valid;
comment on column public.supplier_invoice_revisions.prepaid_cents is
  'What the document says is already paid (BT-113), with its sign. No payment fact repeats it: the open amount subtracts both.';
comment on column public.supplier_invoice_revisions.skonto_until is 'The last day on which the supplier grants Skonto.';

alter table public.invoice_payments alter column invoice_id drop not null, add column supplier_invoice_id uuid;
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build has no payments, and each row since names an issued invoice
alter table public.invoice_payments
  add constraint invoice_payments_one_invoice check (num_nonnulls(invoice_id, supplier_invoice_id) = 1) not valid,
  add constraint invoice_payments_supplier_invoice_fk foreign key (supplier_invoice_id, organization_id)
    references public.supplier_invoices (id, organization_id) not valid;
create index invoice_payments_supplier_invoice_idx
  on public.invoice_payments (supplier_invoice_id, organization_id, recorded_at, id) where supplier_invoice_id is not null;
grant insert (supplier_invoice_id) on public.invoice_payments to service_role;

-- As 20271222120004_record_supplier_invoices.sql, with skonto_until and prepaid_cents among the values.
create or replace function app_private.write_supplier_invoice_version(
  p_actor_id uuid, p_organization_id uuid, p_supplier_invoice_id uuid, p_expected_version integer, p_attempt_key uuid,
  p_value_source text, p_values jsonb, p_duplicate_of_ids uuid[] default '{}', p_duplicate_reason text default null,
  p_document_id uuid default null, p_content_hash text default null
)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_version integer;
  v_before public.supplier_invoice_revisions;
  v_after public.supplier_invoice_revisions;
  v_found uuid[];
  v_document public.documents;
begin
  -- Holds the actor's membership and access until the transaction ends.
  if coalesce(app_private.effective_member_role(p_organization_id, p_actor_id) not in ('admin', 'buero'), true) then
    raise exception 'not_authorized';
  end if;
  if p_expected_version = 0 then
    select * into v_document from public.documents d where d.id = p_document_id and d.organization_id = p_organization_id
      and d.deleted_at is null and d.filed_at is not null for update;
    if not found then raise exception 'document_not_found'; end if;
    -- Evidence of an Arbeitsnachweis stays readable on its job after the link is gone.
    if exists (select 1 from public.document_links l
        where l.document_id = p_document_id and l.organization_id = p_organization_id)
      or exists (select 1 from public.work_artifact_revision_documents evidence
        where evidence.document_id = p_document_id and evidence.organization_id = p_organization_id)
      or exists (select 1 from public.personnel_documents protected
        where protected.document_id = p_document_id and protected.organization_id = p_organization_id) then
      raise exception 'document_linked';
    end if;
    if v_document.retention_class is null then raise exception 'document_filed'; end if;
    insert into public.supplier_invoices (id, organization_id, original_document_id, content_hash, created_by)
    values (p_supplier_invoice_id, p_organization_id, p_document_id, p_content_hash, p_actor_id);
  end if;
  perform app_private.lock_supplier_invoice(p_organization_id, p_supplier_invoice_id, p_expected_version);
  v_version := p_expected_version + 1;
  v_before := app_private.current_supplier_invoice_revision(p_organization_id, p_supplier_invoice_id);
  if (p_values is null) <> (p_value_source is null) or (p_values is null and p_expected_version > 0)
    or p_values - array['kind', 'supplier_id', 'seller_name', 'seller_vat_id', 'seller_tax_number', 'invoice_number',
      'issue_date', 'due_date', 'skonto_until', 'service_start', 'service_end', 'order_number', 'net_cents', 'tax_cents',
      'gross_cents', 'prepaid_cents', 'taxes', 'lines'] <> '{}'
    or jsonb_typeof(p_values -> 'taxes') <> 'array' or jsonb_typeof(p_values -> 'lines') <> 'array'
    or exists (select 1 from jsonb_array_elements(p_values -> 'taxes') tax
      where tax - array['tax_category', 'tax_rate_basis_points', 'net_cents', 'tax_cents'] <> '{}')
    or exists (select 1 from jsonb_array_elements(p_values -> 'lines') line
      where line - array['article_number', 'name', 'description', 'order_number', 'quantity', 'unit', 'unit_price_cents',
        'price_quantity', 'net_cents', 'tax_category', 'tax_rate_basis_points'] <> '{}')
    -- A nested value would become text, and the order of a date's parts would depend on the session.
    or exists (select 1 from (select p_values - array['taxes', 'lines']
        union all select jsonb_array_elements(p_values -> 'taxes')
        union all select jsonb_array_elements(p_values -> 'lines')) part(content), jsonb_each(part.content) field
      where jsonb_typeof(field.value) in ('object', 'array')
        or (field.key in ('issue_date', 'due_date', 'skonto_until', 'service_start', 'service_end')
          and field.value #>> '{}' !~ '^\d{4}-\d\d-\d\d$'))
  then
    raise exception 'invalid_input';
  end if;

  if p_values is not null then
    v_after := jsonb_populate_record(null::public.supplier_invoice_revisions, p_values);
    if not p_values ? 'supplier_id' and v_after.seller_vat_id is not null then
      select case when count(distinct r.supplier_id) = 1 then (array_agg(r.supplier_id))[1] end into v_after.supplier_id
      from public.supplier_invoices i
      cross join lateral app_private.current_supplier_invoice_revision(i.organization_id, i.id) r
      where i.organization_id = p_organization_id and i.id <> p_supplier_invoice_id and i.state <> 'rejected'
        and r.supplier_id is not null
        and lower(regexp_replace(r.seller_vat_id, '\s', '', 'g'))
          = lower(regexp_replace(v_after.seller_vat_id, '\s', '', 'g'));
    end if;
    insert into public.supplier_invoice_revisions (organization_id, supplier_invoice_id, version, value_source, kind,
      supplier_id, supplier_proposed, seller_name, seller_vat_id, seller_tax_number, invoice_number, issue_date, due_date,
      skonto_until, service_start, service_end, order_number, net_cents, tax_cents, gross_cents, prepaid_cents, created_by)
    values (p_organization_id, p_supplier_invoice_id, v_version, p_value_source, v_after.kind, v_after.supplier_id,
      not p_values ? 'supplier_id' and v_after.supplier_id is not null, v_after.seller_name, v_after.seller_vat_id,
      v_after.seller_tax_number, v_after.invoice_number, v_after.issue_date, v_after.due_date, v_after.skonto_until,
      v_after.service_start, v_after.service_end, v_after.order_number, v_after.net_cents, v_after.tax_cents,
      v_after.gross_cents, v_after.prepaid_cents, p_actor_id)
    returning * into v_after;
    insert into public.supplier_invoice_taxes (organization_id, revision_id, tax_category, tax_rate_basis_points,
      net_cents, tax_cents)
    select p_organization_id, v_after.id, tax.tax_category, tax.tax_rate_basis_points, tax.net_cents, tax.tax_cents
    from jsonb_populate_recordset(null::public.supplier_invoice_taxes, p_values -> 'taxes') tax;
    insert into public.supplier_invoice_lines (organization_id, revision_id, position, article_number, name, description,
      order_number, quantity, unit, unit_price_cents, price_quantity, net_cents, tax_category, tax_rate_basis_points)
    select p_organization_id, v_after.id, given.ordinality, line.article_number, line.name, line.description,
      line.order_number, line.quantity, line.unit, line.unit_price_cents, coalesce(line.price_quantity, 1),
      line.net_cents, line.tax_category, line.tax_rate_basis_points
    from jsonb_array_elements(p_values -> 'lines') with ordinality given
    cross join lateral jsonb_populate_record(null::public.supplier_invoice_lines, given.value) line;
  end if;

  -- One check at a time in an organization, so two sessions never both miss the other's invoice.
  perform pg_advisory_xact_lock(hashtextextended('supplier_invoices:' || p_organization_id::text, 0));
  select coalesce(array_agg(found.supplier_invoice_id), '{}') into v_found
  from app_private.match_supplier_invoices(p_organization_id, p_content_hash, v_after.supplier_id,
    v_after.invoice_number, null, null, p_supplier_invoice_id) found
  where found.same_file or (v_before.supplier_id, lower(regexp_replace(v_before.invoice_number, '\s', '', 'g')))
    is distinct from (v_after.supplier_id, lower(regexp_replace(v_after.invoice_number, '\s', '', 'g')));
  if not v_found <@ coalesce(p_duplicate_of_ids, '{}') then raise exception 'supplier_invoice_duplicate'; end if;
  if v_found <> '{}' and coalesce(p_duplicate_reason, '') !~ '[^[:space:]]' then raise exception 'reason_required'; end if;

  insert into public.supplier_invoice_events (organization_id, supplier_invoice_id, event_type, state, version, reason,
    duplicate_of_ids, actor_id, attempt_key)
  select p_organization_id, i.id, case p_expected_version when 0 then 'registered' else 'reviewed' end, i.state,
    v_version, case when v_found <> '{}' then p_duplicate_reason end, v_found, p_actor_id, p_attempt_key
  from public.supplier_invoices i where i.id = p_supplier_invoice_id and i.organization_id = p_organization_id;
  update public.supplier_invoices i set version = v_version
  where i.id = p_supplier_invoice_id and i.organization_id = p_organization_id;
  return v_version;
exception
  when foreign_key_violation then raise exception 'supplier_not_found';
  when data_exception or check_violation or not_null_violation or unique_violation then raise exception 'invalid_input';
end $$;

-- Every supplier invoice of the organization, or one, in its current version. A positive amount is owed to the
-- supplier: owed_cents and prepaid_cents turn the sign a credit note states, and a rejected invoice owes nothing.
-- Its stated deposit counts as nothing too: the invoice that replaces it states the same deposit again.
-- Skonto and reductions bring the stated amount towards zero, never past it. Money moves the rest: what was
-- prepaid or paid counts once each, and a refund is taken off it.
--   open_cents, credit_cents         of an approved invoice, and of money that moved for a rejected one
--   held_cents, held_credit_cents    the same of an invoice to check or disputed: neither due nor counted yet
-- Of an invoice that states no total, both held amounts are null: unknown, not zero. Only an amount approved as
-- owed can be overdue, never one to pay back.
create function app_private.supplier_invoice_balances(p_organization_id uuid, p_supplier_invoice_id uuid, p_today date)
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
  cross join lateral (select i.state in ('to_check', 'disputed') as is_held,
    case when i.state = 'rejected' then 0 when r.kind = 'credit_note' then -1 else 1 end as side) standing
  cross join lateral (select case standing.side when 0 then 0 else standing.side * r.gross_cents::numeric end as owed,
    standing.side * coalesce(r.prepaid_cents, 0)::numeric as prepaid) stated
  cross join lateral (select sign(stated.owed) * greatest(abs(stated.owed) - amounts.skonto - amounts.reduction, 0)
    - stated.prepaid - amounts.paid + amounts.refunded as remaining) balance
  where i.organization_id = p_organization_id and (p_supplier_invoice_id is null or i.id = p_supplier_invoice_id);
end $$;
revoke all on function app_private.supplier_invoice_balances(uuid, uuid, date) from public, anon, authenticated;
grant execute on function app_private.supplier_invoice_balances(uuid, uuid, date) to service_role;

-- Holds the invoice against a decision and a second payment, and reads the limits after the lock. The office first
-- approves or disputes an invoice, then records what was paid. After a rejection only money still moves: back, or
-- up to what the supplier may claim. A reversal is always possible. Security definer, because the server role may
-- not lock a supplier invoice; no role executes it.
create function app_private.check_supplier_invoice_payment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_state text;
  v_owed bigint;
  v_remaining numeric;
begin
  -- Holds the actor's membership and access until the transaction ends.
  if coalesce(app_private.effective_member_role(new.organization_id, new.recorded_by) not in ('admin', 'buero'), true) then
    raise exception 'not_authorized';
  end if;
  -- Else a wait for another session would end with the old snapshot and miss the credit that session used.
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'read_committed_required'; end if;
  select i.state into v_state from public.supplier_invoices i
  where i.id = new.supplier_invoice_id and i.organization_id = new.organization_id for update;
  if not found then raise exception 'supplier_invoice_not_found'; end if;
  if new.reverses_payment_id is not null then
    if not exists (
      select 1 from public.invoice_payments original
      where original.organization_id = new.organization_id and original.id = new.reverses_payment_id
        and original.supplier_invoice_id = new.supplier_invoice_id and original.reverses_payment_id is null
        and original.kind = new.kind and original.amount_cents = new.amount_cents
    ) then
      raise exception 'payment_not_reversible';
    end if;
    return new;
  end if;
  if v_state = 'to_check' or (v_state = 'rejected' and new.kind not in ('payment', 'refund')) then
    raise exception 'supplier_invoice_not_payable';
  end if;
  select b.owed_cents, b.open_cents - b.credit_cents + b.held_cents - b.held_credit_cents into strict v_owed, v_remaining
  from app_private.supplier_invoice_balances(new.organization_id, new.supplier_invoice_id, null) b;
  if new.kind = 'refund' and new.amount_cents > greatest(-coalesce(v_remaining, 0), 0) then
    raise exception 'refund_exceeds_credit';
  end if;
  if new.kind = 'payment' and v_owed <= 0 and new.amount_cents > greatest(v_remaining, 0) then
    raise exception 'payment_exceeds_claim';
  end if;
  return new;
end $$;
revoke all on function app_private.check_supplier_invoice_payment() from public, anon, authenticated, service_role;
create trigger check_supplier_invoice_payment before insert on public.invoice_payments
  for each row when (new.supplier_invoice_id is not null) execute function app_private.check_supplier_invoice_payment();
create or replace trigger check_invoice_payment before insert on public.invoice_payments
  for each row when (new.invoice_id is not null) execute function app_private.check_invoice_payment();

-- Records a payment, Skonto, a reduction with its reason or money the supplier paid back, and answers the entry.
-- Refusals: not_authorized, attempt_changed, invalid_input, supplier_invoice_not_found,
-- supplier_invoice_not_payable, payment_exceeds_claim, refund_exceeds_credit.
create function app_private.record_supplier_invoice_payment(
  p_actor_id uuid, p_organization_id uuid, p_supplier_invoice_id uuid, p_attempt_key uuid,
  p_kind text, p_amount_cents bigint, p_payment_date date, p_note text default null
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_first boolean;
  v_id uuid;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  v_first := app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'record_supplier_invoice_payment',
    jsonb_build_array(p_supplier_invoice_id, p_kind, p_amount_cents, p_payment_date, p_note));
  if not v_first then
    select f.id into strict v_id from public.invoice_payments f
    where f.organization_id = p_organization_id and f.attempt_key = p_attempt_key;
    return v_id;
  end if;
  insert into public.invoice_payments (organization_id, supplier_invoice_id, kind, amount_cents, payment_date, note,
    recorded_by, attempt_key)
  values (p_organization_id, p_supplier_invoice_id, p_kind, p_amount_cents, p_payment_date, p_note, p_actor_id,
    p_attempt_key)
  returning id into v_id;
  return v_id;
exception when check_violation or not_null_violation then raise exception 'invalid_input';
end $$;
revoke all on function app_private.record_supplier_invoice_payment(uuid, uuid, uuid, uuid, text, bigint, date, text)
  from public, anon, authenticated;
grant execute on function app_private.record_supplier_invoice_payment(uuid, uuid, uuid, uuid, text, bigint, date, text)
  to service_role;

-- As 20271222120002_record_invoice_payments.sql, for an entry on either invoice.
create or replace function app_private.reverse_invoice_payment(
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
  insert into public.invoice_payments (organization_id, invoice_id, supplier_invoice_id, kind, amount_cents,
    payment_date, note, reverses_payment_id, recorded_by, attempt_key)
  select p_organization_id, original.invoice_id, original.supplier_invoice_id, original.kind, original.amount_cents,
    p_payment_date, p_reason, original.id, p_actor_id, p_attempt_key
  from public.invoice_payments original
  where original.organization_id = p_organization_id and original.id = p_payment_id
    and original.reverses_payment_id is null
  on conflict (reverses_payment_id, organization_id) do nothing
  returning id into v_id;
  if not found then raise exception 'payment_not_reversible'; end if;
  return v_id;
end $$;

-- Every supplier invoice with an amount left, by due day; one without a due day comes last. The next page starts
-- after the last row's due day and id. Refusals: not_authorized, invalid_input.
create function app_private.list_open_payables(
  p_actor_id uuid, p_organization_id uuid, p_overdue_only boolean default false, p_limit integer default 50,
  p_after_due_date date default null, p_after_supplier_invoice_id uuid default null, p_today date default null
)
returns table (
  supplier_invoice_id uuid, state text, kind text, supplier_id uuid, invoice_number text, due_date date, skonto_until date,
  days_overdue integer, owed_cents bigint, prepaid_cents bigint, paid_cents numeric, refunded_cents numeric,
  skonto_cents numeric, reduction_cents numeric, open_cents numeric, credit_cents numeric, held_cents numeric,
  held_credit_cents numeric
)
language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if p_limit is null or p_limit not between 1 and 200 or p_overdue_only is null
    or (p_after_due_date is not null and p_after_supplier_invoice_id is null) then
    raise exception 'invalid_input';
  end if;
  return query select b.* from app_private.supplier_invoice_balances(p_organization_id, null,
    coalesce(p_today, (clock_timestamp() at time zone 'Europe/Berlin')::date)) b
  where (b.open_cents - b.credit_cents + b.held_cents - b.held_credit_cents) is distinct from 0
    and (not p_overdue_only or b.days_overdue > 0)
    and (p_after_supplier_invoice_id is null or (coalesce(b.due_date, 'infinity'), b.supplier_invoice_id)
      > (coalesce(p_after_due_date, 'infinity'), p_after_supplier_invoice_id))
  order by coalesce(b.due_date, 'infinity'), b.supplier_invoice_id
  limit p_limit;
end $$;
revoke all on function app_private.list_open_payables(uuid, uuid, boolean, integer, date, uuid, date)
  from public, anon, authenticated;
grant execute on function app_private.list_open_payables(uuid, uuid, boolean, integer, date, uuid, date) to service_role;

-- What is owed to each supplier once its approved credits are taken off: owed_cents, or claim_cents when the
-- credits are higher. Held amounts are listed beside them and count in neither; unknown_count says how many
-- invoices state no total. The row without a supplier holds the invoices that name none yet. They can come from
-- different companies, so there nothing is taken off: it states the open amounts and the credits as they are.
create function app_private.list_supplier_balances(p_actor_id uuid, p_organization_id uuid)
returns table (
  supplier_id uuid, open_cents numeric, credit_cents numeric, owed_cents numeric, claim_cents numeric,
  held_cents numeric, held_credit_cents numeric, unknown_count integer
)
language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  return query
  select total.supplier_id, total.open, total.credit,
    case when total.supplier_id is null then total.open else greatest(total.open - total.credit, 0) end,
    case when total.supplier_id is null then total.credit else greatest(total.credit - total.open, 0) end,
    total.held, total.held_credit, total.unknown
  from (
    select b.supplier_id, sum(b.open_cents) as open, sum(b.credit_cents) as credit,
      coalesce(sum(b.held_cents), 0) as held, coalesce(sum(b.held_credit_cents), 0) as held_credit,
      (count(*) filter (where b.held_cents is null))::integer as unknown
    from app_private.supplier_invoice_balances(p_organization_id, null, null) b
    group by b.supplier_id
  ) total
  where total.open + total.credit + total.held + total.held_credit + total.unknown > 0
  order by total.supplier_id;
end $$;
revoke all on function app_private.list_supplier_balances(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.list_supplier_balances(uuid, uuid) to service_role;

-- One supplier invoice's balance with every entry. Refusals: not_authorized, invalid_input, supplier_invoice_not_found.
create function app_private.get_supplier_invoice_payments(
  p_actor_id uuid, p_organization_id uuid, p_supplier_invoice_id uuid, p_today date default null
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_detail jsonb;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if p_supplier_invoice_id is null then raise exception 'invalid_input'; end if;
  -- One statement keeps the totals and the facts in the same snapshot.
  select to_jsonb(b) || jsonb_build_object('facts', coalesce((
    select jsonb_agg(f order by f.recorded_at, f.id) from public.invoice_payments f
    where f.organization_id = p_organization_id and f.supplier_invoice_id = b.supplier_invoice_id
  ), '[]'::jsonb)) into v_detail
  from app_private.supplier_invoice_balances(p_organization_id, p_supplier_invoice_id,
    coalesce(p_today, (clock_timestamp() at time zone 'Europe/Berlin')::date)) b;
  if not found then raise exception 'supplier_invoice_not_found'; end if;
  return v_detail;
end $$;
revoke all on function app_private.get_supplier_invoice_payments(uuid, uuid, uuid, date) from public, anon, authenticated;
grant execute on function app_private.get_supplier_invoice_payments(uuid, uuid, uuid, date) to service_role;
