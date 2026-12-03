\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
-- Two jobs reserve the same 6 pieces at once (werk-flow/werkflow-planning#648):
-- the second waits for the first and then sees nothing left.
select dblink_connect('reserve_setup', 'dbname=postgres user=postgres');
select dblink_connect('reserve_first', 'dbname=postgres user=postgres');
select dblink_connect('reserve_second', 'dbname=postgres user=postgres');
select dblink_exec('reserve_setup', $cleanup$delete from public.organizations where id = 'c1810000-0000-4000-8000-000000000010'$cleanup$);
select dblink_exec('reserve_setup', $cleanup$delete from auth.users where id = 'c1810000-0000-4000-8000-000000000001'$cleanup$);
select dblink_exec('reserve_setup', $setup$insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('c1810000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'reservation-race@example.test', '', now(), '{}', '{}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code)
values ('c1810000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Reservierung',
  'c1810000-0000-4000-8000-000000000001', 'RESRACE');
insert into public.inventory_items (id, organization_id, name, item_type, unit)
values ('c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000010',
  'Pressfitting 15 mm', 'material', 'piece');
insert into public.inventory_locations (id, organization_id, name, location_type)
values ('c1810000-0000-4000-8000-000000000030', 'c1810000-0000-4000-8000-000000000010', 'Hauptlager', 'storage');
insert into public.jobs (id, organization_id, title, created_by)
values ('c1810000-0000-4000-8000-000000000050', 'c1810000-0000-4000-8000-000000000010', 'Bad Erdgeschoss',
  'c1810000-0000-4000-8000-000000000001'),
  ('c1810000-0000-4000-8000-000000000051', 'c1810000-0000-4000-8000-000000000010', 'Heizung Keller',
  'c1810000-0000-4000-8000-000000000001');
insert into public.job_material_lines (id, organization_id, job_id, item_id, planned_quantity)
values ('c1810000-0000-4000-8000-0000000000a1', 'c1810000-0000-4000-8000-000000000010',
  'c1810000-0000-4000-8000-000000000050', 'c1810000-0000-4000-8000-000000000020', 6),
  ('c1810000-0000-4000-8000-0000000000b1', 'c1810000-0000-4000-8000-000000000010',
  'c1810000-0000-4000-8000-000000000051', 'c1810000-0000-4000-8000-000000000020', 6);
do $$ begin perform public.record_inventory_movement('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000030', 'initial_count', 6); end $$;$setup$);
select dblink_exec('reserve_second', $helper$
create function pg_temp.try_reserve(command text) returns text language plpgsql as $$
begin execute command; return 'reserved'; exception when others then return sqlerrm; end $$;
$helper$);
-- Wait for the fact being proved, without a sleep or a private deadline.
create temporary table reserve_pids on commit drop as
select first.pid as first_pid, second.pid as second_pid
from dblink('reserve_first', 'select pg_backend_pid()') as first(pid integer)
cross join dblink('reserve_second', 'select pg_backend_pid()') as second(pid integer);
create function pg_temp.await_reserve_wait() returns void language plpgsql as $$
declare
  first_pid integer := (select p.first_pid from reserve_pids p);
  second_pid integer := (select p.second_pid from reserve_pids p);
begin
  while not first_pid = any(pg_blocking_pids(second_pid)) loop
    if dblink_is_busy('reserve_second') = 0 then
      raise exception 'a concurrent reservation must wait for the first before it can finish';
    end if;
  end loop;
end $$;

select dblink_exec('reserve_first', 'begin');
select * from dblink('reserve_first', $first$select public.set_job_material_reservation('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000a1', 'c1810000-0000-4000-8000-000000000030', 6)$first$) as held(quantity numeric);
select dblink_send_query('reserve_second', $second$select pg_temp.try_reserve($call$select public.set_job_material_reservation('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000b1', 'c1810000-0000-4000-8000-000000000030', 6)$call$)$second$);
select pg_temp.await_reserve_wait();
select dblink_exec('reserve_first', 'commit');
do $$ declare answer text; begin
  select result into answer from dblink_get_result('reserve_second') as result(result text);
  perform * from dblink_get_result('reserve_second') as done(result text);
  if answer is distinct from 'reservation_exceeds_stock' then
    raise exception 'two reservations at once must not both hold the same stock: %', answer;
  end if;
end $$;
do $$ declare total numeric; begin
  select reserved into total from dblink('reserve_setup', $read$
    select sum(quantity) from public.inventory_reservations where organization_id = 'c1810000-0000-4000-8000-000000000010'
  $read$) as facts(reserved numeric);
  if total is distinct from 6 then
    raise exception 'concurrent reservations must never exceed the stock of their Lager: %', total;
  end if;
end $$;
select dblink_exec('reserve_setup', $cleanup$delete from public.organizations where id = 'c1810000-0000-4000-8000-000000000010'$cleanup$);
select dblink_exec('reserve_setup', $cleanup$delete from auth.users where id = 'c1810000-0000-4000-8000-000000000001'$cleanup$);
select dblink_disconnect('reserve_first');
select dblink_disconnect('reserve_second');
select dblink_disconnect('reserve_setup');
rollback;
