-- A suspension that commits while a guarded write runs (werk-flow/werkflow-planning#813).
-- A suspension writes only the access lifecycle, under the access lifecycle's
-- advisory lock (set_personnel_access_transition). The first session takes
-- that lock as the transition does and suspends the Büro member without
-- committing. The Büro member's new team in the second session waits for it
-- in app_private.effective_member_role, and once the suspension commits, is
-- refused and writes nothing.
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
select dblink_connect('member_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('member_race_first', 'dbname=postgres user=postgres');
select dblink_connect('member_race_second', 'dbname=postgres user=postgres');

create temporary table member_race_cleanup (statement text) on commit drop;
insert into member_race_cleanup values
  ('delete from public.organizations where id = ''e8130000-0000-4000-8000-000000000110'''),
  ('delete from auth.users where id in (''e8130000-0000-4000-8000-000000000101'', ''e8130000-0000-4000-8000-000000000102'')');
select dblink_exec('member_race_setup', statement) from member_race_cleanup;

select dblink_exec('member_race_setup', $setup$
do $$
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  ('e8130000-0000-4000-8000-000000000101', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'member-race-admin@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now()),
  ('e8130000-0000-4000-8000-000000000102', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'member-race-office@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Max","last_name":"Mustermann"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('e8130000-0000-4000-8000-000000000110', 'Haustechnik Sonnenberg Wettlauf',
   'e8130000-0000-4000-8000-000000000101', 'MEMRACE');
  insert into public.organization_members (organization_id, user_id, role) values
  ('e8130000-0000-4000-8000-000000000110', 'e8130000-0000-4000-8000-000000000102', 'buero')
  on conflict do nothing;
end $$
$setup$);

-- The first session suspends the Büro member as the access transition does:
-- under the advisory lock, writing the lifecycle, and keeps its transaction open.
select dblink_exec('member_race_first', 'begin');
select dblink_exec('member_race_first', $suspend$
do $$
declare
  v_record uuid := (
    select record.id from public.employee_records record
    where record.organization_id = 'e8130000-0000-4000-8000-000000000110'
      and record.user_id = 'e8130000-0000-4000-8000-000000000102'
  );
begin
  if v_record is null then raise exception 'the Büro member has no employee record'; end if;
  perform pg_advisory_xact_lock(hashtextextended(
    'e8130000-0000-4000-8000-000000000110' || ':p1-24-access:' || v_record::text, 0
  ));
  insert into public.personnel_access_lifecycles (organization_id, employee_record_id, state, state_effective_at)
  values ('e8130000-0000-4000-8000-000000000110', v_record, 'suspended', now());
end $$
$suspend$);

create temporary table member_race_second_pid on commit drop as
select pid from dblink('member_race_second', 'select pg_backend_pid()') as second(pid integer);
select dblink_exec('member_race_second', 'set role service_role');

-- The Büro member's new team, as the server sends it.
select dblink_send_query('member_race_second', $create$
  select 1 from public.create_team('e8130000-0000-4000-8000-000000000102',
    'e8130000-0000-4000-8000-000000000110', 'Wettlauf-Team', null)
$create$);

-- The write either waits for the suspension or ends without waiting; the
-- runner bounds the file, so no deadline of its own.
do $$
declare
  v_pid integer := (select pid from member_race_second_pid);
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0
    and dblink_is_busy('member_race_second') = 1
  loop
  end loop;
  if cardinality(pg_blocking_pids(v_pid)) = 0 then
    raise exception 'the team write never waited for the suspension under way';
  end if;
end $$;

select dblink_exec('member_race_first', 'commit');

do $$
declare
  v_error text;
  v_rows integer;
begin
  perform * from dblink_get_result('member_race_second', false) as result(done integer);
  v_error := dblink_error_message('member_race_second');
  perform * from dblink_get_result('member_race_second', false) as result(done integer);
  if v_error is null or v_error not like '%not_authorized%' then
    raise exception 'a team write during the suspension answered: %', v_error;
  end if;
  select rows into v_rows from dblink('member_race_setup', $read$
    select (select count(*) from public.teams
        where organization_id = 'e8130000-0000-4000-8000-000000000110')
      + (select count(*) from public.team_events
        where organization_id = 'e8130000-0000-4000-8000-000000000110')
  $read$) as team(rows integer);
  if v_rows is distinct from 0 then
    raise exception 'a refused team write wrote % rows', v_rows;
  end if;
end $$;

select dblink_exec('member_race_setup', statement) from member_race_cleanup;
select dblink_disconnect('member_race_second');
select dblink_disconnect('member_race_first');
select dblink_disconnect('member_race_setup');
rollback;
