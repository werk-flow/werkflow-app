-- A supplier invoice beside its orders and goods receipts (werk-flow/werkflow-planning#1066): each line with
-- what was ordered, received and invoiced, and the orders the office links by hand. What it charges too much and the
-- orders to choose from are werk-flow/werkflow-planning#1333.
begin;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('10660000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'comparison-' || n || '@example.test', '', now(), '{}',
  '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now()
from generate_series(1, 4) n;
insert into public.organizations (id, name, admin_id, unique_code) values
  ('10660000-0000-4000-8000-000000000010', 'Heizung Nord', '10660000-0000-4000-8000-000000000001', 'VERGLEIA'),
  ('10660000-0000-4000-8000-000000000011', 'Heizung Süd', '10660000-0000-4000-8000-000000000004', 'VERGLEIB');
insert into public.organization_members (organization_id, user_id, role) values
  ('10660000-0000-4000-8000-000000000010', '10660000-0000-4000-8000-000000000002', 'buero'),
  ('10660000-0000-4000-8000-000000000010', '10660000-0000-4000-8000-000000000003', 'employee');
insert into public.inventory_suppliers (id, organization_id, name) values
  ('10660000-0000-4000-8000-000000000020', '10660000-0000-4000-8000-000000000010', 'Rohrhandel Muster'),
  ('10660000-0000-4000-8000-000000000021', '10660000-0000-4000-8000-000000000010', 'Fliesenhandel Beispiel'),
  ('10660000-0000-4000-8000-000000000022', '10660000-0000-4000-8000-000000000011', 'Rohrhandel Muster');
insert into public.inventory_locations (id, organization_id, name, location_type) values
  ('10660000-0000-4000-8000-000000000030', '10660000-0000-4000-8000-000000000010', 'Hauptlager', 'storage'),
  ('10660000-0000-4000-8000-000000000031', '10660000-0000-4000-8000-000000000011', 'Hauptlager', 'storage');
insert into public.inventory_items (id, organization_id, name, item_type, unit) values
  ('10660000-0000-4000-8000-000000000040', '10660000-0000-4000-8000-000000000010', 'Pressfitting', 'material', 'piece'),
  ('10660000-0000-4000-8000-000000000041', '10660000-0000-4000-8000-000000000010', 'Kupferrohr', 'material', 'meter'),
  ('10660000-0000-4000-8000-000000000042', '10660000-0000-4000-8000-000000000010', 'Dämmband', 'material', 'meter'),
  ('10660000-0000-4000-8000-000000000043', '10660000-0000-4000-8000-000000000010', 'Kabelkanal', 'material', 'meter');
-- One Ring of pipe holds 50 m. Three packs of tape hold 2 m, so one pack is no whole number of millimetres.
insert into public.inventory_item_suppliers (organization_id, item_id, supplier_id, supplier_article_number,
  purchase_unit, pack_quantity, base_quantity, is_preferred) values
  ('10660000-0000-4000-8000-000000000010', '10660000-0000-4000-8000-000000000040',
    '10660000-0000-4000-8000-000000000020', 'PF-15', null, 1, 1, true),
  ('10660000-0000-4000-8000-000000000010', '10660000-0000-4000-8000-000000000041',
    '10660000-0000-4000-8000-000000000020', 'CU-15', 'coil', 1, 50, true),
  ('10660000-0000-4000-8000-000000000010', '10660000-0000-4000-8000-000000000042',
    '10660000-0000-4000-8000-000000000020', 'DB-15', 'package', 3, 2, true),
  ('10660000-0000-4000-8000-000000000010', '10660000-0000-4000-8000-000000000043',
    '10660000-0000-4000-8000-000000000020', 'KK-12', 'package', 1, 12, true);
insert into public.documents (id, organization_id, storage_path, original_file_name, display_name, category,
  mime_type, size_bytes, uploaded_by)
select ('10660000-0000-4000-8000-000000000' || n)::uuid, '10660000-0000-4000-8000-000000000010',
  '10660000-0000-4000-8000-000000000010/' || n || '/beleg.pdf', 'beleg.pdf', 'Beleg ' || n, 'invoice',
  'application/pdf', 10, '10660000-0000-4000-8000-000000000002'
from generate_series(101, 199) n;
create temporary sequence next_document start 101;

create function pg_temp.refused(label text, statement text, expected text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlerrm is distinct from expected then
      raise exception '% raised % (%) instead of %', label, sqlerrm, sqlstate, expected;
    end if;
    return;
  end;
  raise exception '% succeeded', label;
end $$;

-- An order of the wholesaler for the Lager.
create function pg_temp.ordered(number text, lines jsonb, supplier text default '20', state text default 'bestellt')
returns uuid language sql as $$
  select public.create_purchase_order('10660000-0000-4000-8000-000000000010', '10660000-0000-4000-8000-000000000001',
    gen_random_uuid(), ('10660000-0000-4000-8000-0000000000' || supplier)::uuid, null, null,
    '10660000-0000-4000-8000-000000000030', state, number, null, lines);
$$;
create function pg_temp.fittings(quantity numeric, price integer default 1234, per integer default 100)
returns jsonb language sql as $$
  select jsonb_build_object('supplierArticleNumber', 'PF-15', 'quantity', quantity, 'unitText', 'Stück', 'unit', 'piece',
    'priceCents', price, 'priceQuantity', per);
$$;
create function pg_temp.receive(purchase uuid, article text, quantity numeric, unit text) returns uuid language sql as $$
  select public.book_goods_receipt('10660000-0000-4000-8000-000000000010', '10660000-0000-4000-8000-000000000001',
    purchase, gen_random_uuid(), jsonb_build_array(jsonb_build_object('supplierArticleNumber', article,
      'quantity', quantity, 'unit', unit)),
    (select jsonb_agg(jsonb_build_object('orderLineId', line.id, 'receivedBaseQuantity', line.received_quantity_in_base_unit)
      order by line.position) from public.inventory_purchase_order_lines line where line.order_id = purchase),
    '2026-03-02 09:30+01');
$$;
-- The schema of the registration is about to change, so the search path finds it.
create function pg_temp.bill(lines jsonb, changed jsonb default '{}') returns uuid language sql
set search_path = app_private, public, pg_temp as $$
  select register_supplier_invoice('10660000-0000-4000-8000-000000000002', '10660000-0000-4000-8000-000000000010',
    gen_random_uuid(), ('10660000-0000-4000-8000-000000000' || document.n)::uuid,
    '10660000-0000-4000-8000-000000000010/' || document.n || '/beleg.pdf',
    encode(sha256(document.n::text::bytea), 'hex'), 'typed',
    jsonb_build_object('kind', 'invoice', 'supplier_id', '10660000-0000-4000-8000-000000000020', 'invoice_number',
      'R ' || document.n, 'net_cents', 100, 'tax_cents', 0, 'gross_cents', 100,
      'taxes', '[{"tax_category":"O","net_cents":100,"tax_cents":0}]'::jsonb, 'lines', lines) || changed)
  from (select nextval('pg_temp.next_document') as n) document;
$$;
create function pg_temp.line(article text, quantity numeric, unit text, price numeric default null,
  per numeric default 1, order_number text default null) returns jsonb language sql as $$
  select jsonb_build_object('name', 'Ware', 'article_number', article, 'quantity', quantity, 'unit', unit,
    'unit_price_cents', price, 'price_quantity', per, 'order_number', order_number);
$$;
create function pg_temp.compared(invoice uuid) returns table (line_position integer, invoice_version integer,
  order_id uuid, other_invoice_ids uuid[], findings text[], seen text) language sql as $$
  select line_position, invoice_version, order_id, other_invoice_ids, findings, concat_ws(' ',
    coalesce(ordered_quantity::text, '-'), coalesce(received_quantity::text, '-'), coalesce(invoiced_quantity::text, '-'),
    coalesce(counted_in, '-'), findings::text)
  from app_private.compare_supplier_invoice('10660000-0000-4000-8000-000000000002',
    '10660000-0000-4000-8000-000000000010', invoice, '{"MTR":{"unit":"meter","label":"Meter"},
      "H87":{"unit":"piece","label":"Stück"},"RL":{"unit":"coil","label":"Ring"},"DZN":{"unit":null,"label":"Dutzend"}}');
$$;
-- Ordered, received, invoiced, the unit they count in and the findings of one line.
create function pg_temp.expect(label text, invoice uuid, expected text, at_position integer default 1)
returns void language plpgsql as $$
declare
  seen constant text := (select c.seen from pg_temp.compared(invoice) c where c.line_position = at_position);
begin
  if seen is distinct from expected then raise exception '%: % instead of %', label, seen, expected; end if;
end $$;
create function pg_temp.review(invoice uuid, version integer, changed jsonb) returns integer language sql as $$
  select app_private.review_supplier_invoice('10660000-0000-4000-8000-000000000002',
    '10660000-0000-4000-8000-000000000010', invoice, version, gen_random_uuid(), 'typed',
    (select to_jsonb(r) - array['id', 'organization_id', 'supplier_invoice_id', 'version', 'value_source',
      'supplier_proposed', 'created_by', 'created_at'] from app_private.current_supplier_invoice_revision(
        '10660000-0000-4000-8000-000000000010', invoice) r)
    || '{"taxes":[{"tax_category":"O","net_cents":100,"tax_cents":0}]}' || changed);
$$;
create function pg_temp.decide(invoice uuid, version integer, decision text) returns integer language sql as $$
  select app_private.decide_supplier_invoice('10660000-0000-4000-8000-000000000001',
    '10660000-0000-4000-8000-000000000010', invoice, version, gen_random_uuid(), decision, 'Grund');
$$;
create function pg_temp.purchasing(org uuid) returns jsonb language sql as $$
  select jsonb_build_array(
    (select jsonb_agg(o order by id) from public.inventory_purchase_orders o where organization_id = org),
    (select jsonb_agg(l order by id) from public.inventory_purchase_order_lines l where organization_id = org),
    (select jsonb_agg(r order by id) from public.inventory_goods_receipts r where organization_id = org),
    (select jsonb_agg(l order by id) from public.inventory_goods_receipt_lines l where organization_id = org));
$$;
create function pg_temp.link(invoice uuid, purchase uuid, key uuid default gen_random_uuid()) returns uuid language sql as $$
  select public.link_supplier_invoice_order('10660000-0000-4000-8000-000000000002',
    '10660000-0000-4000-8000-000000000010', key, invoice, purchase);
$$;
create function pg_temp.charged(invoice uuid) returns jsonb language sql as $$
  select public.get_supplier_invoice_comparison('10660000-0000-4000-8000-000000000002',
    '10660000-0000-4000-8000-000000000010', invoice, '{"MTR":{"unit":"meter","label":"Meter"},
      "H87":{"unit":"piece","label":"Stück"},"RL":{"unit":"coil","label":"Ring"}}');
$$;
-- Net and gross of the invoice, then of each line its pieces too many, its net and its gross; '-' is unknown.
create function pg_temp.expect_charge(label text, invoice uuid, expected text) returns void language plpgsql as $$
declare
  answer constant jsonb := pg_temp.charged(invoice);
  seen constant text := concat_ws(' ', coalesce(answer ->> 'net_cents', '-'), coalesce(answer ->> 'gross_cents', '-'), (
    select string_agg('| ' || concat_ws(' ', coalesce(line ->> 'overcharged_quantity', '-'),
      coalesce(line ->> 'overcharged_net_cents', '-'), coalesce(line ->> 'overcharged_gross_cents', '-')), ' ' order by n)
    from jsonb_array_elements(answer -> 'lines') with ordinality as l(line, n)));
begin
  if seen is distinct from expected then raise exception '%: % instead of %', label, seen, expected; end if;
end $$;
-- A line of pg_temp.line with its tax and net.
create function pg_temp.taxed(line jsonb, rate integer default 1900, category text default 'S', net bigint default null)
returns jsonb language sql as $$
  select line || jsonb_build_object('tax_category', category, 'tax_rate_basis_points', rate, 'net_cents', net);
$$;
grant usage on sequence pg_temp.next_document to service_role;
grant execute on all functions in schema pg_temp to service_role;
set local role service_role;

-- A part delivery: what is billed beyond the receipts shows with both facts until the rest arrives.
do $$
declare
  purchase uuid := pg_temp.ordered('AB 100', jsonb_build_array(pg_temp.fittings(10)));
  first uuid;
  second uuid;
begin
  perform pg_temp.receive(purchase, 'PF-15', 4, 'piece');
  first := pg_temp.bill(jsonb_build_array(pg_temp.line('PF-15', 10, 'H87', 12.34)), '{"order_number":"AB 100"}');
  perform pg_temp.expect('a part delivery billed in full', first, '10 4 10 base_unit {more_than_received}');
  perform pg_temp.receive(purchase, 'PF-15', 6, 'piece');
  perform pg_temp.expect('the rest arrived', first, '10 10 10 base_unit {}');

  purchase := pg_temp.ordered('AB 101', jsonb_build_array(pg_temp.fittings(10)));
  perform pg_temp.receive(purchase, 'PF-15', 4, 'piece');
  first := pg_temp.bill(jsonb_build_array(pg_temp.line('PF-15', 4, 'H87', 12.34)), '{"order_number":"AB 101"}');
  perform pg_temp.expect('a part delivery billed as it came', first, '10 4 4 base_unit {}');
  -- The second invoice bills everything again: only both together show it.
  second := pg_temp.bill(jsonb_build_array(pg_temp.line('PF-15', 10, 'H87', 12.34)), '{"order_number":"AB 101"}');
  perform pg_temp.expect('the same goods billed twice', second,
    '10 4 14 base_unit {more_than_ordered,more_than_received}');
  if (select c.other_invoice_ids from pg_temp.compared(second) c) is distinct from array[first] then
    raise exception 'the other invoice of the order line must be named';
  end if;
  perform pg_temp.decide(second, 1, 'reject');
  perform pg_temp.expect('a rejected invoice bills nothing', first, '10 4 4 base_unit {}');
  perform pg_temp.expect('a rejected invoice shows its own lines', second,
    '10 4 14 base_unit {more_than_ordered,more_than_received}');
  -- A credit note's lines may only lower a price, so they count as no quantity.
  perform pg_temp.bill(jsonb_build_array(pg_temp.line('PF-15', 4, 'H87', 1)),
    '{"kind":"credit_note","order_number":"AB 101"}');
  perform pg_temp.expect('a credit note counts no quantity', first, '10 4 4 base_unit {}');
  -- Two lines of one article add up, and a line that takes goods back subtracts.
  purchase := pg_temp.ordered('AB 102', jsonb_build_array(pg_temp.fittings(10)));
  perform pg_temp.receive(purchase, 'PF-15', 10, 'piece');
  first := pg_temp.bill(jsonb_build_array(pg_temp.line('PF-15', 7, 'H87', 12.34), pg_temp.line('PF-15', 4, 'H87', 12.34),
    pg_temp.line('PF-15', -2, 'H87', 12.34)), '{"order_number":"AB 102"}');
  perform pg_temp.expect('several lines of one article', first, '10 10 9 base_unit {less_than_received}', 2);
end $$;

-- The unit price as a fraction: a price per 100 equals the same price per one, and no difference is rounded away.
do $$
declare
  given record;
  invoice uuid;
begin
  for given in select prices.*, row_number() over () as n from (values (12.34, 1, '{}'), (1234, 100, '{}'), (86.38, 7, '{}'),
    (12.35, 1, '{price_higher}'), (12.3400000000000000000000001, 1, '{price_higher}'), (1233.9999, 100, '{price_lower}'),
    (1234, 1, '{price_higher}'), (null, 1, '{price_unknown}')) prices(price, per, expected)
  loop
    perform pg_temp.receive(pg_temp.ordered('PREIS ' || given.n, jsonb_build_array(pg_temp.fittings(1))), 'PF-15', 1, 'piece');
    invoice := pg_temp.bill(jsonb_build_array(pg_temp.line('PF-15', 1, 'H87', given.price, given.per)),
      jsonb_build_object('order_number', 'PREIS ' || given.n));
    perform pg_temp.expect(format('%s per %s against 1234 per 100', given.price, given.per), invoice,
      '1 1 1 base_unit ' || given.expected);
  end loop;
end $$;

-- Another unit: the order's own or its article's base unit is compared, any other is a finding.
do $$
declare
  pipe constant jsonb := '{"supplierArticleNumber":"CU-15","quantity":4,"unitText":"Ring","unit":"coil","priceCents":19960}';
  purchase uuid := pg_temp.ordered('E 1', jsonb_build_array(pipe));
  invoice uuid;
begin
  perform pg_temp.receive(purchase, 'CU-15', 2, 'coil');
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.line('CU-15', 100, 'MTR', 39920, 100)), '{"order_number":"E 1"}');
  perform pg_temp.expect('rings billed in metres', invoice, '200 100 100 base_unit {}');
  perform pg_temp.review(invoice, 1, jsonb_build_object('lines',
    jsonb_build_array(pg_temp.line('CU-15', 3, 'RL', 19961))));
  perform pg_temp.expect('rings billed as rings', invoice, '4 2 3 order_unit {more_than_received,price_higher}');
  perform pg_temp.review(invoice, 2, jsonb_build_object('lines',
    jsonb_build_array(pg_temp.line('CU-15', 101, 'MTR', 399.3))));
  perform pg_temp.expect('one metre more than two rings', invoice, '200 100 101 base_unit {more_than_received,price_higher}');

  -- Receipts and lines in both units meet.
  purchase := pg_temp.ordered('E 2', jsonb_build_array(pipe));
  perform pg_temp.receive(purchase, 'CU-15', 1, 'coil');
  perform pg_temp.receive(purchase, 'CU-15', 50, 'meter');
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.line('CU-15', 1, 'RL', 19960), pg_temp.line('CU-15', 50, 'MTR', 399.2)),
    '{"order_number":"E 2"}');
  perform pg_temp.expect('a line in rings beside one in metres', invoice, '4 2 2 order_unit {}');
  perform pg_temp.expect('a line in metres beside one in rings', invoice, '200 100 100 base_unit {}', 2);

  -- The receipt keeps one of three packs as 0.667 m. That rounding is no difference in either unit.
  purchase := pg_temp.ordered('E 3', '[{"supplierArticleNumber":"DB-15","quantity":3,"unitText":"Packung","unit":"package",
    "priceCents":200}]');
  perform pg_temp.receive(purchase, 'DB-15', 1, 'package');
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.line('DB-15', 1, ' packung', 200)), '{"order_number":"E 3"}');
  perform pg_temp.expect('a unit written as on the order', invoice, '3 1 1 order_unit {}');
  perform pg_temp.review(invoice, 1, jsonb_build_object('lines',
    jsonb_build_array(pg_temp.line('DB-15', 0.667, 'MTR', 300))));
  perform pg_temp.expect('the rounded metres of one pack', invoice, '2 0.667 0.667 base_unit {}');

  -- Two of three packs and 0.667 m complete it. The total is rounded once, as the receipts keep it.
  purchase := pg_temp.ordered('E 6', '[{"supplierArticleNumber":"DB-15","quantity":3,"unitText":"Packung","unit":"package",
    "priceCents":200}]');
  perform pg_temp.receive(purchase, 'DB-15', 2, 'package');
  perform pg_temp.receive(purchase, 'DB-15', 0.667, 'meter');
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.line('DB-15', 2, 'Packung', 200), pg_temp.line('DB-15', 0.667, 'MTR', 300)),
    '{"order_number":"E 6"}');
  perform pg_temp.expect('packs billed beside metres, as received', invoice, '3 3 3 order_unit {}');
  perform pg_temp.expect('metres billed beside packs, as received', invoice, '2 2 2 base_unit {}', 2);
  perform pg_temp.review(invoice, 1, jsonb_build_object('lines', jsonb_build_array(pg_temp.line('DB-15', 3, 'Packung', 200))));
  perform pg_temp.expect('packs alone, received in both units', invoice, '3 3 3 order_unit {}');

  -- All lines of one order line count alike, also when those in metres cancel out.
  purchase := pg_temp.ordered('E 7', '[{"supplierArticleNumber":"DB-15","quantity":3,"unitText":"Packung","unit":"package",
    "priceCents":200}]');
  perform pg_temp.receive(purchase, 'DB-15', 1, 'package');
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.line('DB-15', 1.001, 'Packung', 200), pg_temp.line('DB-15', 1, 'MTR', 300),
    pg_temp.line('DB-15', -1, 'MTR', 300)), '{"order_number":"E 7"}');
  perform pg_temp.expect('packs beside metres that cancel out', invoice, '3 1.0005 1.0005 order_unit {}');
  perform pg_temp.expect('metres that cancel out beside packs', invoice, '2 0.667 0.667 base_unit {}', 2);

  -- Where the order counts in the base unit, its name in words is that unit too, and nothing is rounded.
  purchase := pg_temp.ordered('E 8', jsonb_build_array(pg_temp.fittings(1)));
  perform pg_temp.receive(purchase, 'PF-15', 1, 'piece');
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.line('PF-15', 1.0004, 'stück', 12.34)), '{"order_number":"E 8"}');
  perform pg_temp.expect('the base unit in words', invoice, '1 1 1.0004 base_unit {more_than_ordered,more_than_received}');

  purchase := pg_temp.ordered('E 4', jsonb_build_array(pg_temp.fittings(24)));
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.line('PF-15', 2, 'DZN', 148.08), pg_temp.line('PF-15', 1, null, 12.34),
    pg_temp.line('PF-15', 1, 'H87', 12.34), pg_temp.line('PF-15', 1, 'h87', 12.34)), '{"order_number":"E 4"}');
  perform pg_temp.expect('a dozen is no guess', invoice, '24 0 - - {unit_not_convertible}');
  perform pg_temp.expect('a line without a unit', invoice, '24 0 - - {unit_not_convertible}', 2);
  perform pg_temp.expect('a line beside one nobody can count', invoice, '24 0 - base_unit {invoiced_quantity_unknown}', 3);
  perform pg_temp.expect('a code nobody mapped', invoice, '24 0 - - {unit_not_convertible}', 4);
  perform pg_temp.review(invoice, 1, jsonb_build_object('lines', jsonb_build_array(pg_temp.line('PF-15', null, 'H87', 12.34))));
  perform pg_temp.expect('a line without a quantity', invoice, '24 0 - base_unit {invoiced_quantity_unknown}');

  -- An order line without an article takes no receipt, so nobody knows what of it arrived.
  perform pg_temp.ordered('E 5', '[{"supplierArticleNumber":"SO-1","shortText":"Sonderteil","quantity":2,"unitText":"Kolli"}]');
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.line('SO-1', 3, 'Kolli', 500)), '{"order_number":"E 5"}');
  perform pg_temp.expect('an order line without an article', invoice,
    '2 - 3 order_unit {received_quantity_unknown,more_than_ordered,price_unknown}');
