-- What the comparison of a supplier invoice and its credits need (werk-flow/werkflow-planning#1333).
--
-- 1. compare_supplier_invoice also answers how many pieces of a line are charged too many, what that and a higher price
--    make net, and the article's name as ordered. get_supplier_invoice_comparison adds the tax and the invoice's sum.
-- 2. assign_supplier_credit_note approves a credit note, settles an expected credit with it and sets it off against the
--    invoice in one call, through the functions that do each of these alone.
-- 3. The expected credits a credit note fits, the credit notes that fit an expected credit, and the orders an invoice
--    can be linked to. Each is one JSON value, so no row limit cuts it.
-- 4. The list of incoming invoices has the state `credit_expected`.
-- All functions are for the server alone, recheck the actor and stay in app_private until a screen calls them.
-- Safe for the previous release: it has no supplier invoices.

-- As 20271222120011_compare_supplier_invoices_with_their_orders.sql, whose comment explains the comparison, with the
-- eight columns from line_name on. A changed answer needs a new function.
--
-- overcharged_quantity is how many of the line's pieces are more than were ordered or received; when both, the larger
-- number. Each piece counts once over all lines of an order line: goods taken back count first, then the invoices in
-- the order of their registration and their lines by position, so the excess is on what came last.
-- overcharged_net_cents is these pieces at the invoiced price plus, for the line's other pieces, what the price is
-- higher than ordered. It is rounded here, once per line, by round(numeric): half away from zero, as every amount.
-- Both are null when a value is missing: unknown, not zero.
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build has no supplier invoices, and only SQL tests call this function
drop function app_private.compare_supplier_invoice(uuid, uuid, uuid, jsonb);
-- @destructive: after release 01b1eca4ad8a8a826ccb4142f10b7f042e2e7bcf: that build has no supplier invoices, and the parameters stay
create function app_private.compare_supplier_invoice(
  p_actor_id uuid, p_organization_id uuid, p_supplier_invoice_id uuid, p_unit_codes jsonb
)
returns table (
  line_id uuid, line_position integer, invoice_version integer, stated_quantity numeric, stated_unit text,
  order_id uuid, order_line_id uuid, order_state text, counted_in text, order_unit text, base_unit text,
  ordered_quantity numeric, received_quantity numeric, invoiced_quantity numeric, other_invoice_ids uuid[],
  unit_price_cents numeric, price_quantity numeric, order_price_cents bigint, order_price_quantity integer,
  findings text[], line_name text, line_net_cents bigint, tax_category text, tax_rate_basis_points integer,
  order_number text, ordered_name text, overcharged_quantity numeric, overcharged_net_cents numeric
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
  -- What an order line was billed up to and including each line: goods taken back first, then in the order the
  -- invoices were registered.
  ), billed_so_far as (
    select counted.line_id, counted.order_line_id,
      coalesce(sum(counted.quantity) filter (where counted.counted_in = 'order_unit') over earlier, 0) as in_order_unit,
      coalesce(sum(counted.quantity) filter (where counted.counted_in = 'base_unit') over earlier, 0) as in_base_unit
    from counted
    join public.supplier_invoices registered on registered.id = counted.invoice_id
    join public.supplier_invoice_lines line on line.id = counted.line_id
    window earlier as (partition by counted.order_line_id order by counted.quantity > 0, registered.created_at,
      registered.id, line.position rows unbounded preceding)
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
    ], null),
    asked.name, asked.net_cents, asked.tax_category, asked.tax_rate_basis_points, purchase.supplier_order_number,
    order_line.short_text, trim_scale(excess.scaled / scaled.divisor),
    -- Divided once, at the end, so no rounded quotient moves half a cent.
    round((excess.scaled * price.invoiced + (asked.quantity * scaled.divisor - excess.scaled) * case
        when price.invoiced > price.ordered then price.invoiced - price.ordered
        when price.invoiced <= price.ordered then 0 end) / (scaled.divisor * price.divisor))
  from document
  cross join asked
  left join counted on counted.line_id = asked.id and counted.candidates = 1
  left join invoiced on invoiced.order_line_id = counted.order_line_id
  left join billed_so_far on billed_so_far.line_id = counted.line_id
  left join public.inventory_purchase_order_lines order_line on order_line.id = counted.order_line_id
  left join public.inventory_purchase_orders purchase on purchase.id = order_line.order_id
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
    case when not invoiced.is_unknown then case when conversion.is_needed
      then (round(billed_so_far.in_order_unit * ordered.in_base_unit / ordered.in_order_unit, 3)
        + billed_so_far.in_base_unit) * ordered.in_order_unit
      else billed_so_far.in_order_unit * ordered.in_base_unit end end as so_far,
    case counted.counted_in when 'base_unit' then ordered.in_order_unit else ordered.in_base_unit end as divisor) scaled
  cross join lateral (select asked.unit_price_cents * order_line.price_quantity
      * case counted.counted_in when 'base_unit' then ordered.in_base_unit when 'order_unit' then 1 end as invoiced,
    order_line.price_cents * asked.price_quantity
      * case counted.counted_in when 'base_unit' then ordered.in_order_unit when 'order_unit' then 1 end as ordered,
    -- What each of the two is divided by to be the price of one counted unit.
    order_line.price_quantity * asked.price_quantity
      * case counted.counted_in when 'base_unit' then ordered.in_base_unit when 'order_unit' then 1 end as divisor) price
  -- The smaller of both quantities is the limit, so the larger excess counts and not the sum. LEAST would skip a null.
  cross join lateral (select case when scaled.received is not null and scaled.so_far is not null then
    case when asked.quantity > 0 then least(asked.quantity * scaled.divisor,
      greatest(scaled.so_far - least(scaled.ordered, scaled.received), 0)) else 0 end end as scaled) excess
  order by asked.position;
