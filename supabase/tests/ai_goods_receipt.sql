-- A goods receipt WerkFlow KI proposed (migration 20271214090000, werk-flow/werkflow-planning#544,
-- B7 of #20): approving books it once through book_goods_receipt under the approval's id, with
-- the person's correction of quantity and unit; a correction that adds, drops, swaps or reorders
-- a line, changes the order or names another unit changes nothing; a card books one receipt; a
-- refused booking closes the change as failed. Made-up organization, wholesaler and article.
-- Runs in one transaction and rolls back.
begin;

do $$
begin
  if has_function_privilege('service_role',
      'app_private.book_goods_receipt_from_ai_approval(uuid, uuid, uuid, jsonb)', 'execute')
    or has_function_privilege('authenticated',
      'app_private.book_goods_receipt_from_ai_approval(uuid, uuid, uuid, jsonb)', 'execute') then
    raise exception 'A role may book an approval outside decide_ai_card';
  end if;
end;
$$;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('a1180000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'ki-receipt-admin@example.test', '', now(), '{}', '{}', now(), now()),
('a1180000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'ki-receipt-buero@example.test', '', now(), '{}', '{}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code) values
('a1180000-0000-4000-8000-000000000010', 'KI Wareneingang', 'a1180000-0000-4000-8000-000000000001', 'AIRCPT');
insert into public.organization_members (organization_id, user_id, role) values
('a1180000-0000-4000-8000-000000000010', 'a1180000-0000-4000-8000-000000000002', 'buero');
insert into public.inventory_suppliers (id, organization_id, name) values
('a1180000-0000-4000-8000-000000000060', 'a1180000-0000-4000-8000-000000000010', 'Großhandel Talrohr');
insert into public.inventory_items (id, organization_id, name, item_type, unit) values
('a1180000-0000-4000-8000-000000000021', 'a1180000-0000-4000-8000-000000000010', 'Pressfitting 22 mm', 'material', 'piece'),
('a1180000-0000-4000-8000-000000000022', 'a1180000-0000-4000-8000-000000000010', 'Kupferrohr 15 mm', 'material', 'meter');
insert into public.inventory_locations (id, organization_id, name, location_type) values
('a1180000-0000-4000-8000-000000000030', 'a1180000-0000-4000-8000-000000000010', 'Hauptlager', 'storage');

select public.create_purchase_order('a1180000-0000-4000-8000-000000000010',
  'a1180000-0000-4000-8000-000000000001', 'a1180000-0000-4000-8000-0000000000a1',
  'a1180000-0000-4000-8000-000000000060', null, null, 'a1180000-0000-4000-8000-000000000030', 'bestellt',
  'B-4711', null, jsonb_build_array(
    jsonb_build_object('itemId', 'a1180000-0000-4000-8000-000000000021', 'quantity', 20, 'unitText', 'Stück', 'unit', 'piece'),
    jsonb_build_object('itemId', 'a1180000-0000-4000-8000-000000000022', 'quantity', 10, 'unitText', 'Meter', 'unit', 'meter')));
select public.set_ai_organization_enabled('a1180000-0000-4000-8000-000000000010',
  'a1180000-0000-4000-8000-000000000001', true);
select * from public.start_ai_turn('a1180000-0000-4000-8000-000000000010',
  'a1180000-0000-4000-8000-000000000002', 'a1180000-0000-4000-8000-000000000020', 'Lieferschein',
  'receipt-turn', 'Buch den Lieferschein', 1000000);

-- The order's two lines: the fitting first.
create temporary table receipt_lines on commit drop as
select line.id, line.position from public.inventory_purchase_order_lines line
join public.inventory_purchase_orders purchase_order on purchase_order.id = line.order_id
where purchase_order.operation_id = 'a1180000-0000-4000-8000-0000000000a1';
create function pg_temp.line(p_position integer) returns text language sql as $$
  select id::text from receipt_lines where position = p_position;
$$;
-- What a card binds: the file, the order, its lines as proposed, and what they had received.
create function pg_temp.bound(p_lines jsonb) returns jsonb language sql as $$
  select jsonb_build_object(
    'dateiId', 'a1180000-0000-4000-8000-0000000000f1',
    'bestellungId', (select id from public.inventory_purchase_orders where operation_id = 'a1180000-0000-4000-8000-0000000000a1'),
    'lieferscheinnummer', 'LS-77',
    'positionen', p_lines,
    'erhalten', (select jsonb_agg(jsonb_build_object('bestellpositionId', entry ->> 'bestellpositionId', 'menge', 0))
      from jsonb_array_elements(p_lines) entry));
$$;
create function pg_temp.proposal() returns jsonb language sql as $$
  select pg_temp.bound(jsonb_build_array(
    jsonb_build_object('bestellpositionId', pg_temp.line(1), 'menge', 500, 'einheit', 'bestellt'),
    jsonb_build_object('bestellpositionId', pg_temp.line(2), 'menge', 4, 'einheit', 'basis')));
$$;
-- Records one change of the turn's cards; the key's first part names its card.
create function pg_temp.propose(p_key text, p_arguments jsonb, p_turn text default 'receipt-turn')
returns uuid language plpgsql as $$
begin
  perform public.record_ai_approval('a1180000-0000-4000-8000-000000000010', 'a1180000-0000-4000-8000-000000000002',
    (select id from public.ai_runs where idempotency_key = p_turn), p_key, 'toolu_' || p_key,
    'wareneingang_vorschlagen', p_arguments,
    jsonb_build_object('revision', 2, 'label', 'Wareneingang vorschlagen', 'control', 'confirm', 'outcome', 'ok',
      'approval', jsonb_build_object('title', 'Wareneingang', 'kind', 'goods_receipt', 'fields', '[]'::jsonb,
        'receipt', jsonb_build_object('notes', '[]'::jsonb, 'lines', jsonb_build_array(
          jsonb_build_object('orderLineId', pg_temp.line(1), 'quantity', 500, 'unit', 'bestellt',
            'orderUnit', null, 'baseUnit', 'Stk', 'marks', '["Im Text des PDFs steht 2 Stk, nicht 500."]'::jsonb),
          jsonb_build_object('orderLineId', pg_temp.line(2), 'quantity', 4, 'unit', 'basis',
            'orderUnit', null, 'baseUnit', 'm', 'marks', '[]'::jsonb))))),
    'ledger:' || p_key, 'claude-haiku-5-5', 'v1', 'tool_call_wareneingang_vorschlagen_ok');
  return (select id from public.ai_approvals
    where organization_id = 'a1180000-0000-4000-8000-000000000010' and item_key = p_key);
end;
$$;
-- The booking of one approval with a correction; the refusal, or null.
create function pg_temp.book(p_approval uuid, p_correction jsonb) returns text language plpgsql as $$
begin
  perform app_private.book_goods_receipt_from_ai_approval('a1180000-0000-4000-8000-000000000010',
    'a1180000-0000-4000-8000-000000000002', p_approval,
    jsonb_build_object('arguments', pg_temp.proposal(), 'correction', p_correction));
  return null;
exception when raise_exception then
  return sqlerrm;
end;
$$;

do $$
declare
  v_org constant uuid := 'a1180000-0000-4000-8000-000000000010';
  v_author constant uuid := 'a1180000-0000-4000-8000-000000000002';
  v_approval uuid := pg_temp.propose('card:tool:1', pg_temp.proposal());
  v_first jsonb := jsonb_build_object('bestellpositionId', pg_temp.line(1), 'menge', 2, 'einheit', 'basis');
  v_second jsonb := jsonb_build_object('bestellpositionId', pg_temp.line(2), 'menge', 4, 'einheit', 'basis');
  v_forbidden jsonb;
  v_card jsonb;
begin
  perform pg_temp.propose('pair:tool:1', pg_temp.proposal());
  perform pg_temp.propose('pair:tool:2', pg_temp.proposal());
  perform public.settle_ai_run(v_org, (select id from public.ai_runs where idempotency_key = 'receipt-turn'), 'succeeded');

  -- Only quantity and unit of the bound lines, in their order: every other change is refused.
  foreach v_forbidden in array array[
    jsonb_build_array(v_first),
    jsonb_build_array(v_first, v_second, v_second),
    jsonb_build_array(v_second, v_first),
    jsonb_build_array(v_first || jsonb_build_object('bestellpositionId', 'a1180000-0000-4000-8000-0000000000ee'), v_second),
    jsonb_build_array(v_first || jsonb_build_object('bestellungId', 'a1180000-0000-4000-8000-0000000000ee'), v_second),
    jsonb_build_array(v_first || '{"einheit":"piece"}', v_second),
    jsonb_build_array(v_first || '{"menge":0}', v_second),
    jsonb_build_array(v_first || '{"menge":1.0005}', v_second),
    jsonb_build_array(v_first || '{"menge":"zwei"}', v_second),
    -- A wrong JSON type anywhere is refused by name, never by a type error.
    jsonb_build_array(1, v_second),
    jsonb_build_array('[]'::jsonb, v_second),
    '"zwei"'::jsonb,
    '{"positionen":[]}'::jsonb
  ] loop
    if pg_temp.book(v_approval, v_forbidden) is distinct from 'ai_correction_invalid' then
      raise exception 'A correction beyond quantity and unit was taken: %', v_forbidden;
    end if;
  end loop;
  if exists (select 1 from public.inventory_goods_receipts where organization_id = v_org) then
    raise exception 'A refused correction booked something';
  end if;

  -- Approved with the person's correction: 2 fittings instead of the falsified 500, booked once.
  v_card := public.decide_ai_card(v_org, v_author, 'a1180000-0000-4000-8000-000000000020', 'approve',
    jsonb_build_object(v_approval::text, jsonb_build_object('arguments', pg_temp.proposal(),
      'correction', jsonb_build_array(v_first, v_second))));
  if v_card -> 'written' is distinct from '["wareneingang_vorschlagen"]'::jsonb
    or (select status from public.ai_approvals where id = v_approval) is distinct from 'executed'
    or (select count(*) from public.inventory_goods_receipts where organization_id = v_org) is distinct from 1
    or not exists (select 1 from public.inventory_goods_receipts receipt
      where receipt.organization_id = v_org and receipt.operation_id = v_approval
        and receipt.source_kind = 'lieferschein' and receipt.source_id = 'a1180000-0000-4000-8000-0000000000f1'
        and receipt.delivery_note_number = 'LS-77' and receipt.created_by = v_author)
    or (select array_agg(line.quantity_in_base_unit order by line.position)
      from public.inventory_goods_receipt_lines line where line.organization_id = v_org) is distinct from array[2, 4]::numeric[]
    or (select sum(quantity_on_hand) from public.inventory_stock_levels where organization_id = v_org) is distinct from 6 then
    raise exception 'The corrected receipt was not booked once as the person confirmed it: %', v_card;
  end if;
  if (select body -> 'approval' -> 'result' ->> 'href' from public.ai_thread_items
      where organization_id = v_org and idempotency_key = 'card:tool:1')
      is distinct from '/inventar/bestellungen/' || (pg_temp.proposal() ->> 'bestellungId') then
    raise exception 'The decided card does not link to its order';
  end if;
  -- The decided card shows the booked 2 fittings, not the proposed 500; the unchanged pipe stays as proposed.
  if (select body #> '{approval,receipt,lines}' from public.ai_thread_items
      where organization_id = v_org and idempotency_key = 'card:tool:1')
      is distinct from jsonb_build_array(
        jsonb_build_object('orderLineId', pg_temp.line(1), 'quantity', 2, 'unit', 'basis', 'orderUnit', null,
          'baseUnit', 'Stk', 'marks', '["Korrigiert. Vorgeschlagen: 500 Stk"]'::jsonb),
        jsonb_build_object('orderLineId', pg_temp.line(2), 'quantity', 4, 'unit', 'basis', 'orderUnit', null,
          'baseUnit', 'm', 'marks', '[]'::jsonb)) then
    raise exception 'The decided card does not show the corrected quantity it booked';
  end if;
  -- A second approve, from another tab, books nothing.
  perform public.decide_ai_card(v_org, v_author, 'a1180000-0000-4000-8000-000000000020', 'approve',
    jsonb_build_object(v_approval::text, jsonb_build_object('arguments', pg_temp.proposal(), 'correction', null)));
  if (select count(*) from public.inventory_goods_receipt_lines where organization_id = v_org) is distinct from 2 then
    raise exception 'A second approve booked the receipt again';
  end if;

  -- A card with two receipts books neither: they would lock the inventory in no fixed order.
  v_card := public.decide_ai_card(v_org, v_author, 'a1180000-0000-4000-8000-000000000020', 'approve',
    (select jsonb_object_agg(id::text, jsonb_build_object('arguments', pg_temp.proposal(), 'correction', null))
      from public.ai_approvals where organization_id = v_org and item_key like 'pair:%'));
  if (select array_agg(status::text) from public.ai_approvals where organization_id = v_org and item_key like 'pair:%')
      is distinct from array['failed', 'failed']
    or (select count(*) from public.inventory_goods_receipts where organization_id = v_org) is distinct from 1 then
    raise exception 'A card booked more than one receipt: %', v_card;
  end if;
end;
$$;

-- A proposal the booking refuses (more than ordered, unchanged by the person) closes as failed and
-- books nothing. The file is one no receipt has used, so the refusal is the quantity's; the same
-- proposal within the order then books, under its own approval.
create function pg_temp.over_order(p_quantity numeric) returns jsonb language sql as $$
  select pg_temp.bound(jsonb_build_array(
    jsonb_build_object('bestellpositionId', pg_temp.line(1), 'menge', p_quantity, 'einheit', 'bestellt')))
    || jsonb_build_object('dateiId', 'a1180000-0000-4000-8000-0000000000f2',
      'erhalten', jsonb_build_array(jsonb_build_object('bestellpositionId', pg_temp.line(1), 'menge', 2)));
$$;
do $$
declare
  v_org constant uuid := 'a1180000-0000-4000-8000-000000000010';
  v_author constant uuid := 'a1180000-0000-4000-8000-000000000002';
  v_over uuid;
  v_within uuid;
  v_refusal text;
begin
  perform public.start_ai_turn(v_org, v_author, 'a1180000-0000-4000-8000-000000000020', 'Lieferschein',
    'receipt-turn-2', 'Noch einmal', 1000000);
  v_over := pg_temp.propose('over:tool:1', pg_temp.over_order(500), 'receipt-turn-2');
  perform public.settle_ai_run(v_org, (select id from public.ai_runs where idempotency_key = 'receipt-turn-2'), 'succeeded');
  begin
    perform app_private.book_goods_receipt_from_ai_approval(v_org, v_author, v_over,
      jsonb_build_object('arguments', pg_temp.over_order(500), 'correction', null));
  exception when raise_exception then
    v_refusal := sqlerrm;
  end;
  if v_refusal is distinct from 'receipt_exceeds_order' then
    raise exception 'A receipt past the order was refused for another reason, or not at all: %', v_refusal;
  end if;
  perform public.decide_ai_card(v_org, v_author, 'a1180000-0000-4000-8000-000000000020', 'approve',
    jsonb_build_object(v_over::text, jsonb_build_object('arguments', pg_temp.over_order(500), 'correction', null)));
  if (select status from public.ai_approvals where id = v_over) is distinct from 'failed'
    or (select count(*) from public.inventory_goods_receipts where organization_id = v_org) is distinct from 1 then
    raise exception 'A receipt past the order was booked, or its change stayed open';
  end if;

  perform public.start_ai_turn(v_org, v_author, 'a1180000-0000-4000-8000-000000000020', 'Lieferschein',
    'receipt-turn-3', 'Mit der richtigen Menge', 1000000);
  v_within := pg_temp.propose('within:tool:1', pg_temp.over_order(18), 'receipt-turn-3');
  perform public.settle_ai_run(v_org, (select id from public.ai_runs where idempotency_key = 'receipt-turn-3'), 'succeeded');
  perform public.decide_ai_card(v_org, v_author, 'a1180000-0000-4000-8000-000000000020', 'approve',
    jsonb_build_object(v_within::text, jsonb_build_object('arguments', pg_temp.over_order(18), 'correction', null)));
  if (select status from public.ai_approvals where id = v_within) is distinct from 'executed'
    or (select count(*) from public.inventory_goods_receipts
      where organization_id = v_org and source_id = 'a1180000-0000-4000-8000-0000000000f2') is distinct from 1 then
    raise exception 'The same file within the order was not booked';
  end if;
end;
$$;

rollback;