end $$;

-- The order of a line: its own number, else a link or the invoice's number; and always the same supplier.
do $$
declare
  org constant uuid := '10660000-0000-4000-8000-000000000010';
  office constant uuid := '10660000-0000-4000-8000-000000000002';
  first uuid := pg_temp.ordered('AB 300', jsonb_build_array(pg_temp.fittings(10),
    '{"supplierArticleNumber":"CU-15","quantity":1,"unitText":"Ring","unit":"coil","priceCents":19960}'::jsonb));
  second uuid := pg_temp.ordered('AB 301', jsonb_build_array(pg_temp.fittings(5, 1300)));
  other_supplier constant uuid := pg_temp.ordered('AB 302', jsonb_build_array(pg_temp.fittings(5)
    || '{"itemId":"10660000-0000-4000-8000-000000000040"}'), '21');
  key constant uuid := gen_random_uuid();
  purchasing jsonb;
  unlink_key constant uuid := gen_random_uuid();
  invoice uuid;
  again uuid;
  link uuid;
begin
  -- Two orders on one invoice, the same article on both.
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.line('PF-15', 10, 'H87', 12.34, order_number => 'AB 300'),
    pg_temp.line(' PF-15 ', 5, 'H87', 13, order_number => ' ab301'), pg_temp.line('CU-15', 1, 'RL', 19960),
    pg_temp.line(null, 1, 'H87', 990, order_number => 'AB 301')), '{"order_number":"AB 300"}');
  perform pg_temp.expect('the first order''s line', invoice, '10 0 10 base_unit {more_than_received}');
  perform pg_temp.expect('the second order''s line', invoice, '5 0 5 base_unit {more_than_received}', 2);
  perform pg_temp.expect('a line under the invoice''s number', invoice, '1 0 1 order_unit {more_than_received}', 3);
  perform pg_temp.expect('freight on an order', invoice, '- - - - {article_not_on_order}', 4);
  if (select array_agg(c.order_id order by c.line_position) from pg_temp.compared(invoice) c)
    is distinct from array[first, second, first, null] then
    raise exception 'each line must name the order it was compared with';
  end if;
  perform pg_temp.decide(invoice, 1, 'reject');

  -- An article number is matched as the order spells it: inner spaces and case can tell two articles apart.
  perform pg_temp.ordered('AB 303', '[{"supplierArticleNumber":"SO  1","shortText":"Sonderteil","quantity":2,"unitText":"Kolli"},
    {"supplierArticleNumber":"SO 1","shortText":"Sonderteil","quantity":3,"unitText":"Kolli"}]');
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.line('SO 1', 1, 'Kolli'), pg_temp.line('so 1', 1, 'Kolli')),
    '{"order_number":"AB 303"}');
  perform pg_temp.expect('one of two alike article numbers', invoice, '3 - 1 order_unit {received_quantity_unknown,price_unknown}');
  perform pg_temp.expect('an article number in another spelling', invoice, '- - - - {article_not_on_order}', 2);

  -- A line without an order says so. Its own unknown number is not read as the invoice's.
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.line('PF-15', 5, 'H87', 13), pg_temp.line('CU-15', 1, 'RL', 19960)));
  perform pg_temp.expect('a line without an order', invoice, '- - - - {no_order}');
  purchasing := pg_temp.purchasing(org);
  link := pg_temp.link(invoice, second, key);
  if pg_temp.link(invoice, second, key) is distinct from link then
    raise exception 'a retried link must answer the first one';
  end if;
  if pg_temp.purchasing(org) is distinct from purchasing or
    (select count(*) from public.supplier_invoice_orders where organization_id = org and attempt_key = key) <> 1 then
    raise exception 'linking twice must write one link without changing an order or a receipt';
  end if;
  perform pg_temp.refused('a retry with another order', format('select pg_temp.link(%L, %L, %L)', invoice, first, key),
    'attempt_changed');
  perform pg_temp.refused('a second link', format('select pg_temp.link(%L, %L)', invoice, second), 'order_already_linked');
  perform pg_temp.expect('a linked order', invoice, '5 0 5 base_unit {more_than_received}');
  perform pg_temp.expect('an article the linked order lacks', invoice, '- - - - {article_not_on_order}', 2);
  perform pg_temp.link(invoice, first);
  perform pg_temp.expect('an article on both linked orders', invoice, '- - - - {order_line_ambiguous}');
  perform pg_temp.expect('an article on one of two linked orders', invoice, '1 0 1 order_unit {more_than_received}', 2);
  perform pg_temp.refused('an unlink without a reason', format($q$select app_private.unlink_supplier_invoice_order(%L, %L,
    gen_random_uuid(), %L, ' ')$q$, office, org, link), 'reason_required');
  perform app_private.unlink_supplier_invoice_order(office, org, unlink_key, link, 'Falsche Bestellung');
  perform app_private.unlink_supplier_invoice_order(office, org, unlink_key, link, 'Falsche Bestellung');
  perform pg_temp.expect('a link taken back', invoice, '10 0 5 base_unit {more_than_received,price_higher}');
  perform pg_temp.refused('a link taken back twice', format($q$select app_private.unlink_supplier_invoice_order(%L, %L,
    gen_random_uuid(), %L, 'x')$q$, office, org, link), 'link_not_found');
  perform pg_temp.link(invoice, second);
  if (select array_agg(l.order_id = second and l.recorded_by = office and (l.reverses_id is null or l.reason is not null)
      order by l.recorded_at) from public.supplier_invoice_orders l where l.supplier_invoice_id = invoice and l.order_id = second)
    is distinct from array[true, true, true] then
    raise exception 'a link, its end and its return must each keep their row';
  end if;

  -- That invoice's line fits both orders. On the invoice that bills one of them again it must not vanish.
  again := pg_temp.bill(jsonb_build_array(pg_temp.line('PF-15', 5, 'H87', 12.34)), '{"order_number":"AB 300"}');
  perform pg_temp.expect('goods another invoice may have billed', again, '10 0 - base_unit {invoiced_quantity_unknown}');
  if (select c.other_invoice_ids from pg_temp.compared(again) c) is distinct from array[invoice] then
    raise exception 'an invoice whose line fits several orders must be named on each';
  end if;

  -- Another supplier's order has the number, or is linked: neither is the invoice's order.
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.line('PF-15', 5, 'H87', 13)), '{"order_number":"AB 302"}');
  perform pg_temp.expect('another supplier''s order', invoice, '- - - - {no_order}');
  perform pg_temp.refused('a link to another supplier''s order', format('select pg_temp.link(%L, %L)', invoice,
    other_supplier), 'supplier_mismatch');
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.line('PF-15', 5, 'H87', 13, order_number => 'AB 999')),
    '{"order_number":"AB 300"}');
  perform pg_temp.expect('a line''s own unknown number', invoice, '- - - - {no_order}');
