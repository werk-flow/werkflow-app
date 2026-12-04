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
-- Fails with the original message after the committed fixtures are gone. Each
-- test session is cancelled and disconnected, which ends its server session and
-- rolls back its open transaction, so nothing blocks the deletion through the
-- setup connection. A cleanup error never replaces the original message.
create function pg_temp.fail(message text) returns void language plpgsql as $fail$
declare
  connection text;
begin
  begin
    foreach connection in array array['reserve_first', 'reserve_second', 'reserve_hold'] loop
      if connection = any(dblink_get_connections()) then
        if dblink_is_busy(connection) = 1 then perform dblink_cancel_query(connection); end if;
        perform dblink_disconnect(connection);
      end if;
    end loop;
    perform dblink_exec('reserve_setup', $cleanup$delete from public.organizations where id = 'c1810000-0000-4000-8000-000000000010'$cleanup$);
    perform dblink_exec('reserve_setup', $cleanup$delete from auth.users where id = 'c1810000-0000-4000-8000-000000000001'$cleanup$);
  exception when others then
    raise exception '%', message using detail = 'The fixture cleanup failed too: ' || sqlerrm;
  end;
  raise exception '%', message;
end $fail$;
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
      perform pg_temp.fail(format('a concurrent reservation must wait for the first before it can finish'));
    end if;
  end loop;
end $$;

select dblink_exec('reserve_first', 'begin');
select * from dblink('reserve_first', $first$select public.set_job_material_reservation('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000a1', 'c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000030', 6)$first$) as held(quantity numeric);
select dblink_send_query('reserve_second', $second$select pg_temp.try_reserve($call$select public.set_job_material_reservation('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000b1', 'c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000030', 6)$call$)$second$);
select pg_temp.await_reserve_wait();
select dblink_exec('reserve_first', 'commit');
do $$ declare answer text; begin
  select result into answer from dblink_get_result('reserve_second') as result(result text);
  perform * from dblink_get_result('reserve_second') as done(result text);
  if answer is distinct from 'reservation_exceeds_stock' then
    perform pg_temp.fail(format('two reservations at once must not both hold the same stock: %s', answer));
  end if;
end $$;
do $$ declare total numeric; begin
  select reserved into total from dblink('reserve_setup', $read$
    select sum(quantity) from public.inventory_reservations where organization_id = 'c1810000-0000-4000-8000-000000000010'
  $read$) as facts(reserved numeric);
  if total is distinct from 6 then
    perform pg_temp.fail(format('concurrent reservations must never exceed the stock of their Lager: %s', total));
  end if;
end $$;

