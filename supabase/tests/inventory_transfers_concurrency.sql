\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('transfer_setup', 'dbname=postgres user=postgres');
select dblink_connect('transfer_first', 'dbname=postgres user=postgres');
select dblink_connect('transfer_second', 'dbname=postgres user=postgres');
select dblink_exec('transfer_setup', $cleanup$delete from public.organizations where id = '4c151000-0000-4000-8000-000000000010'$cleanup$);
select dblink_exec('transfer_setup', $cleanup$delete from auth.users where id = '4c151000-0000-4000-8000-000000000001'$cleanup$);
select dblink_exec('transfer_setup', $setup$insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('4c151000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'stock-transfer-race@example.test', '', now(), '{}', '{}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code)
values ('4c151000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Transfer',
  '4c151000-0000-4000-8000-000000000001', 'TRANSRACE');
insert into public.inventory_items (id, organization_id, name, item_type, unit)
values ('4c151000-0000-4000-8000-000000000020', '4c151000-0000-4000-8000-000000000010',
  'Kupferrohr 15 mm', 'material', 'meter');
insert into public.inventory_locations (id, organization_id, name, location_type)
values ('4c151000-0000-4000-8000-000000000030', '4c151000-0000-4000-8000-000000000010', 'Hauptlager', 'storage'),
  ('4c151000-0000-4000-8000-000000000031', '4c151000-0000-4000-8000-000000000010', 'Fahrzeug 1', 'vehicle'),
  ('4c151000-0000-4000-8000-000000000032', '4c151000-0000-4000-8000-000000000010', 'Fahrzeug 2', 'vehicle');


do $$ begin perform public.record_inventory_movement('4c151000-0000-4000-8000-000000000010', '4c151000-0000-4000-8000-000000000001', '4c151000-0000-4000-8000-000000000020', '4c151000-0000-4000-8000-000000000030', 'initial_count', 5); end $$;$setup$);
select dblink_exec('transfer_second', $helper$
create function pg_temp.try_transfer(command text) returns text language plpgsql as $$
begin execute command; return 'booked'; exception when others then return sqlerrm; end $$;
$helper$);
-- Wait for the fact being proved, without a sleep or a private deadline.
create temporary table transfer_pids on commit drop as
select first.pid as first_pid, second.pid as second_pid
from dblink('transfer_first', 'select pg_backend_pid()') as first(pid integer)
cross join dblink('transfer_second', 'select pg_backend_pid()') as second(pid integer);
create function pg_temp.await_transfer_wait() returns void language plpgsql as $$
declare
  first_pid integer := (select p.first_pid from transfer_pids p);
  second_pid integer := (select p.second_pid from transfer_pids p);
begin
  while not first_pid = any(pg_blocking_pids(second_pid)) loop
    if dblink_is_busy('transfer_second') = 0 then
      raise exception 'a concurrent transfer must wait for the first booking before it can finish';
    end if;
  end loop;
end $$;

select dblink_exec('transfer_first', 'begin');
select * from dblink('transfer_first', $first$select public.transfer_inventory_stock('4c151000-0000-4000-8000-000000000010', '4c151000-0000-4000-8000-000000000001', '4c151000-0000-4000-8000-000000000020', '4c151000-0000-4000-8000-000000000030', '4c151000-0000-4000-8000-000000000031', 4, null, '4c151000-0000-4000-8000-0000000000a1')$first$) as booked(id uuid);
select dblink_send_query('transfer_second', $second$select pg_temp.try_transfer($call$select public.transfer_inventory_stock('4c151000-0000-4000-8000-000000000010', '4c151000-0000-4000-8000-000000000001', '4c151000-0000-4000-8000-000000000020', '4c151000-0000-4000-8000-000000000030', '4c151000-0000-4000-8000-000000000032', 4, null, '4c151000-0000-4000-8000-0000000000a2')$call$)$second$);
select pg_temp.await_transfer_wait();
select dblink_exec('transfer_first', 'commit');
do $$ declare answer text; begin
  select result into answer from dblink_get_result('transfer_second') as result(result text);
  perform * from dblink_get_result('transfer_second') as done(result text);
  if answer is distinct from 'stock_would_go_negative' then
    raise exception 'two concurrent transfers must not overdraw the source: %', answer;
  end if;
end $$;
select dblink_exec('transfer_first', 'begin');
select * from dblink('transfer_first', $first$select public.transfer_inventory_stock('4c151000-0000-4000-8000-000000000010', '4c151000-0000-4000-8000-000000000001', '4c151000-0000-4000-8000-000000000020', '4c151000-0000-4000-8000-000000000030', '4c151000-0000-4000-8000-000000000031', 1, null, '4c151000-0000-4000-8000-0000000000a3')$first$) as booked(id uuid);
select dblink_send_query('transfer_second', $second$select public.transfer_inventory_stock('4c151000-0000-4000-8000-000000000010', '4c151000-0000-4000-8000-000000000001', '4c151000-0000-4000-8000-000000000020', '4c151000-0000-4000-8000-000000000030', '4c151000-0000-4000-8000-000000000031', 1, null, '4c151000-0000-4000-8000-0000000000a3')$second$);
select pg_temp.await_transfer_wait();
select dblink_exec('transfer_first', 'commit');
do $$ declare answer uuid; begin
  select id into answer from dblink_get_result('transfer_second') as result(id uuid);
  perform * from dblink_get_result('transfer_second') as done(id uuid);
  if answer is distinct from '4c151000-0000-4000-8000-0000000000a3'::uuid then
    raise exception 'a concurrent transfer retry must answer with the first transfer identity';
  end if;