end $$;

-- An order nobody placed says so, and one entered again under its number replaces the cancelled one.
do $$
declare
  invoice uuid;
  purchase constant uuid := pg_temp.ordered('AB 400', jsonb_build_array(pg_temp.fittings(5)));
begin
  perform public.cancel_purchase_order('10660000-0000-4000-8000-000000000010', '10660000-0000-4000-8000-000000000001', purchase);
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.line('PF-15', 5, 'H87', 12.34)), '{"order_number":"AB 400"}');
  perform pg_temp.expect('a cancelled order', invoice, '5 0 5 base_unit {order_not_placed,more_than_received}');
  perform pg_temp.ordered('AB 400', jsonb_build_array(pg_temp.fittings(6)));
  perform pg_temp.expect('the order entered again', invoice, '6 0 5 base_unit {more_than_received}');
  perform pg_temp.ordered('AB 401', jsonb_build_array(pg_temp.fittings(5)), state => 'warenkorb');
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.line('PF-15', 5, 'H87', 12.34)), '{"order_number":"AB 401"}');
  perform pg_temp.expect('a Warenkorb', invoice, '5 0 5 base_unit {order_not_placed,more_than_received}');
end $$;

-- The current version is compared: of the invoice, and of every other one that bills the same order line.
do $$
declare
  purchase constant uuid := pg_temp.ordered('AB 500', jsonb_build_array(pg_temp.fittings(10)));
  invoice uuid;
  other uuid;
