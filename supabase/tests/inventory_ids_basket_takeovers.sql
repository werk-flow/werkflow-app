-- The office takes a received IDS basket over as an order, or discards it
-- (werk-flow/werkflow-planning#944, migration 20271204110008_take_over_ids_baskets.sql):
-- take_over_ids_basket builds the order from the stored lines and one decision
-- per position whatever else the caller sends, answers the first order on a
-- repeat, plans only lines with an article, and refuses a foreign or employee
-- caller, a closed basket, a cancelled target and a unit mismatch while the
-- basket stays empfangen. discard_ids_basket closes a received basket. Client
-- roles run neither function. Made-up organizations, wholesaler and articles.
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('c20c0000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'basket-admin@example.test', '', now(), '{}', '{}', now(), now()),
('c20c0000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'basket-buero@example.test', '', now(), '{}', '{}', now(), now()),
('c20c0000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'basket-employee@example.test', '', now(), '{}', '{}', now(), now()),
('c20c0000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'basket-outsider@example.test', '', now(), '{}', '{}', now(), now());

-- 10 is ours, 11 the foreign organization, whose Admin is the outsider.
insert into public.organizations (id, name, admin_id, unique_code) values
('c20c0000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH',
 'c20c0000-0000-4000-8000-000000000001', 'IDSTKO01'),
('c20c0000-0000-4000-8000-000000000011', 'Fremde Haustechnik',
 'c20c0000-0000-4000-8000-000000000004', 'IDSTKO02');
insert into public.organization_members (organization_id, user_id, role) values
('c20c0000-0000-4000-8000-000000000010', 'c20c0000-0000-4000-8000-000000000002', 'buero'),
('c20c0000-0000-4000-8000-000000000010', 'c20c0000-0000-4000-8000-000000000003', 'employee');

insert into public.inventory_suppliers (id, organization_id, name) values
('c20c0000-0000-4000-8000-000000000030', 'c20c0000-0000-4000-8000-000000000010', 'Großhandel Nordrohr'),
('c20c0000-0000-4000-8000-000000000032', 'c20c0000-0000-4000-8000-000000000011', 'Großhandel Nordrohr');
insert into public.inventory_items (id, organization_id, name, item_type, unit) values
('c20c0000-0000-4000-8000-000000000020', 'c20c0000-0000-4000-8000-000000000010',
 'Kupferrohr 15 mm', 'material', 'meter'),
('c20c0000-0000-4000-8000-000000000021', 'c20c0000-0000-4000-8000-000000000010',
 'Rohrschelle 15 mm', 'material', 'piece'),
('c20c0000-0000-4000-8000-000000000022', 'c20c0000-0000-4000-8000-000000000011',
 'Fremdes Ventil', 'material', 'piece');
-- 23 was archived after the office opened the basket.
insert into public.inventory_items (id, organization_id, name, item_type, unit, is_active) values
('c20c0000-0000-4000-8000-000000000023', 'c20c0000-0000-4000-8000-000000000010',
 'Altes Kupferrohr', 'material', 'meter', false);
-- NR-1001 is the pipe's reference at Nordrohr, in its base unit.
insert into public.inventory_item_suppliers (organization_id, item_id, supplier_id, supplier_article_number)
values ('c20c0000-0000-4000-8000-000000000010', 'c20c0000-0000-4000-8000-000000000020',
  'c20c0000-0000-4000-8000-000000000030', 'NR-1001');
insert into public.inventory_item_barcodes (organization_id, item_id, barcode_value, barcode_type, is_primary)
values ('c20c0000-0000-4000-8000-000000000010', 'c20c0000-0000-4000-8000-000000000021',
  '4012345678901', 'unknown', true);
insert into public.inventory_supplier_catalog_imports (id, organization_id, supplier_id, status, file_names,
  content_hash, created_by, confirmed_at)
values ('c20c0000-0000-4000-8000-000000000070', 'c20c0000-0000-4000-8000-000000000010',
  'c20c0000-0000-4000-8000-000000000030', 'confirmed', array['lieferung'], repeat('c', 64),
  'c20c0000-0000-4000-8000-000000000001', now());
insert into public.inventory_supplier_catalog_articles (id, organization_id, supplier_id, article_number, name,
  name_addition, unit, unit_text, price_quantity, price_kind, price_cents, import_id)
values ('c20c0000-0000-4000-8000-000000000071', 'c20c0000-0000-4000-8000-000000000010',
  'c20c0000-0000-4000-8000-000000000030', 'NR-3003', 'Kugelhahn 22 mm', '', 'piece', 'Stück', 1, 'net', 1290,
  'c20c0000-0000-4000-8000-000000000070');

-- 50 runs, 51 is cancelled, 52 is the foreign organization's.
insert into public.jobs (id, organization_id, title, created_by, project_id) values
('c20c0000-0000-4000-8000-000000000050', 'c20c0000-0000-4000-8000-000000000010',
 'Heizraum Sonnenberg', 'c20c0000-0000-4000-8000-000000000001', null),
('c20c0000-0000-4000-8000-000000000051', 'c20c0000-0000-4000-8000-000000000010',
 'Abgebrochener Auftrag', 'c20c0000-0000-4000-8000-000000000001', null),
('c20c0000-0000-4000-8000-000000000052', 'c20c0000-0000-4000-8000-000000000011',
 'Fremder Auftrag', 'c20c0000-0000-4000-8000-000000000004', null);
select set_config('app.work_execution_write', 'true', true);
update public.jobs set execution_state = 'cancelled' where id = 'c20c0000-0000-4000-8000-000000000051';

-- One received basket as receive_ids_basket stores it, with only what each case changes.
create function pg_temp.basket(
  basket uuid, job uuid, lines jsonb, return_kind text default 'bestellt', state text default 'empfangen',
  organization uuid default 'c20c0000-0000-4000-8000-000000000010',
  supplier uuid default 'c20c0000-0000-4000-8000-000000000030'
) returns void language sql as $$
  insert into public.inventory_ids_baskets (id, organization_id, wholesaler_key, supplier_id, job_id,
    opened_by, token_hash, expires_at, state, received_at, return_kind, return_flag_missing, header, lines,
    line_count, failure)
  values (basket, organization, 'nordrohr', supplier, job, 'c20c0000-0000-4000-8000-000000000001',
    encode(pg_catalog.sha256(convert_to(basket::text, 'UTF8')), 'hex'), now() + interval '45 minutes',
    state, now(),
    case when state = 'fehlgeschlagen' then null else return_kind end,
    case when state = 'fehlgeschlagen' then null else return_kind = 'warenkorb' end,
    case when state = 'fehlgeschlagen' then null
      else '{"supplierOrderNumber":"AB-4711","kommission":"Bad Lindenweg"}'::jsonb end,
    case when state = 'fehlgeschlagen' then null else lines end,
    case when state = 'fehlgeschlagen' then null else jsonb_array_length(lines) end,
    case when state = 'fehlgeschlagen' then 'unlesbar' end);
$$;

-- One stored line, with only what each case changes.
create function pg_temp.line(
  article_number text, quantity text, unit_code text, extra jsonb default '{}'
) returns jsonb language sql as $$
  select jsonb_build_object('kind', 'normal', 'articleNumber', article_number, 'gtin', null,
    'quantity', quantity, 'unitCode', unit_code, 'shortText', null, 'netPrice', null, 'priceBasis', null,
    'notice', null, 'errorCode', null, 'errorText', null, 'technicalClarification', false,
    'hasRawMaterialSurcharge', false) || extra;
$$;

create function pg_temp.units() returns jsonb language sql as $$
  select '{"PCE":{"unit":"piece","label":"Stück"},"MTR":{"unit":"meter","label":"Meter"},"DZN":{"unit":null,"label":"Dutzend"}}'::jsonb;
$$;

-- The message a statement raises with its detail, or null when it succeeds.
create function pg_temp.refusal(statement text) returns text language plpgsql as $$
declare
  v_detail text;
begin
  execute statement;
  return null;
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  return sqlerrm || coalesce(':' || nullif(v_detail, ''), '');
end;
$$;

-- A takeover as the given actor of the given organization.
create function pg_temp.take_over(
  basket uuid, decisions jsonb, actor uuid default 'c20c0000-0000-4000-8000-000000000002',
  organization uuid default 'c20c0000-0000-4000-8000-000000000010', reading text default 'line_total'
) returns text language sql as $$
  select pg_temp.refusal(format('select public.take_over_ids_basket(%L, %L, %L, %L, %L, %L)',
    organization, actor, basket, decisions, pg_temp.units(), reading));
$$;

-- Whether the basket exists and is still received, with no order under its id.
create function pg_temp.still_received(basket uuid) returns boolean language sql as $$
  select coalesce((select state from public.inventory_ids_baskets where id = basket) = 'empfangen', false)
    and not exists (select 1 from public.inventory_purchase_orders where operation_id = basket);
$$;

-- Client roles run neither function; service_role runs both.
do $$
declare
  api_role text;
  v_function text;
begin
  foreach v_function in array array[
    'public.take_over_ids_basket(uuid, uuid, uuid, jsonb, jsonb, text)',
    'public.discard_ids_basket(uuid, uuid, uuid)'
  ] loop
    foreach api_role in array array['anon', 'authenticated'] loop
      if has_function_privilege(api_role, v_function, 'execute') then
        raise exception '% may execute %', api_role, v_function;
      end if;
    end loop;
    if not has_function_privilege('service_role', v_function, 'execute') then
      raise exception 'service_role may not execute %', v_function;
    end if;
  end loop;
end;
$$;

select pg_temp.basket('c20c0000-0000-4000-8000-000000000080', 'c20c0000-0000-4000-8000-000000000050',
  jsonb_build_array(
    pg_temp.line('NR-1001', '50', 'MTR', '{"shortText":"Kupferrohr 15 mm","netPrice":"522","priceBasis":"1000"}'),
    pg_temp.line('NR-2002', '2', 'PCE', '{"gtin":"4012345678901","netPrice":"0.05"}'),
    pg_temp.line('NR-3003', '2', 'PCE'),
    pg_temp.line('NR-4004', '1', 'DZN', '{"shortText":"Dichtungen"}'),
    pg_temp.line('NR-5005', '3', 'PCE', '{"errorCode":"17","shortText":"Unbekannt"}')
  ));

-- The order comes from the stored lines: what the caller adds to a decision is never read.
do $$
declare
  org constant uuid := 'c20c0000-0000-4000-8000-000000000010';
  buero constant uuid := 'c20c0000-0000-4000-8000-000000000002';
  basket constant uuid := 'c20c0000-0000-4000-8000-000000000080';
  decisions constant jsonb := jsonb_build_array(
    jsonb_build_object('position', 1, 'choice', 'reference', 'quantity', 999, 'priceCents', 1,
      'supplierArticleNumber', 'FALSCH', 'organizationId', 'c20c0000-0000-4000-8000-000000000011'),
    -- An id in upper case is the same uuid, as the action's schema accepts it.
    jsonb_build_object('position', 2, 'choice', 'gtin', 'itemId', 'C20C0000-0000-4000-8000-000000000021',
      'baseUnit', 'piece', 'unitText', 'Palette'),
    jsonb_build_object('position', 3, 'choice', 'catalog', 'catalogArticleId', 'C20C0000-0000-4000-8000-000000000071'),
    jsonb_build_object('position', 4, 'choice', 'without_article', 'jobId', 'c20c0000-0000-4000-8000-000000000052'),
    jsonb_build_object('position', 5, 'choice', 'skip'));
  v_order uuid;
  v_repeat uuid;
  v_lines jsonb;
begin
  v_order := public.take_over_ids_basket(org, buero, basket, decisions, pg_temp.units(), 'line_total');
  if (select (state, supplier_order_number, kommission, job_id, operation_id, supplier_id, created_by)
      from public.inventory_purchase_orders where id = v_order)
    is distinct from ('bestellt'::text, 'AB-4711'::text, 'Bad Lindenweg'::text,
      'c20c0000-0000-4000-8000-000000000050'::uuid, basket, 'c20c0000-0000-4000-8000-000000000030'::uuid, buero) then
    raise exception 'a takeover must order from the basket''s supplier for its target, state and header, under its id';
  end if;
  select jsonb_agg(jsonb_build_array(line.supplier_article_number, line.quantity, line.unit_text, line.unit,
      line.price_cents, line.price_quantity, line.item_id is not null, line.quantity_in_base_unit)
      order by line.position)
    into v_lines from public.inventory_purchase_order_lines line where line.order_id = v_order;
  if v_lines is distinct from jsonb_build_array(
    jsonb_build_array('NR-1001', 50.000, 'Meter', 'meter', 1044000, 1000, true, 50.000),
    jsonb_build_array('NR-2002', 2.000, 'Stück', 'piece', 3, 1, true, 2.000),
    jsonb_build_array('NR-3003', 2.000, 'Stück', 'piece', null, 1, true, 2.000),
    jsonb_build_array('NR-4004', 1.000, 'Dutzend', null, null, 1, false, null)
  ) then
    raise exception 'the order lines must be the stored lines, the skipped one left out, got %', v_lines;
  end if;
  if (select short_text from public.inventory_purchase_order_lines where order_id = v_order and position = 4)
    is distinct from 'Dichtungen' then
    raise exception 'a line without an article must keep the shop''s short text';
  end if;
  if (select count(*) from public.job_material_lines
      where job_id = 'c20c0000-0000-4000-8000-000000000050' and source_kind = 'purchase_order_line') <> 3 then
    raise exception 'only the lines with an article must be planned on the job';
  end if;
  if (select (state, order_id, closed_by, closed_at is not null) from public.inventory_ids_baskets where id = basket)
    is distinct from ('uebernommen'::text, v_order, buero, true) then
    raise exception 'a taken-over basket must name its order and who closed it';
  end if;

  v_repeat := public.take_over_ids_basket(org, 'c20c0000-0000-4000-8000-000000000001', basket,
    jsonb_build_array(jsonb_build_object('position', 1, 'choice', 'skip')), pg_temp.units(), 'line_total');
  if v_repeat is distinct from v_order
    or (select count(*) from public.inventory_purchase_orders where organization_id = org) <> 1 then
    raise exception 'a repeated takeover must answer the first order and create nothing';
  end if;
end;
$$;

-- per_price_basis reads the net price per PriceBasis units; a missing return flag was stored as warenkorb.
select pg_temp.basket('c20c0000-0000-4000-8000-000000000081', 'c20c0000-0000-4000-8000-000000000050',
  jsonb_build_array(
    pg_temp.line('NR-1001', '7', 'MTR', '{"netPrice":"12.9","priceBasis":"10"}'),
    pg_temp.line('NR-1001', '7', 'MTR', '{"netPrice":"12.9","priceBasis":"5"}')
  ), 'warenkorb');
do $$
declare
  v_order uuid;
begin
  v_order := public.take_over_ids_basket('c20c0000-0000-4000-8000-000000000010',
    'c20c0000-0000-4000-8000-000000000001', 'c20c0000-0000-4000-8000-000000000081',
    '[{"position":1,"choice":"reference"},{"position":2,"choice":"reference"}]', pg_temp.units(), 'per_price_basis');
  if (select state from public.inventory_purchase_orders where id = v_order) is distinct from 'warenkorb' then
    raise exception 'a basket returned without an order must become a warenkorb order';
  end if;
  if (select jsonb_agg(jsonb_build_array(price_cents, price_quantity) order by position)
      from public.inventory_purchase_order_lines where order_id = v_order)
    is distinct from '[[1290, 10], [258, 1]]'::jsonb then
    raise exception 'a net price per basis must keep a basis that is a price quantity and divide down any other';
  end if;
end;
$$;

-- A net price below zero that the parser kept because it rounds to 0,0000, or a price past 2^53 - 1 cents,
-- leaves the line without a price, as the preview shows it (lib/ids/basket-price.test.ts).
select pg_temp.basket('c20c0000-0000-4000-8000-000000000082', 'c20c0000-0000-4000-8000-000000000050',
  jsonb_build_array(
    pg_temp.line('NR-1001', '0.001', 'MTR', '{"netPrice":"-0.00004","priceBasis":"1000"}'),
    pg_temp.line('NR-1001', '0.001', 'MTR', '{"netPrice":"99999999999999"}')
  ));
do $$
declare
  v_order uuid;
begin
  v_order := public.take_over_ids_basket('c20c0000-0000-4000-8000-000000000010',
    'c20c0000-0000-4000-8000-000000000001', 'c20c0000-0000-4000-8000-000000000082',
    '[{"position":1,"choice":"reference"},{"position":2,"choice":"reference"}]', pg_temp.units(), 'line_total');
  if (select jsonb_agg(price_cents order by position)
      from public.inventory_purchase_order_lines where order_id = v_order)
    is distinct from '[null, null]'::jsonb then
    raise exception 'a negative net price or a price past 2^53 - 1 cents must leave its line without a price';
  end if;
end;
$$;

select pg_temp.basket('c20c0000-0000-4000-8000-000000000083', 'c20c0000-0000-4000-8000-000000000050',
  jsonb_build_array(pg_temp.line('NR-9009', '1', 'PCE'), pg_temp.line('NR-1001', '4', 'PCE'),
    pg_temp.line('NR-4004', '1', 'DZN')));
select pg_temp.basket('c20c0000-0000-4000-8000-000000000084', 'c20c0000-0000-4000-8000-000000000052',
  jsonb_build_array(pg_temp.line('NR-1001', '1', 'MTR')), 'bestellt', 'empfangen',
  'c20c0000-0000-4000-8000-000000000011', 'c20c0000-0000-4000-8000-000000000032');
select pg_temp.basket('c20c0000-0000-4000-8000-000000000085', 'c20c0000-0000-4000-8000-000000000050',
  jsonb_build_array(pg_temp.line('NR-1001', '1', 'MTR')), 'bestellt', 'fehlgeschlagen');
select pg_temp.basket('c20c0000-0000-4000-8000-000000000087', 'c20c0000-0000-4000-8000-000000000051',
  jsonb_build_array(pg_temp.line('NR-1001', '1', 'MTR')));

-- Every refusal leaves the basket received, with no order.
do $$
declare
  basket constant uuid := 'c20c0000-0000-4000-8000-000000000083';
  v_refusal text;
begin
  v_refusal := pg_temp.take_over(basket,
    '[{"position":1,"choice":"skip"},{"position":2,"choice":"reference"},{"position":3,"choice":"skip"}]');
  if v_refusal is distinct from 'unit_changed:2' or not pg_temp.still_received(basket) then
    raise exception 'a reference article that does not count the line''s unit must refuse under the basket''s position, got %', v_refusal;
  end if;
  v_refusal := pg_temp.take_over(basket,
    '[{"position":1,"choice":"skip"},{"position":2,"choice":"item","itemId":"c20c0000-0000-4000-8000-000000000020"},{"position":3,"choice":"skip"}]');
  if v_refusal is distinct from 'unit_changed:2' or not pg_temp.still_received(basket) then
    raise exception 'a chosen article that does not count the line''s unit must refuse under the basket''s position, got %', v_refusal;
  end if;
  v_refusal := pg_temp.take_over(basket,
    '[{"position":1,"choice":"skip"},{"position":2,"choice":"skip"},{"position":3,"choice":"item","itemId":"c20c0000-0000-4000-8000-000000000021"}]');
  if v_refusal is distinct from 'unit_changed:3' or not pg_temp.still_received(basket) then
    raise exception 'a line whose unit code maps to no unit must refuse any article, got %', v_refusal;
  end if;
  v_refusal := pg_temp.take_over(basket,
    '[{"position":1,"choice":"skip"},{"position":2,"choice":"without_article"},{"position":3,"choice":"skip"}]');
  if v_refusal is distinct from 'reference_matches:2' or not pg_temp.still_received(basket) then
    raise exception 'a line a reference matches must not be taken over without its article, got %', v_refusal;
  end if;
  v_refusal := pg_temp.take_over(basket,
    '[{"position":1,"choice":"reference"},{"position":2,"choice":"skip"},{"position":3,"choice":"skip"}]');
  if v_refusal is distinct from 'item_not_found:1' or not pg_temp.still_received(basket) then
    raise exception 'a reference choice where no reference matches must refuse, got %', v_refusal;
  end if;
  v_refusal := pg_temp.take_over(basket,
    '[{"position":1,"choice":"item","itemId":"c20c0000-0000-4000-8000-000000000022"},{"position":2,"choice":"skip"},{"position":3,"choice":"skip"}]');
  if v_refusal is distinct from 'item_not_found:1' or not pg_temp.still_received(basket) then
    raise exception 'another organization''s article must be refused under the basket''s position, got %', v_refusal;
  end if;
  v_refusal := pg_temp.take_over(basket,
    '[{"position":1,"choice":"skip"},{"position":2,"choice":"item","itemId":"c20c0000-0000-4000-8000-000000000023"},{"position":3,"choice":"skip"}]');
  if v_refusal is distinct from 'item_not_found:2' or not pg_temp.still_received(basket) then
    raise exception 'an article archived since the page loaded must refuse under the basket''s position, got %', v_refusal;
  end if;
  v_refusal := pg_temp.take_over(basket,
    '[{"position":1,"choice":"skip"},{"position":2,"choice":"catalog","catalogArticleId":"c20c0000-0000-4000-8000-000000000079"},{"position":3,"choice":"skip"}]');
  if v_refusal is distinct from 'catalog_article_not_found:2' or not pg_temp.still_received(basket) then
    raise exception 'a catalog row removed since the page loaded must refuse under the basket''s position, got %', v_refusal;
  end if;
  v_refusal := pg_temp.take_over(basket,
    '[{"position":1,"choice":"skip"},{"position":2,"choice":"skip"},{"position":3,"choice":"skip"}]');
  if v_refusal is distinct from 'nothing_to_take_over' or not pg_temp.still_received(basket) then
    raise exception 'a takeover with every line skipped must refuse, got %', v_refusal;
  end if;
  v_refusal := pg_temp.take_over(basket, '[{"position":1,"choice":"skip"},{"position":2,"choice":"skip"}]');
  if v_refusal is distinct from 'invalid_input' or not pg_temp.still_received(basket) then
    raise exception 'a takeover without a decision for every line must refuse, got %', v_refusal;
  end if;
  v_refusal := pg_temp.take_over(basket,
    '[{"position":1,"choice":"skip"},{"position":1,"choice":"skip"},{"position":3,"choice":"skip"}]');
  if v_refusal is distinct from 'invalid_input' or not pg_temp.still_received(basket) then
    raise exception 'a takeover with two decisions for one line must refuse, got %', v_refusal;
  end if;
  v_refusal := pg_temp.take_over(basket,
    '[{"position":1,"choice":"item"},{"position":2,"choice":"skip"},{"position":3,"choice":"skip"}]');
  if v_refusal is distinct from 'invalid_input' or not pg_temp.still_received(basket) then
    raise exception 'an article choice without an article must refuse, got %', v_refusal;
  end if;

  v_refusal := pg_temp.take_over(basket,
    '[{"position":1,"choice":"skip"},{"position":2,"choice":"skip"},{"position":3,"choice":"without_article"}]',
    'c20c0000-0000-4000-8000-000000000003');
  if v_refusal is distinct from 'not_authorized' or not pg_temp.still_received(basket) then
    raise exception 'an employee must not take a basket over, got %', v_refusal;
  end if;
  v_refusal := pg_temp.take_over(basket,
    '[{"position":1,"choice":"skip"},{"position":2,"choice":"skip"},{"position":3,"choice":"without_article"}]',
    'c20c0000-0000-4000-8000-000000000004');
  if v_refusal is distinct from 'not_authorized' or not pg_temp.still_received(basket) then
    raise exception 'another organization''s Admin must not take a basket over, got %', v_refusal;
  end if;
  v_refusal := pg_temp.take_over('c20c0000-0000-4000-8000-000000000084',
    '[{"position":1,"choice":"skip"}]');
  if v_refusal is distinct from 'basket_not_found'
    or not pg_temp.still_received('c20c0000-0000-4000-8000-000000000084') then
    raise exception 'another organization''s basket must not be found, got %', v_refusal;
  end if;
  v_refusal := pg_temp.take_over('c20c0000-0000-4000-8000-000000000085', '[{"position":1,"choice":"reference"}]');
  if v_refusal is distinct from 'basket_closed' then
    raise exception 'a basket that never arrived must not be taken over, got %', v_refusal;
  end if;
  v_refusal := pg_temp.take_over('c20c0000-0000-4000-8000-000000000087', '[{"position":1,"choice":"reference"}]');
  if v_refusal is distinct from 'work_cancelled'
    or not pg_temp.still_received('c20c0000-0000-4000-8000-000000000087') then
    raise exception 'a basket for a cancelled job must be refused and stay received, got %', v_refusal;
  end if;
end;
$$;

-- „Verwerfen“ closes a received basket once; a closed basket takes neither again.
select pg_temp.basket('c20c0000-0000-4000-8000-000000000088', 'c20c0000-0000-4000-8000-000000000050',
  jsonb_build_array(pg_temp.line('NR-1001', '1', 'MTR')));
do $$
declare
  org constant uuid := 'c20c0000-0000-4000-8000-000000000010';
  basket constant uuid := 'c20c0000-0000-4000-8000-000000000088';
  v_refusal text;
begin
  v_refusal := pg_temp.refusal(format('select public.discard_ids_basket(%L, %L, %L)',
    org, 'c20c0000-0000-4000-8000-000000000003', basket));
  if v_refusal is distinct from 'not_authorized' or not pg_temp.still_received(basket) then
    raise exception 'an employee must not discard a basket, got %', v_refusal;
  end if;
  v_refusal := pg_temp.refusal(format('select public.discard_ids_basket(%L, %L, %L)',
    org, 'c20c0000-0000-4000-8000-000000000001', 'c20c0000-0000-4000-8000-000000000084'));
  if v_refusal is distinct from 'basket_not_found' then
    raise exception 'another organization''s basket must not be discarded, got %', v_refusal;
  end if;

  perform public.discard_ids_basket(org, 'c20c0000-0000-4000-8000-000000000002', basket);
  perform public.discard_ids_basket(org, 'c20c0000-0000-4000-8000-000000000001', basket);
  if (select (state, closed_by, order_id, lines is not null) from public.inventory_ids_baskets where id = basket)
    is distinct from ('verworfen'::text, 'c20c0000-0000-4000-8000-000000000002'::uuid, null::uuid, true) then
    raise exception 'a discarded basket must keep its lines and who discarded it first';
  end if;
  v_refusal := pg_temp.take_over(basket, '[{"position":1,"choice":"reference"}]');
  if v_refusal is distinct from 'basket_closed' then
    raise exception 'a discarded basket must not be taken over, got %', v_refusal;
  end if;
  v_refusal := pg_temp.refusal(format('select public.discard_ids_basket(%L, %L, %L)',
    org, 'c20c0000-0000-4000-8000-000000000001', 'c20c0000-0000-4000-8000-000000000080'));
  if v_refusal is distinct from 'basket_closed' then
    raise exception 'a taken-over basket must not be discarded, got %', v_refusal;
  end if;
end;
$$;

rollback;
