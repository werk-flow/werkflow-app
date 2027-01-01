-- Saving an inventory item and importing a CSV row each apply completely or
-- not at all (migration 20261004151000_save_inventory_items_atomically.sql):
-- the item, its primary barcode and its first stock movement commit together,
-- a refused later step leaves no item, barcode or movement behind, every
-- reference stays inside the organization, and only a manager of the
-- organization saves through the service role. An unplanned material take
-- creates its line and books the take together
-- (migration 20261004151100_take_unplanned_material_atomically.sql). An
-- article created again under the same attempt key exists once (migration
-- 20271222120212_create_an_article_once.sql). A new organization starts with its default categories (migration
-- 20260706110018_inventory_v1_schema.sql).
begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
('99100000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'inventory-atomic-admin@example.test', '', now(), '{}', '{}', now(), now()),
('99100000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'inventory-atomic-employee@example.test', '', now(), '{}', '{}', now(), now()),
('99100000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000',
 'authenticated', 'authenticated', 'inventory-atomic-foreign@example.test', '', now(), '{}', '{}', now(), now());

insert into public.organizations (id, name, admin_id, unique_code) values
('99100000-0000-4000-8000-000000000010', 'Inventory atomic', '99100000-0000-4000-8000-000000000001', 'INVATOMC'),
('99100000-0000-4000-8000-000000000011', 'Inventory foreign', '99100000-0000-4000-8000-000000000003', 'INVFORGN');
insert into public.organization_members (organization_id, user_id, role) values
('99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000002', 'employee');

insert into public.inventory_locations (id, organization_id, name, location_type, created_by) values
('99100000-0000-4000-8000-000000000020', '99100000-0000-4000-8000-000000000010', 'Atomic shelf', 'storage',
 '99100000-0000-4000-8000-000000000001'),
('99100000-0000-4000-8000-000000000021', '99100000-0000-4000-8000-000000000011', 'Foreign shelf', 'storage',
 '99100000-0000-4000-8000-000000000003');
insert into public.inventory_categories (id, organization_id, name) values
('99100000-0000-4000-8000-000000000022', '99100000-0000-4000-8000-000000000011', 'Foreign category');
insert into public.inventory_items (id, organization_id, name, item_type, unit, internal_sku, created_by) values
('99100000-0000-4000-8000-000000000030', '99100000-0000-4000-8000-000000000010', 'Existing pipe', 'material',
 'piece', 'SKU-EXIST', '99100000-0000-4000-8000-000000000001'),
('99100000-0000-4000-8000-000000000031', '99100000-0000-4000-8000-000000000011', 'Foreign pipe', 'material',
 'piece', null, '99100000-0000-4000-8000-000000000003');
insert into public.inventory_item_barcodes (organization_id, item_id, barcode_value, is_primary) values
('99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000030', 'CODE-TAKEN', true);
insert into public.inventory_import_batches (id, organization_id, file_name, created_by) values
('99100000-0000-4000-8000-000000000040', '99100000-0000-4000-8000-000000000010', 'bestand.csv',
 '99100000-0000-4000-8000-000000000001'),
('99100000-0000-4000-8000-000000000041', '99100000-0000-4000-8000-000000000011', 'fremd.csv',
 '99100000-0000-4000-8000-000000000003');

insert into public.projects (id, organization_id, name, project_number, created_by) values
('99100000-0000-4000-8000-000000000050', '99100000-0000-4000-8000-000000000010', 'Atomic project', 'ATOMIC-P',
 '99100000-0000-4000-8000-000000000001');
insert into public.jobs (id, organization_id, title, job_number, created_by, project_id) values
('99100000-0000-4000-8000-000000000051', '99100000-0000-4000-8000-000000000010', 'Assigned job', 'ATOMIC-1',
 '99100000-0000-4000-8000-000000000001', '99100000-0000-4000-8000-000000000050'),
('99100000-0000-4000-8000-000000000052', '99100000-0000-4000-8000-000000000010', 'Unassigned job', 'ATOMIC-2',
 '99100000-0000-4000-8000-000000000001', null),
('99100000-0000-4000-8000-000000000053', '99100000-0000-4000-8000-000000000011', 'Foreign job', 'FOREIGN-1',
 '99100000-0000-4000-8000-000000000003', null);
insert into public.job_assignments (organization_id, job_id, user_id, assigned_by) values
('99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000051',
 '99100000-0000-4000-8000-000000000002', '99100000-0000-4000-8000-000000000001');

-- Runs the statement and expects the named refusal.
create function pg_temp.expect_refusal(p_label text, p_statement text, p_code text)
returns void
language plpgsql
as $$
begin
  execute p_statement;
  raise exception '% was not refused', p_label;
exception when others then
  if sqlerrm is distinct from p_code then
    raise exception '% refused with "%" instead of %', p_label, sqlerrm, p_code;
  end if;
end;
$$;
grant execute on function pg_temp.expect_refusal(text, text, text) to service_role;

-- The org's item, barcode and movement counts, to prove a refusal wrote nothing.
create view pg_temp.org_counts as
select
  (select count(*) from public.inventory_items where organization_id = '99100000-0000-4000-8000-000000000010') items,
  (select count(*) from public.inventory_item_barcodes where organization_id = '99100000-0000-4000-8000-000000000010') barcodes,
  (select count(*) from public.inventory_movements where organization_id = '99100000-0000-4000-8000-000000000010') movements,
  (select count(*) from public.inventory_categories where organization_id = '99100000-0000-4000-8000-000000000010') categories;
grant select on pg_temp.org_counts to service_role;

-- 0. Creating an organization creates its default categories in the same
-- transaction, in their order and marked as the system's, for that organization
-- alone. Opening Inventar only reads, so nothing else would add them.
do $$
declare
  v_defaults constant text[] := array[
    'Installation / Rohre & Fittings', 'Sanitär', 'Heizung', 'Klima / Lüftung',
    'Pumpen, Armaturen & Ventile', 'Befestigung & Verbrauchsmaterial', 'Dichtstoffe, Chemie & Pflege',
    'Werkzeuge & Maschinen', 'Mess- & Prüfgeräte', 'Elektro & Regelung', 'Sicherheit & Arbeitskleidung',
    'Sonstiges'];
  v_org uuid;
begin
  foreach v_org in array array[
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000011']::uuid[] loop
    if (select array_agg(category.name order by category.sort_order)
        from public.inventory_categories category
        where category.organization_id = v_org and category.is_system_default) is distinct from v_defaults then
      raise exception 'a new organization must start with the twelve default categories in their order: %', v_org;
    end if;
  end loop;
end $$;

set local role service_role;

-- 1. A create commits the item, its primary barcode and its first count together.
do $$
declare
  v_org constant uuid := '99100000-0000-4000-8000-000000000010';
  v_admin constant uuid := '99100000-0000-4000-8000-000000000001';
  v_shelf constant uuid := '99100000-0000-4000-8000-000000000020';
  v_item public.inventory_items;
  v_stock numeric;
  v_movement record;
begin
  v_item := public.save_inventory_item(
    v_org, v_admin, null,
    '{"name":"Kupferrohr","item_type":"material","unit":"meter","is_billable":true,"global_minimum_stock":0,
      "track_quantity":true,"track_individual_assets":false}'::jsonb,
    'Großhandel Nord', 'CODE-NEW', v_shelf, 5
  );
  if v_item.organization_id is distinct from v_org or v_item.created_by is distinct from v_admin or v_item.supplier_id is null then
    raise exception 'a create must save the item in the organization with its creator and its new supplier';
  end if;
  if not exists (
    select 1 from public.inventory_item_barcodes
    where item_id = v_item.id and barcode_value = 'CODE-NEW' and is_primary
  ) then
    raise exception 'a create must attach the barcode as the primary barcode';
  end if;
  select quantity_on_hand into v_stock from public.inventory_stock_levels
  where organization_id = v_org and item_id = v_item.id and location_id = v_shelf;
  select movement_type, quantity_delta, quantity_before, quantity_after, actor_id into v_movement
  from public.inventory_movements where item_id = v_item.id;
  if v_stock is distinct from 5 or v_movement.movement_type is distinct from 'initial_count' or v_movement.quantity_delta is distinct from 5
    or v_movement.quantity_before is distinct from 0 or v_movement.quantity_after is distinct from 5 or v_movement.actor_id is distinct from v_admin
  then
    raise exception 'a create with a first count must book one initial_count movement of 5 and a stock level of 5';
  end if;

  -- An edit with a new barcode makes it primary and keeps the old one attached.
  v_item := public.save_inventory_item(
    v_org, v_admin, v_item.id,
    '{"name":"Kupferrohr 15","item_type":"material","unit":"meter","is_billable":true,"global_minimum_stock":0,
      "track_quantity":true,"track_individual_assets":false}'::jsonb,
    null, 'CODE-NEWER', null, 0
  );
  if v_item.name is distinct from 'Kupferrohr 15'
    or (select count(*) from public.inventory_item_barcodes where item_id = v_item.id) <> 2
    or not exists (select 1 from public.inventory_item_barcodes
      where item_id = v_item.id and barcode_value = 'CODE-NEWER' and is_primary)
    or exists (select 1 from public.inventory_item_barcodes
      where item_id = v_item.id and barcode_value = 'CODE-NEW' and is_primary)
  then
    raise exception 'an edit must make the new barcode primary and keep the previous one as secondary';
  end if;
end;
$$;

-- 2. A refused later step leaves no item, barcode or movement behind.
create temporary table before_refusals as select * from pg_temp.org_counts;

select pg_temp.expect_refusal('a create with a barcode of another item', $sql$
  select public.save_inventory_item(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000001', null,
    '{"name":"Doppelt","item_type":"material","unit":"piece","is_billable":true,"global_minimum_stock":0,
      "track_quantity":true,"track_individual_assets":false}'::jsonb,
    null, 'CODE-TAKEN', '99100000-0000-4000-8000-000000000020', 3)
$sql$, 'barcode_taken');
select pg_temp.expect_refusal('a create whose first count the ledger refuses', $sql$
  select public.save_inventory_item(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000001', null,
    '{"name":"Ohne Bestand","item_type":"tool","unit":"piece","is_billable":true,"global_minimum_stock":0,
      "track_quantity":false,"track_individual_assets":true}'::jsonb,
    null, 'CODE-UNTRACKED', '99100000-0000-4000-8000-000000000020', 2)