begin
  perform pg_temp.receive(purchase, 'PF-15', 10, 'piece');
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.line('PF-15', 6, 'H87', 13)), '{"order_number":"AB 500"}');
  other := pg_temp.bill(jsonb_build_array(pg_temp.line('PF-15', 6, 'H87', 12.34)), '{"order_number":"AB 500"}');
  perform pg_temp.expect('both as stated', invoice,
    '10 10 12 base_unit {more_than_ordered,more_than_received,price_higher}');
  perform pg_temp.review(invoice, 1, jsonb_build_object('lines', jsonb_build_array(pg_temp.line('PF-15', 6, 'H87', 12.34))));
  perform pg_temp.review(other, 1, jsonb_build_object('lines', jsonb_build_array(pg_temp.line('PF-15', 4, 'H87', 12.34))));
  perform pg_temp.expect('both as corrected', invoice, '10 10 10 base_unit {}');
  if (select c.invoice_version from pg_temp.compared(invoice) c) is distinct from 2 then
    raise exception 'the comparison must name the version it read';
  end if;
  -- A decision is no version of the values, and a difference keeps nobody from approving.
  perform pg_temp.review(invoice, 2, jsonb_build_object('lines', jsonb_build_array(pg_temp.line('PF-15', 60, 'H87', 99))));
  perform pg_temp.decide(invoice, 3, 'approve');
  if (select c.invoice_version || ' ' || c.findings::text from pg_temp.compared(invoice) c)
    is distinct from '3 {more_than_ordered,more_than_received,price_higher}' then
    raise exception 'an approved invoice must keep its comparison';
  end if;
  -- After a correction to another supplier it bills nothing here, and the old supplier's link counts no more.
  perform pg_temp.link(other, purchase);
  perform pg_temp.review(other, 2, '{"supplier_id":"10660000-0000-4000-8000-000000000021"}'::jsonb || jsonb_build_object(
    'lines', jsonb_build_array(pg_temp.line('PF-15', 4, 'H87', 12.34))));
  perform pg_temp.refused('supplier changed after choosing the order',
    format('select pg_temp.link(%L, %L)', other, purchase), 'supplier_mismatch');
  perform pg_temp.expect('another supplier''s invoice', other, '- - - - {no_order}');
  perform pg_temp.expect('without the other supplier''s lines', invoice,
    '10 10 60 base_unit {more_than_ordered,more_than_received,price_higher}');
