-- Both saves saw the empty day. Keep the employee's save open until the
-- office waits on it. The office must then check the day again.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('manual_first', 'dbname=postgres user=postgres');
select dblink_connect('manual_second', 'dbname=postgres user=postgres');

-- Both sessions need committed fixtures. Remove them here too in case a run stopped early.
create temporary table manual_cleanup (statement text) on commit drop;
insert into manual_cleanup values ($cleanup$
  delete from public.time_entries where organization_id = '15330000-0000-4000-8000-000000000030';
  delete from public.organizations where id = '15330000-0000-4000-8000-000000000030';
  delete from auth.users where id in ('15330000-0000-4000-8000-000000000031', '15330000-0000-4000-8000-000000000032');
$cleanup$);
select dblink_exec('manual_first', statement) from manual_cleanup;
select dblink_exec('manual_first', $setup$
  insert into auth.users (id, email, raw_user_meta_data)
  select ('15330000-0000-4000-8000-00000000003' || n)::uuid, 'manual-race-' || n || '@example.test',
    '{"first_name":"Erika","last_name":"Beispiel"}'
  from generate_series(1, 2) n;
  insert into public.organizations (id, name, admin_id, unique_code)
  values ('15330000-0000-4000-8000-000000000030', 'Manuelle Zeit gleichzeitig',
    '15330000-0000-4000-8000-000000000031', 'MANRACE');
  insert into public.organization_members (organization_id, user_id, role)
  values ('15330000-0000-4000-8000-000000000030', '15330000-0000-4000-8000-000000000032', 'employee');
$setup$);

do $$
declare
  v_org constant uuid := '15330000-0000-4000-8000-000000000030';
  v_admin constant uuid := '15330000-0000-4000-8000-000000000031';
  v_person constant uuid := '15330000-0000-4000-8000-000000000032';
  v_save constant text := $save$
    select count(*) from public.insert_manual_time_entries(%L, %L, %L, %L, 0,
      '[{"entry_type":"clock_in","timestamp":"2026-10-28T08:00:00+01:00"},
        {"entry_type":"clock_out","timestamp":"2026-10-28T10:00:00+01:00"}]', %L)
  $save$;
  v_first integer;
  v_second integer;
  v_error text;
  v_count int;
begin
  select pid into v_first from dblink('manual_first', 'select pg_backend_pid()') as session(pid integer);
  select pid into v_second from dblink('manual_second', 'select pg_backend_pid()') as session(pid integer);
  perform dblink_exec('manual_first', 'begin; set local role service_role');
  select saved into v_count from dblink('manual_first',
    format(v_save, v_person, 'employee', v_org, v_person, 'pending')) as result(saved int);
  if v_count is distinct from 2 then raise exception 'the first save did not return both rows'; end if;

  perform dblink_exec('manual_second', 'set role service_role');
  perform dblink_send_query('manual_second', format(v_save, v_admin, 'admin', v_org, v_person, 'approved'));
  while not (v_first = any(pg_blocking_pids(v_second))) loop
    if dblink_is_busy('manual_second') = 0 then raise exception 'the second save did not wait for the first'; end if;
  end loop;
  perform dblink_exec('manual_first', 'commit');
  perform * from dblink_get_result('manual_second', false) as result(saved int);
  v_error := dblink_error_message('manual_second');
  if v_error is null or v_error not like '%timeline_changed%' then
    raise exception 'the second save of the same hours answered %', v_error;
  end if;
  if (select count(*) from public.time_entries where organization_id = v_org) <> 2
    or exists (select 1 from public.time_entries where organization_id = v_org and status <> 'pending')
  then raise exception 'the two saves left more than the employee submission or changed its approval'; end if;
end;
$$;

select dblink_exec('manual_first', statement) from manual_cleanup;
select dblink_disconnect('manual_first');
select dblink_disconnect('manual_second');
rollback;