$sql$, 'inventory item is not available for stock movement');
select pg_temp.expect_refusal('a first count without a Lager', $sql$
  select public.save_inventory_item(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000001', null,
    '{"name":"Ohne Lager","item_type":"material","unit":"piece","is_billable":true,"global_minimum_stock":0,
      "track_quantity":true,"track_individual_assets":false}'::jsonb,
    null, null, null, 2)
$sql$, 'location_required_for_initial_stock');
-- The row matches the existing item by SKU, but its barcode belongs to the item
-- created above; the category the row names would be created first.
select pg_temp.expect_refusal('an import row whose barcode belongs to another item', $sql$
  select public.import_inventory_row(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000001',
    '99100000-0000-4000-8000-000000000040',
    '{"name":"Existing pipe","item_type":"material","unit":"piece","is_billable":true,"global_minimum_stock":0,
      "internal_sku":"SKU-EXIST"}'::jsonb,
    'Neue Kategorie', null, 'Atomic shelf', 'CODE-NEW', 4, 'CSV-Import: bestand.csv')
$sql$, 'barcode_taken');

do $$
begin
  if (select row(items, barcodes, movements, categories) from pg_temp.org_counts)
    is distinct from (select row(items, barcodes, movements, categories) from before_refusals)
  then
    raise exception 'a refused save or import row must leave items, barcodes, movements and categories unchanged';
  end if;