end $$;

-- The amount charged too much, for the example of the drawing: 10 m at 9.80 and 2 pieces 12.50 above the ordered price.
do $$
declare
  purchase constant uuid := pg_temp.ordered('AB 700', jsonb_build_array(
    '{"supplierArticleNumber":"CU-15","shortText":"Kupferrohr 15 mm","quantity":1,"unitText":"Ring","unit":"coil",
      "priceCents":49000}'::jsonb, pg_temp.fittings(2, 27150, 1),
    '{"supplierArticleNumber":"DB-15","quantity":3,"unitText":"Packung","unit":"package","priceCents":200}'::jsonb));
  invoice uuid;
  answer jsonb;
begin
  perform pg_temp.receive(purchase, 'CU-15', 40, 'meter');
  perform pg_temp.receive(purchase, 'PF-15', 2, 'piece');
  perform pg_temp.receive(purchase, 'DB-15', 3, 'package');
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.taxed(pg_temp.line('CU-15', 50, 'MTR', 980)),
    pg_temp.taxed(pg_temp.line('PF-15', 2, 'H87', 28400)),
    pg_temp.taxed(pg_temp.line(null, 1, 'H87', 6000), net => 6000) || '{"name":"Lieferung frei Baustelle"}',
    pg_temp.taxed(pg_temp.line('DB-15', 3, 'Packung', 200))), '{"order_number":"AB 700"}');
  perform pg_temp.expect_charge('123.00 net are 146.37 gross', invoice,
    '12300 14637 | 10 9800 11662 | 0 2500 2975 | - - - | 0 0 0');
  answer := pg_temp.charged(invoice);
  if answer -> 'taxes' is distinct from
      '[{"tax_category":"S","tax_rate_basis_points":1900,"net_cents":12300,"tax_cents":2337}]'::jsonb
    or answer -> 'left_out' is distinct from '{"names":["Lieferung frei Baustelle"],"net_cents":6000}'::jsonb
    or answer -> 'other_invoices' is distinct from '[]'::jsonb then
    raise exception 'the sum must name its tax and the line it leaves out: %', answer - 'lines';
  end if;
  if answer #> '{lines,0}' @> jsonb_build_object('line_name', 'Ware', 'ordered_name', 'Kupferrohr 15 mm', 'order_id', purchase,
      'order_number', 'AB 700', 'stated_quantity', '50', 'findings', '["more_than_received"]'::jsonb) is not true
    or answer #> '{lines,2,ordered_name}' is distinct from 'null'::jsonb then
    raise exception 'a line must name its article as ordered: %', answer -> 'lines';
  end if;
