-- Two receipts of one order at the same time (werk-flow/werkflow-planning#769,
-- migration 20271020230000_book_goods_receipts.sql). The order row serializes
-- its receipts: the second waits for the first, then sees what the first
-- received, so together they never book more than ordered. A concurrent repeat
-- under the first receipt's operation id waits on its advisory lock and then
-- answers the first receipt.
--
-- The sessions need committed rows, so this file writes one synthetic
-- organization through dblink connections and deletes it at the start (a run
-- that broke off) and at the end. Only the stack's superuser may open dblink
-- without password authentication; the main session only orchestrates and
-- rolls back. Made-up organization, wholesaler and article.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('receipt_setup', 'dbname=postgres user=postgres');
select dblink_connect('receipt_first', 'dbname=postgres user=postgres');
select dblink_connect('receipt_second', 'dbname=postgres user=postgres');

create temporary table receipt_race_cleanup (statement text) on commit drop;
insert into receipt_race_cleanup values
  ($cleanup$do $$ begin
    perform set_config('app.deleting_organization_ids', 'c19b1000-0000-4000-8000-000000000010', true);
    delete from public.organizations where id = 'c19b1000-0000-4000-8000-000000000010';
  end $$;$cleanup$),
  ('delete from auth.users where id = ''c19b1000-0000-4000-8000-000000000001''');
select dblink_exec('receipt_setup', statement) from receipt_race_cleanup;