end $$;
do $$ declare total numeric; movements integer; minimum numeric; begin
  select stock, entries, smallest into total, movements, minimum from dblink('transfer_setup', $read$
    select (select sum(quantity_on_hand) from public.inventory_stock_levels where organization_id = '4c151000-0000-4000-8000-000000000010'),
      (select count(*)::integer from public.inventory_movements where organization_id = '4c151000-0000-4000-8000-000000000010' and transfer_id is not null),
      (select min(quantity_on_hand) from public.inventory_stock_levels where organization_id = '4c151000-0000-4000-8000-000000000010')
  $read$) as facts(stock numeric, entries integer, smallest numeric);
  if total is distinct from 5 or movements is distinct from 4 or minimum < 0 then
    raise exception 'concurrent transfers must preserve total stock and append only the successful pairs';
  end if;
end $$;
-- A CSV creates an article before matching another one that a concurrent rename owns.
-- Acquiring the shared signal row on that first insert would reverse the lock order.
select dblink_exec('transfer_setup', $csv_setup$
update public.inventory_items set internal_sku='RACE-PIPE'
  where id='4c151000-0000-4000-8000-000000000020';
do $$ begin
  perform public.preview_inventory_import(
    '4c151000-0000-4000-8000-000000000010', '4c151000-0000-4000-8000-000000000001',
    'signal-race.csv', '{}', null, 'stock', '[
      {"item":{"name":"Pressfitting Rennen","item_type":"material","unit":"piece","internal_sku":"RACE-NEW","is_billable":true,"global_minimum_stock":0},"location_name":"Hauptlager","quantity":2},
      {"item":{"name":"Kupferrohr 15 mm","item_type":"material","unit":"meter","internal_sku":"RACE-PIPE","is_billable":true,"global_minimum_stock":0},"location_name":"Hauptlager","quantity":3}
    ]', false);
end $$;
$csv_setup$);
select dblink_exec('transfer_first', 'begin');
select * from dblink('transfer_first', $lock$
  select id from public.inventory_items where id='4c151000-0000-4000-8000-000000000020' for no key update
$lock$) as locked(id uuid);
select dblink_send_query('transfer_second', $csv$
  select public.book_inventory_import(
    '4c151000-0000-4000-8000-000000000010', '4c151000-0000-4000-8000-000000000001',
    (select id from public.inventory_import_batches
      where organization_id='4c151000-0000-4000-8000-000000000010' and file_name='signal-race.csv'))
$csv$);
select pg_temp.await_transfer_wait();
select dblink_exec('transfer_first', $rename$
  update public.inventory_items set name='Kupferrohr umbenannt'
    where id='4c151000-0000-4000-8000-000000000020'
$rename$);
select dblink_exec('transfer_first', 'commit');
do $$ declare answer jsonb; facts record; begin
  select result into answer from dblink_get_result('transfer_second') as result(result jsonb);
  perform * from dblink_get_result('transfer_second') as done(result jsonb);
  if jsonb_array_length(answer->'rows') is distinct from 2
    or exists(select 1 from jsonb_array_elements(answer->'rows') row where row->>'outcome' is distinct from 'booked') then
    raise exception 'concurrent CSV booking and article rename must both commit without rejecting a row: %', answer;
  end if;
  select * into facts from dblink('transfer_setup', $read$
    select
      (select status from public.inventory_import_batches
        where organization_id='4c151000-0000-4000-8000-000000000010' and file_name='signal-race.csv'),
      (select name from public.inventory_items where id='4c151000-0000-4000-8000-000000000020'),
      (select sum(quantity_on_hand) from public.inventory_stock_levels
        where organization_id='4c151000-0000-4000-8000-000000000010')
  $read$) as committed(status text, renamed text, quantity numeric);
  if facts.status is distinct from 'imported' or facts.renamed is distinct from 'Kupferrohr umbenannt'
    or facts.quantity is distinct from 10 then
    raise exception 'CSV and rename commit proof lost the rename or a stock booking'; end if;
end $$;

select dblink_exec('transfer_setup', $cleanup$delete from public.organizations where id = '4c151000-0000-4000-8000-000000000010'$cleanup$);
select dblink_exec('transfer_setup', $cleanup$delete from auth.users where id = '4c151000-0000-4000-8000-000000000001'$cleanup$);
select dblink_disconnect('transfer_first');
select dblink_disconnect('transfer_second');
select dblink_disconnect('transfer_setup');
rollback;