end;
$$;

-- 3. References and the actor stay inside the organization and its managers.
select pg_temp.expect_refusal('a category of another organization', $sql$
  select public.save_inventory_item(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000001', null,
    '{"name":"Fremd","item_type":"material","unit":"piece","is_billable":true,"global_minimum_stock":0,
      "track_quantity":true,"track_individual_assets":false,
      "category_id":"99100000-0000-4000-8000-000000000022"}'::jsonb,
    null, null, null, 0)
$sql$, 'category_not_found');
select pg_temp.expect_refusal('a Lager of another organization', $sql$
  select public.save_inventory_item(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000001', null,
    '{"name":"Fremd","item_type":"material","unit":"piece","is_billable":true,"global_minimum_stock":0,
      "track_quantity":true,"track_individual_assets":false}'::jsonb,
    null, null, '99100000-0000-4000-8000-000000000021', 1)
$sql$, 'location_not_found');
select pg_temp.expect_refusal('an edit of another organization''s item', $sql$
  select public.save_inventory_item(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000001',
    '99100000-0000-4000-8000-000000000031',
    '{"name":"Übernommen","item_type":"material","unit":"piece","is_billable":true,"global_minimum_stock":0,
      "track_quantity":true,"track_individual_assets":false}'::jsonb,
    null, null, null, 0)
$sql$, 'item_not_found');
select pg_temp.expect_refusal('a save by a member of another organization', $sql$
  select public.save_inventory_item(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000003', null,
    '{"name":"Fremd","item_type":"material","unit":"piece","is_billable":true,"global_minimum_stock":0,
      "track_quantity":true,"track_individual_assets":false}'::jsonb,
    null, null, null, 0)
$sql$, 'not_authorized');
select pg_temp.expect_refusal('a save by an employee', $sql$
  select public.save_inventory_item(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000002', null,
    '{"name":"Mitarbeiter","item_type":"material","unit":"piece","is_billable":true,"global_minimum_stock":0,
      "track_quantity":true,"track_individual_assets":false}'::jsonb,
    null, null, null, 0)
$sql$, 'not_authorized');
select pg_temp.expect_refusal('an import into another organization''s batch', $sql$
  select public.import_inventory_row(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000001',
    '99100000-0000-4000-8000-000000000041',
    '{"name":"Fremd","item_type":"material","unit":"piece","is_billable":true,"global_minimum_stock":0}'::jsonb,
    null, null, null, null, 0, null)
$sql$, 'batch_not_found');

-- 4. Import rows: a new item's quantity is its first count, a matched item's a
--    receipt, a row without a Lager keeps its item and books nothing.
do $$
declare
  v_org constant uuid := '99100000-0000-4000-8000-000000000010';
  v_admin constant uuid := '99100000-0000-4000-8000-000000000001';
  v_batch constant uuid := '99100000-0000-4000-8000-000000000040';
  v_existing constant uuid := '99100000-0000-4000-8000-000000000030';
  v_outcome text;
  v_new_item uuid;
  v_movements_before integer;