end $$;

-- The rule of the amount: the larger excess, each piece once, and "unknown" where a value is missing.
do $$
declare
  purchase uuid := pg_temp.ordered('AB 710', jsonb_build_array(pg_temp.fittings(10, 90, 1)));
  invoice uuid;
  again uuid;
  answer jsonb;
begin
  -- 12 at 1.00 for 10 ordered at 0.90, of which 4 came: 8 too many, and 0.10 more for the other 4.
  perform pg_temp.receive(purchase, 'PF-15', 4, 'piece');
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.taxed(pg_temp.line('PF-15', 12, 'H87', 100))), '{"order_number":"AB 710"}');
  perform pg_temp.expect_charge('the larger excess counts, not the sum', invoice, '840 1000 | 8 840 1000');

  -- The same goods on two invoices: the later registration charges them too many, also after a correction of the first.
  purchase := pg_temp.ordered('AB 711', jsonb_build_array(pg_temp.fittings(10, 100, 1)));
  perform pg_temp.receive(purchase, 'PF-15', 10, 'piece');
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.taxed(pg_temp.line('PF-15', 10, 'H87', 100))), '{"order_number":"AB 711"}');
  again := pg_temp.bill(jsonb_build_array(pg_temp.taxed(pg_temp.line('PF-15', 10, 'H87', 100))), '{"order_number":"AB 711"}');
  perform pg_temp.review(invoice, 1, jsonb_build_object('lines',
    jsonb_build_array(pg_temp.taxed(pg_temp.line('PF-15', 9, 'H87', 100)))));
  perform pg_temp.expect_charge('the first invoice charges its goods once', invoice, '0 0 | 0 0 0');
  perform pg_temp.expect_charge('the second charges them again', again, '900 1071 | 9 900 1071');
  answer := pg_temp.charged(again) -> 'other_invoices';
  if answer is distinct from (select jsonb_build_array(jsonb_build_object('id', r.supplier_invoice_id, 'invoice_number',
      r.invoice_number)) from public.supplier_invoice_revisions r where r.supplier_invoice_id = invoice and r.version = 2) then
    raise exception 'the other invoice must be named with its number: %', answer;
  end if;
  perform pg_temp.decide(invoice, 2, 'reject');
  perform pg_temp.expect_charge('a rejected invoice charges nothing', again, '0 0 | 0 0 0');

  -- 7, 4 and 2 taken back for 8 ordered: one piece too many, on the last line that bills some.
  purchase := pg_temp.ordered('AB 712', jsonb_build_array(pg_temp.fittings(8, 100, 1)));
  perform pg_temp.receive(purchase, 'PF-15', 8, 'piece');
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.taxed(pg_temp.line('PF-15', 7, 'H87', 100)),
    pg_temp.taxed(pg_temp.line('PF-15', 4, 'H87', 100)), pg_temp.taxed(pg_temp.line('PF-15', -2, 'H87', 100))),
    '{"order_number":"AB 712"}');
  perform pg_temp.expect_charge('each piece counts once over the lines', invoice, '100 119 | 0 0 0 | 1 100 119 | 0 0 0');
  perform pg_temp.review(invoice, 1, jsonb_build_object('lines', jsonb_build_array(
    pg_temp.taxed(pg_temp.line('PF-15', 7, 'H87', 200)), pg_temp.taxed(pg_temp.line('PF-15', -2, 'H87', 200)))));
  perform pg_temp.expect_charge('goods taken back at the higher price lower the sum', invoice,
    '500 595 | 0 700 833 | 0 -200 -238');

  -- A price per ring beside metres: 399.2 ordered, 399.3 invoiced, and one metre too many.
  purchase := pg_temp.ordered('AB 713', '[{"supplierArticleNumber":"CU-15","quantity":4,"unitText":"Ring","unit":"coil",
    "priceCents":19960}]');
  perform pg_temp.receive(purchase, 'CU-15', 2, 'coil');
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.taxed(pg_temp.line('CU-15', 101, 'MTR', 39930, 100))), '{"order_number":"AB 713"}');
  perform pg_temp.expect_charge('one metre more than two rings', invoice, '409 487 | 1 409 487');
  -- A line in rings and one in metres: together 25 m more than the two rings that came.
  perform pg_temp.review(invoice, 1, jsonb_build_object('lines', jsonb_build_array(
    pg_temp.taxed(pg_temp.line('CU-15', 1, 'RL', 19960)), pg_temp.taxed(pg_temp.line('CU-15', 75, 'MTR', 39920, 100)))));
  perform pg_temp.expect_charge('rings and metres of one order line', invoice, '9980 11876 | 0 0 0 | 25 9980 11876');

  -- One of 12 m is missing of a pack at 12.06: exactly 100.5 cents. A twelfth has no end, so it is not rounded before.
  purchase := pg_temp.ordered('AB 716', '[{"supplierArticleNumber":"KK-12","quantity":1,"unitText":"Packung","unit":"package",
    "priceCents":1206}]');
  perform pg_temp.receive(purchase, 'KK-12', 11, 'meter');
  if (select l ->> 'overcharged_net_cents' from jsonb_array_elements(pg_temp.charged(pg_temp.bill(jsonb_build_array(
      pg_temp.taxed(pg_temp.line('KK-12', 1, 'Packung', 1206))), '{"order_number":"AB 716"}')) -> 'lines') l)
      is distinct from '101' then
    raise exception 'a part of a pack must be priced before it is rounded';
  end if;

  -- Half a cent goes up per line, and the tax is rounded once per rate: 26 at 19 % are 4.94, not twice 2.47.
  purchase := pg_temp.ordered('AB 714', jsonb_build_array(pg_temp.fittings(1, 1250, 100), pg_temp.fittings(1, 1250, 100)
    || '{"supplierArticleNumber":"PF-16","itemId":"10660000-0000-4000-8000-000000000040"}', pg_temp.fittings(1, 100, 1)
    || '{"supplierArticleNumber":"PF-17","itemId":"10660000-0000-4000-8000-000000000040"}'));
  perform pg_temp.receive(purchase, article, 1, 'piece') from unnest(array['PF-15', 'PF-16', 'PF-17']) article;
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.taxed(pg_temp.line('PF-15', 2, 'H87', 12.5)),
    pg_temp.taxed(pg_temp.line('PF-16', 2, 'H87', 12.5)), pg_temp.taxed(pg_temp.line('PF-17', 2, 'H87', 100), 700)),
    '{"order_number":"AB 714"}');
  perform pg_temp.expect_charge('one rounding per line and one per rate', invoice, '126 138 | 1 13 15 | 1 13 15 | 1 100 107');
  perform pg_temp.review(invoice, 1, jsonb_build_object('lines', jsonb_build_array(
    pg_temp.taxed(pg_temp.line('PF-15', 2, 'H87', 100), null), pg_temp.taxed(pg_temp.line('PF-16', 1, 'H87', 12.5), null))));
  perform pg_temp.expect_charge('a line without a rate makes the gross unknown', invoice, '188 - | 1 188 - | 0 0 0');
  perform pg_temp.review(invoice, 2, jsonb_build_object('lines', jsonb_build_array(
    pg_temp.taxed(pg_temp.line('PF-15', 2, 'H87', 12.5), null, 'O'))));
  perform pg_temp.expect_charge('a line outside the tax has none', invoice, '13 13 | 1 13 13');

  -- One unknown line makes the sum unknown. The other still says its own amount.
  perform pg_temp.review(invoice, 3, jsonb_build_object('lines', jsonb_build_array(
    pg_temp.taxed(pg_temp.line('PF-15', 2, 'H87', 12.5)), pg_temp.taxed(pg_temp.line('PF-16', 1, 'H87')),
    pg_temp.taxed(pg_temp.line('PF-17', 1, 'KRT', 100)))));
  perform pg_temp.expect_charge('no price and another unit', invoice, '- - | 1 13 15 | 0 - - | - - -');
  if pg_temp.charged(invoice) -> 'taxes' is distinct from 'null'::jsonb then
    raise exception 'an unknown sum must have unknown taxes';
  end if;
  perform pg_temp.ordered('AB 715', '[{"supplierArticleNumber":"SO-1","shortText":"Sonderteil","quantity":2,"unitText":"Kolli",
    "priceCents":500}]');
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.taxed(pg_temp.line('SO-1', 3, 'Kolli', 500))), '{"order_number":"AB 715"}');
  perform pg_temp.expect_charge('what came is unknown', invoice, '- - | - - -');

  -- No line to compare is no zero either, and a left out line without a net has no sum.
  invoice := pg_temp.bill(jsonb_build_array(pg_temp.taxed(pg_temp.line('PF-15', 1, 'H87', 100), net => 100),
    pg_temp.taxed(pg_temp.line('PF-15', 1, 'H87', 100))));
  perform pg_temp.expect_charge('an invoice without an order', invoice, '- - | - - - | - - -');
  if pg_temp.charged(invoice) -> 'left_out' is distinct from '{"names":["Ware","Ware"],"net_cents":null}'::jsonb then
    raise exception 'a left out line without a net must make their sum unknown: %', pg_temp.charged(invoice) -> 'left_out';
  end if;
  perform pg_temp.expect_charge('an invoice without lines', pg_temp.bill('[]'), '- -');
