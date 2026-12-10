begin;

-- Goods receipt of orders from a wholesaler (werk-flow/werkflow-planning#769):
-- a receipt books all its lines or none, more than ordered is refused, a repeat
-- books once, a Lager receipt raises stock and names its order line, a receipt
-- straight onto the job changes no Lager and lets use and return follow,
-- reservations stay within what a line still needs, and lower roles and
-- foreign ids are refused.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('c19b0000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'receipt-admin@example.test', '', now(), '{}', '{}', now(), now()),
  ('c19b0000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'receipt-employee@example.test', '', now(), '{}', '{}', now(), now()),
  ('c19b0000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'receipt-foreign@example.test', '', now(), '{}', '{}', now(), now()),
  ('c19b0000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'receipt-buero@example.test', '', now(), '{}', '{}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code)
values ('c19b0000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH',
  'c19b0000-0000-4000-8000-000000000001', 'RECEIPT19'),
  ('c19b0000-0000-4000-8000-000000000011', 'Bäderwelt Fremd GmbH',
  'c19b0000-0000-4000-8000-000000000003', 'RCPTFOREIGN');
insert into public.organization_members (organization_id, user_id, role)
values ('c19b0000-0000-4000-8000-000000000010', 'c19b0000-0000-4000-8000-000000000002', 'employee'),
  ('c19b0000-0000-4000-8000-000000000010', 'c19b0000-0000-4000-8000-000000000004', 'buero');
insert into public.inventory_suppliers (id, organization_id, name)
values ('c19b0000-0000-4000-8000-000000000060', 'c19b0000-0000-4000-8000-000000000010', 'Großhandel Nordrohr');
insert into public.inventory_items (id, organization_id, name, item_type, unit)
values ('c19b0000-0000-4000-8000-000000000020', 'c19b0000-0000-4000-8000-000000000010',
  'Pressfitting 15 mm', 'material', 'piece'),
  ('c19b0000-0000-4000-8000-000000000021', 'c19b0000-0000-4000-8000-000000000010',
  'Kupferrohr 15 mm', 'material', 'meter'),
  ('c19b0000-0000-4000-8000-000000000022', 'c19b0000-0000-4000-8000-000000000010',
  'Isolierschlauch 15 mm', 'material', 'meter'),
  ('c19b0000-0000-4000-8000-000000000023', 'c19b0000-0000-4000-8000-000000000010',
  'Dämmband 15 mm', 'material', 'meter');
-- Nordrohr sells the pipe as rings: 1 Ring = 50 m.
insert into public.inventory_item_suppliers (organization_id, item_id, supplier_id, supplier_article_number,
  purchase_unit, pack_quantity, base_quantity, is_preferred)
values ('c19b0000-0000-4000-8000-000000000010', 'c19b0000-0000-4000-8000-000000000021',
  'c19b0000-0000-4000-8000-000000000060', 'NR-CU15', 'coil', 1, 50, true),
-- 3 packs of tape hold 2 m: one pack is no whole number of millimetres.
  ('c19b0000-0000-4000-8000-000000000010', 'c19b0000-0000-4000-8000-000000000023',
  'c19b0000-0000-4000-8000-000000000060', 'NR-DB15', 'package', 3, 2, true),
-- 10 rolls of the same tape hold 1 m: one roll is 0.1 m.
  ('c19b0000-0000-4000-8000-000000000010', 'c19b0000-0000-4000-8000-000000000023',
  'c19b0000-0000-4000-8000-000000000060', 'NR-DB15-R', 'roll', 10, 1, false);
insert into public.inventory_locations (id, organization_id, name, location_type)
values ('c19b0000-0000-4000-8000-000000000030', 'c19b0000-0000-4000-8000-000000000010', 'Hauptlager', 'storage'),
  ('c19b0000-0000-4000-8000-000000000032', 'c19b0000-0000-4000-8000-000000000011', 'Fremdlager', 'storage');
insert into public.jobs (id, organization_id, title, created_by)
values ('c19b0000-0000-4000-8000-000000000050', 'c19b0000-0000-4000-8000-000000000010', 'Bad Erdgeschoss',
  'c19b0000-0000-4000-8000-000000000001');

-- This assertion goes red on main before the migration exists.
do $$ begin
  if to_regprocedure('public.book_goods_receipt(uuid,uuid,uuid,uuid,jsonb,jsonb,timestamptz,text,text,text,uuid)') is null then
    raise exception 'a goods receipt must be booked through one database function';
  end if;
end $$;

create function pg_temp.refusal(command text) returns text language plpgsql as $$
begin execute command; return 'booked'; exception when others then return sqlerrm; end $$;

-- A job's order (fitting 12 Stück, pipe 2 Ringe = 100 m, an unmapped line) and a Lager's order (fitting 50 Stück).
do $$
declare
  org constant uuid := 'c19b0000-0000-4000-8000-000000000010';
  admin constant uuid := 'c19b0000-0000-4000-8000-000000000001';
begin
  perform public.create_purchase_order(org, admin, 'c19b0000-0000-4000-8000-0000000000a1',
    'c19b0000-0000-4000-8000-000000000060', 'c19b0000-0000-4000-8000-000000000050', null, null, 'bestellt',
    '4711-AB', 'Bad EG Lindenweg', jsonb_build_array(
      jsonb_build_object('itemId', 'c19b0000-0000-4000-8000-000000000020', 'quantity', 12,
        'unitText', 'Stück', 'unit', 'piece'),
      jsonb_build_object('supplierArticleNumber', 'NR-CU15', 'quantity', 2, 'unitText', 'Ring', 'unit', 'coil'),
      jsonb_build_object('supplierArticleNumber', 'NR-UNBEKANNT', 'shortText', 'Sonderteil', 'quantity', 1,
        'unitText', 'Kolli')));
  perform public.create_purchase_order(org, admin, 'c19b0000-0000-4000-8000-0000000000a2',
    'c19b0000-0000-4000-8000-000000000060', null, null, 'c19b0000-0000-4000-8000-000000000030', 'bestellt',
    null, null, jsonb_build_array(jsonb_build_object('itemId', 'c19b0000-0000-4000-8000-000000000020',
      'quantity', 50, 'unitText', 'Stück', 'unit', 'piece')));
end $$;
create temporary table receipt_fixture on commit drop as
select
  (select id from public.inventory_purchase_orders where operation_id = 'c19b0000-0000-4000-8000-0000000000a1') as job_order,
  (select id from public.inventory_purchase_orders where operation_id = 'c19b0000-0000-4000-8000-0000000000a2') as lager_order,
  (select line.id from public.inventory_purchase_order_lines line join public.inventory_purchase_orders o on o.id = line.order_id
    where o.operation_id = 'c19b0000-0000-4000-8000-0000000000a1' and line.position = 1) as fitting_line,
  (select line.id from public.inventory_purchase_order_lines line join public.inventory_purchase_orders o on o.id = line.order_id
    where o.operation_id = 'c19b0000-0000-4000-8000-0000000000a1' and line.position = 2) as pipe_line,
  (select line.id from public.inventory_purchase_order_lines line join public.inventory_purchase_orders o on o.id = line.order_id
    where o.operation_id = 'c19b0000-0000-4000-8000-0000000000a1' and line.position = 3) as unmapped_line,
  (select line.id from public.inventory_purchase_order_lines line join public.inventory_purchase_orders o on o.id = line.order_id
    where o.operation_id = 'c19b0000-0000-4000-8000-0000000000a2') as lager_line;
create function pg_temp.fixture() returns receipt_fixture language sql as $$ select * from receipt_fixture $$;
create function pg_temp.stock(item uuid) returns numeric language sql as $$
  select coalesce(sum(quantity_on_hand), 0) from public.inventory_stock_levels
  where organization_id = 'c19b0000-0000-4000-8000-000000000010' and item_id = item $$;
create function pg_temp.material(order_line uuid) returns public.job_material_lines language sql as $$
  select * from public.job_material_lines where source_kind = 'purchase_order_line' and source_id = order_line $$;
-- Every line of the order with what it has received now, as a dialog opened now shows them.
create function pg_temp.shown(purchase_order uuid) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('orderLineId', id, 'receivedBaseQuantity', received_quantity_in_base_unit)
    order by position)
  from public.inventory_purchase_order_lines where order_id = purchase_order $$;

-- A Lager receipt raises stock in the order's Lager, names its order line, and completes the order.
do $$
declare
  org constant uuid := 'c19b0000-0000-4000-8000-000000000010';
  admin constant uuid := 'c19b0000-0000-4000-8000-000000000001';
  f receipt_fixture := pg_temp.fixture();
  lines constant jsonb := jsonb_build_array(jsonb_build_object('orderLineId', (pg_temp.fixture()).lager_line,
    'quantity', 50, 'unit', 'piece'));
  shown constant jsonb := pg_temp.shown((pg_temp.fixture()).lager_order);
  receipt uuid;
begin
  receipt := public.book_goods_receipt(org, admin, f.lager_order, 'c19b0000-0000-4000-8000-0000000000b1', lines,
    shown, '2037-03-02 09:30+01', 'LS-1001');
  if pg_temp.stock('c19b0000-0000-4000-8000-000000000020') is distinct from 50
    or not exists (
      select 1 from public.inventory_goods_receipt_lines receipt_line
      join public.inventory_movements movement on movement.id = receipt_line.movement_id
      where receipt_line.receipt_id = receipt and receipt_line.order_line_id = f.lager_line
        and movement.movement_type = 'stock_in' and movement.quantity_delta = 50
        and movement.location_id = 'c19b0000-0000-4000-8000-000000000030' and movement.reason = 'Wareneingang') then
    raise exception 'a Lager receipt must raise stock in the order''s Lager through a movement its receipt line names';
  end if;
  if (select state from public.inventory_purchase_orders where id = f.lager_order) is distinct from 'geliefert'
    or (select delivered_at from public.inventory_goods_receipts where id = receipt)
      is distinct from '2037-03-02 09:30+01'::timestamptz then
    raise exception 'a fully received order must be geliefert, and the receipt keeps the note''s date';
  end if;

  -- A repeat books once; the same operation id with other lines is refused.
  if public.book_goods_receipt(org, admin, f.lager_order, 'c19b0000-0000-4000-8000-0000000000b1', lines,
      shown, '2037-03-02 09:30+01', 'LS-1001') is distinct from receipt
    or pg_temp.stock('c19b0000-0000-4000-8000-000000000020') is distinct from 50
    or (select count(*) from public.inventory_goods_receipts where order_id = f.lager_order) is distinct from 1 then
    raise exception 'a repeated receipt must answer the first one and book nothing';
  end if;
  if pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, %L, %L, %L)', org, admin, f.lager_order,
      'c19b0000-0000-4000-8000-0000000000b1', jsonb_build_array(jsonb_build_object('orderLineId', f.lager_line,
        'quantity', 49, 'unit', 'piece')), shown)) is distinct from 'goods_receipt_idempotency_conflict' then
    raise exception 'a repeat with other lines must be refused';
  end if;
  if pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, %L, %L, %L, %L, %L)', org,
      'c19b0000-0000-4000-8000-000000000004', f.lager_order, 'c19b0000-0000-4000-8000-0000000000b1', lines, shown,
      '2037-03-02 09:30+01', 'LS-1001')) is distinct from 'goods_receipt_idempotency_conflict' then
    raise exception 'another person''s repeat under the operation id must be refused';
  end if;
  if pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))', org, admin,
      f.lager_order, lines)) is distinct from 'order_not_receivable' then
    raise exception 'a delivered order must take no further receipt';
  end if;
