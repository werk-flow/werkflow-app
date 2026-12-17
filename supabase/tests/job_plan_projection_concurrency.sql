-- A job's schedule is its first scheduled visit, or empty without one, also
-- when two people change two visits of the job at the same moment. Each
-- projection must wait for the other and then read the visits again.
-- Only these committed synthetic fixtures cross sessions; cleanup runs at both ends.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('plan_setup', 'dbname=postgres user=postgres');
select dblink_connect('plan_first', 'dbname=postgres user=postgres');
select dblink_connect('plan_second', 'dbname=postgres user=postgres');
create temporary table plan_cleanup (statement text) on commit drop;
insert into plan_cleanup values
  ($cleanup$do $$ begin
    perform set_config('app.deleting_organization_ids', 'b1da0000-0000-4000-8000-000000000010', true);
    delete from public.organizations where id = 'b1da0000-0000-4000-8000-000000000010';
  end $$;$cleanup$),
  ($cleanup$delete from auth.users where id = 'b1da0000-0000-4000-8000-000000000001'$cleanup$);
select dblink_exec('plan_setup', statement) from plan_cleanup;
select dblink_exec('plan_setup', $setup$
do $$ begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values
  ('b1da0000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'plan-race-office@example.test', '', now(), '{}',
   '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('b1da0000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Planung',
   'b1da0000-0000-4000-8000-000000000001', 'PLANRACE');
  insert into public.jobs (id, organization_id, title, created_by) values
  ('b1da0000-0000-4000-8000-000000000030', 'b1da0000-0000-4000-8000-000000000010',
   'Heizung warten', 'b1da0000-0000-4000-8000-000000000001');
  insert into public.planning_occurrences (
    id, organization_id, job_id, entry_kind, time_kind, start_date, end_date_exclusive,
    timezone, status, created_by, updated_by
  )
  select visit.id::uuid, 'b1da0000-0000-4000-8000-000000000010', 'b1da0000-0000-4000-8000-000000000030',
    'job_visit', 'all_day', visit.day, visit.day + 1, 'Europe/Berlin', 'scheduled',
    'b1da0000-0000-4000-8000-000000000001', 'b1da0000-0000-4000-8000-000000000001'
  from (values
    ('b1da0000-0000-4000-8000-000000000041', current_date + 10),
    ('b1da0000-0000-4000-8000-000000000042', current_date + 20)
  ) visit(id, day);
  perform app_private.project_plan_onto_job('b1da0000-0000-4000-8000-000000000010',
    'b1da0000-0000-4000-8000-000000000030', null, '{}');
end $$;
$setup$);

-- Wait for the blocking fact, with no sleep or private deadline.
do $$
declare
  first_session integer;
  second_session integer;
  planned date;
  cancel_visit constant text := $cancel$
    select public.set_planning_occurrence_status('b1da0000-0000-4000-8000-000000000010',
      'b1da0000-0000-4000-8000-000000000001', %L, 1, 'cancelled', 'Kunde hat abgesagt')
  $cancel$;
  read_planned constant text :=
    'select planned_date from public.jobs where id = ''b1da0000-0000-4000-8000-000000000030''';
begin
  select pid into first_session from dblink('plan_first', 'select pg_backend_pid()') as session(pid integer);
  select pid into second_session from dblink('plan_second', 'select pg_backend_pid()') as session(pid integer);
  select day into planned from dblink('plan_setup', read_planned) as job(day date);
  if planned is distinct from current_date + 10 then
    raise exception 'the race must start from a job planned for its first visit, not %', planned;
  end if;

  perform dblink_exec('plan_first', 'begin');
  perform * from dblink('plan_first',
    format(cancel_visit, 'b1da0000-0000-4000-8000-000000000041')) as result(version integer);
  perform dblink_send_query('plan_second', format(cancel_visit, 'b1da0000-0000-4000-8000-000000000042'));
  -- It waits for the first one, or it already answered from the visits it saw.
  while dblink_is_busy('plan_second') = 1
    and not first_session = any(pg_blocking_pids(second_session)) loop
  end loop;
  perform dblink_exec('plan_first', 'commit');
  perform * from dblink_get_result('plan_second', false) as result(version integer);
  if dblink_error_message('plan_second') is distinct from 'OK' then
    raise exception 'the second cancellation must succeed: %', dblink_error_message('plan_second');
  end if;
  perform * from dblink_get_result('plan_second', false) as result(version integer);

  select day into planned from dblink('plan_setup', read_planned) as job(day date);
  if planned is not null then
    raise exception 'both visits are cancelled, but the job is still planned for %', planned;
  end if;
end $$;

select dblink_exec('plan_setup', statement) from plan_cleanup;
select dblink_disconnect('plan_setup');
select dblink_disconnect('plan_first');
select dblink_disconnect('plan_second');
rollback;