select dblink_exec('receipt_setup', $setup$
do $$
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('c19b1000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'receipt-race@example.test', '', now(), '{}', '{}', now(), now());
  insert into public.organizations (id, name, admin_id, unique_code)
  values ('c19b1000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Wareneingang',
    'c19b1000-0000-4000-8000-000000000001', 'RCPTRACE');
  insert into public.inventory_suppliers (id, organization_id, name)
  values ('c19b1000-0000-4000-8000-000000000060', 'c19b1000-0000-4000-8000-000000000010', 'Großhandel Nordrohr');
  insert into public.inventory_items (id, organization_id, name, item_type, unit)
  values ('c19b1000-0000-4000-8000-000000000020', 'c19b1000-0000-4000-8000-000000000010',
    'Pressfitting 15 mm', 'material', 'piece');
  insert into public.inventory_locations (id, organization_id, name, location_type)
  values ('c19b1000-0000-4000-8000-000000000030', 'c19b1000-0000-4000-8000-000000000010', 'Hauptlager', 'storage');
  perform public.create_purchase_order('c19b1000-0000-4000-8000-000000000010',
    'c19b1000-0000-4000-8000-000000000001', 'c19b1000-0000-4000-8000-0000000000a1',
    'c19b1000-0000-4000-8000-000000000060', null, null, 'c19b1000-0000-4000-8000-000000000030', 'bestellt',
    null, null, jsonb_build_array(jsonb_build_object('itemId', 'c19b1000-0000-4000-8000-000000000020',
      'quantity', 10, 'unitText', 'Stück', 'unit', 'piece')));
end $$
$setup$);
select dblink_exec('receipt_second', $helper$
create function pg_temp.try_receipt(command text) returns text language plpgsql as $$
begin execute command; return 'booked'; exception when others then return sqlerrm; end $$;
$helper$);

-- One receipt call: the given pieces of the 10 ordered under the given operation id.
create temporary table receipt_race_line on commit drop as
select line_id from dblink('receipt_setup', $read$
  select line.id from public.inventory_purchase_order_lines line
  join public.inventory_purchase_orders purchase_order on purchase_order.id = line.order_id
  where purchase_order.operation_id = 'c19b1000-0000-4000-8000-0000000000a1'
$read$) as line(line_id uuid);
create function pg_temp.receipt_call(operation uuid, pieces integer) returns text language sql as $$
  select format('select public.book_goods_receipt(%L, %L, (select id from public.inventory_purchase_orders where operation_id = %L), %L, %L)',
    'c19b1000-0000-4000-8000-000000000010', 'c19b1000-0000-4000-8000-000000000001',
    'c19b1000-0000-4000-8000-0000000000a1', operation,
    jsonb_build_array(jsonb_build_object('orderLineId', (select line_id from receipt_race_line),
      'quantity', pieces, 'unit', 'piece')))
$$;

-- Wait for the fact being proved, without a sleep or a private deadline.
create temporary table receipt_race_pids on commit drop as
select first.pid as first_pid, second.pid as second_pid
from dblink('receipt_first', 'select pg_backend_pid()') as first(pid integer)
cross join dblink('receipt_second', 'select pg_backend_pid()') as second(pid integer);
create function pg_temp.await_receipt_wait() returns void language plpgsql as $$
declare
  first_pid integer := (select p.first_pid from receipt_race_pids p);
  second_pid integer := (select p.second_pid from receipt_race_pids p);
begin
  while not first_pid = any(pg_blocking_pids(second_pid)) loop
    if dblink_is_busy('receipt_second') = 0 then
      raise exception 'a concurrent receipt must wait for the first one before it can finish';
    end if;
  end loop;
end $$;

-- Two receipts of 6 against 10 ordered: the second waits, then is refused.
select dblink_exec('receipt_first', 'begin');
select * from dblink('receipt_first', pg_temp.receipt_call('c19b1000-0000-4000-8000-0000000000b1', 6)) as booked(id uuid);
select dblink_send_query('receipt_second', format('select pg_temp.try_receipt(%L)',
  pg_temp.receipt_call('c19b1000-0000-4000-8000-0000000000b2', 6)));
select pg_temp.await_receipt_wait();
select dblink_exec('receipt_first', 'commit');
do $$ declare answer text; begin
  select result into answer from dblink_get_result('receipt_second') as result(result text);
  perform * from dblink_get_result('receipt_second') as done(result text);
  if answer is distinct from 'receipt_exceeds_order' then
    raise exception 'two concurrent receipts must not book more than ordered: %', answer;
  end if;
end $$;

-- A concurrent repeat of a receipt waits for it and answers it, booking nothing more.
select dblink_exec('receipt_first', 'begin');
select * from dblink('receipt_first', pg_temp.receipt_call('c19b1000-0000-4000-8000-0000000000b3', 4)) as booked(id uuid);
select dblink_send_query('receipt_second', pg_temp.receipt_call('c19b1000-0000-4000-8000-0000000000b3', 4));
select pg_temp.await_receipt_wait();
select dblink_exec('receipt_first', 'commit');
do $$ declare answer uuid; facts record; begin
  select id into answer from dblink_get_result('receipt_second') as result(id uuid);
  perform * from dblink_get_result('receipt_second') as done(id uuid);
  select * into facts from dblink('receipt_setup', $read$
    select
      (select id from public.inventory_goods_receipts
        where operation_id = 'c19b1000-0000-4000-8000-0000000000b3'),
      (select count(*)::integer from public.inventory_goods_receipts
        where organization_id = 'c19b1000-0000-4000-8000-000000000010'),
      (select sum(quantity_on_hand) from public.inventory_stock_levels
        where organization_id = 'c19b1000-0000-4000-8000-000000000010'),
      (select state from public.inventory_purchase_orders
        where operation_id = 'c19b1000-0000-4000-8000-0000000000a1')
  $read$) as committed(receipt uuid, receipts integer, stock numeric, state text);
  if answer is distinct from facts.receipt or facts.receipts is distinct from 2
    or facts.stock is distinct from 10 or facts.state is distinct from 'geliefert' then
    raise exception 'a concurrent repeat must answer the first receipt and book it once: % %', answer, row_to_json(facts);
  end if;
end $$;

select dblink_exec('receipt_setup', statement) from receipt_race_cleanup;
select dblink_disconnect('receipt_second');
select dblink_disconnect('receipt_first');
select dblink_disconnect('receipt_setup');
rollback;