begin
  v_outcome := public.import_inventory_row(
    v_org, v_admin, v_batch,
    '{"name":"Muffe","item_type":"material","unit":"piece","is_billable":true,"global_minimum_stock":0,
      "internal_sku":"SKU-MUFFE"}'::jsonb,
    'Fittings', 'Großhandel Süd', 'Neues Regal', 'CODE-MUFFE', 7, 'CSV-Import: bestand.csv'
  );
  select id into v_new_item from public.inventory_items where organization_id = v_org and internal_sku = 'SKU-MUFFE';
  if v_outcome is distinct from 'imported' or v_new_item is null
    or not exists (select 1 from public.inventory_item_barcodes
      where item_id = v_new_item and barcode_value = 'CODE-MUFFE' and is_primary)
    or not exists (select 1 from public.inventory_movements movement
      join public.inventory_locations location on location.id = movement.location_id
      where movement.item_id = v_new_item and movement.movement_type = 'initial_count'
        and movement.quantity_delta = 7 and movement.import_batch_id = v_batch
        and location.name = 'Neues Regal' and location.organization_id = v_org)
    or not exists (select 1 from public.inventory_items item
      join public.inventory_categories category on category.id = item.category_id
      join public.inventory_suppliers supplier on supplier.id = item.supplier_id
      where item.id = v_new_item and category.name = 'Fittings' and supplier.name = 'Großhandel Süd')
  then
    raise exception 'a new import row must create the item with category, supplier, Lager, primary barcode and a first count of 7';
  end if;

  v_outcome := public.import_inventory_row(
    v_org, v_admin, v_batch,
    '{"name":"Existing pipe","item_type":"material","unit":"piece","is_billable":true,"global_minimum_stock":0,
      "internal_sku":"SKU-EXIST"}'::jsonb,
    null, null, 'Atomic shelf', null, 3, 'CSV-Import: bestand.csv'
  );
  if v_outcome is distinct from 'imported' or (select count(*) from public.inventory_items
      where organization_id = v_org and internal_sku = 'SKU-EXIST') <> 1
    or not exists (select 1 from public.inventory_movements
      where item_id = v_existing and movement_type = 'stock_in' and quantity_delta = 3)
  then
    raise exception 'a matched import row must book a receipt on the existing item without a duplicate';
  end if;

  select count(*) into v_movements_before from public.inventory_movements where organization_id = v_org;
  v_outcome := public.import_inventory_row(
    v_org, v_admin, v_batch,
    '{"name":"Ohne Lager","item_type":"material","unit":"piece","is_billable":true,"global_minimum_stock":0}'::jsonb,
    null, null, null, 'CODE-NOLAGER', 2, 'CSV-Import: bestand.csv'
  );
  if v_outcome is distinct from 'missing_location'
    or not exists (select 1 from public.inventory_items item
      join public.inventory_item_barcodes barcode on barcode.item_id = item.id
      where item.organization_id = v_org and item.name = 'Ohne Lager' and barcode.barcode_value = 'CODE-NOLAGER')
    or (select count(*) from public.inventory_movements where organization_id = v_org) is distinct from v_movements_before
  then
    raise exception 'an import row without a Lager must keep its item and barcode and book nothing';
  end if;

  -- The ledger rule holds: every stock level equals the sum of its movements.
  if exists (
    select 1 from public.inventory_stock_levels stock
    where stock.organization_id = v_org
      and stock.quantity_on_hand <> (select coalesce(sum(movement.quantity_delta), 0)
        from public.inventory_movements movement
        where movement.item_id = stock.item_id and movement.location_id = stock.location_id)
  ) then
    raise exception 'every stock level must equal the sum of its movements';
  end if;
end;
$$;

-- 5. An unplanned take creates its line and books the take together; a
--    refused take leaves no line behind (migration 20261004151100). The
--    existing pipe holds 3 on the Atomic shelf after step 4.
do $$
declare
  v_org constant uuid := '99100000-0000-4000-8000-000000000010';
  v_employee constant uuid := '99100000-0000-4000-8000-000000000002';
  v_admin constant uuid := '99100000-0000-4000-8000-000000000001';
  v_item constant uuid := '99100000-0000-4000-8000-000000000030';
  v_shelf constant uuid := '99100000-0000-4000-8000-000000000020';
  v_job constant uuid := '99100000-0000-4000-8000-000000000051';
  v_project constant uuid := '99100000-0000-4000-8000-000000000050';
  v_after numeric;
begin
  v_after := public.take_unplanned_inventory_material(
    v_org, v_employee, v_job, null, v_item, v_shelf, 1, 'Für Auftrag entnommen', 'Nachgekauft'
  );
  if v_after is distinct from 2 or not exists (
    select 1 from public.job_material_lines line
    join public.inventory_movements movement on movement.job_material_line_id = line.id
    where line.job_id = v_job and line.project_id = v_project and line.item_id = v_item
      and line.is_unplanned and line.taken_quantity = 1 and line.notes = 'Nachgekauft'
      and line.preferred_location_id = v_shelf and line.created_by = v_employee
      and movement.movement_type = 'job_take' and movement.quantity_delta = -1
      and movement.job_id = v_job and movement.project_id = v_project
  ) then
    raise exception 'an assigned employee''s unplanned take must create the line with the job''s project and book the take on it';
  end if;

  v_after := public.take_unplanned_inventory_material(
    v_org, v_admin, null, v_project, v_item, v_shelf, 1, 'Für Projekt entnommen', null
  );
  if v_after is distinct from 1 or not exists (
    select 1 from public.job_material_lines line
    where line.job_id is null and line.project_id = v_project and line.is_unplanned and line.taken_quantity = 1
  ) then
    raise exception 'a manager''s unplanned project take must create a direct project line and book the take';
  end if;