end $$;

-- A receipt books all its lines or none.
do $$
declare
  org constant uuid := 'c19b0000-0000-4000-8000-000000000010';
  admin constant uuid := 'c19b0000-0000-4000-8000-000000000001';
  f receipt_fixture := pg_temp.fixture();
  fitting_to_lager constant jsonb := jsonb_build_object('orderLineId', (pg_temp.fixture()).fitting_line,
    'quantity', 2, 'unit', 'piece', 'locationId', 'c19b0000-0000-4000-8000-000000000030');
  movements_before constant bigint := (select count(*) from public.inventory_movements
    where organization_id = 'c19b0000-0000-4000-8000-000000000010');
  outcome text;
begin
  outcome := pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))',
    org, admin, f.job_order, jsonb_build_array(fitting_to_lager,
      jsonb_build_object('orderLineId', f.pipe_line, 'quantity', 3, 'unit', 'coil'))));
  if outcome is distinct from 'receipt_exceeds_order' then
    raise exception 'three rings of two ordered must be refused: %', outcome;
  end if;
  if pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))',
      org, admin, f.job_order, jsonb_build_array(fitting_to_lager,
        jsonb_build_object('orderLineId', f.unmapped_line, 'quantity', 1, 'unit', 'piece'))))
      is distinct from 'order_line_unmapped' then
    raise exception 'a line without an article must be refused';
  end if;
  if pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))',
      org, admin, f.job_order, jsonb_build_array(fitting_to_lager,
        jsonb_build_object('supplierArticleNumber', 'NR-CU15', 'quantity', 1, 'unitText', 'Kolli'))))
      is distinct from 'receipt_unit_unknown' then
    raise exception 'a delivery note unit that maps to no code must be refused, never read as Stück';
  end if;
  if pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))',
      org, admin, f.job_order, jsonb_build_array(fitting_to_lager,
        jsonb_build_object('orderLineId', f.fitting_line, 'quantity', 1, 'unit', 'meter'))))
      is distinct from 'receipt_unit_mismatch' then
    raise exception 'a unit the line counts in neither way must be refused';
  end if;
  -- 7 and then 6 of the 12 open: the first entry has booked its stock when the second is refused.
  outcome := pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))',
    org, admin, f.job_order, jsonb_build_array(
      jsonb_set(fitting_to_lager, '{quantity}', '7'), jsonb_set(fitting_to_lager, '{quantity}', '6'))));
  if outcome is distinct from 'receipt_exceeds_order' then
    raise exception 'two entries of one line beyond what is open must be refused: %', outcome;
  end if;
  if (select count(*) from public.inventory_movements where organization_id = org) is distinct from movements_before
    or pg_temp.stock('c19b0000-0000-4000-8000-000000000020') is distinct from 50
    or exists (select 1 from public.inventory_goods_receipts where order_id = f.job_order)
    or (select state from public.inventory_purchase_orders where id = f.job_order) is distinct from 'bestellt'
    or exists (select 1 from public.inventory_purchase_order_lines
      where order_id = f.job_order and received_quantity_in_base_unit <> 0)
    or (pg_temp.material(f.fitting_line)).taken_quantity is distinct from 0 then
    raise exception 'a refused receipt must book none of its lines';
  end if;
