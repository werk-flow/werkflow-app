-- A unit change that races a new job material line sees the committed line
-- (werk-flow/werkflow-planning#396). One session plans the article on a
-- project and has not committed yet; a second session changes the article's
-- unit with a direct update meanwhile. The update waits for the line and,
-- once it commits, is refused with unit_in_use, so no planned quantity is
-- relabeled in another unit.
--
-- Two identical creates under one attempt key at once save one article with one
-- first count (werk-flow/werkflow-planning#1544): the second waits for the first
-- and answers its article.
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
select dblink_connect('unit_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('unit_race_line', 'dbname=postgres user=postgres');
select dblink_connect('unit_race_unit', 'dbname=postgres user=postgres');

create temporary table unit_race_cleanup (statement text) on commit drop;
insert into unit_race_cleanup values
  ('delete from public.organizations where id = ''39700000-0000-4000-8000-000000000010'''),
  ('delete from auth.users where id = ''39700000-0000-4000-8000-000000000001''');
select dblink_exec('unit_race_setup', statement) from unit_race_cleanup;

select dblink_exec('unit_race_setup', $setup$
do $$
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values (
    '39700000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
    'authenticated', 'authenticated', 'inventory-unit-race@example.test', '', now(),
    '{}'::jsonb, '{"first_name":"Race","last_name":"Sonnenberg"}'::jsonb, now(), now()
  );
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('39700000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Race',
   '39700000-0000-4000-8000-000000000001', 'UNITRACE');
  insert into public.inventory_items (id, organization_id, name, item_type, unit) values
  ('39700000-0000-4000-8000-000000000020', '39700000-0000-4000-8000-000000000010',
   'Kupferrohr 15 mm', 'material', 'meter');
  insert into public.projects (id, organization_id, name, created_by) values
  ('39700000-0000-4000-8000-000000000030', '39700000-0000-4000-8000-000000000010',
   'Bad Musterstraße', '39700000-0000-4000-8000-000000000001');
  insert into public.inventory_locations (id, organization_id, name, location_type) values
  ('39700000-0000-4000-8000-000000000040', '39700000-0000-4000-8000-000000000010', 'Hauptlager', 'storage');
end $$
$setup$);

-- The line session plans 12 m of the pipe and keeps its transaction open.
select dblink_exec('unit_race_line', 'begin');
select dblink_exec('unit_race_line', $line$
insert into public.job_material_lines (organization_id, project_id, item_id, planned_quantity) values
('39700000-0000-4000-8000-000000000010', '39700000-0000-4000-8000-000000000030',
 '39700000-0000-4000-8000-000000000020', 12)
$line$);

-- The other session changes the unit with a direct update, past the save.
create temporary table unit_race_unit_pid on commit drop as
select pid from dblink('unit_race_unit', 'select pg_backend_pid()') as unit_session(pid integer);
select dblink_send_query('unit_race_unit', $update$
update public.inventory_items set unit = 'piece' where id = '39700000-0000-4000-8000-000000000020'
$update$);

-- Each second session either waits or ends without waiting; the runner bounds
-- the file, so no deadline of its own.
do $$
declare
  v_pid integer := (select pid from unit_race_unit_pid);
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 and dblink_is_busy('unit_race_unit') = 1 loop
  end loop;
  if cardinality(pg_blocking_pids(v_pid)) = 0 then
    raise exception 'the unit change never waited for the material line another session is writing';
  end if;
end $$;

select dblink_exec('unit_race_line', 'commit');

do $$
declare
  v_message text;
  v_unit text;
begin
  perform * from dblink_get_result('unit_race_unit', false) as result(status text);
  v_message := dblink_error_message('unit_race_unit');
  perform * from dblink_get_result('unit_race_unit', false) as result(status text);
  if position('unit_in_use' in v_message) = 0 then
    raise exception 'a unit change that waited for a material line must be refused with unit_in_use, got %', v_message;
  end if;
  select unit into v_unit from dblink('unit_race_setup', $read$
    select item.unit from public.inventory_items item where item.id = '39700000-0000-4000-8000-000000000020'
  $read$) as item(unit text);
  if v_unit is distinct from 'meter' then
    raise exception 'the article must keep the unit its material line counts in, got %', v_unit;
  end if;
end $$;

-- Two sessions send the same create; the first has not committed yet.
create temporary table create_race_call (statement text) on commit drop;
insert into create_race_call values ($create$
  select (public.create_inventory_item_once(
    '39700000-0000-4000-8000-000000000010', '39700000-0000-4000-8000-000000000001',
    '39700000-0000-4000-8000-000000000050',
    '{"name":"Pressbogen 90°","item_type":"material","unit":"piece","is_billable":true,"global_minimum_stock":0,
      "track_quantity":true,"track_individual_assets":false}'::jsonb,
    null, 'RACE-CREATE', '39700000-0000-4000-8000-000000000040', 5)).id
$create$);
select dblink_connect('create_race_first', 'dbname=postgres user=postgres');
select dblink_connect('create_race_second', 'dbname=postgres user=postgres');
create temporary table create_race_pid on commit drop as
select pid from dblink('create_race_second', 'select pg_backend_pid()') as second_session(pid integer);
select dblink_exec('create_race_first', 'begin');
create temporary table create_race_first_item on commit drop as
select created.id from create_race_call call, dblink('create_race_first', call.statement) as created(id uuid);
select dblink_send_query('create_race_second', statement) from create_race_call;

do $$
declare
  v_pid integer := (select pid from create_race_pid);
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 and dblink_is_busy('create_race_second') = 1 loop
  end loop;
  if cardinality(pg_blocking_pids(v_pid)) = 0 then
    raise exception 'the second create never waited for the first under the same attempt key';
  end if;
end $$;

select dblink_exec('create_race_first', 'commit');

do $$
declare
  v_second uuid;
  v_message text;
  v_saved text;
begin
  select id into v_second from dblink_get_result('create_race_second', false) as result(id uuid);
  v_message := dblink_error_message('create_race_second');
  perform * from dblink_get_result('create_race_second', false) as result(id uuid);
  if v_second is null or v_second is distinct from (select id from create_race_first_item) then
    raise exception 'the second of two identical creates must answer the first one''s article, got % (%)', v_second, v_message;
  end if;
  select saved into v_saved from dblink('unit_race_setup', $read$
    select format('%s article, %s first count, stock %s', count(distinct item.id), count(movement.id),
      (select sum(stock.quantity_on_hand) from public.inventory_stock_levels stock
        where stock.organization_id = '39700000-0000-4000-8000-000000000010'))
    from public.inventory_items item
    left join public.inventory_movements movement on movement.item_id = item.id
    where item.organization_id = '39700000-0000-4000-8000-000000000010' and item.name = 'Pressbogen 90°'
  $read$) as state(saved text);
  if v_saved is distinct from '1 article, 1 first count, stock 5.000' then
    raise exception 'two identical creates at once must save one article with one first count, got %', v_saved;
  end if;
end $$;

select dblink_disconnect('create_race_second');
select dblink_disconnect('create_race_first');

select dblink_exec('unit_race_setup', statement) from unit_race_cleanup;

select dblink_disconnect('unit_race_unit');
select dblink_disconnect('unit_race_line');
select dblink_disconnect('unit_race_setup');
rollback;