end;
$$;

create temporary table lines_before_refused_takes as
select count(*) lines from public.job_material_lines where organization_id = '99100000-0000-4000-8000-000000000010';

select pg_temp.expect_refusal('a take beyond the stock', $sql$
  select public.take_unplanned_inventory_material(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000001',
    '99100000-0000-4000-8000-000000000051', null, '99100000-0000-4000-8000-000000000030',
    '99100000-0000-4000-8000-000000000020', 10, null, null)
$sql$, 'inventory stock cannot go below zero');
select pg_temp.expect_refusal('a take on an unassigned job by an employee', $sql$
  select public.take_unplanned_inventory_material(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000002',
    '99100000-0000-4000-8000-000000000052', null, '99100000-0000-4000-8000-000000000030',
    '99100000-0000-4000-8000-000000000020', 1, null, null)
$sql$, 'not_authorized');
select pg_temp.expect_refusal('a project take by an employee', $sql$
  select public.take_unplanned_inventory_material(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000002',
    null, '99100000-0000-4000-8000-000000000050', '99100000-0000-4000-8000-000000000030',
    '99100000-0000-4000-8000-000000000020', 1, null, null)
$sql$, 'not_authorized');
select pg_temp.expect_refusal('a take on another organization''s job', $sql$
  select public.take_unplanned_inventory_material(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000001',
    '99100000-0000-4000-8000-000000000053', null, '99100000-0000-4000-8000-000000000030',
    '99100000-0000-4000-8000-000000000020', 1, null, null)
$sql$, 'job_not_found');
select pg_temp.expect_refusal('a take of another organization''s item', $sql$
  select public.take_unplanned_inventory_material(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000001',
    '99100000-0000-4000-8000-000000000051', null, '99100000-0000-4000-8000-000000000031',
    '99100000-0000-4000-8000-000000000020', 1, null, null)
$sql$, 'item_not_found');
select pg_temp.expect_refusal('a take from another organization''s Lager', $sql$
  select public.take_unplanned_inventory_material(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000001',
    '99100000-0000-4000-8000-000000000051', null, '99100000-0000-4000-8000-000000000030',
    '99100000-0000-4000-8000-000000000021', 1, null, null)
$sql$, 'location_not_found');

do $$
begin
  if (select count(*) from public.job_material_lines where organization_id = '99100000-0000-4000-8000-000000000010')
    is distinct from (select lines from lines_before_refused_takes)
  then
    raise exception 'a refused unplanned take must leave no material line behind';
  end if;
end;
$$;

-- 6. A create sent again under its attempt key answers the article it saved
--    first; other values under that key are refused, and a refused create
--    leaves its key free (migration 20271222120212).
do $$
declare
  v_org constant uuid := '99100000-0000-4000-8000-000000000010';
  v_admin constant uuid := '99100000-0000-4000-8000-000000000001';
  v_shelf constant uuid := '99100000-0000-4000-8000-000000000020';
  v_key constant uuid := '99100000-0000-4000-8000-000000000060';
  v_fields constant jsonb := '{"name":"Pressbogen","item_type":"material","unit":"piece","is_billable":true,
    "global_minimum_stock":0,"track_quantity":true,"track_individual_assets":false,"purchase_price_cents":250}';
  v_first public.inventory_items;
  v_again public.inventory_items;
begin
  v_first := public.create_inventory_item_once(
    v_org, v_admin, v_key, v_fields, 'Großhandel Ost', 'CODE-ONCE', v_shelf, 5);
  v_again := public.create_inventory_item_once(
    v_org, v_admin, v_key, v_fields, 'Großhandel Ost', 'CODE-ONCE', v_shelf, 5);
  if v_first.id is null or v_first.organization_id is distinct from v_org or v_first.created_by is distinct from v_admin
    or v_first.name is distinct from 'Pressbogen' or v_first.purchase_price_cents is distinct from 250
  then
    raise exception 'a create under an attempt key must save the article with its values and its creator';
  end if;
  if to_jsonb(v_again) is distinct from to_jsonb(v_first) then
    raise exception 'a repeated create must answer the article of the first: % instead of %', v_again.id, v_first.id;
  end if;
  if (select count(*) from public.inventory_items where organization_id = v_org and name = 'Pressbogen')
    is distinct from 1
  then
    raise exception 'a repeated create must not save a second article';
  end if;
  if (select array_agg(row(movement_type::text, quantity_delta)::text) from public.inventory_movements
      where organization_id = v_org and item_id = v_first.id) is distinct from array['(initial_count,5.000)']
    or (select quantity_on_hand from public.inventory_stock_levels
      where item_id = v_first.id and location_id = v_shelf) is distinct from 5
  then
    raise exception 'a repeated create must leave one initial_count movement of 5 and a stock level of 5';
  end if;