end $$;

-- A Lager order keeps the unit its article had: after the office changed the unused article's unit, it books nothing.
do $$
declare
  org constant uuid := 'c19b0000-0000-4000-8000-000000000010';
  admin constant uuid := 'c19b0000-0000-4000-8000-000000000001';
  hose constant uuid := 'c19b0000-0000-4000-8000-000000000022';
  ordered uuid;
  outcome text;
begin
  ordered := public.create_purchase_order(org, admin, gen_random_uuid(), 'c19b0000-0000-4000-8000-000000000060',
    null, null, 'c19b0000-0000-4000-8000-000000000030', 'bestellt', null, null, jsonb_build_array(
      jsonb_build_object('itemId', hose, 'quantity', 10, 'unitText', 'm', 'unit', 'meter')));
  update public.inventory_items set unit = 'piece' where id = hose;
  outcome := pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))',
    org, admin, ordered, jsonb_build_array(jsonb_build_object('orderLineId',
      (select id from public.inventory_purchase_order_lines where order_id = ordered), 'quantity', 10,
      'unit', 'meter'))));
  if outcome is distinct from 'receipt_unit_changed' or pg_temp.stock(hose) is distinct from 0
    or (select state from public.inventory_purchase_orders where id = ordered) is distinct from 'bestellt' then
    raise exception '10 m ordered must not arrive as 10 Stück after the article''s unit changed: %', outcome;
  end if;