end $$;

-- Nothing to compare, and who may not ask.
do $$
declare
  org constant uuid := '10660000-0000-4000-8000-000000000010';
  other_org constant uuid := '10660000-0000-4000-8000-000000000011';
  office constant uuid := '10660000-0000-4000-8000-000000000002';
  other_admin constant uuid := '10660000-0000-4000-8000-000000000004';
  purchase constant uuid := pg_temp.ordered('AB 600', jsonb_build_array(pg_temp.fittings(1)));
  invoice constant uuid := pg_temp.bill(jsonb_build_array(pg_temp.line('PF-15', 1, 'H87', 12.34)), '{"order_number":"AB 600"}');
  link constant uuid := pg_temp.link(invoice, purchase);
  compare constant text := 'select * from app_private.compare_supplier_invoice(%L, %L, %L, %L)';
  codes jsonb;
  actor uuid;
begin
  perform pg_temp.refused('a credit note', format(compare, office, org, pg_temp.bill('[]', '{"kind":"credit_note"}'), '{}'),
    'supplier_invoice_is_credit_note');
  if exists (select 1 from pg_temp.compared(pg_temp.bill('[]'))) then
    raise exception 'an invoice without lines must compare nothing';
  end if;
  foreach codes in array array[null, '[]', '{"MTR":"meter"}']::jsonb[] loop
    perform pg_temp.refused('unit codes ' || coalesce(codes::text, 'null'), format(compare, office, org, invoice, codes),
      'invalid_input');
  end loop;
  perform pg_temp.refused('no invoice', format(compare, office, org, gen_random_uuid(), '{}'), 'supplier_invoice_not_found');
  perform pg_temp.refused('no order', format('select pg_temp.link(%L, %L)', invoice, gen_random_uuid()), 'order_not_found');

  foreach actor in array array['10660000-0000-4000-8000-000000000003'::uuid, other_admin] loop
    perform pg_temp.refused('comparison', format(compare, actor, org, invoice, '{}'), 'not_authorized');
    perform pg_temp.refused('amount charged too much', format('select public.get_supplier_invoice_comparison(%L, %L, %L,
      ''{}'')', actor, org, invoice), 'not_authorized');
    perform pg_temp.refused('orders to choose from', format('select public.list_orders_for_supplier_invoice(%L, %L, %L)',
      actor, org, invoice), 'not_authorized');
    perform pg_temp.refused('link', format('select public.link_supplier_invoice_order(%L, %L, gen_random_uuid(), %L, %L)',
      actor, org, invoice, purchase), 'not_authorized');
    perform pg_temp.refused('unlink', format('select app_private.unlink_supplier_invoice_order(%L, %L, gen_random_uuid(), %L,
      ''x'')', actor, org, link), 'not_authorized');
    perform pg_temp.refused('link past the entry', format('select app_private.write_supplier_invoice_order(%L, %L,
      gen_random_uuid(), %L, %L)', actor, org, invoice, purchase), 'not_authorized');
  end loop;
  perform pg_temp.refused('foreign comparison', format(compare, other_admin, other_org, invoice, '{}'),
    'supplier_invoice_not_found');
  perform pg_temp.refused('foreign amount', format('select public.get_supplier_invoice_comparison(%L, %L, %L, ''{}'')',
    other_admin, other_org, invoice), 'supplier_invoice_not_found');
  perform pg_temp.refused('foreign orders', format('select public.list_orders_for_supplier_invoice(%L, %L, %L)',
    other_admin, other_org, invoice), 'supplier_invoice_not_found');
  perform pg_temp.refused('foreign link', format('select public.link_supplier_invoice_order(%L, %L, gen_random_uuid(),
    %L, %L)', other_admin, other_org, invoice, purchase), 'supplier_invoice_not_found');
  perform pg_temp.refused('foreign unlink', format('select app_private.unlink_supplier_invoice_order(%L, %L, gen_random_uuid(),
    %L, ''x'')', other_admin, other_org, link), 'link_not_found');
  perform pg_temp.refused('a foreign order', format('select pg_temp.link(%L, %L)', invoice, public.create_purchase_order(
    other_org, other_admin, gen_random_uuid(), '10660000-0000-4000-8000-000000000022', null, null,
    '10660000-0000-4000-8000-000000000031', 'bestellt', 'AB 600', null,
    '[{"shortText":"Rohr","quantity":1,"unitText":"Stück"}]')), 'order_not_found');
end $$;
reset role;

-- The orders to choose from: the supplier's, the newest first, with number, day and job, without those linked already.
insert into public.inventory_suppliers (id, organization_id, name) values
  ('10660000-0000-4000-8000-000000000023', '10660000-0000-4000-8000-000000000010', 'Kältehandel Muster');
insert into public.jobs (id, organization_id, title, job_number, created_by) values
  ('10660000-0000-4000-8000-000000000050', '10660000-0000-4000-8000-000000000010', 'Bad Erdgeschoss', 'A-1333',
    '10660000-0000-4000-8000-000000000001');
insert into public.inventory_purchase_orders (id, organization_id, supplier_id, job_id, location_id, state, operation_id,
  request, created_by, supplier_order_number, created_at)
select ('10660000-0000-4000-8000-00000000006' || n)::uuid, '10660000-0000-4000-8000-000000000010',
  '10660000-0000-4000-8000-000000000023', case n when 2 then '10660000-0000-4000-8000-000000000050'::uuid end,
  case when n <> 2 then '10660000-0000-4000-8000-000000000030'::uuid end, 'bestellt', gen_random_uuid(), '{}',
  '10660000-0000-4000-8000-000000000001', 'KH ' || n, timestamptz '2026-02-01 23:30+00' + n * interval '1 day'
from generate_series(1, 3) n;
set local role service_role;
do $$
declare
  invoice constant uuid := pg_temp.bill('[]', '{"supplier_id":"10660000-0000-4000-8000-000000000023"}');
  listed constant text := 'select public.list_orders_for_supplier_invoice(''10660000-0000-4000-8000-000000000002'',
    ''10660000-0000-4000-8000-000000000010'', %L, %L, %s, %s)';
  answer jsonb;
  link uuid;
begin
  execute format(listed, invoice, '', 1, 2) into answer;
  if answer -> 'total' is distinct from '3'::jsonb
    or jsonb_path_query_array(answer, '$.rows[*].order_number') is distinct from '["KH 3","KH 2"]'::jsonb
    or answer #> '{rows,1}' is distinct from '{"id":"10660000-0000-4000-8000-000000000062","order_number":"KH 2",
      "state":"bestellt","ordered_on":"2026-02-04","job_id":"10660000-0000-4000-8000-000000000050","job_number":"A-1333",
      "job_title":"Bad Erdgeschoss","project_id":null,"project_number":null,"project_name":null,"location_name":null}'::jsonb then
    raise exception 'a page of orders must be the newest first, by Berlin day and job: %', answer;
  end if;
  execute format(listed, invoice, '', 2, 2) into answer;
  if jsonb_path_query_array(answer, '$.rows[*].order_number') is distinct from '["KH 1"]'::jsonb then
    raise exception 'the second page must hold the rest: %', answer;
  end if;
  execute format(listed, invoice, 'erdgeschoss', 1, 50) into answer;
  if jsonb_path_query_array(answer, '$.rows[*].order_number') is distinct from '["KH 2"]'::jsonb then
    raise exception 'the search must find an order by its job: %', answer;
  end if;
  link := pg_temp.link(invoice, '10660000-0000-4000-8000-000000000063');
  execute format(listed, invoice, 'kh', 1, 50) into answer;
  if jsonb_path_query_array(answer, '$.rows[*].order_number') is distinct from '["KH 2","KH 1"]'::jsonb then
    raise exception 'an order linked already must not be offered: %', answer;
  end if;
  perform app_private.unlink_supplier_invoice_order('10660000-0000-4000-8000-000000000002',
    '10660000-0000-4000-8000-000000000010', gen_random_uuid(), link, 'Falsche Bestellung');
  execute format(listed, invoice, '', 1, 50) into answer;
  if answer -> 'total' is distinct from '3'::jsonb then
    raise exception 'an order whose link was taken back must be offered again: %', answer;
  end if;
  execute format(listed, pg_temp.bill('[]', '{"supplier_id":null}'), '', 1, 50) into answer;
  if answer is distinct from '{"total":0,"rows":[]}'::jsonb then
    raise exception 'an invoice without a supplier has no order to choose: %', answer;
  end if;
  perform pg_temp.refused('page 0', format(listed, invoice, '', 0, 50), 'invalid_input');
  perform pg_temp.refused('101 rows', format(listed, invoice, '', 1, 101), 'invalid_input');
end $$;
reset role;

-- Flush invoice registrations before isolating link notifications. The signal coalesces at now().
set constraints public.signal_open_item_change immediate;
do $$
declare
  org constant uuid := '10660000-0000-4000-8000-000000000010';
  other_org constant uuid := '10660000-0000-4000-8000-000000000011';
  purchase constant uuid := pg_temp.ordered('AB 700', jsonb_build_array(pg_temp.fittings(5)));
  invoice constant uuid := pg_temp.bill('[]');
  key constant uuid := gen_random_uuid();
  link uuid;
  second_link uuid;
  first_signal tid;
  foreign_signal tid;
begin
  insert into public.open_item_signals (organization_id, updated_at) values (other_org, now() - interval '1 day')
    on conflict (organization_id) do nothing;
  select ctid into strict foreign_signal from public.open_item_signals where organization_id = other_org;
  delete from public.open_item_signals where organization_id = org;
  link := pg_temp.link(invoice, purchase, key);
  select ctid into strict first_signal from public.open_item_signals where organization_id = org;
  second_link := pg_temp.link(invoice, pg_temp.ordered('AB 701', jsonb_build_array(pg_temp.fittings(5))));
  if (select ctid from public.open_item_signals where organization_id = org) is distinct from first_signal then
    raise exception 'links in one transaction must signal only once';
  end if;
  delete from public.open_item_signals where organization_id = org;
  perform pg_temp.link(invoice, purchase, key);
  perform pg_temp.refused('duplicate link', format('select pg_temp.link(%L, %L)', invoice, purchase), 'order_already_linked');
  if exists (select 1 from public.open_item_signals where organization_id = org) then
    raise exception 'a replay or refusal must not signal';
  end if;
  perform app_private.unlink_supplier_invoice_order('10660000-0000-4000-8000-000000000002',
    org, gen_random_uuid(), link, 'Falsche Bestellung');
  select ctid into strict first_signal from public.open_item_signals where organization_id = org;
  perform app_private.unlink_supplier_invoice_order('10660000-0000-4000-8000-000000000002',
    org, gen_random_uuid(), second_link, 'Falsche Bestellung');
  if (select ctid from public.open_item_signals where organization_id = org) is distinct from first_signal
    or (select ctid from public.open_item_signals where organization_id = other_org) is distinct from foreign_signal then
    raise exception 'reversals must signal once and only in their own organization';
  end if;
end $$;

-- No client role reaches a table or a function, and the server writes only through the functions.
do $$
declare
  relation text;
  client text;
begin
  foreach relation in array array['supplier_invoice_orders', 'supplier_expected_credits',
    'supplier_expected_credit_entries'] loop
    foreach client in array array['anon', 'authenticated'] loop
      if has_any_column_privilege(client, 'public.' || relation, 'SELECT,INSERT,UPDATE,REFERENCES')
        or has_table_privilege(client, 'public.' || relation, 'DELETE,TRUNCATE') then
        raise exception '% can reach %', client, relation;
      end if;
    end loop;
    if has_any_column_privilege('service_role', 'public.' || relation, 'INSERT,UPDATE')
      or has_table_privilege('service_role', 'public.' || relation, 'DELETE,TRUNCATE') then
      raise exception 'the server can write % past the functions', relation;
    end if;
  end loop;
  if exists (select 1 from pg_proc where pronamespace in ('app_private'::regnamespace, 'public'::regnamespace)
      and proname ~ 'supplier_(invoice|credit)|stated_number_key' and (has_function_privilege('anon', oid, 'execute')
        or has_function_privilege('authenticated', oid, 'execute'))) then
    raise exception 'a client role can execute a function of the comparison';
  end if;
end $$;

set constraints all immediate;
rollback;
