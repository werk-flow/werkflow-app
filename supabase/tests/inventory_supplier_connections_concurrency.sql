-- A suspension that commits while an Admin saves a wholesaler login
-- (werk-flow/werkflow-planning#756, migration
-- 20271020150001_store_wholesaler_logins_encrypted.sql). A suspension writes
-- only the access lifecycle, under the access lifecycle's advisory lock
-- (set_personnel_access_transition). The first session takes that lock as the
-- transition does. The Admin's save in the second session waits on exactly
-- that lock; the first session then suspends the Admin and commits, and the
-- save is refused and writes nothing. The save's organization row lock lets
-- the suspension's foreign-key check through, so the two never deadlock.
--
-- The sessions need committed rows, so this file writes one synthetic
-- organization through dblink connections and deletes it at the start (a run
-- that broke off) and at the end. Only the stack's superuser may open dblink
-- without password authentication; the main session only orchestrates and
-- rolls back. Made-up organization, wholesaler and placeholder ciphertext.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('login_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('login_race_first', 'dbname=postgres user=postgres');
select dblink_connect('login_race_second', 'dbname=postgres user=postgres');

create temporary table login_race_cleanup (statement text) on commit drop;
insert into login_race_cleanup values
  ('delete from public.organizations where id = ''47720000-0000-4000-8000-000000000010'''),
  ('delete from auth.users where id = ''47720000-0000-4000-8000-000000000001''');
select dblink_exec('login_race_setup', statement) from login_race_cleanup;

select dblink_exec('login_race_setup', $setup$
do $$
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  ('47720000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'login-race-owner@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('47720000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Zugang',
   '47720000-0000-4000-8000-000000000001', 'LOGINRC');
  insert into public.inventory_suppliers (id, organization_id, name) values
  ('47720000-0000-4000-8000-000000000030', '47720000-0000-4000-8000-000000000010', 'Großhandel Nordrohr');
end $$
$setup$);

-- The first session takes the access lifecycle's advisory lock as the
-- transition does, and keeps its transaction open.
create temporary table login_race_record on commit drop as
select record_id from dblink('login_race_setup', $read$
  select record.id from public.employee_records record
  where record.organization_id = '47720000-0000-4000-8000-000000000010'
    and record.user_id = '47720000-0000-4000-8000-000000000001'
$read$) as owner(record_id uuid);
do $$
begin
  if (select record_id from login_race_record) is null then
    raise exception 'the Admin has no employee record';
  end if;
end $$;
select dblink_exec('login_race_first', 'begin');
select dblink_exec('login_race_first', format($lock$
do $body$ begin
  perform pg_advisory_xact_lock(hashtextextended(
    '47720000-0000-4000-8000-000000000010' || ':p1-24-access:' || %L, 0));
end $body$
$lock$, (select record_id from login_race_record)::text));

create temporary table login_race_second_pid on commit drop as
select pid from dblink('login_race_second', 'select pg_backend_pid()') as second(pid integer);
select dblink_exec('login_race_second', 'set role service_role');

-- The Admin's save, as the server sends it.
select dblink_send_query('login_race_second', $save$
  select 1 from public.save_inventory_supplier_connection(
    '47720000-0000-4000-8000-000000000010', '47720000-0000-4000-8000-000000000001', 'nordrohr',
    '47720000-0000-4000-8000-000000000030', null, 'sonnenberg', null,
    'cGxhY2Vob2xkZXI=', 1::smallint, 'keep', null, null, null, null)
$save$);

-- Wait for the fact being proved, without a sleep or a private deadline: the
-- save waits on the advisory lock itself, not on any row the suspension writes.
do $$
declare
  v_pid integer := (select pid from login_race_second_pid);
begin
  while not exists (
    select 1 from pg_locks lock
    where lock.pid = v_pid and not lock.granted and lock.locktype = 'advisory'
  ) loop
    if dblink_is_busy('login_race_second') = 0 then
      raise exception 'the login save never waited for the access lifecycle lock';
    end if;
  end loop;
end $$;

-- The suspension writes the lifecycle while the save waits, then commits.
select dblink_exec('login_race_first', format($suspend$
do $body$
begin
  update public.personnel_access_lifecycles set state = 'suspended', state_effective_at = now()
  where employee_record_id = %1$L;
  if not found then
    insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
    values ('47720000-0000-4000-8000-000000000010', %1$L, 'suspended', now());
  end if;
end $body$
$suspend$, (select record_id from login_race_record)::text));
select dblink_exec('login_race_first', 'commit');

do $$
declare
  v_error text;
  v_rows integer;
begin
  perform * from dblink_get_result('login_race_second', false) as result(done integer);
  v_error := dblink_error_message('login_race_second');
  perform * from dblink_get_result('login_race_second', false) as result(done integer);
  if v_error not like '%not_authorized%' then
    raise exception 'a login save during the suspension answered: %', v_error;
  end if;
  select rows into v_rows from dblink('login_race_setup', $read$
    select count(*)::integer from public.inventory_supplier_connections
    where organization_id = '47720000-0000-4000-8000-000000000010'
  $read$) as connection(rows integer);
  if v_rows is distinct from 0 then
    raise exception 'a refused login save wrote % rows', v_rows;
  end if;
end $$;

select dblink_exec('login_race_setup', statement) from login_race_cleanup;
select dblink_disconnect('login_race_second');
select dblink_disconnect('login_race_first');
select dblink_disconnect('login_race_setup');
rollback;