end $$;

-- Three packs that hold 2 m, delivered one at a time in the order's unit, arrive as exactly 2 m.
do $$
declare
  org constant uuid := 'c19b0000-0000-4000-8000-000000000010';
  admin constant uuid := 'c19b0000-0000-4000-8000-000000000001';
  tape constant uuid := 'c19b0000-0000-4000-8000-000000000023';
  ordered uuid;
  outcome text;
begin
  ordered := public.create_purchase_order(org, admin, gen_random_uuid(), 'c19b0000-0000-4000-8000-000000000060',
    null, null, 'c19b0000-0000-4000-8000-000000000030', 'bestellt', null, null, jsonb_build_array(
      jsonb_build_object('supplierArticleNumber', 'NR-DB15', 'quantity', 3, 'unitText', 'Pak', 'unit', 'package')));
  for pack in 1..3 loop
    outcome := pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))',
      org, admin, ordered, jsonb_build_array(jsonb_build_object('supplierArticleNumber', 'NR-DB15',
        'quantity', 1, 'unit', 'package'))));
    if outcome is distinct from 'booked' then
      raise exception 'pack % of 3 must arrive: %', pack, outcome;
    end if;
  end loop;
  if pg_temp.stock(tape) is distinct from 2
    or (select received_quantity_in_base_unit from public.inventory_purchase_order_lines where order_id = ordered)
      is distinct from 2
    or (select state from public.inventory_purchase_orders where id = ordered) is distinct from 'geliefert' then
    raise exception 'split deliveries in the order''s unit must add up to the ordered base quantity';
  end if;
  ordered := public.create_purchase_order(org, admin, gen_random_uuid(), 'c19b0000-0000-4000-8000-000000000060',
    null, null, 'c19b0000-0000-4000-8000-000000000030', 'bestellt', null, null, jsonb_build_array(
      jsonb_build_object('supplierArticleNumber', 'NR-DB15-R', 'quantity', 1, 'unitText', 'Rolle', 'unit', 'roll')));
  outcome := pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))',
    org, admin, ordered, jsonb_build_array(jsonb_build_object('supplierArticleNumber', 'NR-DB15-R',
      'quantity', 1.001, 'unit', 'roll'))));
  if outcome is distinct from 'receipt_exceeds_order' then
    raise exception '1.001 rolls of 1 ordered must be refused, though 0.1001 m rounds to the ordered 0.1 m: %', outcome;
  end if;
end $$;

-- Straight onto the job: the line counts it as taken without a Lager, and releases what it then holds too much.
do $$
declare
  org constant uuid := 'c19b0000-0000-4000-8000-000000000010';
  admin constant uuid := 'c19b0000-0000-4000-8000-000000000001';
  f receipt_fixture := pg_temp.fixture();
  fitting public.job_material_lines := pg_temp.material((pg_temp.fixture()).fitting_line);
  before_receipt public.job_material_lines := pg_temp.material((pg_temp.fixture()).fitting_line);
  movements_before bigint := (select count(*) from public.inventory_movements
    where organization_id = 'c19b0000-0000-4000-8000-000000000010');