end;
$$;

create temporary table before_changed_repeats as select * from pg_temp.org_counts;
select pg_temp.expect_refusal('a repeat with ' || changed.label, format($sql$
  select public.create_inventory_item_once(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000001',
    '99100000-0000-4000-8000-000000000060',
    '{"item_type":"material","unit":"piece","is_billable":true,"global_minimum_stock":0,"track_quantity":true,
      "track_individual_assets":false}'::jsonb || jsonb_build_object('name', %L::text, 'purchase_price_cents', %s),
    %L, %L, %L, %s)
$sql$, changed.name, changed.price, changed.supplier, changed.barcode, changed.location, changed.quantity), 'attempt_changed')
from (values
  ('another quantity', 'Pressbogen', 250, 'Großhandel Ost', 'CODE-ONCE', '99100000-0000-4000-8000-000000000020', 6),
  ('another name', 'Pressbogen 90°', 250, 'Großhandel Ost', 'CODE-ONCE', '99100000-0000-4000-8000-000000000020', 5),
  ('another price', 'Pressbogen', 275, 'Großhandel Ost', 'CODE-ONCE', '99100000-0000-4000-8000-000000000020', 5),
  ('another supplier', 'Pressbogen', 250, 'Großhandel West', 'CODE-ONCE', '99100000-0000-4000-8000-000000000020', 5),
  ('another barcode', 'Pressbogen', 250, 'Großhandel Ost', 'CODE-TWICE', '99100000-0000-4000-8000-000000000020', 5),
  ('another Lager', 'Pressbogen', 250, 'Großhandel Ost', 'CODE-ONCE', '99100000-0000-4000-8000-000000000021', 5),
  ('no Lager and no first count', 'Pressbogen', 250, 'Großhandel Ost', 'CODE-ONCE', null, 0)
) changed(label, name, price, supplier, barcode, location, quantity);
do $$
begin
  if (select row(items, barcodes, movements, categories) from pg_temp.org_counts)
    is distinct from (select row(items, barcodes, movements, categories) from before_changed_repeats)
  then
    raise exception 'a repeat with other values must leave items, barcodes, movements and categories unchanged';
  end if;
  if (select row(name, purchase_price_cents)::text from public.inventory_items
      where attempt_key = '99100000-0000-4000-8000-000000000060') is distinct from '(Pressbogen,250)'
  then
    raise exception 'a repeat with other values must leave the saved article unchanged';
  end if;
end;
$$;

-- The barcode belongs to the existing pipe; the corrected retry keeps the key.
select pg_temp.expect_refusal('a create under a key with a barcode of another item', $sql$
  select public.create_inventory_item_once(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000001',
    '99100000-0000-4000-8000-000000000061',
    '{"name":"Klemmring","item_type":"material","unit":"piece","is_billable":true,"global_minimum_stock":0,
      "track_quantity":true,"track_individual_assets":false}'::jsonb,
    null, 'CODE-TAKEN', null, 0)
$sql$, 'barcode_taken');
do $$
declare
  v_fields constant jsonb := '{"name":"Klemmring","item_type":"material","unit":"piece","is_billable":true,
    "global_minimum_stock":0,"track_quantity":true,"track_individual_assets":false}';
  v_item public.inventory_items;
  v_foreign public.inventory_items;
begin
  v_item := public.create_inventory_item_once(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000001',
    '99100000-0000-4000-8000-000000000061', v_fields, null, 'CODE-CORRECTED', null, 0);
  if v_item.attempt_key is distinct from '99100000-0000-4000-8000-000000000061'::uuid
    or (select count(*) from public.inventory_items
      where organization_id = '99100000-0000-4000-8000-000000000010' and name = 'Klemmring') is distinct from 1
  then
    raise exception 'a refused create must leave its key free for the corrected retry';
  end if;
  v_foreign := public.create_inventory_item_once(
    '99100000-0000-4000-8000-000000000011', '99100000-0000-4000-8000-000000000003',
    '99100000-0000-4000-8000-000000000061', v_fields, null, null, null, 0);
  if v_foreign.organization_id is distinct from '99100000-0000-4000-8000-000000000011'::uuid
    or v_foreign.id is not distinct from v_item.id
  then
    raise exception 'the same key in another organization must be its own attempt';
  end if;
  delete from public.inventory_items where id = v_foreign.id;
end;
$$;

