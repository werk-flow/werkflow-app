-- The office takes a received IDS basket over as an order, or discards it
-- (werk-flow/werkflow-planning#944, part 3 of #736; design sections 4 and 7).
--
-- 1. A received basket (receive_ids_basket, 20271204110004) waits as
--    empfangen. Any Admin or Büro member of the organization, not only the
--    person who opened the shop, closes it: uebernommen with the order it
--    became, or verworfen. Both keep the stored header and lines, and record
--    who closed it and when. A basket is history and is never deleted.
-- 2. take_over_ids_basket builds create_purchase_order's lines
--    (20271020140001) from the basket's stored lines alone, with one decision
--    per position from the office: reference (the article whose reference of
--    this supplier carries the article number), gtin or item (an own article
--    the office picked), catalog (the supplier's catalog row, adopted once),
--    without_article (kept on the order, not planned; only where no reference
--    matches, since create_purchase_order would map it by its reference), or
--    skip. A decision names no quantity, price, unit or article number: the
--    caller's values for them are never read. The basket id is the order's
--    operation id, the target, supplier, Kommission and order number come from
--    the basket, and the order's state from its return kind (a missing flag
--    was stored as warenkorb). An article that counts neither in the line's
--    unit nor in its reference's purchase unit refuses the whole takeover as
--    unit_changed with the basket's position. Any refusal leaves the basket
--    empfangen; a takeover of a basket already taken over answers its order.
-- 3. The server passes the unit code table (lib/inventory/trade-unit-codes.ts,
--    the one owner for OMD and IDS) and how the wholesaler's net price reads
--    (lib/wholesaler-access/known-wholesalers.ts): neither comes from the
--    client. A code the table does not map keeps its German label as the
--    line's unit text and no unit, never Stück. The order line keeps the
--    shop's net price per price quantity, rounded once half away from zero
--    (lib/ids/basket-price.ts is its twin); an article's own prices are never
--    changed.
-- 4. Both functions are security definer, run only by service_role, and ask
--    app_private.effective_member_role, which holds the caller's membership
--    and access until commit.

alter table public.inventory_ids_baskets
  add column order_id uuid,
  add column closed_by uuid,
  add column closed_at timestamptz;

-- @destructive: after release d05d195e55bb: the deployed build has no code that reads or writes inventory_ids_baskets, and the new rule keeps every state the old one allowed
alter table public.inventory_ids_baskets drop constraint inventory_ids_baskets_state_check;

-- @destructive: after release d05d195e55bb: the deployed build never writes inventory_ids_baskets, and every row passes the old rule, which this one widens
alter table public.inventory_ids_baskets
  add constraint inventory_ids_baskets_state_check check (
    state in ('offen', 'empfangen', 'fehlgeschlagen', 'uebernommen', 'verworfen')
  ) not valid;

-- @destructive: after release d05d195e55bb: the deployed build has no code that reads or writes inventory_ids_baskets, and the new rule keeps every row the old one allowed
alter table public.inventory_ids_baskets drop constraint inventory_ids_baskets_content;

-- A closed basket keeps what was received.
-- @destructive: after release d05d195e55bb: the deployed build never writes inventory_ids_baskets, and every row passes the old rule, which this one widens
alter table public.inventory_ids_baskets
  add constraint inventory_ids_baskets_content check (
    case
      when state in ('empfangen', 'uebernommen', 'verworfen') then return_kind is not null
        and return_flag_missing is not null and header is not null and lines is not null
        and line_count = jsonb_array_length(lines)
      else return_kind is null and return_flag_missing is null
        and header is null and lines is null and line_count is null
    end
  ) not valid;

-- @destructive: after release d05d195e55bb: the deployed build never writes inventory_ids_baskets, and its rows are neither taken over nor discarded
alter table public.inventory_ids_baskets
  add constraint inventory_ids_baskets_closing check (
    (state in ('uebernommen', 'verworfen')) = (closed_at is not null)
    and (closed_at is null) = (closed_by is null)
    and (state = 'uebernommen') = (order_id is not null)
  ) not valid;

-- No action, as the order's own references: an organization's teardown deletes both sides in one statement.
-- @destructive: after release d05d195e55bb: the deployed build never writes inventory_ids_baskets, and no row names an order yet
alter table public.inventory_ids_baskets
  add constraint inventory_ids_baskets_order_fkey foreign key (order_id, organization_id)
    references public.inventory_purchase_orders (id, organization_id) not valid;
create index inventory_ids_baskets_order_idx on public.inventory_ids_baskets (order_id, organization_id)
  where order_id is not null;

-- The takeover; see points 2 and 3 above. p_decisions is an array with one
-- object per stored line: {position, choice, itemId?, catalogArticleId?, baseUnit?}.
-- itemId goes with gtin and item, catalogArticleId with catalog, and baseUnit
-- (the unit the page showed the article in) only with gtin and item.
-- p_unit_codes maps a basket unit code to {unit, label}; p_net_price is
-- line_total (the net price is the line's total) or per_price_basis (it is
-- the price of PriceBasis units). Answers the order's id.
-- Refusals: invalid_input, not_authorized, basket_not_found, basket_closed
-- (offen, fehlgeschlagen or verworfen), nothing_to_take_over (every line
-- skipped), and per line, with the basket's position as the detail:
-- reference_matches (without_article where a reference matches),
-- item_not_found (no active article for the decision), catalog_article_not_found,
-- unit_changed and order_line_quantity_too_large. Every other refusal of
-- create_purchase_order passes through unchanged (work_cancelled, item_archived, …).
create function public.take_over_ids_basket(
  p_organization_id uuid,
  p_actor_id uuid,
  p_basket_id uuid,
  p_decisions jsonb,
  p_unit_codes jsonb,
  p_net_price text
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_role public.org_role;
  v_basket public.inventory_ids_baskets;
  v_line jsonb;
  v_position integer;
  v_decision jsonb;
  v_matches integer;
  v_choice text;
  v_article_number text;
  v_unit_entry jsonb;
  v_unit text;
  v_unit_text text;
  -- Unconstrained, so the arithmetic below stays exact.
  v_quantity numeric;
  v_net numeric;
  v_basis numeric;
  v_numerator numeric;
  v_denominator numeric;
  v_quotient numeric;
  v_price_quantity integer;
  v_price_cents bigint;
  v_lines jsonb := '[]'::jsonb;
  v_positions integer[] := '{}';
  v_choices text[] := '{}';
  v_order_id uuid;
  v_message text;
  v_detail text;
  v_order_line record;
begin
  if p_organization_id is null or p_actor_id is null or p_basket_id is null
    or p_decisions is null or jsonb_typeof(p_decisions) <> 'array'
    or p_unit_codes is null or jsonb_typeof(p_unit_codes) <> 'object'
    or p_net_price is null or p_net_price not in ('line_total', 'per_price_basis')
    or exists (
      select 1 from jsonb_each(p_unit_codes) code
      where jsonb_typeof(code.value) <> 'object'
        or jsonb_typeof(code.value -> 'label') is distinct from 'string'
        or length(btrim(code.value ->> 'label')) not between 1 and 40
        or coalesce(code.value ->> 'unit' !~ '^[a-z_]{1,40}$', false)
    ) then
    raise exception 'invalid_input';
  end if;

  v_role := app_private.effective_member_role(p_organization_id, p_actor_id);
  if v_role is null or v_role not in ('admin', 'buero') then raise exception 'not_authorized'; end if;

  -- Held to the end, so a second takeover or a discard waits and then sees this one's outcome.
  select basket.* into v_basket from public.inventory_ids_baskets basket
  where basket.id = p_basket_id and basket.organization_id = p_organization_id
  for update;
  if not found then raise exception 'basket_not_found'; end if;
  if v_basket.state = 'uebernommen' then return v_basket.order_id; end if;
  if v_basket.state <> 'empfangen' then raise exception 'basket_closed'; end if;

  if jsonb_array_length(p_decisions) <> v_basket.line_count then raise exception 'invalid_input'; end if;

  for v_line, v_position in
    select line.value, line.ordinality::integer
    from jsonb_array_elements(v_basket.lines) with ordinality line
  loop
    -- Exactly one decision per position; with as many decisions as lines, none is left over.
    select count(*)::integer, (array_agg(decision.value))[1] into v_matches, v_decision
    from jsonb_array_elements(p_decisions) decision
    where jsonb_typeof(decision.value) = 'object'
      and jsonb_typeof(decision.value -> 'position') = 'number'
      and decision.value ->> 'position' = v_position::text;
    if v_matches <> 1 then raise exception 'invalid_input'; end if;
    v_choice := v_decision ->> 'choice';
    if v_choice is null
      or v_choice not in ('reference', 'gtin', 'catalog', 'item', 'without_article', 'skip')
      or (v_choice in ('gtin', 'item'))
        <> coalesce(pg_input_is_valid(v_decision ->> 'itemId', 'uuid'), false)
      or (v_choice = 'catalog')
        <> coalesce(pg_input_is_valid(v_decision ->> 'catalogArticleId', 'uuid'), false)
      or (v_decision ->> 'baseUnit' is not null
        and (v_choice not in ('gtin', 'item') or v_decision ->> 'baseUnit' !~ '^[a-z_]{1,40}$'))
    then
      raise exception 'invalid_input';
    end if;
    continue when v_choice = 'skip';

    v_article_number := v_line ->> 'articleNumber';
    perform 1 from public.inventory_item_suppliers reference
    join public.inventory_items item on item.id = reference.item_id
    where reference.organization_id = p_organization_id and reference.supplier_id = v_basket.supplier_id
      and reference.supplier_article_number = v_article_number and item.is_active;
    if v_choice = 'reference' and not found then
      raise exception 'item_not_found' using detail = v_position::text;
    end if;
    if v_choice = 'without_article' and found then
      raise exception 'reference_matches' using detail = v_position::text;
    end if;
    -- An article archived, or of another organization, refuses under the basket's position here;
    -- create_purchase_order would refuse it without naming the line. The share lock makes an
    -- archive that runs meanwhile commit before this check, so it refuses here too.
    if v_choice in ('gtin', 'item') then
      perform 1 from public.inventory_items item
      where item.id = (v_decision ->> 'itemId')::uuid and item.organization_id = p_organization_id
        and item.is_active
      for share;
      if not found then raise exception 'item_not_found' using detail = v_position::text; end if;
    end if;
    -- A removed catalog row refuses under the basket's position, by create_purchase_order's rule:
    -- the organization's row of the basket's supplier. No share lock: two takeovers of one row
    -- would deadlock when create_purchase_order locks it for update.
    if v_choice = 'catalog' then
      perform 1 from public.inventory_supplier_catalog_articles catalog
      where catalog.id = (v_decision ->> 'catalogArticleId')::uuid
        and catalog.organization_id = p_organization_id and catalog.supplier_id = v_basket.supplier_id;
      if not found then raise exception 'catalog_article_not_found' using detail = v_position::text; end if;
    end if;

    -- The parser kept the shop's decimals as text, checked to three places.
    v_quantity := round((v_line ->> 'quantity')::numeric, 3);
    v_unit_entry := p_unit_codes -> (v_line ->> 'unitCode');
    v_unit := v_unit_entry ->> 'unit';
    v_unit_text := coalesce(btrim(v_unit_entry ->> 'label'), v_line ->> 'unitCode');

    -- The price quantity is PriceBasis when a wholesaler states prices so, else 1. The net
    -- price per price quantity in cents is one exact quotient, rounded half up. As in
    -- lib/ids/basket-price.ts, the preview's twin, a net price below zero (which the parser
    -- keeps when it rounds to 0,0000) or a price past 2^53 - 1 cents leaves the line without one.
    v_net := (v_line ->> 'netPrice')::numeric;
    v_basis := coalesce((v_line ->> 'priceBasis')::numeric, 1);
    v_price_quantity := case when v_basis in (1, 10, 100, 1000) then v_basis::integer else 1 end;
    v_price_cents := null;
    if v_net >= 0 then
      v_numerator := v_net * 100 * v_price_quantity;
      v_denominator := case p_net_price when 'line_total' then v_quantity else v_basis end;
      v_quotient := div(v_numerator, v_denominator)
        + case when 2 * (v_numerator - div(v_numerator, v_denominator) * v_denominator) >= v_denominator
          then 1 else 0 end;
      if v_quotient <= 9007199254740991 then v_price_cents := v_quotient; end if;
    end if;

    v_lines := v_lines || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'supplierArticleNumber', v_article_number,
      -- A line without an article needs a text of its own; an article's name serves otherwise.
      'shortText', case when v_choice = 'without_article'
        then coalesce(v_line ->> 'shortText', v_article_number) else v_line ->> 'shortText' end,
      'quantity', v_quantity,
      'unitText', v_unit_text,
      'unit', v_unit,
      'priceCents', v_price_cents,
      'priceQuantity', v_price_quantity,
      'itemId', case when v_choice in ('gtin', 'item') then v_decision ->> 'itemId' end,
      'baseUnit', case when v_choice in ('gtin', 'item') then v_decision ->> 'baseUnit' end,
      'catalogArticleId', case when v_choice = 'catalog' then v_decision ->> 'catalogArticleId' end
    )));
    v_positions := v_positions || v_position;
    v_choices := v_choices || v_choice;
  end loop;
  if cardinality(v_positions) = 0 then raise exception 'nothing_to_take_over'; end if;

  begin
    v_order_id := public.create_purchase_order(
      p_organization_id, p_actor_id, v_basket.id, v_basket.supplier_id,
      v_basket.job_id, v_basket.project_id, v_basket.location_id, v_basket.return_kind,
      v_basket.header ->> 'supplierOrderNumber', v_basket.header ->> 'kommission', v_lines
    );
  exception when raise_exception then
    -- A line refusal names the order's position, which skipped lines shift: name the basket's.
    get stacked diagnostics v_message = message_text, v_detail = pg_exception_detail;
    if v_message in ('unit_changed', 'order_line_quantity_too_large') and v_detail ~ '^[0-9]{1,3}$'
      and v_detail::integer between 1 and cardinality(v_positions) then
      raise exception '%', v_message using detail = v_positions[v_detail::integer]::text;
    end if;
    raise;
  end;

  -- Every line with an article must count in its base unit, so it is planned; a line without
  -- one stays unmapped. Either refuses here as a whole, under the decision's position.
  for v_order_line in
    select line.position, line.item_id, line.quantity_in_base_unit
    from public.inventory_purchase_order_lines line
    where line.order_id = v_order_id and line.organization_id = p_organization_id
    order by line.position
  loop
    if v_choices[v_order_line.position] = 'without_article' then
      if v_order_line.item_id is not null then
        raise exception 'reference_matches' using detail = v_positions[v_order_line.position]::text;
      end if;
    elsif v_order_line.item_id is null then
      raise exception 'item_not_found' using detail = v_positions[v_order_line.position]::text;
    elsif v_order_line.quantity_in_base_unit is null then
      raise exception 'unit_changed' using detail = v_positions[v_order_line.position]::text;
    end if;
  end loop;

  update public.inventory_ids_baskets basket set
    state = 'uebernommen',
    order_id = v_order_id,
    closed_by = p_actor_id,
    closed_at = now()
  where basket.id = v_basket.id;
  return v_order_id;