begin
  perform public.set_job_material_reservation(org, admin, fitting.id, 'c19b0000-0000-4000-8000-000000000020',
    'c19b0000-0000-4000-8000-000000000030', 5);
  perform public.book_goods_receipt(org, admin, f.job_order, gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('orderLineId', f.fitting_line, 'quantity', 9, 'unit', 'piece')),
    pg_temp.shown(f.job_order));
  fitting := pg_temp.material(f.fitting_line);
  if fitting.taken_quantity is distinct from 9 or fitting.status is distinct from 'partially_taken'
    or pg_temp.stock('c19b0000-0000-4000-8000-000000000020') is distinct from 50
    or (select count(*) from public.inventory_movements where organization_id = org) is distinct from movements_before then
    raise exception 'a receipt onto the job must count as taken on its line and change no Lager';
  end if;
  if (select quantity from public.inventory_reservations where job_material_line_id = fitting.id) is distinct from 3
    or not exists (select 1 from public.inventory_reservation_events
      where job_material_line_id = fitting.id and kind = 'released' and quantity_delta = -2 and actor_id = admin) then
    raise exception 'a line must keep no more reserved than it still needs, released by the receipt''s actor';
  end if;
  if fitting.is_billable is distinct from before_receipt.is_billable
    or fitting.billable_quantity is distinct from before_receipt.billable_quantity then
    raise exception 'a receipt must leave the billing review''s fields to E2a';
  end if;

  -- The rest into the Lager: stock rises, the reservation stays, and the line is in full.
  perform public.book_goods_receipt(org, admin, f.job_order, gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('orderLineId', f.fitting_line, 'quantity', 3, 'unit', 'piece',
      'locationId', 'c19b0000-0000-4000-8000-000000000030')), pg_temp.shown(f.job_order));
  if pg_temp.stock('c19b0000-0000-4000-8000-000000000020') is distinct from 53
    or (select quantity from public.inventory_reservations where job_material_line_id = fitting.id) is distinct from 3
    or (select received_quantity_in_base_unit from public.inventory_purchase_order_lines where id = f.fitting_line) is distinct from 12
    or (select state from public.inventory_purchase_orders where id = f.job_order) is distinct from 'teilweise_geliefert' then
    raise exception 'a Lager receipt must raise stock and change no reservation';
  end if;
  if pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))',
      org, admin, f.job_order, jsonb_build_array(jsonb_build_object('orderLineId', f.fitting_line,
        'quantity', 0.001, 'unit', 'piece')))) is distinct from 'receipt_exceeds_order' then
    raise exception 'more than ordered must be refused';
  end if;
end $$;

-- A receipt answers the lines the office was shown: a line that received since, a booked line
-- it was not shown, or a line of another order is refused, and nothing is booked.
do $$
declare
  org constant uuid := 'c19b0000-0000-4000-8000-000000000010';
  admin constant uuid := 'c19b0000-0000-4000-8000-000000000001';
  f receipt_fixture := pg_temp.fixture();
  one_meter constant jsonb := jsonb_build_array(jsonb_build_object('orderLineId', (pg_temp.fixture()).pipe_line,
    'quantity', 1, 'unit', 'meter', 'locationId', 'c19b0000-0000-4000-8000-000000000030'));
  received_before constant numeric := (select received_quantity_in_base_unit
    from public.inventory_purchase_order_lines where id = (pg_temp.fixture()).pipe_line);
  premise jsonb;
begin
  if pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, %L)',
      org, admin, f.job_order, one_meter,
      jsonb_build_array(jsonb_build_object('orderLineId', '{bad}', 'receivedBaseQuantity', 0))))
      is distinct from 'invalid_input' then
    raise exception 'a shown line without an id must be refused as input';
  end if;
  -- An id in capitals names the same line; the booking is rolled back here.
  begin
    perform public.book_goods_receipt(org, admin, f.job_order, gen_random_uuid(), one_meter,
      jsonb_build_array(jsonb_build_object('orderLineId', upper(f.pipe_line::text),
        'receivedBaseQuantity', received_before)));
    raise exception 'booked_in_capitals';
  exception when raise_exception then
    if sqlerrm is distinct from 'booked_in_capitals' then
      raise exception 'a shown id in capitals must name its line: %', sqlerrm;
    end if;
  end;
  foreach premise in array array[
    jsonb_build_array(jsonb_build_object('orderLineId', f.pipe_line, 'receivedBaseQuantity', received_before + 1)),
    jsonb_build_array(jsonb_build_object('orderLineId', f.fitting_line, 'receivedBaseQuantity', 12)),
    pg_temp.shown(f.job_order)
      || jsonb_build_array(jsonb_build_object('orderLineId', f.lager_line, 'receivedBaseQuantity', 50))
  ] loop
    if pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, %L)',
        org, admin, f.job_order, one_meter, premise)) is distinct from 'receipt_order_changed' then
      raise exception 'a receipt against other lines than those shown must be refused: %', premise;
    end if;
  end loop;
  if (select received_quantity_in_base_unit from public.inventory_purchase_order_lines where id = f.pipe_line)
    is distinct from received_before then
    raise exception 'a refused receipt must book nothing';
  end if;