select pg_temp.expect_refusal(refused.label, format($sql$
  select public.create_inventory_item_once(
    %L, %L, %L,
    '{"name":"Klemmring","item_type":"material","unit":"piece","is_billable":true,"global_minimum_stock":0,
      "track_quantity":true,"track_individual_assets":false}'::jsonb,
    null, null, null, 0)
$sql$, refused.organization, refused.actor, refused.key), refused.code)
from (values
  ('a repeat whose article no longer exists', '99100000-0000-4000-8000-000000000011',
   '99100000-0000-4000-8000-000000000003', '99100000-0000-4000-8000-000000000061', 'item_not_found'),
  ('a create without an attempt key', '99100000-0000-4000-8000-000000000010',
   '99100000-0000-4000-8000-000000000001', null, 'invalid_input'),
  ('a create under a key by an employee', '99100000-0000-4000-8000-000000000010',
   '99100000-0000-4000-8000-000000000002', '99100000-0000-4000-8000-000000000062', 'not_authorized'),
  ('a create under a key by a member of another organization', '99100000-0000-4000-8000-000000000010',
   '99100000-0000-4000-8000-000000000003', '99100000-0000-4000-8000-000000000062', 'not_authorized')
) refused(label, organization, actor, key, code);

do $$
declare
  v_create constant regprocedure :=
    'public.create_inventory_item_once(uuid, uuid, uuid, jsonb, text, text, uuid, numeric)'::regprocedure;
begin
  if has_function_privilege('anon', v_create, 'execute') or has_function_privilege('authenticated', v_create, 'execute')
    or not has_function_privilege('service_role', v_create, 'execute')
  then
    raise exception 'only the service role may execute create_inventory_item_once';
  end if;
end;
$$;

-- Only fields changed in the article dialog participate in its save.
do $$
declare
  v_org constant uuid := '99100000-0000-4000-8000-000000000010';
  v_admin constant uuid := '99100000-0000-4000-8000-000000000001';
  v_item public.inventory_items;
  v_id uuid;
  v_retry constant jsonb := '{"global_minimum_stock":12,"_expected":{"global_minimum_stock":5,"primary_barcode":null}}';
  v_before tid;
  v_barcode_before tid;
begin
  v_item := public.save_inventory_item(v_org, v_admin, null,
    '{"name":"Pipe","item_type":"material","unit":"meter","is_billable":true,"global_minimum_stock":5,
      "track_quantity":true,"track_individual_assets":false}', null, null, null, 0);
  v_id := v_item.id;
  perform public.save_inventory_item(v_org, v_admin, v_id,
    '{"notes":"Keep dry","_expected":{"notes":""}}', null, null, null, 0);
  v_item := public.save_inventory_item(v_org, v_admin, v_id,
    '{"name":"Copper pipe","_expected":{"name":"Pipe"}}', null, null, null, 0);
  if v_item.name is distinct from 'Copper pipe' or v_item.notes is distinct from 'Keep dry' then
    raise exception 'editing the name must keep the note another person added over an empty field';
  end if;

  -- Both the opened 5 and the repeated 12 must match the column with three decimal places.
  v_item := public.save_inventory_item(v_org, v_admin, v_id, v_retry, null, 'PIPE-B', null, 0);
  select ctid into strict v_before from public.inventory_items where id = v_id;
  select ctid into strict v_barcode_before from public.inventory_item_barcodes where item_id = v_id and is_primary;
  v_item := public.save_inventory_item(v_org, v_admin, v_id, v_retry, null, 'PIPE-B', null, 0);
  if v_item.global_minimum_stock is distinct from 12
    or (select ctid from public.inventory_items where id = v_id) is distinct from v_before
    or (select ctid from public.inventory_item_barcodes where item_id = v_id and is_primary)
      is distinct from v_barcode_before then
    raise exception 'a repeated minimum and barcode must return the saved article without another write';
  end if;

  -- An article saved before its texts were trimmed can hold outer blanks.
  perform public.save_inventory_item(v_org, v_admin, v_id,
    '{"manufacturer":" Sanha ","_expected":{"manufacturer":null}}', null, null, null, 0);
  v_item := public.save_inventory_item(v_org, v_admin, v_id,
    '{"manufacturer":"Sanha","_expected":{"manufacturer":" Sanha "}}', null, null, null, 0);
  if v_item.manufacturer is distinct from 'Sanha' then
    raise exception 'a save that only removes outer blanks must not count as a repeat';
  end if;
  select ctid into strict v_before from public.inventory_items where id = v_id;

  perform pg_temp.expect_refusal('an older minimum stock', format($sql$
    select public.save_inventory_item(%L, %L, %L,
      '{"global_minimum_stock":8,"_expected":{"global_minimum_stock":5}}', null, null, null, 0)
  $sql$, v_org, v_admin, v_id), 'item_changed');
  perform pg_temp.expect_refusal('an older primary barcode', format($sql$
    select public.save_inventory_item(%L, %L, %L,
      '{"name":"Other","_expected":{"name":"Copper pipe","primary_barcode":null}}', null, 'PIPE-A', null, 0)
  $sql$, v_org, v_admin, v_id), 'item_changed');
  if (select global_minimum_stock from public.inventory_items where id = v_id) is distinct from 12
    or (select ctid from public.inventory_items where id = v_id) is distinct from v_before
    or (select barcode_value from public.inventory_item_barcodes where item_id = v_id and is_primary)
      is distinct from 'PIPE-B'
    or exists (select 1 from public.inventory_item_barcodes where item_id = v_id and barcode_value = 'PIPE-A') then
    raise exception 'a stale edit must leave the entire article and the new primary barcode alone';
  end if;

  perform public.save_inventory_item(v_org, v_admin, v_id,
    '{"_expected":{"primary_barcode":"PIPE-B"}}', null, 'PIPE-C', null, 0);
  if (select barcode_value from public.inventory_item_barcodes where item_id = v_id and is_primary)
    is distinct from 'PIPE-C' then
    raise exception 'a barcode-only edit must replace the opened primary barcode';
  end if;
  perform pg_temp.expect_refusal('a foreign category on an edit', format($sql$
    select public.save_inventory_item(%L, %L, %L,
      '{"category_id":"99100000-0000-4000-8000-000000000022","_expected":{"category_id":null}}', null, null, null, 0)
  $sql$, v_org, v_admin, v_id), 'category_not_found');

  -- The other two tabs save immediately. Neither change invalidates a master data edit.
  perform public.save_shown_inventory_item_supplier(v_org, v_admin, v_id, 'meter', null,
    null, 'Pipe supplier', 'PIPE-15', 'bundle', 1, 30, true, '[]');
  perform public.add_inventory_item_price(v_org, v_admin, v_id, 'meter', 'purchase', 520, 1,
    (now() at time zone 'Europe/Berlin')::date);
  v_item := public.save_inventory_item(v_org, v_admin, v_id,
    '{"name":"Pipe 15","_expected":{"name":"Copper pipe"}}', null, null, null, 0);
  if v_item.name is distinct from 'Pipe 15' or v_item.supplier_article_number is distinct from 'PIPE-15'
    or v_item.purchase_price_cents is distinct from 520 then
    raise exception 'saving the article must keep the supplier and price saved in their own tabs';
  end if;
  perform pg_temp.expect_refusal('a changed unit with pack sizes', format($sql$
    select public.save_inventory_item(%L, %L, %L,
      '{"unit":"piece","_expected":{"unit":"meter"}}', null, null, null, 0)
  $sql$, v_org, v_admin, v_id), 'unit_has_pack_sizes');