end $$;
revoke all on function app_private.compare_supplier_invoice(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function app_private.compare_supplier_invoice(uuid, uuid, uuid, jsonb) to service_role;

-- The comparison as the page shows it: every line, and beside them what the invoice charges too much.
--
-- `net_cents` is the sum of the lines' amounts. The tax is rounded once per tax category and rate on the sum of that
-- rate's lines, as the invoice itself states it, so a line's own `overcharged_gross_cents` can differ from it by a
-- cent. A line outside the tax (category O) has no rate and no tax; any other line without a rate makes the gross
-- unknown, unless its net is 0: that is 0 at every rate. One unknown line makes the sum unknown, and so does an
-- invoice of which no line could be compared.
-- `left_out` are the lines that are on no order: nobody knows whether they were agreed, so the sum is without them.
-- Quantities and unit prices are text, so no digit is lost. Refusals: those of compare_supplier_invoice.
create function app_private.get_supplier_invoice_comparison(
  p_actor_id uuid, p_organization_id uuid, p_supplier_invoice_id uuid, p_unit_codes jsonb
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_answer jsonb;
  v_other_ids uuid[];
begin
  with compared as materialized (
    select c.*, c.findings && array['no_order', 'article_not_on_order'] as is_left_out,
      case when c.tax_category = 'O' then 0 else c.tax_rate_basis_points end as rate
    from app_private.compare_supplier_invoice(p_actor_id, p_organization_id, p_supplier_invoice_id, p_unit_codes) c
  ), taxed as (
    select c.tax_category, c.rate, sum(c.overcharged_net_cents) as net_cents,
      round(sum(c.overcharged_net_cents) * c.rate / 10000) as tax_cents
    from compared c where c.overcharged_net_cents <> 0 group by c.tax_category, c.rate
  ), total as (
    select case when bool_and(c.is_left_out or c.overcharged_net_cents is not null) and not bool_and(c.is_left_out)
        then coalesce(sum(c.overcharged_net_cents), 0) end as net_cents,
      coalesce(jsonb_agg(c.line_name order by c.line_position) filter (where c.is_left_out), '[]') as left_out_names,
      case when coalesce(bool_and(c.line_net_cents is not null) filter (where c.is_left_out), true)
        then coalesce(sum(c.line_net_cents) filter (where c.is_left_out), 0) end as left_out_cents
    from compared c
  )
  select jsonb_build_object('net_cents', total.net_cents,
    'gross_cents', case when not exists (select 1 from taxed where taxed.tax_cents is null)
      then total.net_cents + coalesce((select sum(taxed.tax_cents) from taxed), 0) end,
    'taxes', case when total.net_cents is not null then coalesce((
      select jsonb_agg(jsonb_build_object('tax_category', taxed.tax_category, 'tax_rate_basis_points', taxed.rate,
        'net_cents', taxed.net_cents, 'tax_cents', taxed.tax_cents) order by taxed.rate desc nulls last, taxed.tax_category)
      from taxed), '[]') end,
    'left_out', jsonb_build_object('names', total.left_out_names, 'net_cents', total.left_out_cents),
    'lines', coalesce((
      select jsonb_agg(to_jsonb(c) - array['is_left_out', 'rate'] || jsonb_build_object(
        'stated_quantity', c.stated_quantity::text, 'ordered_quantity', c.ordered_quantity::text,
        'received_quantity', c.received_quantity::text, 'invoiced_quantity', c.invoiced_quantity::text,
        'overcharged_quantity', c.overcharged_quantity::text, 'unit_price_cents', c.unit_price_cents::text,
        'price_quantity', c.price_quantity::text,
        'overcharged_gross_cents', case when c.overcharged_net_cents = 0 then 0
          else c.overcharged_net_cents + round(c.overcharged_net_cents * c.rate / 10000) end) order by c.line_position)
      from compared c), '[]')),
    array(select distinct other.id from compared c, unnest(c.other_invoice_ids) other(id))
  into v_answer, v_other_ids
  from total;
  return v_answer || jsonb_build_object('other_invoices', (
    select coalesce(jsonb_agg(jsonb_build_object('id', other.id, 'invoice_number', latest.invoice_number)
      order by other.created_at, other.id), '[]')
    from public.supplier_invoices other
    left join lateral (
      select r.invoice_number from public.supplier_invoice_revisions r
      where r.supplier_invoice_id = other.id and r.organization_id = p_organization_id order by r.version desc limit 1
    ) latest on true
    where other.organization_id = p_organization_id and other.id = any (v_other_ids)));
end $$;
revoke all on function app_private.get_supplier_invoice_comparison(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function app_private.get_supplier_invoice_comparison(uuid, uuid, uuid, jsonb) to service_role;

-- The step of assign_supplier_credit_note. It writes through the approval, the settlement and the set-off, so their
-- checks and their history are the only ones.
create function app_private.write_supplier_credit_assignment(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_credit_note_id uuid, p_credit_note_version integer,
  p_expected_credit_id uuid, p_expected_open_cents bigint, p_expected_covered_cents bigint,
  p_expected_set_off_cents bigint, p_approve boolean
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_invoice_id uuid;
  v_version integer := p_credit_note_version;
  v_entry_id uuid;
  v_covered bigint;
  v_amount numeric;
begin
  -- Holds the actor's membership and access until the transaction ends.
  if coalesce(app_private.effective_member_role(p_organization_id, p_actor_id) not in ('admin', 'buero'), true) then
    raise exception 'not_authorized';
  end if;
  -- Else a wait for another session would end with the old snapshot and miss what it left.
  if current_setting('transaction_isolation') <> 'read committed' then raise exception 'read_committed_required'; end if;
  select credit.supplier_invoice_id into v_invoice_id from public.supplier_expected_credits credit
  where credit.id = p_expected_credit_id and credit.organization_id = p_organization_id;
  if not found then raise exception 'expected_credit_not_found'; end if;
  -- The invoice before the credit note, which the approval locks: the settlement and the set-off lock in this order,
  -- so no two calls wait for each other.
  perform 1 from public.supplier_invoices i
  where i.id = v_invoice_id and i.organization_id = p_organization_id for update;
  if p_approve then
    v_version := app_private.write_supplier_invoice_decision(p_actor_id, p_organization_id, p_credit_note_id,
      p_credit_note_version, p_attempt_key, 'approve', null);
  end if;
  v_entry_id := app_private.write_expected_supplier_credit_entry(p_actor_id, p_organization_id, p_attempt_key,
    p_expected_credit_id, 'received', p_expected_open_cents, p_credit_note_id, v_version, null);
  -- What this call settled and no more: the rest of the credit note can belong to another invoice.
  select entry.amount_cents, least(entry.amount_cents, credit.credit_cents, invoice.open_cents) into v_covered, v_amount
  from public.supplier_expected_credit_entries entry
  cross join app_private.supplier_invoice_balances(p_organization_id, p_credit_note_id, null) credit
  cross join app_private.supplier_invoice_balances(p_organization_id, v_invoice_id, null) invoice
  where entry.id = v_entry_id and entry.organization_id = p_organization_id;
  -- The person confirmed what the card said. A payment or another assignment since then changes it.
  if v_covered is distinct from p_expected_covered_cents or v_amount is distinct from p_expected_set_off_cents then
    raise exception 'open_amount_changed';
  end if;
  if v_amount > 0 then
    perform app_private.write_supplier_credit_set_off(p_actor_id, p_organization_id, gen_random_uuid(), p_credit_note_id,
      v_invoice_id, v_amount::bigint);
  end if;
  return v_entry_id;
end $$;
revoke all on function app_private.write_supplier_credit_assignment(uuid, uuid, uuid, uuid, integer, uuid, bigint, bigint, bigint,
  boolean)
  from public, anon, authenticated;
grant execute on function app_private.write_supplier_credit_assignment(uuid, uuid, uuid, uuid, integer, uuid, bigint, bigint, bigint,
  boolean)
  to service_role;

-- Settles an expected credit with a credit note and sets the settled amount off against the invoice, as far as both are
-- still open; at 0 nothing is set off. With p_approve it first approves the credit note. All of it happens or nothing.
-- p_credit_note_version and the three amounts are what the caller saw, the amounts as `open_cents`, `covered_cents`
-- and `set_off_cents` of the readers below. Answers the id of the settlement's entry.
-- Refusals: not_authorized, attempt_changed, read_committed_required, expected_credit_not_found, with p_approve those
-- of decide_supplier_invoice, those of settle_expected_supplier_credit, and open_amount_changed (as
-- record_payment_with_rest has it): a payment or another assignment since then changed what would be settled or set off.
create function app_private.assign_supplier_credit_note(
  p_actor_id uuid, p_organization_id uuid, p_attempt_key uuid, p_credit_note_id uuid, p_credit_note_version integer,
  p_expected_credit_id uuid, p_expected_open_cents bigint, p_expected_covered_cents bigint,
  p_expected_set_off_cents bigint, p_approve boolean default false
)
returns uuid language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if app_private.claim_write_attempt(p_organization_id, p_actor_id, p_attempt_key, 'assign_supplier_credit_note',
    jsonb_build_array(p_credit_note_id, p_credit_note_version, p_expected_credit_id, p_expected_open_cents,
      p_expected_covered_cents, p_expected_set_off_cents, p_approve)) then
    return app_private.write_supplier_credit_assignment(p_actor_id, p_organization_id, p_attempt_key, p_credit_note_id,
      p_credit_note_version, p_expected_credit_id, p_expected_open_cents, p_expected_covered_cents,
      p_expected_set_off_cents, p_approve);
  end if;
  return (select entry.id from public.supplier_expected_credit_entries entry
    where entry.organization_id = p_organization_id and entry.attempt_key = p_attempt_key);
end $$;
revoke all on function app_private.assign_supplier_credit_note(uuid, uuid, uuid, uuid, integer, uuid, bigint, bigint, bigint,
  boolean)
  from public, anon, authenticated;
grant execute on function app_private.assign_supplier_credit_note(uuid, uuid, uuid, uuid, integer, uuid, bigint, bigint, bigint,
  boolean)
  to service_role;

-- Each credit note with each open expected credit of its supplier, and what assign_supplier_credit_note would do with
-- the two: `covered_cents` of the expected credit, `set_off_cents` of the invoice. `unassigned_cents` is what of the
-- credit note settles no expected credit yet, `credit_cents` what of it is neither set off nor paid back; both also
-- before its approval. A credit note that fits none has one row without an expected credit. An invoice with a negative
-- total is a credit note here. A document that is none, has no total or is rejected has no row.
create function app_private.supplier_credit_fits(p_organization_id uuid, p_credit_note_id uuid, p_expected_credit_id uuid)
returns table (
  credit_note_id uuid, credit_note_state text, credit_note_number text, credit_note_gross_cents numeric,
  unassigned_cents numeric, credit_cents numeric, expected_credit_id uuid, supplier_invoice_id uuid, invoice_number text,
  expected_open_cents numeric, invoice_open_cents numeric, covered_cents numeric, set_off_cents numeric
)
language sql stable security invoker set search_path = '' as $$
  with documents as materialized (
    select * from app_private.supplier_invoice_balances(p_organization_id, null, null)
  ), used as (
    select entry.credit_note_id, sum(entry.amount_cents) as cents from public.supplier_expected_credit_entries entry
    where entry.organization_id = p_organization_id and entry.kind = 'received' and entry.reverses_id is null
      and not exists (select 1 from public.supplier_expected_credit_entries reversal
        where reversal.organization_id = p_organization_id and reversal.reverses_id = entry.id)
    group by entry.credit_note_id
  ), notes as (
    select d.supplier_invoice_id, d.state, d.supplier_id, d.invoice_number, -d.owed_cents::numeric as gross_cents,
      -d.owed_cents - coalesce(used.cents, 0) as unassigned_cents, d.credit_cents + d.held_credit_cents as credit_cents
    from documents d left join used on used.credit_note_id = d.supplier_invoice_id
    where d.owed_cents < 0 and (p_credit_note_id is null or d.supplier_invoice_id = p_credit_note_id)
  ), expected as (
    select balance.expected_credit_id, balance.open_cents as expected_open_cents, invoice.*
    from app_private.expected_supplier_credit_balances(p_organization_id) balance
    join documents invoice on invoice.supplier_invoice_id = balance.supplier_invoice_id
    where balance.open_cents > 0 and (p_expected_credit_id is null or balance.expected_credit_id = p_expected_credit_id)
  )
  select notes.supplier_invoice_id, notes.state, notes.invoice_number, notes.gross_cents, notes.unassigned_cents,
    notes.credit_cents, expected.expected_credit_id, expected.supplier_invoice_id, expected.invoice_number,
    expected.expected_open_cents, expected.open_cents, least(expected.expected_open_cents, notes.unassigned_cents),
    least(expected.expected_open_cents, notes.unassigned_cents, notes.credit_cents, expected.open_cents)
  from notes left join expected on expected.supplier_id = notes.supplier_id and notes.unassigned_cents > 0;
$$;
revoke all on function app_private.supplier_credit_fits(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.supplier_credit_fits(uuid, uuid, uuid) to service_role;

-- What is left of a credit note, and the expected credits it fits, the one to propose first: the same amount as is left
-- of the note, else the oldest. Both amounts are null for a document that is no credit, has no total or is rejected.
-- Refusals: not_authorized, supplier_invoice_not_found.
create function app_private.get_expected_credits_for_note(p_actor_id uuid, p_organization_id uuid, p_credit_note_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if not exists (select 1 from public.supplier_invoices i
    where i.id = p_credit_note_id and i.organization_id = p_organization_id) then
    raise exception 'supplier_invoice_not_found';
  end if;
  return (
    select jsonb_build_object('unassigned_cents', min(fit.unassigned_cents), 'credit_cents', min(fit.credit_cents),
      'expected_credits', coalesce(jsonb_agg(jsonb_build_object('id', fit.expected_credit_id,
        'supplier_invoice_id', fit.supplier_invoice_id, 'invoice_number', fit.invoice_number, 'reason', credit.reason,
        'recorded_at', credit.recorded_at, 'open_cents', fit.expected_open_cents, 'covered_cents', fit.covered_cents,
        'set_off_cents', fit.set_off_cents, 'invoice_open_cents', fit.invoice_open_cents)
        order by fit.expected_open_cents <> fit.unassigned_cents, credit.recorded_at, credit.id)
        filter (where credit.id is not null), '[]'))
    from app_private.supplier_credit_fits(p_organization_id, p_credit_note_id, null) fit
    left join public.supplier_expected_credits credit
      on credit.id = fit.expected_credit_id and credit.organization_id = p_organization_id);
end $$;
revoke all on function app_private.get_expected_credits_for_note(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.get_expected_credits_for_note(uuid, uuid, uuid) to service_role;

-- The supplier's approved credit notes that can settle an open expected credit, the one to propose first: the same
-- amount left as is expected, else the oldest by its own date and then its registration. `version` is what
-- assign_supplier_credit_note takes. Empty for an expected credit that is not open. Refusals: not_authorized,
-- expected_credit_not_found.
create function app_private.get_credit_notes_for_expected_credit(
  p_actor_id uuid, p_organization_id uuid, p_expected_credit_id uuid
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if not exists (select 1 from public.supplier_expected_credits credit
    where credit.id = p_expected_credit_id and credit.organization_id = p_organization_id) then
    raise exception 'expected_credit_not_found';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', note.id, 'version', note.version,
      'invoice_number', fit.credit_note_number, 'issue_date', latest.issue_date, 'gross_cents', fit.credit_note_gross_cents,
      'unassigned_cents', fit.unassigned_cents, 'credit_cents', fit.credit_cents, 'covered_cents', fit.covered_cents,
      'set_off_cents', fit.set_off_cents)
      order by fit.expected_open_cents <> fit.unassigned_cents, latest.issue_date, note.created_at, note.id), '[]')
    from app_private.supplier_credit_fits(p_organization_id, null, p_expected_credit_id) fit
    join public.supplier_invoices note on note.id = fit.credit_note_id and note.organization_id = p_organization_id
    left join lateral (
      select r.issue_date from public.supplier_invoice_revisions r
      where r.supplier_invoice_id = note.id and r.organization_id = p_organization_id order by r.version desc limit 1
    ) latest on true
    where fit.expected_credit_id is not null and fit.credit_note_state = 'approved');
end $$;
revoke all on function app_private.get_credit_notes_for_expected_credit(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function app_private.get_credit_notes_for_expected_credit(uuid, uuid, uuid) to service_role;

-- One page of the orders an invoice can be linked to, the newest first: every order of its supplier that is not linked
-- to it, whose number, job, project or place holds p_search, and how many there are. `ordered_on` is the Berlin day the
-- order was recorded. Empty for an invoice without a supplier. Refusals: not_authorized, invalid_input,
-- supplier_invoice_not_found.
create function app_private.list_orders_for_supplier_invoice(
  p_actor_id uuid, p_organization_id uuid, p_supplier_invoice_id uuid, p_search text default '',
  p_page integer default 1, p_page_size integer default 50
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if coalesce(p_page, 0) < 1 or coalesce(p_page_size, 0) not between 1 and 100 then raise exception 'invalid_input'; end if;
  if not exists (select 1 from public.supplier_invoices i
    where i.id = p_supplier_invoice_id and i.organization_id = p_organization_id) then
    raise exception 'supplier_invoice_not_found';
  end if;
  return (
    with matching as materialized (
      select purchase.id, purchase.supplier_order_number as order_number, purchase.state, purchase.created_at,
        (purchase.created_at at time zone 'Europe/Berlin')::date as ordered_on, job.id as job_id, job.job_number,
        job.title as job_title, project.id as project_id, project.project_number, project.name as project_name,
        place.name as location_name
      from app_private.current_supplier_invoice_revision(p_organization_id, p_supplier_invoice_id) given
      join public.inventory_purchase_orders purchase
        on purchase.organization_id = p_organization_id and purchase.supplier_id = given.supplier_id
      left join public.jobs job on job.id = purchase.job_id and job.organization_id = p_organization_id
      left join public.projects project on project.id = purchase.project_id and project.organization_id = p_organization_id
      left join public.inventory_locations place
        on place.id = purchase.location_id and place.organization_id = p_organization_id
      where not exists (select 1 from public.supplier_invoice_orders link
          where link.organization_id = p_organization_id and link.supplier_invoice_id = p_supplier_invoice_id
            and link.order_id = purchase.id and link.reverses_id is null
            and not exists (select 1 from public.supplier_invoice_orders reversal
              where reversal.organization_id = p_organization_id and reversal.reverses_id = link.id))
        and (coalesce(p_search, '') = '' or strpos(lower(concat_ws(' ', purchase.supplier_order_number, job.job_number,
          job.title, project.project_number, project.name, place.name)), lower(p_search)) > 0)
    ), page as (
      select * from matching order by created_at desc, id desc limit p_page_size offset (p_page - 1)::bigint * p_page_size
    )
    select jsonb_build_object('total', (select count(*) from matching), 'rows', (
      select coalesce(jsonb_agg(to_jsonb(page) - 'created_at' order by page.created_at desc, page.id desc), '[]') from page)));
end $$;
revoke all on function app_private.list_orders_for_supplier_invoice(uuid, uuid, uuid, text, integer, integer)
  from public, anon, authenticated;
grant execute on function app_private.list_orders_for_supplier_invoice(uuid, uuid, uuid, text, integer, integer)
  to service_role;

-- As 20271222120035_read_supplier_invoices_for_their_pages.sql, with the state `credit_expected`: the invoices with an
-- expected credit that is still open. `credit_expected_count` is how many there are.
create or replace function app_private.list_supplier_invoice_page(
  p_actor_id uuid, p_organization_id uuid, p_state text default null, p_search text default '',
  p_page integer default 1, p_page_size integer default 50, p_today date default null
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  perform app_private.lock_office_actor(p_organization_id, p_actor_id);
  if p_state not in ('to_check', 'approved', 'disputed', 'rejected', 'credit_expected') or coalesce(p_page, 0) < 1
    or coalesce(p_page_size, 0) not between 1 and 100 then
    raise exception 'invalid_input';
  end if;
  return (
    with expecting as materialized (
      select distinct balance.supplier_invoice_id as id
      from app_private.expected_supplier_credit_balances(p_organization_id) balance where balance.open_cents > 0
    ), matching as materialized (
      select ordered.*, i.state, i.created_at, supplier.name as supplier_name, document.display_name as document_name
      from app_private.supplier_invoices_by_deadline(p_organization_id, nullif(p_state, 'credit_expected'),
        coalesce(p_today, (clock_timestamp() at time zone 'Europe/Berlin')::date)) ordered
      join public.supplier_invoices i on i.id = ordered.supplier_invoice_id and i.organization_id = p_organization_id
      join public.documents document
        on document.id = i.original_document_id and document.organization_id = p_organization_id
      left join public.inventory_suppliers supplier
        on supplier.id = (ordered.given).supplier_id and supplier.organization_id = p_organization_id
      where (p_state is distinct from 'credit_expected' or i.id in (select expecting.id from expecting))
        and (coalesce(p_search, '') = '' or strpos(lower(concat_ws(' ', (ordered.given).invoice_number, supplier.name,
        (ordered.given).seller_name, document.display_name)), lower(p_search)) > 0)
    ), page as materialized (
      select * from matching order by place limit p_page_size offset (p_page - 1)::bigint * p_page_size
    ), counted as (
      select count(*) as every, count(*) filter (where i.state = 'to_check') as to_check,
        count(*) filter (where i.state = 'disputed') as disputed
      from public.supplier_invoices i where i.organization_id = p_organization_id
    )
    select jsonb_build_object('total', (select count(*) from matching), 'has_any', counted.every > 0,
      'to_check_count', counted.to_check, 'disputed_count', counted.disputed,
      'credit_expected_count', (select count(*) from expecting), 'rows', coalesce((
        select jsonb_agg(jsonb_build_object('id', page.supplier_invoice_id, 'state', page.state,
          'registered_at', page.created_at, 'document_name', page.document_name, 'supplier_name', page.supplier_name,
          'seller_name', (page.given).seller_name, 'kind', (page.given).kind,
          'invoice_number', (page.given).invoice_number, 'gross_cents', (page.given).gross_cents,
          'due_date', (page.given).due_date, 'skonto_until', (page.given).skonto_until, 'deadline', page.deadline,
          'skonto_missing', app_private.open_supplier_invoice_findings(p_organization_id, page.supplier_invoice_id)
            @> '[{"code":"skonto_terms"}]',
          'duplicates', app_private.supplier_invoice_duplicates(p_organization_id, page.supplier_invoice_id))
          order by page.place)
        from page), '[]'))
    from counted);
end $$;