end $$;

-- A ring onto the job by the note's article number: use and return then follow as after a take.
do $$
declare
  org constant uuid := 'c19b0000-0000-4000-8000-000000000010';
  admin constant uuid := 'c19b0000-0000-4000-8000-000000000001';
  f receipt_fixture := pg_temp.fixture();
  pipe uuid := (pg_temp.material((pg_temp.fixture()).pipe_line)).id;
begin
  perform public.book_goods_receipt(org, admin, f.job_order, gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('supplierArticleNumber', 'NR-CU15', 'quantity', 1, 'unit', 'coil',
      'unitText', 'RI')), pg_temp.shown(f.job_order), null, 'LS-1002', E'\tbad eg \t LINDENWEG\n');
  if (pg_temp.material(f.pipe_line)).taken_quantity is distinct from 50
    or pg_temp.stock('c19b0000-0000-4000-8000-000000000021') is distinct from 0
    or exists (select 1 from public.inventory_movements where item_id = 'c19b0000-0000-4000-8000-000000000021') then
    raise exception 'a ring onto the job must count 50 m taken and touch no Lager';
  end if;
  perform public.record_job_material_use(org, admin, pipe, 20);
  perform public.record_inventory_movement(org, admin, 'c19b0000-0000-4000-8000-000000000021',
    'c19b0000-0000-4000-8000-000000000030', 'job_return', 10, 'c19b0000-0000-4000-8000-000000000050', null, pipe);
  if pg_temp.stock('c19b0000-0000-4000-8000-000000000021') is distinct from 10
    or (pg_temp.material(f.pipe_line)).returned_quantity is distinct from 10
    or (pg_temp.material(f.pipe_line)).used_quantity is distinct from 20 then
    raise exception 'material received onto the job must be usable and returnable to a Lager';
  end if;
  if pg_temp.refusal(format('select public.record_inventory_movement(%L, %L, %L, %L, %L, 21, %L, null, %L)',
      org, admin, 'c19b0000-0000-4000-8000-000000000021', 'c19b0000-0000-4000-8000-000000000030', 'job_return',
      'c19b0000-0000-4000-8000-000000000050', pipe)) is distinct from 'return_exceeds_taken' then
    raise exception 'a return must stay capped at what arrived on the job';
  end if;
  if pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L), null, null, %5$L)',
      org, admin, f.job_order, jsonb_build_array(jsonb_build_object('orderLineId', f.pipe_line,
        'quantity', 1, 'unit', 'meter')), 'Bad OG')) is distinct from 'receipt_kommission_mismatch' then
    raise exception 'a delivery note for another Kommission must be refused';
  end if;
end $$;

-- A read delivery note books once per source, also under another operation id.
do $$
declare
  org constant uuid := 'c19b0000-0000-4000-8000-000000000010';
  admin constant uuid := 'c19b0000-0000-4000-8000-000000000001';
  f receipt_fixture := pg_temp.fixture();
  note constant uuid := 'c19b0000-0000-4000-8000-0000000000c1';
  lines constant jsonb := jsonb_build_array(jsonb_build_object('orderLineId', (pg_temp.fixture()).pipe_line,
    'quantity', 5, 'unit', 'meter', 'locationId', 'c19b0000-0000-4000-8000-000000000030'));
  shown constant jsonb := pg_temp.shown((pg_temp.fixture()).job_order);
  receipt uuid;
begin
  receipt := public.book_goods_receipt(org, admin, f.job_order, gen_random_uuid(), lines, shown, null, null, null,
    'lieferschein', note);
  if public.book_goods_receipt(org, admin, f.job_order, gen_random_uuid(), lines, shown, null, null, null,
      'lieferschein', note) is distinct from receipt
    or pg_temp.stock('c19b0000-0000-4000-8000-000000000021') is distinct from 15 then
    raise exception 'the same delivery note must book once';
  end if;
  if pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L), null, null, null, %5$L, %6$L)',
      org, admin, f.job_order, jsonb_build_array(jsonb_build_object('orderLineId', f.pipe_line, 'quantity', 6,
        'unit', 'meter', 'locationId', 'c19b0000-0000-4000-8000-000000000030')), 'lieferschein', note))
      is distinct from 'goods_receipt_source_conflict' then
    raise exception 'the same delivery note with other lines must be refused';
  end if;