end;
$$;

select pg_temp.expect_refusal(refused.label, format($sql$
  select public.save_inventory_item(
    '99100000-0000-4000-8000-000000000010', '99100000-0000-4000-8000-000000000001',
    %L, %L, %L, %L, null, 0)
$sql$, case when refused.creating then null else '99100000-0000-4000-8000-000000000030' end,
  refused.fields, refused.supplier, refused.barcode), 'invalid_input')
from (values
  ('null opened values', false, '{"_expected":null}', null, null),
  ('an array of opened values', false, '{"_expected":[]}', null, null),
  ('a missing opened field', false, '{"notes":"New","_expected":{}}', null, null),
  ('an extra opened field', false, '{"_expected":{"notes":null}}', null, null),
  ('a missing opened barcode', false, '{"_expected":{}}', null, 'NEW'),
  ('an opened barcode with a blank new one', false, '{"_expected":{"primary_barcode":null}}', null, '  '),
  ('an unknown field', false, '{"other":1,"_expected":{"other":0}}', null, null),
  ('a price change', false, '{"purchase_price_cents":1,"_expected":{"purchase_price_cents":null}}', null, null),
  ('a supplier change', false, '{"supplier_id":null,"_expected":{"supplier_id":null}}', null, null),
  ('a tracking change', false, '{"track_quantity":false,"_expected":{"track_quantity":true}}', null, null),
  ('a supplier name with opened values', false, '{"_expected":{}}', 'Another supplier', null),
  ('a create with opened values', true, '{"_expected":{}}', null, null)
) refused(label, creating, fields, supplier, barcode);

select pg_temp.expect_refusal(refused.label, format($sql$
  select public.save_inventory_item(%L, %L, %L,
    jsonb_build_object('name', 'Pipe', '_expected', jsonb_build_object('name', %L)), null, null, null, 0)
$sql$, refused.organization, refused.actor, refused.item, refused.name), refused.code)
from (values
  ('an employee with the right opened name', '99100000-0000-4000-8000-000000000010',
   '99100000-0000-4000-8000-000000000002', '99100000-0000-4000-8000-000000000030', 'Existing pipe', 'not_authorized'),
  ('a foreign organization with the right opened name', '99100000-0000-4000-8000-000000000011',
   '99100000-0000-4000-8000-000000000001', '99100000-0000-4000-8000-000000000031', 'Foreign pipe', 'not_authorized'),
  ('a foreign article with the right opened name', '99100000-0000-4000-8000-000000000010',
   '99100000-0000-4000-8000-000000000001', '99100000-0000-4000-8000-000000000031', 'Foreign pipe', 'item_not_found')
) refused(label, organization, actor, item, name, code);

reset role;

rollback;
