-- A write of recorded time or of a Zeitkonto that began before its month was
-- first prepared keeps the month from closing over it
-- (werk-flow/werkflow-planning#519). The month has no period row yet, so the
-- write has no row to lock. While it is still uncommitted, the month is
-- prepared and closed: the close waits for the write and then refuses. A write
-- still running in May, which never gets a row, refuses the close of June too,
-- while it runs and after it committed. A write into May
-- that already holds the account or employee row the close needs goes through
-- instead of meeting the close in a deadlock.
--
-- The sessions need committed rows, so this file writes synthetic
-- organizations through dblink connections and deletes them at the start (a run
-- that broke off) and at the end. The main session only orchestrates and rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('first_close_setup', 'dbname=postgres user=supabase_admin');
select dblink_connect('first_close_write', 'dbname=postgres user=postgres');
select dblink_connect('first_close_close', 'dbname=postgres user=postgres');

-- Account events and period history are immutable, so the cleanup of this
-- file's own organizations runs with triggers off.
create temporary table first_close_cleanup (statement text) on commit drop;
insert into first_close_cleanup values ($cleanup$
do $$
declare
  v_orgs constant uuid[] := array[
    '51900000-0000-4000-8000-000000000010', '51900000-0000-4000-8000-000000000011',
    '51900000-0000-4000-8000-000000000012', '51900000-0000-4000-8000-000000000013',
    '51900000-0000-4000-8000-000000000014', '51900000-0000-4000-8000-000000000015',
    '51900000-0000-4000-8000-000000000016'];
  v_table record;
begin
  perform set_config('session_replication_role', 'replica', true);
  for v_table in
    select columns.table_name from information_schema.columns columns
    join information_schema.tables tables using (table_schema, table_name)
    where columns.table_schema = 'public' and columns.column_name = 'organization_id'
      and tables.table_type = 'BASE TABLE'
  loop
    execute format('delete from public.%I where organization_id = any ($1)', v_table.table_name) using v_orgs;
  end loop;
  delete from public.organizations where id = any (v_orgs);
  perform set_config('session_replication_role', 'origin', true);
  delete from auth.users where id in
    ('51900000-0000-4000-8000-000000000001', '51900000-0000-4000-8000-000000000002');
end $$
$cleanup$);
select dblink_exec('first_close_setup', statement) from first_close_cleanup;

-- Each organization: an Admin and a Büro member, both with a Zeitkonto from
-- June or May on, and no period yet. The role change needs a clean month.
-- In the other organizations Büro proposed 60 minutes for the own account.
select dblink_exec('first_close_setup', $setup$
do $$
declare
  v_admin constant uuid := '51900000-0000-4000-8000-000000000001';
  v_office constant uuid := '51900000-0000-4000-8000-000000000002';
  v_org uuid;
  v_month date;
  v_record record;
  v_account public.time_accounts;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  (v_admin, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'first-close-admin@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now()),
  (v_office, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'first-close-office@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Max","last_name":"Mustermann"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('51900000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Zeiterfassung', v_admin, 'FIRSTCLA'),
  ('51900000-0000-4000-8000-000000000011', 'Haustechnik Sonnenberg Zeitkonto', v_admin, 'FIRSTCLB'),
  ('51900000-0000-4000-8000-000000000012', 'Haustechnik Sonnenberg Zeiterfassung Mai', v_admin, 'FIRSTCLC'),
  ('51900000-0000-4000-8000-000000000013', 'Haustechnik Sonnenberg Zeitkonto Mai', v_admin, 'FIRSTCLD'),
  ('51900000-0000-4000-8000-000000000014', 'Haustechnik Sonnenberg Personal', v_admin, 'FIRSTCLE'),
  ('51900000-0000-4000-8000-000000000015', 'Haustechnik Sonnenberg Antrag', v_admin, 'FIRSTCLF'),
  ('51900000-0000-4000-8000-000000000016', 'Haustechnik Sonnenberg Rolle', v_admin, 'FIRSTCLG');
  for v_org, v_month in
    select organization.id, case when organization.unique_code in ('FIRSTCLA', 'FIRSTCLB', 'FIRSTCLG')
      then date '2026-06-01' else date '2026-05-01' end
    from public.organizations organization where organization.admin_id = v_admin
  loop
    insert into public.organization_members (organization_id, user_id, role) values (v_org, v_office, 'buero');
    update public.employee_records set entry_date = v_month where organization_id = v_org;
    for v_record in select id, user_id from public.employee_records where organization_id = v_org loop
      perform public.open_time_account(v_org, v_record.id, 0, v_month, 'Test-Eröffnung',
        v_admin, gen_random_uuid(), repeat('a', 64));
    end loop;
    if v_org = '51900000-0000-4000-8000-000000000016' then continue; end if;
    select account.* into v_account from public.time_accounts account
    join public.employee_records record on record.id = account.employee_record_id
    where account.organization_id = v_org and record.user_id = v_office;
    perform public.submit_time_account_adjustment(v_org, v_account.id, v_account.version,
      'manual_adjustment', 60, v_month + 14, 'Nachtrag', v_office, gen_random_uuid(), repeat('b', 64));
  end loop;
end $$
$setup$);

create temporary table first_close_pid on commit drop as
select pid from dblink('first_close_close', 'select pg_backend_pid()') as closing(pid integer);

-- The writes under test, whether the close waits for them, what it must answer
-- once they committed, and what goes wrong without it.
create temporary table first_close_writes (
  organization_id uuid, write text, waits boolean, answer text, loss text,
  -- Run the write once the close waits for this lock.
  held text, closer uuid default '51900000-0000-4000-8000-000000000001'
) on commit drop;
insert into first_close_writes values
('51900000-0000-4000-8000-000000000010', $write$
do $$
begin
  perform set_config('app.time_capture_write', 'true', true);
  insert into public.time_sessions (organization_id, employee_record_id, user_id, status, started_at, created_by)
  select organization_id, id, user_id, 'open', '2026-06-30 23:00+02', user_id from public.employee_records
  where organization_id = '51900000-0000-4000-8000-000000000010'
    and user_id = '51900000-0000-4000-8000-000000000002';
end $$
$write$, true, 'period_open_sessions', 'a clock-in is open inside the closed month'),
('51900000-0000-4000-8000-000000000011', $write$
do $$
declare
  v_request public.time_account_adjustment_requests;
begin
  select * into v_request from public.time_account_adjustment_requests
  where organization_id = '51900000-0000-4000-8000-000000000011';
  perform public.decide_time_account_adjustment(v_request.organization_id, v_request.id, v_request.version,
    'approved', 'Geprüft', '51900000-0000-4000-8000-000000000001', gen_random_uuid());
end $$
$write$, true, 'stale_calculation', 'the approved minutes are missing from the closed month');
-- The same two writes in May.
insert into first_close_writes
select '51900000-0000-4000-8000-000000000012'::uuid,
  replace(replace(write, '000000000010', '000000000012'), '2026-06-30 23:00+02', '2026-05-31 23:00+02'),
  false, answer, 'a clock-in from May is open at the end of the closed month'
from first_close_writes where organization_id = '51900000-0000-4000-8000-000000000010'
union all
select '51900000-0000-4000-8000-000000000013'::uuid, replace(write, '000000000011', '000000000013'),
  -- An approval holds the account row, which the close takes before it looks at May.
  true, answer, 'the minutes approved for May are missing from the balance of the closed month'
from first_close_writes where organization_id = '51900000-0000-4000-8000-000000000011';

insert into first_close_writes
select '51900000-0000-4000-8000-000000000014'::uuid,
  replace(write, '000000000012', '000000000014'), true, answer, loss,
  'select id from public.employee_records where user_id = ''51900000-0000-4000-8000-000000000002''
    and organization_id = ''51900000-0000-4000-8000-000000000014'' for update'
from first_close_writes where organization_id = '51900000-0000-4000-8000-000000000012';
insert into first_close_writes values
('51900000-0000-4000-8000-000000000015', $write$
do $$
declare
  v_account public.time_accounts;
begin
  select account.* into v_account from public.time_accounts account
  join public.employee_records record on record.id = account.employee_record_id
  where account.organization_id = '51900000-0000-4000-8000-000000000015'
    and record.user_id = '51900000-0000-4000-8000-000000000002';
  perform public.submit_time_account_adjustment(v_account.organization_id, v_account.id, v_account.version,
    'manual_adjustment', 30, '2026-05-20', 'Nachtrag', '51900000-0000-4000-8000-000000000002',
    gen_random_uuid(), repeat('e', 64));
end $$
$write$, true, 'OK', 'a proposal for May and the close of June end in a deadlock',
'select id from public.time_accounts where organization_id = ''51900000-0000-4000-8000-000000000015'' for update');

-- Büro starts the close under the role default. The demotion takes effect
-- while the close waits for the organization's period lock.
insert into first_close_writes values
('51900000-0000-4000-8000-000000000016', $write$
  update public.organization_members set role = 'employee'
  where organization_id = '51900000-0000-4000-8000-000000000016'
    and user_id = '51900000-0000-4000-8000-000000000002'
$write$, true, 'forbidden', 'a period close must check the new role after waiting', $hold$
  select '51900000-0000-4000-8000-000000000016'::uuid from pg_advisory_xact_lock(
    hashtextextended('51900000-0000-4000-8000-000000000016:p1-23-period-order', 0))
$hold$, '51900000-0000-4000-8000-000000000002');

do $$
declare
  v_writer constant integer := (select pid from dblink('first_close_write', 'select pg_backend_pid()')
    as writer(pid integer));
  v_pid constant integer := (select pid from first_close_pid);
  v_case record;
  v_close text;
  v_message text;
  v_state text;
begin
  for v_case in select * from first_close_writes order by organization_id loop
    perform dblink_exec('first_close_write', 'begin');
    if v_case.held is null then
      perform dblink_exec('first_close_write', v_case.write);
    end if;

    perform dblink_exec('first_close_setup', format($prepare$
do $body$
declare
  v_org constant uuid := %L;
begin
  perform public.prepare_time_period('51900000-0000-4000-8000-000000000001', v_org, '2026-06-01', '2026-06-30',
    app_private.compute_p1_23_source_fingerprint(v_org, '2026-06-01', '2026-06-30'),
    (select jsonb_agg(jsonb_build_object(
      'id', gen_random_uuid(), 'employee_record_id', record.id,
      'policy_version_id', null, 'previous_balance_minutes', 0, 'target_minutes', 0,
      'source_seconds', 0, 'source_minutes', 0, 'credited_minutes', 0, 'vacation_minutes', 0,
      'sickness_minutes', 0, 'account_event_minutes', 0, 'period_delta_minutes', 0,
      'overtime_candidate_minutes', 0, 'closing_balance_minutes', 0, 'authoritative_targets', false))
      from public.employee_records record where record.organization_id = v_org),
    '[]', '[]', '[]', gen_random_uuid(), repeat('c', 64));
end $body$
$prepare$, v_case.organization_id));

    if v_case.held is not null then
      perform * from dblink('first_close_write', v_case.held) as held(id uuid);
    end if;

    -- A write in May refuses the close while it runs, and again once it committed.
    v_close := format($close$
      select public.close_time_period(%L, organization_id, id,
        gen_random_uuid(), repeat('d', 64))
      from public.time_periods where organization_id = %L
$close$, v_case.closer, v_case.organization_id);
    if not v_case.waits then
      perform dblink_send_query('first_close_close', v_close);
      while dblink_is_busy('first_close_close') = 1 loop
        if cardinality(pg_blocking_pids(v_pid)) > 0 then
          raise exception 'the close of June holds the month while it waits for a write in May: %', v_case.loss;
        end if;
      end loop;
      perform * from dblink_get_result('first_close_close', false) as result(close_id uuid);
      v_message := dblink_error_message('first_close_close');
      perform * from dblink_get_result('first_close_close', false) as result(close_id uuid);
      if v_message not like '%stale_calculation%' then
        raise exception 'the close of June answered % while a write in May ran: %', v_message, v_case.loss;
      end if;
      perform dblink_exec('first_close_write', 'commit');
    end if;

    perform dblink_send_query('first_close_close', v_close);
    if v_case.waits then
      while not (v_writer = any(pg_blocking_pids(v_pid))) loop
        if dblink_is_busy('first_close_close') = 0 then
          raise exception 'June closed without waiting for a write that began before it: %', v_case.loss;
        end if;
      end loop;

      -- The write behind a held row passes, and so does a second write that asks for
      -- its month again: the close waits before it takes that month.
      perform dblink_exec('first_close_write', case when v_case.held is not null then v_case.write else
        format($again$
do $body$
begin
  perform app_private.assert_time_facts_period_open(%1$L, %2$L, %2$L);
end $body$
$again$, v_case.organization_id,
          case when v_case.organization_id <= '51900000-0000-4000-8000-000000000011' then '2026-06-30'
            else '2026-05-31' end) end);
      perform dblink_exec('first_close_write', 'commit');
    end if;

    perform * from dblink_get_result('first_close_close', false) as result(close_id uuid);
    v_message := dblink_error_message('first_close_close');
    perform * from dblink_get_result('first_close_close', false) as result(close_id uuid);
    -- A commit releases the held row before the month. A close that waited for the row can
    -- wake in between, find May still taken and refuse, which only asks to close again. The
    -- commit is over now, so the second close decides.
    if v_case.held is not null and v_case.answer is distinct from 'forbidden'
      and v_message like '%stale_calculation%' then
      perform * from dblink('first_close_close', v_close, false) as result(close_id uuid);
      v_message := dblink_error_message('first_close_close');
    end if;
    if v_message not like '%' || v_case.answer || '%' then
      raise exception 'the close of June answered % instead of %: %', v_message, v_case.answer, v_case.loss;
    end if;
    select state into v_state from dblink('first_close_setup', format(
      'select state::text from public.time_periods where organization_id = %L', v_case.organization_id
    )) as period(state text);
    if v_state is distinct from (case v_case.answer when 'OK' then 'closed' else 'prepared' end) then
      raise exception 'June is % after a close that answered %', v_state, v_message;
    end if;
    if v_case.answer = 'forbidden' and exists (
      select 1 from public.time_period_events
      where organization_id = v_case.organization_id and event_type = 'closed'
    ) then
      raise exception 'a refused close after a role change recorded a close event';
    end if;
    -- One person has one open session at most, so the next case starts without this one.
    perform dblink_exec('first_close_setup', format($clear$
do $body$
begin
  perform set_config('session_replication_role', 'replica', true);
  delete from public.time_sessions where organization_id = %L;
end $body$
$clear$, v_case.organization_id));
  end loop;
end $$;

select dblink_exec('first_close_setup', statement) from first_close_cleanup;
select dblink_disconnect('first_close_setup');
select dblink_disconnect('first_close_write');
select dblink_disconnect('first_close_close');
rollback;