end $$;

-- A project whose every job is cancelled is cancelled without an override: nothing goes straight
-- onto it, a Lager still takes the delivery, and an active job opens it again.
do $$
declare
  org constant uuid := 'c19b0000-0000-4000-8000-000000000010';
  admin constant uuid := 'c19b0000-0000-4000-8000-000000000001';
  project constant uuid := 'c19b0000-0000-4000-8000-000000000070';
  fitting constant jsonb := jsonb_build_object('itemId', 'c19b0000-0000-4000-8000-000000000020', 'quantity', 2,
    'unitText', 'Stück', 'unit', 'piece');
  ordered uuid;
  line uuid;
  outcome text;
begin
  insert into public.projects (id, organization_id, name, project_number, created_by)
  values (project, org, 'Sanierung Lindenweg', 'P-C19B-1', admin);
  insert into public.jobs (id, organization_id, title, project_id, created_by)
  values ('c19b0000-0000-4000-8000-000000000071', org, 'Bad Dachgeschoss', project, admin);
  ordered := public.create_purchase_order(org, admin, gen_random_uuid(), 'c19b0000-0000-4000-8000-000000000060',
    null, project, null, 'bestellt', null, null, jsonb_build_array(fitting));
  line := (select id from public.inventory_purchase_order_lines where order_id = ordered);
  perform set_config('app.work_execution_write', 'true', true);
  update public.jobs set execution_state = 'cancelled' where id = 'c19b0000-0000-4000-8000-000000000071';
  outcome := pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))',
    org, admin, ordered, jsonb_build_array(jsonb_build_object('orderLineId', line, 'quantity', 1, 'unit', 'piece'))));
  if outcome is distinct from 'work_cancelled' then
    raise exception 'a receipt straight onto a project whose jobs are all cancelled must be refused: %', outcome;
  end if;
  outcome := pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))',
    org, admin, ordered, jsonb_build_array(jsonb_build_object('orderLineId', line, 'quantity', 1, 'unit', 'piece',
      'locationId', 'c19b0000-0000-4000-8000-000000000030'))));
  if outcome is distinct from 'booked' then
    raise exception 'a Lager must still take the delivery of cancelled work: %', outcome;
  end if;
  insert into public.jobs (id, organization_id, title, project_id, created_by)
  values ('c19b0000-0000-4000-8000-000000000072', org, 'Bad Keller', project, admin);
  outcome := pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))',
    org, admin, ordered, jsonb_build_array(jsonb_build_object('orderLineId', line, 'quantity', 1, 'unit', 'piece'))));
  if outcome is distinct from 'booked' then
    raise exception 'a project with an active job must take a receipt straight onto it: %', outcome;
  end if;
end $$;

-- Lower roles, foreign ids and closed orders are refused.
do $$
declare
  org constant uuid := 'c19b0000-0000-4000-8000-000000000010';
  admin constant uuid := 'c19b0000-0000-4000-8000-000000000001';
  f receipt_fixture := pg_temp.fixture();
  one_meter constant jsonb := jsonb_build_array(jsonb_build_object('orderLineId', (pg_temp.fixture()).pipe_line,
    'quantity', 1, 'unit', 'meter', 'locationId', 'c19b0000-0000-4000-8000-000000000030'));
  receipts_before bigint := (select count(*) from public.inventory_goods_receipts
    where organization_id = 'c19b0000-0000-4000-8000-000000000010');
  cancelled uuid;
  outcome text;
