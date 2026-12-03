begin;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('4c150000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'stock-transfer@example.test', '', now(), '{}', '{}', now(), now()),
  ('4c150000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'transfer-employee@example.test', '', now(), '{}', '{}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code)
values ('4c150000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Transfer',
  '4c150000-0000-4000-8000-000000000001', 'TRANSFER15');
insert into public.organization_members (organization_id, user_id, role)
values ('4c150000-0000-4000-8000-000000000010', '4c150000-0000-4000-8000-000000000002', 'employee');
insert into public.inventory_items (id, organization_id, name, item_type, unit)
values ('4c150000-0000-4000-8000-000000000020', '4c150000-0000-4000-8000-000000000010',
  'Kupferrohr 15 mm', 'material', 'meter');
insert into public.inventory_locations (id, organization_id, name, location_type)
values ('4c150000-0000-4000-8000-000000000030', '4c150000-0000-4000-8000-000000000010', 'Hauptlager', 'storage'),
  ('4c150000-0000-4000-8000-000000000031', '4c150000-0000-4000-8000-000000000010', 'Fahrzeug 1', 'vehicle'),
  ('4c150000-0000-4000-8000-000000000032', '4c150000-0000-4000-8000-000000000010', 'Fahrzeug 2', 'vehicle');

insert into public.organizations (id, name, admin_id, unique_code)
values ('4c150000-0000-4000-8000-000000000011', 'Haustechnik Nord Transfer',
  '4c150000-0000-4000-8000-000000000001', 'TRFOREIGN');
insert into public.inventory_items (id, organization_id, name, item_type, unit)
values ('4c150000-0000-4000-8000-000000000099', '4c150000-0000-4000-8000-000000000011', 'Fremder Artikel', 'material', 'meter');
insert into public.inventory_locations (id, organization_id, name, location_type)
values ('4c150000-0000-4000-8000-000000000099', '4c150000-0000-4000-8000-000000000011', 'Fremdes Lager', 'storage');

-- A late failure after the outgoing movement must roll back both sides, including a new stock row.
create function pg_temp.refuse_second_transfer_side() returns trigger language plpgsql as $$
begin
  if new.movement_type = 'transfer_in' and new.location_id = '4c150000-0000-4000-8000-000000000032' then
    raise exception 'test_second_side_refused';
  end if;
  return new;
end $$;
create trigger transfer_test_refusal before insert on public.inventory_movements
  for each row execute function pg_temp.refuse_second_transfer_side();

-- This assertion goes red on main before the migration exists.
do $$ begin
  if to_regprocedure('public.transfer_inventory_stock(uuid,uuid,uuid,uuid,uuid,numeric,text,uuid)') is null then
    raise exception 'an office transfer must have one atomic database booking';
  end if;
end $$;

do $$
declare
  org constant uuid := '4c150000-0000-4000-8000-000000000010';
  actor constant uuid := '4c150000-0000-4000-8000-000000000001';
  item constant uuid := '4c150000-0000-4000-8000-000000000020';
  source constant uuid := '4c150000-0000-4000-8000-000000000030';
  target constant uuid := '4c150000-0000-4000-8000-000000000031';
  operation constant uuid := '4c150000-0000-4000-8000-0000000000a1';
  first_id uuid;
  repeat_id uuid;
  history jsonb;
  refused boolean;
  bad record;
begin
  perform public.record_inventory_movement(org, actor, item, source, 'initial_count', 10);
  first_id := public.transfer_inventory_stock(org, actor, item, source, target, 3.125, 'Nachfüllen', operation);
  if (select count(*) from public.inventory_movements where organization_id = org and transfer_id = first_id) is distinct from 2
    or (select sum(quantity_delta) from public.inventory_movements where organization_id = org and transfer_id = first_id) is distinct from 0
    or (select sum(quantity_on_hand) from public.inventory_stock_levels where organization_id = org and item_id = item) is distinct from 10 then
    raise exception 'a transfer must write a paired ledger and preserve the organization total';
  end if;
  if not exists (select 1 from public.inventory_movements where organization_id = org and transfer_id = first_id
      and movement_type = 'transfer_out' and location_id = source and quantity_before = 10 and quantity_after = 6.875
      and actor_id = actor and reason = 'Nachfüllen')
    or not exists (select 1 from public.inventory_movements where organization_id = org and transfer_id = first_id
      and movement_type = 'transfer_in' and location_id = target and quantity_before = 0 and quantity_after = 3.125
      and actor_id = actor and reason = 'Nachfüllen') then
    raise exception 'each transfer side must record place, before, after, actor and note';
  end if;
  if (select quantity_on_hand from public.inventory_stock_levels where organization_id = org and item_id = item and location_id = source) is distinct from 6.875
    or (select quantity_on_hand from public.inventory_stock_levels where organization_id = org and item_id = item and location_id = target) is distinct from 3.125 then
    raise exception 'a transfer must lower the source balance and raise the target balance by its quantity';
  end if;
  repeat_id := public.transfer_inventory_stock(org, actor, item, source, target, 3.125, 'Nachfüllen', operation);
  if repeat_id is distinct from first_id
    or (select count(*) from public.inventory_movements where organization_id = org and transfer_id = first_id) is distinct from 2 then
    raise exception 'repeating a transfer operation must return the first booking without moving stock';
  end if;
  for bad in select * from (values
    (item, source, '4c150000-0000-4000-8000-000000000032'::uuid, 1::numeric, null::text, gen_random_uuid(), 'test_second_side_refused'),
    (item, source, target, 20::numeric, null::text, gen_random_uuid(), 'stock_would_go_negative'),
    (item, source, source, 1, null, gen_random_uuid(), 'same_location'),
    (item, source, target, 0, null, gen_random_uuid(), 'quantity_required'),
    (item, source, target, -1, null, gen_random_uuid(), 'quantity_required'),
    (item, source, target, 0.0001, null, gen_random_uuid(), 'quantity_required'),
    (item, source, target, 1, null, operation, 'material_idempotency_conflict'),
    (item, source, '4c150000-0000-4000-8000-000000000099'::uuid, 1, null, gen_random_uuid(), 'location_not_found'),
    ('4c150000-0000-4000-8000-000000000099'::uuid, source, target, 1, null, gen_random_uuid(), 'item_not_found')
  ) cases(item_id, from_id, to_id, quantity, note, operation_id, code) loop
    refused := false;
    begin
      perform public.transfer_inventory_stock(org, actor, bad.item_id, bad.from_id, bad.to_id,
        bad.quantity, bad.note, bad.operation_id);
    exception when others then refused := sqlerrm = bad.code;
    end;
    if not refused then raise exception 'a transfer must refuse invalid or changed input with its named reason: %', bad.code; end if;
  end loop;
  if (select count(*) from public.inventory_movements where organization_id = org) is distinct from 3
    or (select sum(quantity_on_hand) from public.inventory_stock_levels where organization_id = org and item_id = item) is distinct from 10
    or (select quantity_on_hand from public.inventory_stock_levels where organization_id = org and item_id = item and location_id = source) is distinct from 6.875
    or (select quantity_on_hand from public.inventory_stock_levels where organization_id = org and item_id = item and location_id = target) is distinct from 3.125 then
    raise exception 'a refused transfer must leave both balances and the ledger unchanged';
  end if;
  if exists (select 1 from public.inventory_stock_levels where organization_id = org and location_id = '4c150000-0000-4000-8000-000000000032') then
    raise exception 'a late transfer refusal must not leave the newly created target stock row';
  end if;
  history := public.list_inventory_movement_page(org, jsonb_build_object('kind', 'transfer', 'location', target));
  if (history->>'total')::integer is distinct from 1
    or history->'rows'->0->>'locationName' is distinct from 'Fahrzeug 1'
    or history->'rows'->0->>'counterLocationName' is distinct from 'Hauptlager' then
    raise exception 'the transfer history filter must show the side touching the selected Lager with both places';
  end if;
  update public.inventory_locations set is_active = false where organization_id = org and id = target;
  refused := false;
  begin perform public.transfer_inventory_stock(org, actor, item, source, target, 1, null, gen_random_uuid());
  exception when others then refused := sqlerrm = 'location_not_found'; end;
  if not refused then raise exception 'an inactive location must refuse a transfer'; end if;
  update public.inventory_items set is_active = false where organization_id = org and id = item;
  refused := false;
  begin perform public.transfer_inventory_stock(org, actor, item, source, target, 1, null, gen_random_uuid());
  exception when others then refused := sqlerrm = 'item_not_found'; end;
  if not refused then raise exception 'an inactive article must refuse a transfer'; end if;
  -- The function must enforce the office role even when its caller bypasses RLS.
  update public.inventory_locations set is_active = true where organization_id = org and id = target;
  update public.inventory_items set is_active = true where organization_id = org and id = item;
  refused := false;
  begin perform public.transfer_inventory_stock(org, '4c150000-0000-4000-8000-000000000002', item, source, target, 1, null, gen_random_uuid());
  exception when others then refused := sqlerrm = 'not_authorized'; end;
  if not refused then raise exception 'an employee must not book an office stock transfer'; end if;
end $$;

do $$ begin
  if has_function_privilege('authenticated', 'public.transfer_inventory_stock(uuid,uuid,uuid,uuid,uuid,numeric,text,uuid)', 'execute')
    or has_function_privilege('anon', 'public.transfer_inventory_stock(uuid,uuid,uuid,uuid,uuid,numeric,text,uuid)', 'execute')
    or not has_function_privilege('service_role', 'public.transfer_inventory_stock(uuid,uuid,uuid,uuid,uuid,numeric,text,uuid)', 'execute') then
    raise exception 'only the server service role may execute an office transfer';
  end if;
end $$;

rollback;
