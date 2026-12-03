-- A receipt that races the booking of a count waits for it
-- (werk-flow/werkflow-planning#646). One session books a count that counted
-- 0 of an article the van has no stock row for, a matching line, and has
-- not committed yet; a second session books a receipt of that article into
-- the van meanwhile. The receipt waits for the count and books after it, so
-- the stock equals the sum of the movements and no booking falls between the
-- count's comparison and its commit.
--
-- The sessions need committed rows, so this file writes one synthetic
-- organization through dblink connections and deletes it at the start (a run
-- that broke off) and at the end. Only the stack's superuser may open dblink
-- without password authentication; the main session only orchestrates and
-- rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('count_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('count_race_count', 'dbname=postgres user=postgres');
select dblink_connect('count_race_receipt', 'dbname=postgres user=postgres');

create temporary table count_race_cleanup (statement text) on commit drop;
insert into count_race_cleanup values
  ('delete from public.organizations where id = ''39800000-0000-4000-8000-000000000010'''),
  ('delete from auth.users where id = ''39800000-0000-4000-8000-000000000001''');
select dblink_exec('count_race_setup', statement) from count_race_cleanup;

select dblink_exec('count_race_setup', $setup$
do $$
declare
  v_count uuid;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values (
    '39800000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'inventory-count-race@example.test', '', now(),
    '{}'::jsonb, '{"first_name":"Race","last_name":"Sonnenberg"}'::jsonb, now(), now()
  );
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('39800000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Zählung',
   '39800000-0000-4000-8000-000000000001', 'COUNTRACE');
  insert into public.inventory_items (id, organization_id, name, item_type, unit) values
  ('39800000-0000-4000-8000-000000000020', '39800000-0000-4000-8000-000000000010',
   'Kugelhahn 3/4"', 'material', 'piece');
  insert into public.inventory_locations (id, organization_id, name, location_type) values
  ('39800000-0000-4000-8000-000000000030', '39800000-0000-4000-8000-000000000010',
   'Transporter 1', 'vehicle');
  v_count := public.start_inventory_stock_count('39800000-0000-4000-8000-000000000010',
    '39800000-0000-4000-8000-000000000001', '39800000-0000-4000-8000-000000000030');
  perform public.save_inventory_stock_count_line('39800000-0000-4000-8000-000000000010',
    '39800000-0000-4000-8000-000000000001', v_count, '39800000-0000-4000-8000-000000000020', 0);
  perform public.review_inventory_stock_count('39800000-0000-4000-8000-000000000010',
    '39800000-0000-4000-8000-000000000001', v_count);
end $$
$setup$);

-- The count session books the reviewed count and keeps its transaction open.
select dblink_exec('count_race_count', 'begin');
select answer from dblink('count_race_count', $book$
select public.book_inventory_stock_count(stock_count.organization_id, stock_count.started_by, stock_count.id,
  stock_count.revision)::text
from public.inventory_stock_counts stock_count
where stock_count.organization_id = '39800000-0000-4000-8000-000000000010' and stock_count.status = 'open'
$book$) as booking(answer text);

-- The receipt session books 5 into the van, past the open booking.
create temporary table count_race_receipt_pid on commit drop as
select pid from dblink('count_race_receipt', 'select pg_backend_pid()') as receipt_session(pid integer);
select dblink_send_query('count_race_receipt', $receipt$
select * from public.record_inventory_movement('39800000-0000-4000-8000-000000000010',
  '39800000-0000-4000-8000-000000000001', '39800000-0000-4000-8000-000000000020',
  '39800000-0000-4000-8000-000000000030', 'stock_in', 5)
$receipt$);

do $$
declare
  v_pid integer := (select pid from count_race_receipt_pid);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if clock_timestamp() > v_deadline then
      raise exception 'a receipt must wait for the count that is booking the same article and place';
    end if;
  end loop;
end $$;

select dblink_exec('count_race_count', 'commit');

do $$
declare
  v_message text;
  v_stock numeric;
  v_ledger numeric;
  v_status text;
begin
  perform * from dblink_get_result('count_race_receipt', false)
    as result(movement_id uuid, quantity_before numeric, quantity_after numeric);
  v_message := dblink_error_message('count_race_receipt');
  perform * from dblink_get_result('count_race_receipt', false) as result(status text);
  if v_message is distinct from 'OK' then
    raise exception 'the receipt must book after the count, got %', v_message;
  end if;
  select stock, ledger, status into v_stock, v_ledger, v_status from dblink('count_race_setup', $read$
    select
      (select quantity_on_hand from public.inventory_stock_levels
        where organization_id = '39800000-0000-4000-8000-000000000010'
          and item_id = '39800000-0000-4000-8000-000000000020'
          and location_id = '39800000-0000-4000-8000-000000000030'),
      (select coalesce(sum(quantity_delta), 0) from public.inventory_movements
        where organization_id = '39800000-0000-4000-8000-000000000010'
          and item_id = '39800000-0000-4000-8000-000000000020'),
      (select status from public.inventory_stock_counts
        where organization_id = '39800000-0000-4000-8000-000000000010')
  $read$) as facts(stock numeric, ledger numeric, status text);
  if v_status is distinct from 'booked' or v_stock is distinct from 5 or v_ledger is distinct from 5 then
    raise exception 'after the count and the receipt the van must hold 5, as its movements say; got stock %, ledger %, count %',
      v_stock, v_ledger, v_status;
  end if;
end $$;

select dblink_exec('count_race_setup', statement) from count_race_cleanup;

select dblink_disconnect('count_race_receipt');
select dblink_disconnect('count_race_count');
select dblink_disconnect('count_race_setup');
rollback;