begin
  outcome := pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))',
    org, 'c19b0000-0000-4000-8000-000000000002', f.job_order, one_meter));
  if outcome is distinct from 'not_authorized' then
    raise exception 'an employee must not book a receipt: %', outcome;
  end if;
  outcome := pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))',
    'c19b0000-0000-4000-8000-000000000011', 'c19b0000-0000-4000-8000-000000000003', f.job_order, one_meter));
  if outcome is distinct from 'order_not_found' then
    raise exception 'another organization must not reach the order: %', outcome;
  end if;
  outcome := pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))',
    'c19b0000-0000-4000-8000-000000000011', admin, f.job_order, one_meter));
  if outcome is distinct from 'not_authorized' then
    raise exception 'a foreign organization id must be refused for a non-member: %', outcome;
  end if;
  outcome := pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))',
    org, admin, f.job_order, jsonb_build_array(jsonb_build_object('orderLineId', f.pipe_line, 'quantity', 1,
      'unit', 'meter', 'locationId', 'c19b0000-0000-4000-8000-000000000032'))));
  if outcome is distinct from 'location_not_found' then
    raise exception 'a foreign Lager must be refused: %', outcome;
  end if;
  outcome := pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))',
    org, admin, f.job_order, jsonb_build_array(jsonb_build_object('orderLineId', f.lager_line, 'quantity', 1,
      'unit', 'piece'))));
  if outcome is distinct from 'order_line_not_found' then
    raise exception 'another order''s line must be refused: %', outcome;
  end if;
  cancelled := public.create_purchase_order(org, admin, gen_random_uuid(), 'c19b0000-0000-4000-8000-000000000060',
    null, null, 'c19b0000-0000-4000-8000-000000000030', 'bestellt', null, null, jsonb_build_array(
      jsonb_build_object('itemId', 'c19b0000-0000-4000-8000-000000000020', 'quantity', 1, 'unitText', 'Stück',
        'unit', 'piece')));
  perform public.cancel_purchase_order(org, admin, cancelled);
  outcome := pg_temp.refusal(format('select public.book_goods_receipt(%L, %L, %L, gen_random_uuid(), %L, pg_temp.shown(%3$L))',
    org, admin, cancelled, jsonb_build_array(jsonb_build_object('supplierArticleNumber', 'NR-NONE',
      'quantity', 1, 'unit', 'piece'))));
  if outcome is distinct from 'order_not_receivable' then
    raise exception 'a cancelled order must take no receipt: %', outcome;
  end if;
  if (select count(*) from public.inventory_goods_receipts where organization_id = org)
      is distinct from receipts_before then
    raise exception 'a refused receipt must leave nothing behind';
  end if;
  -- A received order is no longer cancelled.
  if pg_temp.refusal(format('select public.cancel_purchase_order(%L, %L, %L)', org, admin, f.job_order))
      is distinct from 'order_not_cancellable' then
    raise exception 'an order with a receipt must not be cancelled';
  end if;
end $$;

-- Every writer keeps a line at or below what was ordered, and the receipts are a ledger.
do $$
declare
  f receipt_fixture := pg_temp.fixture();
begin
  if pg_temp.refusal(format('update public.inventory_purchase_order_lines set received_quantity_in_base_unit = 13
      where id = %L', f.fitting_line)) is distinct from 'receipt_exceeds_order' then
    raise exception 'an order line must refuse more received than ordered for every writer';
  end if;
  if pg_temp.refusal(format('insert into public.inventory_purchase_order_lines (organization_id, order_id,
      position, item_id, short_text, quantity, unit_text, unit, quantity_in_base_unit, base_unit,
      received_quantity_in_base_unit)
      select organization_id, order_id, 99, item_id, short_text, quantity, unit_text, unit, quantity_in_base_unit,
        base_unit, quantity_in_base_unit + 1
      from public.inventory_purchase_order_lines where id = %L', f.fitting_line)) is distinct from 'receipt_exceeds_order' then
    raise exception 'an order line must not be written with more received than ordered';
  end if;
  if pg_temp.refusal(format('update public.inventory_goods_receipts set kommission = %L where order_id = %L',
      'Bad OG', f.job_order)) is distinct from 'inventory_ledger_append_only'
    or pg_temp.refusal(format('delete from public.inventory_goods_receipt_lines where order_line_id = %L',
      f.fitting_line)) is distinct from 'inventory_ledger_append_only' then
    raise exception 'a booked receipt must never change';
  end if;
  if pg_temp.refusal(format('insert into public.inventory_goods_receipt_lines (organization_id, receipt_id,
      order_line_id, position, quantity, unit, quantity_in_base_unit, location_id, movement_id)
      select organization_id, receipt_id, %L, 99, 1, %L, 1, location_id, movement_id
      from public.inventory_goods_receipt_lines where order_line_id = %L limit 1',
      f.lager_line, 'piece', f.fitting_line)) is distinct from 'order_line_not_found' then
    raise exception 'a receipt line must name a line of its own receipt''s order';
  end if;
end $$;

-- The organization's teardown takes its receipts.
do $$ begin
  perform set_config('app.deleting_organization_ids', 'c19b0000-0000-4000-8000-000000000010', true);
  delete from public.organizations where id = 'c19b0000-0000-4000-8000-000000000010';
  if exists (select 1 from public.inventory_goods_receipts where organization_id = 'c19b0000-0000-4000-8000-000000000010') then
    raise exception 'the organization''s teardown must take its receipts';
  end if;
end $$;

-- No client role reads a receipt or books one.
set local role authenticated;
do $$ begin
  perform 1 from public.inventory_goods_receipts;
  raise exception 'authenticated must not read receipts';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform 1 from public.inventory_goods_receipt_lines;
  raise exception 'authenticated must not read receipt lines';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform public.book_goods_receipt(gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), '[]', '[]');
  raise exception 'authenticated must not book a receipt';
exception when insufficient_privilege then null;
end $$;
reset role;

rollback;
