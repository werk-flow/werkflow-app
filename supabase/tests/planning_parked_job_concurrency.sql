-- Each order uses a fresh job. Only the two writers share committed fixtures.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('first_writer', 'dbname=postgres user=postgres');
select dblink_connect('second_writer', 'dbname=postgres user=postgres');

do $race$
declare
  org constant uuid := '15500000-0000-4000-8000-000000000010';
  actor constant uuid := '15500000-0000-4000-8000-000000000011';
  cleanup constant text := format($clean$
    set local app.deleting_organization_ids = %L;
    delete from public.organizations where id = %L;
    delete from auth.users where id = %L;
  $clean$, org, org, actor);
  target uuid;
  park_first boolean;
  park text;
  plan text;
  pid integer;
  holder integer;
  answer text;
begin
  perform dblink_exec('first_writer', cleanup);
  perform dblink_exec('first_writer', format($setup$
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
    (%L, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
      'parking-race@example.test', '', now(), '{}', '{"first_name":"Office","last_name":"Fixture"}', now(), now());
    insert into public.organizations (id, name, admin_id, unique_code) values (%L, 'Parking race', %L, 'PARKRACE');
  $setup$, actor, org, actor));
  select * into strict holder from dblink('first_writer', 'select pg_backend_pid()') as session(id integer);
  select * into strict pid from dblink('second_writer', 'select pg_backend_pid()') as session(id integer);

  foreach park_first in array array[true, false] loop
    target := gen_random_uuid();
    perform dblink_exec('first_writer', format(
      'insert into public.jobs (id, organization_id, title, created_by) values (%L, %L, %L, %L)',
      target, org, 'Service', actor));
    park := format($park$
      select public.park_work_target(%1$L, %2$L, 'job', %3$L, 0, 'material', null,
        (select id from public.employee_records where organization_id = %1$L and user_id = %2$L), current_date + 5)
    $park$, org, actor, target);
    plan := format($plan$
      select public.create_planning_entry_materialized(%L, %L, null, jsonb_build_array(jsonb_build_object(
        'jobId', %L, 'entryKind', 'job_visit', 'timeKind', 'all_day',
        'startDate', current_date + 10, 'endDateExclusive', current_date + 11)),
        '[]', gen_random_uuid(), '{}', 'capacity', '{}', 'qualification')
    $plan$, org, actor, target);

    perform dblink_exec('first_writer', 'begin');
    perform dblink_send_query('first_writer', case when park_first then park else plan end);
    select * into strict answer from dblink_get_result('first_writer') as result(value text);
    perform * from dblink_get_result('first_writer') as result(value text);
    if answer is null then raise exception 'first write returned no id, parking first %', park_first; end if;
    perform dblink_send_query('second_writer', case when park_first then plan else park end);
    while cardinality(pg_blocking_pids(pid)) = 0 and dblink_is_busy('second_writer') = 1 loop
    end loop;
    if not holder = any(pg_blocking_pids(pid)) then
      raise exception 'second write did not wait for the first, parking first %', park_first;
    end if;
    perform dblink_exec('first_writer', 'commit');
    begin
      select * into strict answer from dblink_get_result('second_writer') as result(value text);
      if park_first then raise exception 'visit saved after waiting for parking'; end if;
      if answer is null then raise exception 'parking after creation returned no blocker'; end if;
    exception when raise_exception then
      if not park_first or sqlerrm <> 'planning_job_parked' then raise; end if;
    end;
    perform * from dblink_get_result('second_writer') as result(value text);

    if (select status from public.jobs where id = target) is distinct from 'geparkt'
      or exists (select 1 from public.planning_occurrences where job_id = target and status = 'scheduled')
      or (select count(*) from public.planning_occurrences where job_id = target and status = 'cancelled')
        is distinct from (case when park_first then 0 else 1 end)
    then raise exception 'parking did not leave the expected history, parking first %', park_first; end if;
  end loop;
  perform dblink_exec('first_writer', cleanup);
end $race$;
select dblink_disconnect('second_writer');
select dblink_disconnect('first_writer');
rollback;