end;
$$;

revoke all on function public.take_over_ids_basket(uuid, uuid, uuid, jsonb, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.take_over_ids_basket(uuid, uuid, uuid, jsonb, jsonb, text) to service_role;

-- „Verwerfen“: a received basket becomes verworfen and keeps its content. A
-- repeat changes nothing. Refusals: invalid_input, not_authorized,
-- basket_not_found, basket_closed (offen, fehlgeschlagen or uebernommen).
create function public.discard_ids_basket(
  p_organization_id uuid,
  p_actor_id uuid,
  p_basket_id uuid
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_role public.org_role;
  v_state text;
begin
  if p_organization_id is null or p_actor_id is null or p_basket_id is null then
    raise exception 'invalid_input';
  end if;
  v_role := app_private.effective_member_role(p_organization_id, p_actor_id);
  if v_role is null or v_role not in ('admin', 'buero') then raise exception 'not_authorized'; end if;

  select basket.state into v_state from public.inventory_ids_baskets basket
  where basket.id = p_basket_id and basket.organization_id = p_organization_id
  for update;
  if not found then raise exception 'basket_not_found'; end if;
  if v_state = 'verworfen' then return; end if;
  if v_state <> 'empfangen' then raise exception 'basket_closed'; end if;

  update public.inventory_ids_baskets basket set
    state = 'verworfen',
    closed_by = p_actor_id,
    closed_at = now()
  where basket.id = p_basket_id;
  perform app_private.signal_inventory_orders(p_organization_id);
end;
$$;

revoke all on function public.discard_ids_basket(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.discard_ids_basket(uuid, uuid, uuid) to service_role;
