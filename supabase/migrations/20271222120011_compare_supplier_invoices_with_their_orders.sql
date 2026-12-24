-- A supplier invoice beside its orders and goods receipts, and the credits the office expects for it
-- (werk-flow/werkflow-planning#1066).
--
-- 1. compare_supplier_invoice answers, for each line of an invoice's current version, what was ordered,
--    received and invoiced and where quantity or price differ. It is computed at each call. Orders and
--    receipts are only read, and a difference blocks nothing.
-- 2. supplier_invoice_orders names the orders the office says an invoice belongs to. The order numbers the
--    document states find their order without it.
-- 3. supplier_expected_credits is a credit the office expects for an approved invoice. Its entries say what
--    of it arrived with which credit note and what was given up. The rest is open, and nothing stores it.
-- 4. A row of these tables is never changed: a mistake gets a second row that names the first.
-- 5. As in 20271222120004_record_supplier_invoices.sql, the entry functions claim the retry key and the
--    security definer steps are the only writers. All stay in app_private until a screen calls them.

create table public.supplier_invoice_orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  supplier_invoice_id uuid not null,
  order_id uuid not null,
  reverses_id uuid,
  reason text check (reason ~ '[^[:space:]]'),
  recorded_by uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  attempt_key uuid not null,
  check (reverses_id is null or reason is not null),
  unique (organization_id, attempt_key),
  unique (id, organization_id),
  unique (reverses_id, organization_id),
  foreign key (supplier_invoice_id, organization_id) references public.supplier_invoices (id, organization_id),
  foreign key (order_id, organization_id) references public.inventory_purchase_orders (id, organization_id),
  foreign key (reverses_id, organization_id) references public.supplier_invoice_orders (id, organization_id)
);
create index supplier_invoice_orders_invoice_idx on public.supplier_invoice_orders (supplier_invoice_id, organization_id);
create index supplier_invoice_orders_order_idx on public.supplier_invoice_orders (order_id, organization_id);

create table public.supplier_expected_credits (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  supplier_invoice_id uuid not null,
  -- With tax, as the credit note's total will state it.
  gross_cents bigint not null check (gross_cents between 1 and 9007199254740991),
  reason text not null check (reason ~ '[^[:space:]]'),
  recorded_by uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  attempt_key uuid not null,
  unique (organization_id, attempt_key),
  unique (id, organization_id),
  foreign key (supplier_invoice_id, organization_id) references public.supplier_invoices (id, organization_id)
);
create index supplier_expected_credits_invoice_idx
  on public.supplier_expected_credits (supplier_invoice_id, organization_id);

create table public.supplier_expected_credit_entries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  expected_credit_id uuid not null,
  kind text not null check (kind in ('received', 'given_up')),
  amount_cents bigint not null check (amount_cents between 1 and 9007199254740991),
  credit_note_id uuid,
  reverses_id uuid,
  reason text check (reason ~ '[^[:space:]]'),
  recorded_by uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  attempt_key uuid not null,
  check ((kind = 'received') = (credit_note_id is not null)),
  check ((kind = 'received' and reverses_id is null) or reason is not null),
  unique (organization_id, attempt_key),
  unique (id, organization_id),
  unique (reverses_id, organization_id),
  foreign key (expected_credit_id, organization_id) references public.supplier_expected_credits (id, organization_id),
  foreign key (credit_note_id, organization_id) references public.supplier_invoices (id, organization_id),
  foreign key (reverses_id, organization_id) references public.supplier_expected_credit_entries (id, organization_id)
);
create index supplier_expected_credit_entries_credit_idx
  on public.supplier_expected_credit_entries (expected_credit_id, organization_id);
create index supplier_expected_credit_entries_credit_note_idx
  on public.supplier_expected_credit_entries (credit_note_id, organization_id) where credit_note_id is not null;

alter table public.supplier_invoice_orders enable row level security;
alter table public.supplier_expected_credits enable row level security;
alter table public.supplier_expected_credit_entries enable row level security;
revoke all on public.supplier_invoice_orders, public.supplier_expected_credits,
  public.supplier_expected_credit_entries from public, anon, authenticated, service_role;
grant select on public.supplier_invoice_orders, public.supplier_expected_credits,
  public.supplier_expected_credit_entries to service_role;

create trigger guard_event_ledger_history before update or delete on public.supplier_invoice_orders
  for each row execute function app_private.guard_event_ledger_history();
create trigger guard_event_ledger_history before update or delete on public.supplier_expected_credits
  for each row execute function app_private.guard_event_ledger_history();
create trigger guard_event_ledger_history before update or delete on public.supplier_expected_credit_entries
  for each row execute function app_private.guard_event_ledger_history();

