begin;

-- Orders from a wholesaler (werk-flow/werkflow-planning#735, part 1): an order
-- and its lines are written in one call, a line maps to an own article through
-- the article, the supplier reference or the catalog, a mapped line of a job's
-- order is planned on the job once, a repeat creates nothing, cancelling
-- removes what the order planned, and no client role reads an order.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('c1900000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'order-admin@example.test', '', now(), '{}', '{}', now(), now()),
  ('c1900000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'order-employee@example.test', '', now(), '{}', '{}', now(), now()),
  ('c1900000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'order-foreign@example.test', '', now(), '{}', '{}', now(), now()),
  ('c1900000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'order-buero@example.test', '', now(), '{}', '{}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code)
values ('c1900000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg GmbH',
  'c1900000-0000-4000-8000-000000000001', 'ORDER19'),
  ('c1900000-0000-4000-8000-000000000011', 'Bäderwelt Fremd GmbH',
  'c1900000-0000-4000-8000-000000000003', 'ORDFOREIGN');
insert into public.organization_members (organization_id, user_id, role)
values ('c1900000-0000-4000-8000-000000000010', 'c1900000-0000-4000-8000-000000000002', 'employee'),
  ('c1900000-0000-4000-8000-000000000010', 'c1900000-0000-4000-8000-000000000004', 'buero');
insert into public.inventory_suppliers (id, organization_id, name)
values ('c1900000-0000-4000-8000-000000000060', 'c1900000-0000-4000-8000-000000000010', 'Großhandel Nordrohr'),
  ('c1900000-0000-4000-8000-000000000061', 'c1900000-0000-4000-8000-000000000010', 'Haustechnik Süd'),
  ('c1900000-0000-4000-8000-000000000062', 'c1900000-0000-4000-8000-000000000011', 'Fremdlieferant');
insert into public.inventory_items (id, organization_id, name, item_type, unit)
values ('c1900000-0000-4000-8000-000000000020', 'c1900000-0000-4000-8000-000000000010',
  'Pressfitting 15 mm', 'material', 'piece'),
  ('c1900000-0000-4000-8000-000000000021', 'c1900000-0000-4000-8000-000000000010',
  'Kupferrohr 15 mm', 'material', 'meter'),
  ('c1900000-0000-4000-8000-000000000022', 'c1900000-0000-4000-8000-000000000011',
  'Fremdes Ventil', 'material', 'piece');
-- Nordrohr sells the pipe as rings: 1 Ring = 50 m.
insert into public.inventory_item_suppliers (organization_id, item_id, supplier_id, supplier_article_number,
  purchase_unit, pack_quantity, base_quantity, is_preferred)
values ('c1900000-0000-4000-8000-000000000010', 'c1900000-0000-4000-8000-000000000021',
  'c1900000-0000-4000-8000-000000000060', 'NR-CU15', 'coil', 1, 50, true),
-- The same wholesaler also sells it in short rings under another number: 1 Ring = 25 m.
  ('c1900000-0000-4000-8000-000000000010', 'c1900000-0000-4000-8000-000000000021',
  'c1900000-0000-4000-8000-000000000060', 'NR-CU15-K', 'coil', 1, 25, false);
insert into public.inventory_supplier_catalog_imports (id, organization_id, supplier_id, status, file_names,
  content_hash, created_by, confirmed_at)
values ('c1900000-0000-4000-8000-000000000070', 'c1900000-0000-4000-8000-000000000010',
  'c1900000-0000-4000-8000-000000000060', 'confirmed', array['lieferung'], repeat('c', 64),
  'c1900000-0000-4000-8000-000000000001', now());
insert into public.inventory_supplier_catalog_articles (id, organization_id, supplier_id, article_number, name,
  name_addition, unit, unit_text, price_quantity, price_kind, price_cents, import_id)
values ('c1900000-0000-4000-8000-000000000071', 'c1900000-0000-4000-8000-000000000010',
  'c1900000-0000-4000-8000-000000000060', 'NR-KH22', 'Kugelhahn 22 mm', '', 'piece', 'Stück', 1, 'net', 1290,
  'c1900000-0000-4000-8000-000000000070');
insert into public.inventory_locations (id, organization_id, name, location_type)
values ('c1900000-0000-4000-8000-000000000030', 'c1900000-0000-4000-8000-000000000010', 'Hauptlager', 'storage'),
  ('c1900000-0000-4000-8000-000000000032', 'c1900000-0000-4000-8000-000000000011', 'Fremdlager', 'storage');
insert into public.projects (id, organization_id, name, created_by)
values ('c1900000-0000-4000-8000-000000000040', 'c1900000-0000-4000-8000-000000000010',
  'Neubau Lindenweg', 'c1900000-0000-4000-8000-000000000001');
insert into public.jobs (id, organization_id, title, created_by, project_id)
values ('c1900000-0000-4000-8000-000000000050', 'c1900000-0000-4000-8000-000000000010', 'Bad Erdgeschoss',
  'c1900000-0000-4000-8000-000000000001', null),
  ('c1900000-0000-4000-8000-000000000051', 'c1900000-0000-4000-8000-000000000011', 'Fremder Auftrag',
  'c1900000-0000-4000-8000-000000000003', null);

-- This assertion goes red on main before the migration exists.
do $$ begin
  if to_regprocedure('public.create_purchase_order(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text,text,text,jsonb)') is null
    or to_regprocedure('public.cancel_purchase_order(uuid,uuid,uuid)') is null then
    raise exception 'an order from a wholesaler must be recorded and cancelled through database functions';
  end if;
end $$;

create function pg_temp.refusal(command text) returns text language plpgsql as $$
begin execute command; return 'booked'; exception when others then return sqlerrm; end $$;

-- An order for a job maps each line, plans the mapped lines on the job once, and keeps the rest unplanned.
do $$
declare
  org constant uuid := 'c1900000-0000-4000-8000-000000000010';
  admin constant uuid := 'c1900000-0000-4000-8000-000000000001';
  job constant uuid := 'c1900000-0000-4000-8000-000000000050';
  operation constant uuid := 'c1900000-0000-4000-8000-0000000000f1';
  lines constant jsonb := jsonb_build_array(
    jsonb_build_object('itemId', 'c1900000-0000-4000-8000-000000000020', 'quantity', 12,
      'unitText', 'Stück', 'unit', 'piece', 'priceCents', 245, 'priceQuantity', 1),
    jsonb_build_object('supplierArticleNumber', 'NR-CU15', 'quantity', 2, 'unitText', 'Ring', 'unit', 'coil'),
    jsonb_build_object('catalogArticleId', 'c1900000-0000-4000-8000-000000000071', 'quantity', 3,
      'unitText', 'Stück', 'unit', 'piece'),
    jsonb_build_object('supplierArticleNumber', 'NR-UNBEKANNT', 'shortText', 'Sonderteil', 'quantity', 1,
      'unitText', 'Kolli'));
  new_order uuid;
  repeat_id uuid;
  adopted uuid;
begin
  new_order := public.create_purchase_order(org, admin, operation, 'c1900000-0000-4000-8000-000000000060',
    job, null, null, 'bestellt', '4711-AB', 'Bad EG Lindenweg', lines);
  if (select state from public.inventory_purchase_orders where id = new_order) is distinct from 'bestellt'
    or (select count(*) from public.inventory_purchase_order_lines where order_id = new_order) <> 4 then
    raise exception 'an order must keep its state and every line as stated';
  end if;
  if (select quantity_in_base_unit from public.inventory_purchase_order_lines where order_id = new_order and position = 2)
    is distinct from 100.000
    or (select item_id from public.inventory_purchase_order_lines where order_id = new_order and position = 2)
      is distinct from 'c1900000-0000-4000-8000-000000000021'::uuid then
    raise exception 'a line in the supplier''s purchase unit must map through its reference and convert to base units';
  end if;
  if (select base_unit from public.inventory_purchase_order_lines where order_id = new_order and position = 2)
    is distinct from 'meter' then
    raise exception 'a converted line must keep the base unit it counts in';
  end if;
  select item_id into adopted from public.inventory_purchase_order_lines where order_id = new_order and position = 3;
  if adopted is null or not exists (
    select 1 from public.inventory_item_suppliers
    where item_id = adopted and supplier_article_number = 'NR-KH22'
  ) then
    raise exception 'a catalog article must become an own article with its supplier reference on first use';
  end if;
  if (select item_id from public.inventory_purchase_order_lines where order_id = new_order and position = 4) is not null
    or (select unit from public.inventory_purchase_order_lines where order_id = new_order and position = 4) is not null
    or (select quantity_in_base_unit from public.inventory_purchase_order_lines where order_id = new_order and position = 4)
      is not null then
    raise exception 'a line without an article or a unit from the list must stay unmapped, never Stück';
  end if;
  if (select count(*) from public.job_material_lines
      where job_id = job and source_kind = 'purchase_order_line') <> 3
    or (select planned_quantity from public.job_material_lines material
        join public.inventory_purchase_order_lines line on line.id = material.source_id
        where line.order_id = new_order and line.position = 2) is distinct from 100.000 then
    raise exception 'each mapped line of a job''s order must be planned on the job in base units, the unmapped one not';
  end if;

  repeat_id := public.create_purchase_order(org, admin, operation, 'c1900000-0000-4000-8000-000000000060',
    job, null, null, 'bestellt', '4711-AB', 'Bad EG Lindenweg', lines);
  if repeat_id is distinct from new_order
    or (select count(*) from public.inventory_purchase_orders where organization_id = org) <> 1
    or (select count(*) from public.job_material_lines where job_id = job) <> 3 then
    raise exception 'a repeated order must answer the first order and create nothing';
  end if;
  -- Only the target differs from the first call.
  if pg_temp.refusal(format('select public.create_purchase_order(%L, %L, %L, %L, null, null, %L, %L, %L, %L, %L)',
      org, admin, operation, 'c1900000-0000-4000-8000-000000000060',
      'c1900000-0000-4000-8000-000000000030', 'bestellt', '4711-AB', 'Bad EG Lindenweg', lines))
      is distinct from 'purchase_order_idempotency_conflict' then
    raise exception 'a repeat with another target must be refused';
  end if;
end $$;

-- A Lager's order plans nothing; Büro may record one, with a warenkorb state.
do $$
declare
  new_order uuid;
begin
  new_order := public.create_purchase_order('c1900000-0000-4000-8000-000000000010',
    'c1900000-0000-4000-8000-000000000004', 'c1900000-0000-4000-8000-0000000000f2',
    'c1900000-0000-4000-8000-000000000061', null, null, 'c1900000-0000-4000-8000-000000000030',
    'warenkorb', null, null,
    jsonb_build_array(jsonb_build_object('itemId', 'c1900000-0000-4000-8000-000000000020', 'quantity', 50,
      'unitText', 'Stück', 'unit', 'piece')));
  if (select state from public.inventory_purchase_orders where id = new_order) is distinct from 'warenkorb'
    or exists (select 1 from public.job_material_lines material
      join public.inventory_purchase_order_lines line on line.id = material.source_id
      where line.order_id = new_order) then
    raise exception 'an order for a Lager must plan nothing on any job';
  end if;
end $$;

-- A line converts through the reference whose number it names; a chosen article counts in the shown unit.
do $$
declare
  org constant uuid := 'c1900000-0000-4000-8000-000000000010';
  admin constant uuid := 'c1900000-0000-4000-8000-000000000001';
  new_order uuid;
begin
  new_order := public.create_purchase_order(org, admin, 'c1900000-0000-4000-8000-0000000000f3',
    'c1900000-0000-4000-8000-000000000060', null, null, 'c1900000-0000-4000-8000-000000000030', 'bestellt',
    null, null, jsonb_build_array(
      jsonb_build_object('supplierArticleNumber', 'NR-CU15-K', 'quantity', 2, 'unitText', 'Ring', 'unit', 'coil')));
  if (select quantity_in_base_unit from public.inventory_purchase_order_lines where order_id = new_order) is distinct from 50.000 then
    raise exception 'a line must convert through the reference whose article number it names';
  end if;
  -- 20 000 000 rings of 50 m exceed what a line keeps in base units: refused by name, not by overflow.
  if pg_temp.refusal(format('select public.create_purchase_order(%L, %L, gen_random_uuid(), %L, null, null, %L, %L, null, null, %L)',
      org, admin, 'c1900000-0000-4000-8000-000000000060', 'c1900000-0000-4000-8000-000000000030', 'bestellt',
      jsonb_build_array(jsonb_build_object('supplierArticleNumber', 'NR-CU15', 'quantity', 20000000,
        'unitText', 'Ring', 'unit', 'coil')))) is distinct from 'order_line_quantity_too_large' then
    raise exception 'a converted quantity past the column''s range must be refused by name';
  end if;
  new_order := public.create_purchase_order(org, admin, 'c1900000-0000-4000-8000-0000000000f5',
    'c1900000-0000-4000-8000-000000000060', null, null, 'c1900000-0000-4000-8000-000000000030', 'warenkorb',
    null, null, jsonb_build_array(jsonb_build_object('supplierArticleNumber', 'NR-UNBEKANNT', 'shortText', 'Sonderteil',
      'quantity', 1, 'unitText', 'Kolli', 'unit', 'kolli')));
  if (select unit from public.inventory_purchase_order_lines where order_id = new_order) is not null then
    raise exception 'a code no article counts in must not be kept as the line''s unit';
  end if;
  if pg_temp.refusal(format('select public.create_purchase_order(%L, %L, gen_random_uuid(), %L, null, null, %L, %L, null, null, %L)',
      org, admin, 'c1900000-0000-4000-8000-000000000061', 'c1900000-0000-4000-8000-000000000030', 'bestellt',
      jsonb_build_array(jsonb_build_object('itemId', 'c1900000-0000-4000-8000-000000000021', 'quantity', 5,
        'unitText', 'Stück', 'unit', 'piece')))) is distinct from 'unit_changed' then
    raise exception 'a chosen article must be refused when it does not count in the shown unit';
  end if;
  if pg_temp.refusal(format('select public.create_purchase_order(%L, %L, gen_random_uuid(), %L, null, null, %L, %L, null, null, %L)',
      org, admin, 'c1900000-0000-4000-8000-000000000061', 'c1900000-0000-4000-8000-000000000030', 'bestellt',
      jsonb_build_array(jsonb_build_object('itemId', 'c1900000-0000-4000-8000-000000000020', 'quantity', 5,
        'unitText', 'Stück', 'unit', 'piece', 'baseUnit', 'meter')))) is distinct from 'unit_changed' then
    raise exception 'a chosen article must be refused when its base unit is no longer the one shown';
  end if;
  if pg_temp.refusal(format('select public.create_purchase_order(%L, %L, gen_random_uuid(), %L, null, null, %L, %L, null, null, %L)',
      org, admin, 'c1900000-0000-4000-8000-000000000061', 'c1900000-0000-4000-8000-000000000030', 'bestellt',
      jsonb_build_array(jsonb_build_object('itemId', 'c1900000-0000-4000-8000-000000000020', 'quantity', 1.2345,
        'unitText', 'Stück', 'unit', 'piece')))) is distinct from 'invalid_input' then
    raise exception 'a quantity with more than three decimals must be refused, never rounded';
  end if;
end $$;

-- A project whose job has an open order keeps the job's planned material: its delete is refused.
do $$
declare
  org constant uuid := 'c1900000-0000-4000-8000-000000000010';
  admin constant uuid := 'c1900000-0000-4000-8000-000000000001';
  project_job constant uuid := 'c1900000-0000-4000-8000-000000000052';
begin
  insert into public.jobs (id, organization_id, title, created_by, project_id)
  values (project_job, org, 'Heizung Neubau', admin, 'c1900000-0000-4000-8000-000000000040');
  perform public.create_purchase_order(org, admin, 'c1900000-0000-4000-8000-0000000000f4',
    'c1900000-0000-4000-8000-000000000060', project_job, null, null, 'bestellt', null, null,
    jsonb_build_array(jsonb_build_object('itemId', 'c1900000-0000-4000-8000-000000000020', 'quantity', 4,
      'unitText', 'Stück', 'unit', 'piece')));
  if pg_temp.refusal('delete from public.projects where id = ''c1900000-0000-4000-8000-000000000040''')
      is distinct from 'work_with_history_cannot_be_deleted'
    or not exists (select 1 from public.job_material_lines
      where job_id = project_job and source_kind = 'purchase_order_line') then
    raise exception 'a project whose job has an open order must keep the job and its planned material';
  end if;
  -- Also once the office removed the line the order planned: the open order keeps the job in its project.
  perform public.remove_job_material_line(org, admin, (select id from public.job_material_lines
    where job_id = project_job and source_kind = 'purchase_order_line'));
  if pg_temp.refusal('delete from public.projects where id = ''c1900000-0000-4000-8000-000000000040''')
      is distinct from 'work_with_history_cannot_be_deleted' then
    raise exception 'a project whose job has an open order must stay, also without planned lines';
  end if;
end $$;

-- A repeat with other values is refused, never answered with the first order.
do $$ begin
  if pg_temp.refusal(format('select public.create_purchase_order(%L, %L, %L, %L, %L, null, null, %L, %L, %L, %L)',
      'c1900000-0000-4000-8000-000000000010', 'c1900000-0000-4000-8000-000000000001',
      'c1900000-0000-4000-8000-0000000000f1', 'c1900000-0000-4000-8000-000000000060',
      'c1900000-0000-4000-8000-000000000050', 'bestellt', '4711-AB', 'Bad OG',
      (select request -> 'lines' from public.inventory_purchase_orders
        where operation_id = 'c1900000-0000-4000-8000-0000000000f1'))) is distinct from 'purchase_order_idempotency_conflict'
    or pg_temp.refusal(format('select public.create_purchase_order(%L, %L, %L, %L, %L, null, null, %L, %L, %L, %L)',
      'c1900000-0000-4000-8000-000000000010', 'c1900000-0000-4000-8000-000000000001',
      'c1900000-0000-4000-8000-0000000000f1', 'c1900000-0000-4000-8000-000000000060',
      'c1900000-0000-4000-8000-000000000050', 'bestellt', '4711-AB', 'Bad EG Lindenweg',
      jsonb_build_array(jsonb_build_object('itemId', 'c1900000-0000-4000-8000-000000000020', 'quantity', 13,
        'unitText', 'Stück', 'unit', 'piece')))) is distinct from 'purchase_order_idempotency_conflict' then
    raise exception 'a repeat with another Kommission or other lines must be refused';
  end if;
end $$;

-- A line planned from an order keeps its article, for every writer.
do $$ begin
  if pg_temp.refusal('update public.job_material_lines set item_id = ''c1900000-0000-4000-8000-000000000021''
      where source_kind = ''purchase_order_line'' and item_id = ''c1900000-0000-4000-8000-000000000020''')
    is distinct from 'material_line_ordered' then
    raise exception 'an order-planned line must refuse another article';
  end if;
end $$;

-- Lower roles and foreign records are refused before anything is written.
do $$
declare
  org constant uuid := 'c1900000-0000-4000-8000-000000000010';
  admin constant uuid := 'c1900000-0000-4000-8000-000000000001';
  supplier constant uuid := 'c1900000-0000-4000-8000-000000000060';
  piece_line constant jsonb := jsonb_build_array(jsonb_build_object(
    'itemId', 'c1900000-0000-4000-8000-000000000020', 'quantity', 1, 'unitText', 'Stück', 'unit', 'piece'));
  orders_before bigint := (select count(*) from public.inventory_purchase_orders where organization_id = org);
  outcome text;
begin
  outcome := pg_temp.refusal(format('select public.create_purchase_order(%L, %L, gen_random_uuid(), %L, %L, null, null, %L, null, null, %L)',
    org, 'c1900000-0000-4000-8000-000000000002', supplier, 'c1900000-0000-4000-8000-000000000050', 'bestellt', piece_line));
  if outcome is distinct from 'not_authorized' then
    raise exception 'an employee must not record an order: %', outcome;
  end if;
  outcome := pg_temp.refusal(format('select public.create_purchase_order(%L, %L, gen_random_uuid(), %L, %L, null, null, %L, null, null, %L)',
    org, admin, 'c1900000-0000-4000-8000-000000000062', 'c1900000-0000-4000-8000-000000000050', 'bestellt', piece_line));
  if outcome is distinct from 'supplier_not_found' then
    raise exception 'a foreign supplier must be refused: %', outcome;
  end if;
  outcome := pg_temp.refusal(format('select public.create_purchase_order(%L, %L, gen_random_uuid(), %L, %L, null, null, %L, null, null, %L)',
    org, admin, supplier, 'c1900000-0000-4000-8000-000000000051', 'bestellt', piece_line));
  if outcome is distinct from 'job_not_found' then
    raise exception 'a foreign job must be refused: %', outcome;
  end if;
  outcome := pg_temp.refusal(format('select public.create_purchase_order(%L, %L, gen_random_uuid(), %L, null, null, %L, %L, null, null, %L)',
    org, admin, supplier, 'c1900000-0000-4000-8000-000000000032', 'bestellt', piece_line));
  if outcome is distinct from 'location_not_found' then
    raise exception 'a foreign Lager must be refused: %', outcome;
  end if;
  outcome := pg_temp.refusal(format('select public.create_purchase_order(%L, %L, gen_random_uuid(), %L, %L, null, null, %L, null, null, %L)',
    org, admin, supplier, 'c1900000-0000-4000-8000-000000000050', 'bestellt',
    jsonb_build_array(jsonb_build_object('itemId', 'c1900000-0000-4000-8000-000000000022', 'quantity', 1,
      'unitText', 'Stück', 'unit', 'piece'))));
  if outcome is distinct from 'item_not_found' then
    raise exception 'a foreign article must be refused: %', outcome;
  end if;
  outcome := pg_temp.refusal(format('select public.create_purchase_order(%L, %L, gen_random_uuid(), %L, %L, null, null, %L, null, null, %L)',
    org, admin, 'c1900000-0000-4000-8000-000000000061', 'c1900000-0000-4000-8000-000000000050', 'bestellt',
    jsonb_build_array(jsonb_build_object('catalogArticleId', 'c1900000-0000-4000-8000-000000000071', 'quantity', 1,
      'unitText', 'Stück', 'unit', 'piece'))));
  if outcome is distinct from 'catalog_article_not_found' then
    raise exception 'another supplier''s catalog article must be refused: %', outcome;
  end if;
  outcome := pg_temp.refusal(format('select public.create_purchase_order(%L, %L, gen_random_uuid(), %L, %L, null, null, %L, null, null, %L)',
    org, admin, supplier, 'c1900000-0000-4000-8000-000000000050', 'geliefert', piece_line));
  if outcome is distinct from 'invalid_input' then
    raise exception 'an order must start as warenkorb or bestellt: %', outcome;
  end if;
  if (select count(*) from public.inventory_purchase_orders where organization_id = org) is distinct from orders_before then
    raise exception 'a refused order must leave nothing behind';
  end if;
end $$;

-- Cancelling removes what the order planned, releases its reservations, and is refused for lower roles.
do $$
declare
  org constant uuid := 'c1900000-0000-4000-8000-000000000010';
  admin constant uuid := 'c1900000-0000-4000-8000-000000000001';
  new_order uuid := (select id from public.inventory_purchase_orders
    where operation_id = 'c1900000-0000-4000-8000-0000000000f1');
  fitting_line uuid;
  outcome text;
begin
  select material.id into fitting_line from public.job_material_lines material
  join public.inventory_purchase_order_lines line on line.id = material.source_id
  where line.order_id = new_order and line.position = 1;
  perform public.record_inventory_movement(org, admin, 'c1900000-0000-4000-8000-000000000020',
    'c1900000-0000-4000-8000-000000000030', 'initial_count', 20);
  perform public.set_job_material_reservation(org, admin, fitting_line, 'c1900000-0000-4000-8000-000000000020',
    'c1900000-0000-4000-8000-000000000030', 5);

  outcome := pg_temp.refusal(format('select public.cancel_purchase_order(%L, %L, %L)',
    org, 'c1900000-0000-4000-8000-000000000002', new_order));
  if outcome is distinct from 'not_authorized' then
    raise exception 'an employee must not cancel an order: %', outcome;
  end if;
  outcome := pg_temp.refusal(format('select public.cancel_purchase_order(%L, %L, %L)',
    'c1900000-0000-4000-8000-000000000011', 'c1900000-0000-4000-8000-000000000003', new_order));
  if outcome is distinct from 'order_not_found' then
    raise exception 'another organization must not cancel the order: %', outcome;
  end if;

  -- Called before the checks: one expression may read its subqueries before the call.
  outcome := public.cancel_purchase_order(org, admin, new_order);
  if outcome is distinct from 'storniert'
    or (select state from public.inventory_purchase_orders where id = new_order) is distinct from 'storniert'
    or (select cancelled_by from public.inventory_purchase_orders where id = new_order) is distinct from admin then
    raise exception 'a cancelled order must be storniert and name who cancelled it';
  end if;
  if exists (select 1 from public.job_material_lines material
      join public.inventory_purchase_order_lines line on line.id = material.source_id
      where line.order_id = new_order)
    or exists (select 1 from public.inventory_reservations where job_material_line_id = fitting_line)
    or not exists (select 1 from public.inventory_reservation_events
      where job_material_line_id = fitting_line and kind = 'line_removed' and actor_id = admin) then
    raise exception 'cancelling must remove the planned lines and release their reservations, attributed';
  end if;
  if public.cancel_purchase_order(org, admin, new_order) is distinct from 'storniert' then
    raise exception 'cancelling again must change nothing';
  end if;
  if public.create_purchase_order(org, admin, 'c1900000-0000-4000-8000-0000000000f1',
      'c1900000-0000-4000-8000-000000000060', 'c1900000-0000-4000-8000-000000000050', null, null, 'bestellt',
      '4711-AB', 'Bad EG Lindenweg', (select request -> 'lines' from public.inventory_purchase_orders
        where id = new_order)) is distinct from new_order then
    raise exception 'an identical repeat must answer the first order, also once it is cancelled';
  end if;
end $$;

-- An order is history: its job cannot be deleted from under it.
do $$ begin
  if pg_temp.refusal('delete from public.jobs where id = ''c1900000-0000-4000-8000-000000000050''')
    not like '%inventory_purchase_orders%' then
    raise exception 'a job with an order must not be deleted';
  end if;
end $$;

-- A line never names another organization's order.
do $$ begin
  if pg_temp.refusal(format('insert into public.inventory_purchase_order_lines (organization_id, order_id, position,
      short_text, quantity, unit_text) values (%L, %L, 99, %L, 1, %L)', 'c1900000-0000-4000-8000-000000000011',
      (select id from public.inventory_purchase_orders where operation_id = 'c1900000-0000-4000-8000-0000000000f1'),
      'Fremd', 'Stück')) not like '%violates foreign key constraint%' then
    raise exception 'an order line must stay inside its order''s organization';
  end if;
end $$;

-- The organization's teardown takes its orders with their suppliers, work, Lager and articles.
do $$ begin
  perform set_config('app.deleting_organization_ids', 'c1900000-0000-4000-8000-000000000010', true);
  delete from public.organizations where id = 'c1900000-0000-4000-8000-000000000010';
  if exists (select 1 from public.inventory_purchase_orders where organization_id = 'c1900000-0000-4000-8000-000000000010')
    or exists (select 1 from public.inventory_purchase_order_lines
      where organization_id = 'c1900000-0000-4000-8000-000000000010') then
    raise exception 'the organization''s teardown must take its orders and their lines';
  end if;
end $$;

-- No client role reads or writes an order.
set local role authenticated;
do $$ begin
  perform 1 from public.inventory_purchase_orders;
  raise exception 'authenticated must not read orders';
exception when insufficient_privilege then null;
end $$;
do $$ begin
  perform 1 from public.inventory_purchase_order_lines;
  raise exception 'authenticated must not read order lines';
exception when insufficient_privilege then null;
end $$;
reset role;

rollback;