-- A reservation while the job's cancellation runs waits for it, then sees the job cancelled.
select dblink_exec('reserve_setup', $release$do $$ begin perform public.set_job_material_reservation('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000a1', 'c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000030', 0); end $$;$release$);
select dblink_exec('reserve_first', 'begin');
select * from dblink('reserve_first', $first$select count(*) from public.transition_work_execution_p1_15('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'job', 'c1810000-0000-4000-8000-000000000051', (select execution_version from public.jobs where id = 'c1810000-0000-4000-8000-000000000051'), 'cancelled', 'Kunde hat abgesagt')$first$) as cancelled(transitions bigint);
select dblink_send_query('reserve_second', $second$select pg_temp.try_reserve($call$select public.set_job_material_reservation('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000b1', 'c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000030', 2)$call$)$second$);
select pg_temp.await_reserve_wait();
select dblink_exec('reserve_first', 'commit');
do $$ declare answer text; begin
  select result into answer from dblink_get_result('reserve_second') as result(result text);
  perform * from dblink_get_result('reserve_second') as done(result text);
  if answer is distinct from 'work_cancelled' then
    perform pg_temp.fail(format('a reservation racing the job''s cancellation must not outlive it: %s', answer));
  end if;
end $$;

-- Crossed takes: A holds at Fahrzeug 1 and takes at the Hauptlager, B the other way round.
-- The second waits for the first and books; neither is refused or deadlocks.
select dblink_exec('reserve_setup', $setup$insert into public.inventory_locations (id, organization_id, name, location_type)
values ('c1810000-0000-4000-8000-000000000031', 'c1810000-0000-4000-8000-000000000010', 'Fahrzeug 1', 'vehicle');
insert into public.jobs (id, organization_id, title, created_by)
values ('c1810000-0000-4000-8000-000000000052', 'c1810000-0000-4000-8000-000000000010', 'Bad Obergeschoss',
  'c1810000-0000-4000-8000-000000000001');
insert into public.job_material_lines (id, organization_id, job_id, item_id, planned_quantity)
values ('c1810000-0000-4000-8000-0000000000c1', 'c1810000-0000-4000-8000-000000000010',
  'c1810000-0000-4000-8000-000000000052', 'c1810000-0000-4000-8000-000000000020', 6);
do $$ begin
  perform public.record_inventory_movement('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000031', 'initial_count', 6);
  perform public.set_job_material_reservation('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000a1', 'c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000031', 3);
  perform public.set_job_material_reservation('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000c1', 'c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000030', 3);
end $$;$setup$);
select dblink_exec('reserve_first', 'begin');
select * from dblink('reserve_first', $first$select movement_id from public.record_inventory_movement('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000030', 'job_take', -1, 'c1810000-0000-4000-8000-000000000050', null, 'c1810000-0000-4000-8000-0000000000a1')$first$) as taken(movement_id uuid);
select dblink_send_query('reserve_second', $second$select pg_temp.try_reserve($call$select public.record_inventory_movement('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000031', 'job_take', -1, 'c1810000-0000-4000-8000-000000000052', null, 'c1810000-0000-4000-8000-0000000000c1')$call$)$second$);
select pg_temp.await_reserve_wait();
select dblink_exec('reserve_first', 'commit');
do $$ declare answer text; begin
  select result into answer from dblink_get_result('reserve_second') as result(result text);
  perform * from dblink_get_result('reserve_second') as done(result text);
  if answer is distinct from 'reserved' then
    perform pg_temp.fail(format('crossed takes must both book: %s', answer));
  end if;
end $$;
do $$ declare held numeric; begin
  select reserved into held from dblink('reserve_setup', $read$
    select sum(quantity) from public.inventory_reservations where organization_id = 'c1810000-0000-4000-8000-000000000010'
  $read$) as facts(reserved numeric);
  if held is distinct from 6 then
    perform pg_temp.fail(format('takes that stock still covers must leave the other reservations whole: %s', held));
  end if;
end $$;

-- A take on a project's own line while the project's cancellation runs waits
-- for the project before it locks the line, so neither waits for the other in a cycle.
select dblink_exec('reserve_setup', $setup$insert into public.projects (id, organization_id, name, created_by)
values ('c1810000-0000-4000-8000-000000000040', 'c1810000-0000-4000-8000-000000000010', 'Neubau Lindenweg',
  'c1810000-0000-4000-8000-000000000001');
insert into public.job_material_lines (id, organization_id, project_id, item_id, planned_quantity)
values ('c1810000-0000-4000-8000-0000000000d1', 'c1810000-0000-4000-8000-000000000010',
  'c1810000-0000-4000-8000-000000000040', 'c1810000-0000-4000-8000-000000000020', 2);
do $$ begin
  perform public.set_job_material_reservation('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000d1', 'c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000031', 2);
end $$;$setup$);
select dblink_exec('reserve_first', 'begin');
select * from dblink('reserve_first', $first$select count(*) from public.transition_work_execution_p1_15('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'project', 'c1810000-0000-4000-8000-000000000040', (select execution_version from public.projects where id = 'c1810000-0000-4000-8000-000000000040'), 'cancelled', 'Bauherr hat abgesagt')$first$) as cancelled(transitions bigint);
select dblink_send_query('reserve_second', $second$select pg_temp.try_reserve($call$select public.record_inventory_movement('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000031', 'job_take', -1, null, 'c1810000-0000-4000-8000-000000000040', 'c1810000-0000-4000-8000-0000000000d1')$call$)$second$);
select pg_temp.await_reserve_wait();
select dblink_exec('reserve_first', 'commit');
do $$ declare answer text; begin
  select result into answer from dblink_get_result('reserve_second') as result(result text);
  perform * from dblink_get_result('reserve_second') as done(result text);
  if answer is distinct from 'reserved' then
    perform pg_temp.fail(format('a take on a project line must wait for the project''s cancellation and then book: %s', answer));
  end if;
end $$;

-- Two jobs that hold the same two articles are deleted at once: each deletion
-- takes the article locks in article order, so the second waits and then deletes.
select dblink_exec('reserve_setup', $setup$insert into public.inventory_items (id, organization_id, name, item_type, unit)
values ('c1810000-0000-4000-8000-000000000021', 'c1810000-0000-4000-8000-000000000010', 'Kupferrohr 15 mm', 'material', 'meter');
insert into public.jobs (id, organization_id, title, created_by)
values ('c1810000-0000-4000-8000-000000000053', 'c1810000-0000-4000-8000-000000000010', 'Angebot Gäste-WC', 'c1810000-0000-4000-8000-000000000001'),
  ('c1810000-0000-4000-8000-000000000054', 'c1810000-0000-4000-8000-000000000010', 'Angebot Waschküche', 'c1810000-0000-4000-8000-000000000001');
insert into public.job_material_lines (id, organization_id, job_id, item_id, planned_quantity)
values ('c1810000-0000-4000-8000-0000000000e1', 'c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000053', 'c1810000-0000-4000-8000-000000000021', 1),
  ('c1810000-0000-4000-8000-0000000000e2', 'c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000053', 'c1810000-0000-4000-8000-000000000020', 1),
  ('c1810000-0000-4000-8000-0000000000f1', 'c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000054', 'c1810000-0000-4000-8000-000000000020', 1),
  ('c1810000-0000-4000-8000-0000000000f2', 'c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000054', 'c1810000-0000-4000-8000-000000000021', 1);
do $$ begin
  perform public.record_inventory_movement('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-000000000021', 'c1810000-0000-4000-8000-000000000030', 'initial_count', 2);
  perform public.record_inventory_movement('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000030', 'stock_in', 2);
  perform public.set_job_material_reservation('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000e1', 'c1810000-0000-4000-8000-000000000021', 'c1810000-0000-4000-8000-000000000030', 1);
  perform public.set_job_material_reservation('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000e2', 'c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000030', 1);
  perform public.set_job_material_reservation('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000f1', 'c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000030', 1);
  perform public.set_job_material_reservation('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000f2', 'c1810000-0000-4000-8000-000000000021', 'c1810000-0000-4000-8000-000000000030', 1);
end $$;$setup$);
select dblink_exec('reserve_first', 'begin');
select dblink_exec('reserve_first', $first$delete from public.jobs where id = 'c1810000-0000-4000-8000-000000000053'$first$);
select dblink_send_query('reserve_second', $second$select pg_temp.try_reserve($call$delete from public.jobs where id = 'c1810000-0000-4000-8000-000000000054'$call$)$second$);
select pg_temp.await_reserve_wait();
select dblink_exec('reserve_first', 'commit');
do $$ declare answer text; begin
  select result into answer from dblink_get_result('reserve_second') as result(result text);
  perform * from dblink_get_result('reserve_second') as done(result text);
  if answer is distinct from 'reserved' then
    perform pg_temp.fail(format('two job deletions holding the same articles must both delete: %s', answer));
  end if;
end $$;

-- Crossed takes that must shorten each other: 3 in stock and 3 held at each
-- place, P holding at the Hauptlager and Q at Fahrzeug 1. P takes 1 at
-- Fahrzeug 1, Q takes 1 at the Hauptlager, at once. Both book, both holds fall
-- to 2, and each shortening commits with the stock row change that signals it.
select dblink_exec('reserve_setup', $setup$insert into public.inventory_items (id, organization_id, name, item_type, unit)
values ('c1810000-0000-4000-8000-000000000022', 'c1810000-0000-4000-8000-000000000010', 'Pressfitting 22 mm', 'material', 'piece');
insert into public.jobs (id, organization_id, title, created_by)
values ('c1810000-0000-4000-8000-000000000056', 'c1810000-0000-4000-8000-000000000010', 'Heizung Hof', 'c1810000-0000-4000-8000-000000000001'), ('c1810000-0000-4000-8000-000000000057', 'c1810000-0000-4000-8000-000000000010', 'Heizung Garten', 'c1810000-0000-4000-8000-000000000001');
insert into public.job_material_lines (id, organization_id, job_id, item_id, planned_quantity)
values ('c1810000-0000-4000-8000-0000000000b5', 'c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000056', 'c1810000-0000-4000-8000-000000000022', 6), ('c1810000-0000-4000-8000-0000000000b6', 'c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000057', 'c1810000-0000-4000-8000-000000000022', 6);
do $$ begin
  perform public.record_inventory_movement('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-000000000022', 'c1810000-0000-4000-8000-000000000030', 'initial_count', 3);
  perform public.record_inventory_movement('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-000000000022', 'c1810000-0000-4000-8000-000000000031', 'initial_count', 3);
  perform public.set_job_material_reservation('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000b5', 'c1810000-0000-4000-8000-000000000022', 'c1810000-0000-4000-8000-000000000030', 3);
  perform public.set_job_material_reservation('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000b6', 'c1810000-0000-4000-8000-000000000022', 'c1810000-0000-4000-8000-000000000031', 3);
end $$;$setup$);
-- Q's session holds Q's line first: P's take, which shortens Q's hold, must not wait for it.
select dblink_exec('reserve_second', 'begin');
select * from dblink('reserve_second', $lock$select 1 from public.job_material_lines where id = 'c1810000-0000-4000-8000-0000000000b6' for no key update$lock$) as locked(line integer);
select dblink_exec('reserve_first', 'begin');
select dblink_send_query('reserve_first', $first$select movement_id from public.record_inventory_movement('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-000000000022', 'c1810000-0000-4000-8000-000000000031', 'job_take', -1, 'c1810000-0000-4000-8000-000000000056', null, 'c1810000-0000-4000-8000-0000000000b5')$first$);
do $$
declare
  first_pid integer := (select p.first_pid from reserve_pids p);
  second_pid integer := (select p.second_pid from reserve_pids p);
begin
  while dblink_is_busy('reserve_first') = 1 loop
    if second_pid = any(pg_blocking_pids(first_pid)) then
      perform pg_temp.fail('a take must not wait for the line whose hold it shortens');
    end if;
  end loop;
  perform * from dblink_get_result('reserve_first') as taken(movement_id uuid);
  perform * from dblink_get_result('reserve_first') as done(movement_id uuid);
end $$;
select dblink_send_query('reserve_second', $second$select pg_temp.try_reserve($call$select public.record_inventory_movement('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-000000000022', 'c1810000-0000-4000-8000-000000000030', 'job_take', -1, 'c1810000-0000-4000-8000-000000000057', null, 'c1810000-0000-4000-8000-0000000000b6')$call$)$second$);
select pg_temp.await_reserve_wait();
select dblink_exec('reserve_first', 'commit');
do $$ declare answer text; begin
  select result into answer from dblink_get_result('reserve_second') as result(result text);
  perform * from dblink_get_result('reserve_second') as done(result text);
  if answer is distinct from 'reserved' then
    perform pg_temp.fail(format('crossed takes that shorten each other must both book: %s', answer));
  end if;
end $$;
select dblink_exec('reserve_second', 'commit');
do $$ declare holds text; same_commit boolean; begin
  select facts.holds, facts.same_commit into holds, same_commit from dblink('reserve_setup', $read$
    select string_agg(reservation.quantity::text, ',' order by reservation.job_material_line_id),
      bool_and(stock.xmin = event.xmin)
    from public.inventory_reservations reservation
    join public.inventory_reservation_events event on event.job_material_line_id = reservation.job_material_line_id
      and event.kind = 'shortened'
    join public.inventory_stock_levels stock on stock.organization_id = reservation.organization_id
      and stock.item_id = reservation.item_id and stock.location_id = reservation.location_id
    where reservation.item_id = 'c1810000-0000-4000-8000-000000000022'
  $read$) as facts(holds text, same_commit boolean);
  if holds is distinct from '2.000,2.000' or same_commit is not true then
    perform pg_temp.fail(format('both holds must fall to 2 in the commit that changes their stock row: %s %s', holds, same_commit));
  end if;
end $$;

-- Removing a line of a job while the job is deleted: the removal holds the job
-- before its line, so the deletion waits for the removal, never the removal for
-- an article the deletion took first. A third session holds the article meanwhile.
select dblink_connect('reserve_hold', 'dbname=postgres user=postgres');
select dblink_exec('reserve_setup', $setup$insert into public.jobs (id, organization_id, title, created_by)
values ('c1810000-0000-4000-8000-000000000055', 'c1810000-0000-4000-8000-000000000010', 'Bad Dachgeschoss', 'c1810000-0000-4000-8000-000000000001');
insert into public.job_material_lines (id, organization_id, job_id, item_id, planned_quantity)
values ('c1810000-0000-4000-8000-0000000000a5', 'c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000055', 'c1810000-0000-4000-8000-000000000020', 1),
  ('c1810000-0000-4000-8000-0000000000a6', 'c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000055', 'c1810000-0000-4000-8000-000000000020', 1);
do $$ begin
  perform public.set_job_material_reservation('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000a5', 'c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000030', 1);
  perform public.set_job_material_reservation('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000a6', 'c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000030', 1);
end $$;$setup$);
create temporary table hold_pid on commit drop as
select pid from dblink('reserve_hold', 'select pg_backend_pid()') as hold(pid integer);
-- Waits until `waiter` is blocked by `holder` alone; fails when anyone else blocks it or it finished.
create function pg_temp.await_blocked(waiter_connection text, waiter integer, holder integer) returns void
language plpgsql as $$
declare
  blockers integer[];
begin
  loop
    blockers := pg_blocking_pids(waiter);
    exit when blockers = array[holder];
    if cardinality(blockers) > 0 then
      perform pg_temp.fail(format('%s waits for another session than its holder %s: %s', waiter_connection, holder,
        (select string_agg(activity.pid || ' ' || activity.state || ' ' || left(activity.query, 160), ' | ')
         from pg_stat_activity activity where activity.pid = any(blockers))));
    end if;
    if dblink_is_busy(waiter_connection) = 0 then
      perform pg_temp.fail(format('%s must wait for its holder before it can finish', waiter_connection));
    end if;
  end loop;
end $$;
select dblink_exec('reserve_hold', 'begin');
select * from dblink('reserve_hold', $hold$select public.set_job_material_reservation('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000c1', 'c1810000-0000-4000-8000-000000000020', 'c1810000-0000-4000-8000-000000000030', 2)$hold$) as held(quantity numeric);
select dblink_send_query('reserve_first', $first$select public.remove_job_material_line('c1810000-0000-4000-8000-000000000010', 'c1810000-0000-4000-8000-000000000001', 'c1810000-0000-4000-8000-0000000000a6')$first$);
select pg_temp.await_blocked('reserve_first', (select first_pid from reserve_pids), (select pid from hold_pid));
select dblink_send_query('reserve_second', $second$select pg_temp.try_reserve($call$delete from public.jobs where id = 'c1810000-0000-4000-8000-000000000055'$call$)$second$);
select pg_temp.await_blocked('reserve_second', (select second_pid from reserve_pids), (select first_pid from reserve_pids));
select dblink_exec('reserve_hold', 'commit');
do $$ declare removed text; deleted text; begin
  select result into removed from dblink_get_result('reserve_first') as result(result text);
  perform * from dblink_get_result('reserve_first') as done(result text);
  select result into deleted from dblink_get_result('reserve_second') as result(result text);
  perform * from dblink_get_result('reserve_second') as done(result text);
  if removed is distinct from 'deleted' or deleted is distinct from 'reserved' then
    perform pg_temp.fail(format('a line''s removal and its job''s deletion must both finish: %s %s', removed, deleted));
  end if;
end $$;
select dblink_disconnect('reserve_hold');
select dblink_exec('reserve_setup', $cleanup$delete from public.organizations where id = 'c1810000-0000-4000-8000-000000000010'$cleanup$);
select dblink_exec('reserve_setup', $cleanup$delete from auth.users where id = 'c1810000-0000-4000-8000-000000000001'$cleanup$);
select dblink_disconnect('reserve_first');
select dblink_disconnect('reserve_second');
select dblink_disconnect('reserve_setup');
rollback;