-- An order number or a unit's name as two documents spell it: case and spaces aside. An article number is
-- matched exactly, as orders, receipts and the catalog do: 'AB  42' and 'AB 42' can be two articles.
create function app_private.stated_number_key(p_number text)
returns text language sql immutable security invoker set search_path = '' as $$
  select lower(regexp_replace(p_number, '\s', '', 'g'));
$$;
revoke all on function app_private.stated_number_key(text) from public, anon, authenticated;
grant execute on function app_private.stated_number_key(text) to service_role;

-- Refuses a credit note inside the statement that compares, so both read the same version.
create function app_private.is_comparable_supplier_invoice(p_kind text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  if p_kind = 'credit_note' then raise exception 'supplier_invoice_is_credit_note'; end if;
  return p_kind = 'invoice';
end $$;
revoke all on function app_private.is_comparable_supplier_invoice(text) from public, anon, authenticated;
grant execute on function app_private.is_comparable_supplier_invoice(text) to service_role;

-- Compares each line of the invoice's current version, so a correction is compared and not what the document
-- stated first. The orders are those of the invoice's supplier.
--
-- A line belongs to the orders its own order number names. When it names none of them, it belongs to the
-- orders linked to the invoice and, if it states no number, to those the invoice's number names. In these
-- orders the article number finds the order line; one in a cancelled order counts only when no other has it.
-- p_unit_codes maps a unit as stated to {unit, label}, as take_over_ids_basket reads it.
--
-- invoiced_quantity counts every line for the same order line, on this invoice and on the supplier's others
-- (other_invoice_ids) in their current version, unless rejected. Credit notes are not counted. The three
-- quantities are in counted_in: the order line's own unit or its article's base unit, whichever the line
-- states. The findings compare products, so no rounded quotient decides one; only packs beside base units are
-- converted, by the rounding of book_goods_receipt:
--   no_order, article_not_on_order, order_line_ambiguous   no order line found, nothing else is compared
--   order_not_placed                                       the order is a Warenkorb or cancelled
--   unit_not_convertible                                   the stated unit is neither of the two
--   invoiced_quantity_unknown                              a counted line states no quantity or such a unit, or it
--                                                          fits several order lines
--   received_quantity_unknown                              no receipt can book the order line
--   more_than_ordered, more_than_received, less_than_received
--   price_unknown, price_higher, price_lower               the invoice's unit price against the order's
-- Refusals: not_authorized, invalid_input, supplier_invoice_not_found, supplier_invoice_is_credit_note.
create function app_private.compare_supplier_invoice(
  p_actor_id uuid, p_organization_id uuid, p_supplier_invoice_id uuid, p_unit_codes jsonb
)
returns table (
  line_id uuid, line_position integer, invoice_version integer, stated_quantity numeric, stated_unit text,
  order_id uuid, order_line_id uuid, order_state text, counted_in text, order_unit text, base_unit text,
  ordered_quantity numeric, received_quantity numeric, invoiced_quantity numeric, other_invoice_ids uuid[],
  unit_price_cents numeric, price_quantity numeric, order_price_cents bigint, order_price_quantity integer,
  findings text[]
)
language plpgsql security invoker set search_path = '' as $$
#variable_conflict use_column
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if p_unit_codes is null or jsonb_typeof(p_unit_codes) <> 'object' or exists (
    select 1 from jsonb_each(p_unit_codes) code where jsonb_typeof(code.value) <> 'object'
  ) then
    raise exception 'invalid_input';
  end if;
  if not exists (select 1 from public.supplier_invoices i
    where i.id = p_supplier_invoice_id and i.organization_id = p_organization_id) then
    raise exception 'supplier_invoice_not_found';
  end if;

  -- One statement, so a correction between two reads cannot join this invoice's old lines to another's new ones.
  return query
  with document as (
    select revision.* from app_private.current_supplier_invoice_revision(p_organization_id, p_supplier_invoice_id) revision
    where app_private.is_comparable_supplier_invoice(revision.kind)
  ), asked as (
    select line.* from document
    join public.supplier_invoice_lines line
      on line.organization_id = p_organization_id and line.revision_id = document.id
  ), billed as (
    select p_supplier_invoice_id as invoice_id, document.order_number as invoice_order_number, asked.*
    from document cross join asked
    union all
    -- Its supplier's other invoices, each in the version no later one follows.
    select revision.supplier_invoice_id, revision.order_number, line.* from document
    join public.supplier_invoice_revisions revision on revision.organization_id = p_organization_id
      and revision.supplier_id = document.supplier_id and revision.kind = 'invoice'
      and revision.supplier_invoice_id <> p_supplier_invoice_id
    join public.supplier_invoices other on other.id = revision.supplier_invoice_id
      and other.organization_id = p_organization_id and other.state <> 'rejected'
    join public.supplier_invoice_lines line
      on line.organization_id = p_organization_id and line.revision_id = revision.id
    where not exists (select 1 from public.supplier_invoice_revisions later where later.organization_id = p_organization_id
        and later.supplier_invoice_id = revision.supplier_invoice_id and later.version > revision.version)
      and btrim(line.article_number) in (select btrim(asked.article_number) from asked)
  -- Materialized, so that each key is computed once and not for every pair of a line and an order.
  ), sought as materialized (
    select billed.id as line_id, billed.invoice_id, billed.article_number, billed.quantity, billed.unit,
      billed.order_number is not null as names_order,
      app_private.stated_number_key(coalesce(billed.order_number, billed.invoice_order_number)) as number_key
    from billed
  ), purchases as materialized (
    select purchase.id, purchase.state, app_private.stated_number_key(purchase.supplier_order_number) as number_key
    from document
    join public.inventory_purchase_orders purchase
      on purchase.organization_id = p_organization_id and purchase.supplier_id = document.supplier_id
  ), matched as (
    select sought.*, purchases.id as order_id, purchases.state as order_state, sought.names_order as is_named
    from sought join purchases on purchases.number_key = sought.number_key
    union
    select sought.*, purchases.id, purchases.state,
      sought.names_order and coalesce(purchases.number_key = sought.number_key, false)
    from sought
    join public.supplier_invoice_orders link on link.organization_id = p_organization_id
      and link.supplier_invoice_id = sought.invoice_id and link.reverses_id is null
    join purchases on purchases.id = link.order_id
    where not exists (select 1 from public.supplier_invoice_orders reversal
      where reversal.organization_id = p_organization_id and reversal.reverses_id = link.id)
  ), in_scope as (
    select matched.*, rank() over (partition by matched.line_id order by matched.is_named desc) as choice from matched
  ), with_article as (
    select in_scope.line_id, in_scope.invoice_id, in_scope.quantity, in_scope.unit, in_scope.order_id,
      in_scope.order_state, order_line.id as order_line_id,
      rank() over (partition by in_scope.line_id order by in_scope.order_state = 'storniert') as choice
    from in_scope
    join public.inventory_purchase_order_lines order_line
      on order_line.organization_id = p_organization_id and order_line.order_id = in_scope.order_id
      and order_line.supplier_article_number = btrim(in_scope.article_number)
    where in_scope.choice = 1
  ), found as (
    select with_article.*, count(*) over (partition by with_article.line_id) as candidates
    from with_article where with_article.choice = 1
  -- A line that fits several order lines counts on each as an unknown quantity, so it cannot hide there.
  ), counted as (
    select found.line_id, found.order_id, found.order_state, found.order_line_id, found.invoice_id, found.quantity,
      found.candidates, case when found.candidates > 1 then null
        when code.unit = order_line.base_unit or (stated.is_order_unit and order_line.unit = order_line.base_unit)
        then 'base_unit' when stated.is_order_unit then 'order_unit' end as counted_in
    from found
    join public.inventory_purchase_order_lines order_line on order_line.id = found.order_line_id
    cross join lateral (select p_unit_codes -> found.unit ->> 'unit' as unit,
      p_unit_codes -> found.unit ->> 'label' as label) code
    cross join lateral (select code.unit = order_line.unit or app_private.stated_number_key(order_line.unit_text)
      in (app_private.stated_number_key(found.unit), app_private.stated_number_key(code.label)) as is_order_unit) stated
  ), invoiced as (
    select counted.order_line_id,
      coalesce(sum(counted.quantity) filter (where counted.counted_in = 'order_unit'), 0) as in_order_unit,
      coalesce(sum(counted.quantity) filter (where counted.counted_in = 'base_unit'), 0) as in_base_unit,
      coalesce(bool_or(counted.counted_in = 'base_unit'), false) as has_base_unit,
      bool_or(counted.quantity is null or counted.counted_in is null) as is_unknown,
      coalesce(array_agg(distinct counted.invoice_id) filter (where counted.invoice_id <> p_supplier_invoice_id),
        '{}') as other_invoice_ids
    from counted group by counted.order_line_id
  )
  select asked.id, asked.position, document.version, asked.quantity, asked.unit,
    counted.order_id, counted.order_line_id, counted.order_state, counted.counted_in, order_line.unit_text,
    order_line.base_unit, trim_scale(scaled.ordered / scaled.divisor), trim_scale(scaled.received / scaled.divisor),
    trim_scale(scaled.invoiced / scaled.divisor), invoiced.other_invoice_ids,
    asked.unit_price_cents, asked.price_quantity, order_line.price_cents, order_line.price_quantity,
    array_remove(array[
      case when counted.line_id is null then case
        when asked.id not in (select in_scope.line_id from in_scope) then 'no_order'
        when asked.id not in (select found.line_id from found) then 'article_not_on_order'
        else 'order_line_ambiguous' end end,
      case when counted.order_state in ('warenkorb', 'storniert') then 'order_not_placed' end,
      case when counted.line_id is not null and counted.counted_in is null then 'unit_not_convertible' end,
      case when counted.counted_in is not null and invoiced.is_unknown then 'invoiced_quantity_unknown' end,
      case when counted.line_id is not null and scaled.received is null then 'received_quantity_unknown' end,
      case when scaled.invoiced > scaled.ordered then 'more_than_ordered' end,
      case when scaled.invoiced > scaled.received then 'more_than_received'
        when scaled.invoiced < scaled.received then 'less_than_received' end,
      case when counted.line_id is not null and (asked.unit_price_cents is null or order_line.price_cents is null)
        then 'price_unknown' when price.invoiced > price.ordered then 'price_higher'
        when price.invoiced < price.ordered then 'price_lower' end
    ], null)
  from document
  cross join asked
  left join counted on counted.line_id = asked.id and counted.candidates = 1
  left join invoiced on invoiced.order_line_id = counted.order_line_id
  left join public.inventory_purchase_order_lines order_line on order_line.id = counted.order_line_id
  -- An order line that never converted counts in its own unit alone.
  cross join lateral (select order_line.quantity as in_order_unit,
    coalesce(order_line.quantity_in_base_unit, order_line.quantity) as in_base_unit) ordered
  left join lateral (
    select coalesce(sum(receipt.quantity), 0) as in_order_unit,
      coalesce(bool_or(receipt.unit = order_line.base_unit), false) as has_base_unit
    from public.inventory_goods_receipt_lines receipt
    where receipt.organization_id = p_organization_id and receipt.order_line_id = order_line.id
  ) received on true
  cross join lateral (select invoiced.has_base_unit or received.has_base_unit as is_needed) conversion
  -- The quantities in base units, times the quantity ordered in the order's unit: packs alone are not divided.
  -- Beside base units their total is rounded once, as book_goods_receipt keeps it.
  cross join lateral (select ordered.in_order_unit * ordered.in_base_unit as ordered,
    case when order_line.quantity_in_base_unit is not null then case when conversion.is_needed
      then order_line.received_quantity_in_base_unit * ordered.in_order_unit
      else received.in_order_unit * ordered.in_base_unit end end as received,
    case when not invoiced.is_unknown then case when conversion.is_needed
      then (round(invoiced.in_order_unit * ordered.in_base_unit / ordered.in_order_unit, 3) + invoiced.in_base_unit)
        * ordered.in_order_unit
      else invoiced.in_order_unit * ordered.in_base_unit end end as invoiced,
    case counted.counted_in when 'base_unit' then ordered.in_order_unit else ordered.in_base_unit end as divisor) scaled
  cross join lateral (select asked.unit_price_cents * order_line.price_quantity
      * case counted.counted_in when 'base_unit' then ordered.in_base_unit when 'order_unit' then 1 end as invoiced,
    order_line.price_cents * asked.price_quantity
      * case counted.counted_in when 'base_unit' then ordered.in_order_unit when 'order_unit' then 1 end as ordered) price
  order by asked.position;
end $$;
revoke all on function app_private.compare_supplier_invoice(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function app_private.compare_supplier_invoice(uuid, uuid, uuid, jsonb) to service_role;

-- Links an invoice to an order of its supplier, or takes the link p_reverses_id back with a reason.
create function app_private.write_supplier_invoice_order(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_supplier_invoice_id uuid, p_order_id uuid,
  p_reverses_id uuid default null, p_reason text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_link public.supplier_invoice_orders;
  v_supplier_id uuid;
begin
  -- Holds the actor's membership and access until the transaction ends.
  if coalesce(app_private.effective_member_role(p_organization_id, p_actor_id) not in ('admin', 'buero'), true) then
    raise exception 'not_authorized';
  end if;
  -- Else a wait for another session would end with the old snapshot and miss what it left.
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'read_committed_required'; end if;
  if p_reverses_id is not null then
    select * into v_link from public.supplier_invoice_orders link
    where link.id = p_reverses_id and link.organization_id = p_organization_id and link.reverses_id is null;
    if not found then raise exception 'link_not_found'; end if;
    if coalesce(p_reason, '') !~ '[^[:space:]]' then raise exception 'reason_required'; end if;
  else
    v_link.supplier_invoice_id := p_supplier_invoice_id;
    v_link.order_id := p_order_id;
  end if;
  perform 1 from public.supplier_invoices i
  where i.id = v_link.supplier_invoice_id and i.organization_id = p_organization_id for update;
  if not found then raise exception 'supplier_invoice_not_found'; end if;
  if p_reverses_id is null then
    select purchase.supplier_id into v_supplier_id from public.inventory_purchase_orders purchase
    where purchase.id = p_order_id and purchase.organization_id = p_organization_id;
    if not found then raise exception 'order_not_found'; end if;
    if (app_private.current_supplier_invoice_revision(p_organization_id, p_supplier_invoice_id)).supplier_id
      is distinct from v_supplier_id then
      raise exception 'supplier_mismatch';
    end if;
    if exists (select 1 from public.supplier_invoice_orders link
      where link.organization_id = p_organization_id and link.supplier_invoice_id = p_supplier_invoice_id
        and link.order_id = p_order_id and link.reverses_id is null
        and not exists (select 1 from public.supplier_invoice_orders reversal
          where reversal.organization_id = p_organization_id and reversal.reverses_id = link.id)) then
      raise exception 'order_already_linked';
    end if;
  elsif exists (select 1 from public.supplier_invoice_orders reversal
    where reversal.organization_id = p_organization_id and reversal.reverses_id = p_reverses_id) then
    raise exception 'link_not_found';
  end if;
  insert into public.supplier_invoice_orders (organization_id, supplier_invoice_id, order_id, reverses_id, reason,
    recorded_by, attempt_key)
  values (p_organization_id, v_link.supplier_invoice_id, v_link.order_id, p_reverses_id,
    case when p_reverses_id is not null then p_reason end, p_actor_id, p_attempt_key)
  returning * into v_link;
  return v_link.id;
exception
  when not_null_violation or unique_violation then raise exception 'invalid_input';
end $$;
revoke all on function app_private.write_supplier_invoice_order(uuid, uuid, uuid, uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function app_private.write_supplier_invoice_order(uuid, uuid, uuid, uuid, uuid, uuid, text)
  to service_role;

-- Answers the link's id. Refusals: not_authorized, attempt_changed, invalid_input, read_committed_required,
-- supplier_invoice_not_found, order_not_found, supplier_mismatch, order_already_linked.
create function app_private.link_supplier_invoice_order(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_supplier_invoice_id uuid, p_order_id uuid
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'link_supplier_invoice_order',
    jsonb_build_array(p_supplier_invoice_id, p_order_id)) then
    return app_private.write_supplier_invoice_order(p_actor_id, p_organization_id, p_attempt_key,
      p_supplier_invoice_id, p_order_id);
  end if;
  select link.id into strict v_id from public.supplier_invoice_orders link
  where link.organization_id = p_organization_id and link.attempt_key = p_attempt_key;
  return v_id;
end $$;
revoke all on function app_private.link_supplier_invoice_order(uuid, uuid, uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function app_private.link_supplier_invoice_order(uuid, uuid, uuid, uuid, uuid) to service_role;

-- Answers the id of the row that takes the link back. Refusals: not_authorized, attempt_changed,
-- invalid_input, read_committed_required, reason_required, link_not_found (also one taken back before).
create function app_private.unlink_supplier_invoice_order(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_link_id uuid, p_reason text
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if p_link_id is null then raise exception 'invalid_input'; end if;
  if app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'unlink_supplier_invoice_order',
    jsonb_build_array(p_link_id, p_reason)) then
    return app_private.write_supplier_invoice_order(p_actor_id, p_organization_id, p_attempt_key, null, null,
      p_link_id, p_reason);
  end if;
  select link.id into strict v_id from public.supplier_invoice_orders link
  where link.organization_id = p_organization_id and link.attempt_key = p_attempt_key;
  return v_id;
end $$;
revoke all on function app_private.unlink_supplier_invoice_order(uuid, uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function app_private.unlink_supplier_invoice_order(uuid, uuid, uuid, uuid, text) to service_role;

-- What of each expected credit arrived, was given up and is open: of one invoice, or of all.
create function app_private.expected_supplier_credit_balances(
  p_organization_id uuid, p_supplier_invoice_id uuid default null
)
returns table (
  expected_credit_id uuid, supplier_invoice_id uuid, gross_cents bigint, received_cents numeric,
  given_up_cents numeric, open_cents numeric, credit_note_ids uuid[]
)
language sql stable security invoker set search_path = '' as $$
  select credit.id, credit.supplier_invoice_id, credit.gross_cents, standing.received, standing.given_up,
    credit.gross_cents - standing.received - standing.given_up, standing.credit_note_ids
  from public.supplier_expected_credits credit
  cross join lateral (
    select coalesce(sum(entry.amount_cents) filter (where entry.kind = 'received'), 0) as received,
      coalesce(sum(entry.amount_cents) filter (where entry.kind = 'given_up'), 0) as given_up,
      coalesce(array_agg(distinct entry.credit_note_id) filter (where entry.kind = 'received'), '{}') as credit_note_ids
    from public.supplier_expected_credit_entries entry
    where entry.organization_id = p_organization_id and entry.expected_credit_id = credit.id
      and entry.reverses_id is null
      and not exists (select 1 from public.supplier_expected_credit_entries reversal
        where reversal.organization_id = p_organization_id and reversal.reverses_id = entry.id)
  ) standing
  where credit.organization_id = p_organization_id
    and (p_supplier_invoice_id is null or credit.supplier_invoice_id = p_supplier_invoice_id);
$$;
revoke all on function app_private.expected_supplier_credit_balances(uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.expected_supplier_credit_balances(uuid, uuid) to service_role;

-- What a document leaves to settle: of a credit, what no expected credit used yet; of an amount owed, what
-- no expected credit covers yet. p_as_credit chooses the side. A document of the other side answers below zero.
create function app_private.unassigned_supplier_credit(
  p_organization_id uuid, p_supplier_invoice_id uuid, p_as_credit boolean
)
returns numeric language sql stable security invoker set search_path = '' as $$
  select case when (revision.kind = 'credit_note') = p_as_credit then revision.gross_cents
      else -revision.gross_cents end
    - case when p_as_credit then (
        select coalesce(sum(entry.amount_cents), 0) from public.supplier_expected_credit_entries entry
        where entry.organization_id = p_organization_id and entry.credit_note_id = p_supplier_invoice_id
          and entry.reverses_id is null
          and not exists (select 1 from public.supplier_expected_credit_entries reversal
            where reversal.organization_id = p_organization_id and reversal.reverses_id = entry.id))
      else (select coalesce(sum(balance.open_cents + balance.received_cents), 0)
        from app_private.expected_supplier_credit_balances(p_organization_id, p_supplier_invoice_id) balance) end
  from app_private.current_supplier_invoice_revision(p_organization_id, p_supplier_invoice_id) revision;
$$;
revoke all on function app_private.unassigned_supplier_credit(uuid, uuid, boolean)
  from public, anon, authenticated, service_role;

-- An approved document keeps its values, so what was settled against them stays true. It is not reopened while
-- a credit is expected or received for it, or while it settles one: that is taken back first, with a reason.
create function app_private.guard_supplier_invoice_credits()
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
  return new;
end $$;
revoke all on function app_private.guard_supplier_invoice_credits() from public, anon, authenticated, service_role;
create trigger guard_supplier_invoice_credits before update of state on public.supplier_invoices
  for each row when (old.state = 'approved' and new.state <> 'approved')
  execute function app_private.guard_supplier_invoice_credits();

create function app_private.write_expected_supplier_credit(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_supplier_invoice_id uuid, p_expected_version integer,
  p_gross_cents bigint, p_reason text
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  -- Holds the actor's membership and access until the transaction ends.
  if coalesce(app_private.effective_member_role(p_organization_id, p_actor_id) not in ('admin', 'buero'), true) then
    raise exception 'not_authorized';
  end if;
  if coalesce(p_reason, '') !~ '[^[:space:]]' then raise exception 'reason_required'; end if;
  if app_private.lock_supplier_invoice(p_organization_id, p_supplier_invoice_id, p_expected_version) <> 'approved' then
    raise exception 'supplier_invoice_not_approved';
  end if;
  if p_gross_cents > app_private.unassigned_supplier_credit(p_organization_id, p_supplier_invoice_id, false) then
    raise exception 'credit_exceeds_invoice';
  end if;
  insert into public.supplier_expected_credits (organization_id, supplier_invoice_id, gross_cents, reason, recorded_by,
    attempt_key)
  values (p_organization_id, p_supplier_invoice_id, p_gross_cents, p_reason, p_actor_id, p_attempt_key)
  returning id into v_id;
  return v_id;
exception
  when check_violation or not_null_violation or unique_violation then raise exception 'invalid_input';
end $$;
revoke all on function app_private.write_expected_supplier_credit(uuid, uuid, uuid, uuid, integer, bigint, text)
  from public, anon, authenticated;
grant execute on function app_private.write_expected_supplier_credit(uuid, uuid, uuid, uuid, integer, bigint, text)
  to service_role;

-- Records that the supplier owes a credit for an approved invoice. With p_approve it first approves the
-- invoice in the same step. Answers the expected credit's id. All expected credits of an invoice together
-- stay within its gross. Refusals: not_authorized, attempt_changed, invalid_input, reason_required,
-- read_committed_required, supplier_invoice_not_found, stale_version, supplier_invoice_not_approved,
-- credit_exceeds_invoice, and with p_approve those of decide_supplier_invoice.
create function app_private.expect_supplier_credit(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_supplier_invoice_id uuid, p_expected_version integer,
  p_gross_cents bigint, p_reason text, p_approve boolean default false
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
  v_version integer := p_expected_version;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'expect_supplier_credit',
    jsonb_build_array(p_supplier_invoice_id, p_expected_version, p_gross_cents, p_reason, p_approve)) then
    if p_approve then
      v_version := app_private.write_supplier_invoice_decision(p_actor_id, p_organization_id, p_supplier_invoice_id,
        p_expected_version, p_attempt_key, 'approve', null);
    end if;
    return app_private.write_expected_supplier_credit(p_actor_id, p_organization_id, p_attempt_key,
      p_supplier_invoice_id, v_version, p_gross_cents, p_reason);
  end if;
  select credit.id into strict v_id from public.supplier_expected_credits credit
  where credit.organization_id = p_organization_id and credit.attempt_key = p_attempt_key;
  return v_id;
end $$;
revoke all on function app_private.expect_supplier_credit(uuid, uuid, uuid, uuid, integer, bigint, text, boolean)
  from public, anon, authenticated;
grant execute on function app_private.expect_supplier_credit(uuid, uuid, uuid, uuid, integer, bigint, text, boolean)
  to service_role;

-- Writes one entry of an expected credit, or takes the entry p_reverses_id back with a reason. The lock on
-- the invoice orders the entries of its credits, the lock on the credit note those that use it.
create function app_private.write_expected_supplier_credit_entry(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_expected_credit_id uuid, p_kind text,
  p_expected_open_cents bigint, p_credit_note_id uuid, p_credit_note_version integer, p_reason text,
  p_reverses_id uuid default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_entry public.supplier_expected_credit_entries;
  v_invoice_id uuid;
  v_state text;
  v_open numeric;
  v_left numeric;
begin
  -- Holds the actor's membership and access until the transaction ends.
  if coalesce(app_private.effective_member_role(p_organization_id, p_actor_id) not in ('admin', 'buero'), true) then
    raise exception 'not_authorized';
  end if;
  -- Else a wait for another session would end with the old snapshot and miss what it left.
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'read_committed_required'; end if;
  if p_reverses_id is not null then
    select * into v_entry from public.supplier_expected_credit_entries entry
    where entry.id = p_reverses_id and entry.organization_id = p_organization_id and entry.reverses_id is null;
    if not found then raise exception 'entry_not_found'; end if;
  else
    v_entry.expected_credit_id := p_expected_credit_id;
    v_entry.kind := p_kind;
    v_entry.credit_note_id := p_credit_note_id;
  end if;
  if (p_reverses_id is not null or p_kind = 'given_up') and coalesce(p_reason, '') !~ '[^[:space:]]' then
    raise exception 'reason_required';
  end if;
  select credit.supplier_invoice_id into v_invoice_id from public.supplier_expected_credits credit
  where credit.id = v_entry.expected_credit_id and credit.organization_id = p_organization_id;
  if not found then raise exception 'expected_credit_not_found'; end if;
  select i.state into v_state from public.supplier_invoices i
  where i.id = v_invoice_id and i.organization_id = p_organization_id for update;

  if p_reverses_id is not null then
    if exists (select 1 from public.supplier_expected_credit_entries reversal
      where reversal.organization_id = p_organization_id and reversal.reverses_id = p_reverses_id) then
      raise exception 'entry_not_found';
    end if;
    -- What was given up is expected again: the invoice may have changed since.
    if v_entry.kind = 'given_up' then
      if v_state <> 'approved' then raise exception 'supplier_invoice_not_approved'; end if;
      if v_entry.amount_cents > app_private.unassigned_supplier_credit(p_organization_id, v_invoice_id, false) then
        raise exception 'credit_exceeds_invoice';
      end if;
    end if;
  else
    select balance.open_cents into v_open
    from app_private.expected_supplier_credit_balances(p_organization_id, v_invoice_id) balance
    where balance.expected_credit_id = p_expected_credit_id;
    if v_open is distinct from p_expected_open_cents then raise exception 'expected_credit_changed'; end if;
    if v_open = 0 then raise exception 'expected_credit_not_open'; end if;
    if p_kind = 'received' then
      if app_private.lock_supplier_invoice(p_organization_id, p_credit_note_id, p_credit_note_version) <> 'approved' then
        raise exception 'credit_note_not_approved';
      end if;
      if (app_private.current_supplier_invoice_revision(p_organization_id, p_credit_note_id)).supplier_id
        is distinct from (app_private.current_supplier_invoice_revision(p_organization_id, v_invoice_id)).supplier_id then
        raise exception 'supplier_mismatch';
      end if;
      v_left := app_private.unassigned_supplier_credit(p_organization_id, p_credit_note_id, true);
      if v_left < 0 then raise exception 'not_a_credit_note'; end if;
      if v_left = 0 then raise exception 'credit_note_used_up'; end if;
    end if;
    v_entry.amount_cents := least(v_open, v_left);
  end if;

  insert into public.supplier_expected_credit_entries (organization_id, expected_credit_id, kind, amount_cents,
    credit_note_id, reverses_id, reason, recorded_by, attempt_key)
  values (p_organization_id, v_entry.expected_credit_id, v_entry.kind, v_entry.amount_cents, v_entry.credit_note_id,
    p_reverses_id, case when p_reason ~ '[^[:space:]]' then p_reason end, p_actor_id, p_attempt_key)
  returning * into v_entry;
  return v_entry.id;
exception
  when check_violation or not_null_violation or unique_violation then raise exception 'invalid_input';
end $$;
revoke all on function app_private.write_expected_supplier_credit_entry(uuid, uuid, uuid, uuid, text, bigint, uuid,
  integer, text, uuid) from public, anon, authenticated;
grant execute on function app_private.write_expected_supplier_credit_entry(uuid, uuid, uuid, uuid, text, bigint, uuid,
  integer, text, uuid) to service_role;

-- Settles an expected credit. 'received' names the supplier's credit note at the version the caller saw. It must
-- be approved: one to check, disputed or rejected settles nothing. It covers as much of the open amount as it
-- still holds, so a smaller note leaves the rest open and one note can settle several credits. 'given_up'
-- closes the open amount with a reason. p_expected_open_cents is the open amount the caller saw. Answers the
-- entry's id. Refusals: not_authorized, attempt_changed, invalid_input, read_committed_required,
-- reason_required, expected_credit_not_found, expected_credit_changed, expected_credit_not_open,
-- supplier_invoice_not_found, stale_version, credit_note_not_approved, supplier_mismatch, not_a_credit_note,
-- credit_note_used_up.
create function app_private.settle_expected_supplier_credit(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_expected_credit_id uuid, p_kind text,
  p_expected_open_cents bigint, p_credit_note_id uuid default null, p_credit_note_version integer default null,
  p_reason text default null
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'settle_expected_supplier_credit',
    jsonb_build_array(p_expected_credit_id, p_kind, p_expected_open_cents, p_credit_note_id, p_credit_note_version,
      p_reason)) then
    return app_private.write_expected_supplier_credit_entry(p_actor_id, p_organization_id, p_attempt_key,
      p_expected_credit_id, p_kind, p_expected_open_cents, p_credit_note_id, p_credit_note_version, p_reason);
  end if;
  select entry.id into strict v_id from public.supplier_expected_credit_entries entry
  where entry.organization_id = p_organization_id and entry.attempt_key = p_attempt_key;
  return v_id;
end $$;
revoke all on function app_private.settle_expected_supplier_credit(uuid, uuid, uuid, uuid, text, bigint, uuid, integer,
  text) from public, anon, authenticated;
grant execute on function app_private.settle_expected_supplier_credit(uuid, uuid, uuid, uuid, text, bigint, uuid, integer,
  text) to service_role;

-- Takes an entry back: its amount is open again. Answers the id of the row that does. Refusals:
-- not_authorized, attempt_changed, invalid_input, read_committed_required, reason_required,
-- entry_not_found (also one taken back before), supplier_invoice_not_approved, credit_exceeds_invoice.
create function app_private.reverse_expected_supplier_credit_entry(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_entry_id uuid, p_reason text
)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if p_entry_id is null then raise exception 'invalid_input'; end if;
  if app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key,
    'reverse_expected_supplier_credit_entry', jsonb_build_array(p_entry_id, p_reason)) then
    return app_private.write_expected_supplier_credit_entry(p_actor_id, p_organization_id, p_attempt_key, null, null,
      null, null, null, p_reason, p_entry_id);
  end if;
  select entry.id into strict v_id from public.supplier_expected_credit_entries entry
  where entry.organization_id = p_organization_id and entry.attempt_key = p_attempt_key;
  return v_id;
end $$;
revoke all on function app_private.reverse_expected_supplier_credit_entry(uuid, uuid, uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function app_private.reverse_expected_supplier_credit_entry(uuid, uuid, uuid, uuid, text)
  to service_role;

-- The expected credits of one invoice, or every open one, oldest first. Refusal: not_authorized.
create function app_private.list_expected_supplier_credits(
  p_actor_id uuid, p_organization_id uuid, p_supplier_invoice_id uuid default null
)
returns table (
  expected_credit_id uuid, supplier_invoice_id uuid, supplier_id uuid, invoice_number text, reason text,
  recorded_by uuid, recorded_at timestamptz, gross_cents bigint, received_cents numeric, given_up_cents numeric,
  open_cents numeric, credit_note_ids uuid[]
)
language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  return query
  select balance.expected_credit_id, balance.supplier_invoice_id, revision.supplier_id, revision.invoice_number,
    credit.reason, credit.recorded_by, credit.recorded_at, balance.gross_cents, balance.received_cents,
    balance.given_up_cents, balance.open_cents, balance.credit_note_ids
  from app_private.expected_supplier_credit_balances(p_organization_id, p_supplier_invoice_id) balance
  join public.supplier_expected_credits credit
    on credit.id = balance.expected_credit_id and credit.organization_id = p_organization_id
  cross join lateral app_private.current_supplier_invoice_revision(p_organization_id, balance.supplier_invoice_id) revision
  where p_supplier_invoice_id is not null or balance.open_cents > 0
  order by credit.recorded_at, credit.id;
end $$;
revoke all on function app_private.list_expected_supplier_credits(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.list_expected_supplier_credits(uuid, uuid, uuid) to service_role;
