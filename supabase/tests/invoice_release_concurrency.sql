-- Turning „Rechnungen brauchen Freigabe“ off while the Admin releases a
-- waiting invoice: whichever starts first finishes first, and the other waits
-- for it and never deadlocks (migration
-- 20270902090000_require_an_admin_release_for_invoices.sql). The switch locks
-- the waiting invoices before the series, the order an issue takes them in.
--
-- 1. The switch holds its transaction open: a release of a waiting invoice
--    waits for it and is then refused stale_version, the invoice a draft again.
-- 2. A release holds its transaction open: the switch waits for it and then
--    returns nothing, the invoice issued.
--
-- The sessions need committed rows, so this file writes one synthetic
-- organization through dblink connections and deletes it at the start (a run
-- that broke off) and at the end. The main session only orchestrates and
-- rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('release_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('release_race_first', 'dbname=postgres user=postgres');
select dblink_connect('release_race_second', 'dbname=postgres user=postgres');

create temporary table release_race_cleanup (statement text) on commit drop;
insert into release_race_cleanup values
  ('delete from public.organizations where id = ''38130000-0000-4000-8000-000000000010'''),
  ('delete from auth.users where id = ''38130000-0000-4000-8000-000000000001''');
select dblink_exec('release_race_setup', statement) from release_race_cleanup;

-- One Admin, a series without a year, the setting on, and two complete drafts the Admin submitted.
select dblink_exec('release_race_setup', $setup$
do $$
declare
  v_draft uuid;
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  ('38130000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'release-race-admin@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code) values
  ('38130000-0000-4000-8000-000000000010', 'Haustechnik Sonnenberg Freigaberennen',
   '38130000-0000-4000-8000-000000000001', 'RELRACE');
  insert into public.invoice_settings (organization_id, release_required)
  values ('38130000-0000-4000-8000-000000000010', true);
  -- „Standard“ without the year: RE-001 on.
  update public.invoice_number_series set number_with_year = false
  where organization_id = '38130000-0000-4000-8000-000000000010';
  insert into public.clients (id, organization_id, name, client_type, address) values
  ('38130000-0000-4000-8000-000000000020', '38130000-0000-4000-8000-000000000010',
   'Hausverwaltung Lindenhof GmbH', 'gewerblich', 'Hofweg 1, 10117 Berlin');
  for v_draft in select ('38130000-0000-4000-8000-00000000010' || n)::uuid from generate_series(1, 2) n loop
    insert into public.invoices (id, organization_id, client_id, recipient_client_id, service_start, service_end,
      line_net_cents, tax_cents, gross_cents, created_by, updated_by)
    values (v_draft, '38130000-0000-4000-8000-000000000010', '38130000-0000-4000-8000-000000000020',
      '38130000-0000-4000-8000-000000000020', date '2037-11-02', date '2037-11-02', 7200, 1368, 8568,
      '38130000-0000-4000-8000-000000000001', '38130000-0000-4000-8000-000000000001');
    insert into public.invoice_lines (organization_id, invoice_id, position, name, quantity, unit,
      unit_price_cents, tax_category, tax_rate_basis_points, net_cents)
    values ('38130000-0000-4000-8000-000000000010', v_draft, 1, 'Monteurstunde', 1, 'hour', 7200, 'S', 1900, 7200);
    perform public.submit_invoice('38130000-0000-4000-8000-000000000001', '38130000-0000-4000-8000-000000000010',
      v_draft, 1, gen_random_uuid());
  end loop;
end $$
$setup$);

-- The Admin's release of the first draft from p_version under the series' first number, on the Berlin day
-- the statement starts at.
create function pg_temp.release_statement(p_version integer) returns text language sql as $$
  select format($release$select public.issue_invoice('38130000-0000-4000-8000-000000000001',
    '38130000-0000-4000-8000-000000000010', '38130000-0000-4000-8000-000000000101', %s, gen_random_uuid(),
    '{"organizationName":"Haustechnik Sonnenberg","profile":{},"files":{},"buyer":{}}', 'RE-001',
    (statement_timestamp() at time zone 'Europe/Berlin')::date) ->> 'invoiceNumber'$release$, p_version);
$$;
create function pg_temp.switch_statement(p_required boolean) returns text language sql as $$
  select format($switch$select public.set_invoice_release_required('38130000-0000-4000-8000-000000000001',
    '38130000-0000-4000-8000-000000000010', %L)$switch$, p_required);
$$;
create temporary table release_race_second_pid on commit drop as
select pid from dblink('release_race_second', 'select pg_backend_pid()') as second(pid integer);
select dblink_exec('release_race_second', 'set role service_role');
create function pg_temp.await_second_blocked(p_label text) returns void language plpgsql as $$
declare
  v_pid integer := (select pid from release_race_second_pid);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
begin
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if clock_timestamp() > v_deadline then
      raise exception '% never waited for the first session', p_label;
    end if;
  end loop;
end;
$$;

-- 1. The switch first: the release waits, then finds the invoice a draft again.
select dblink_exec('release_race_first', 'begin');
select dblink_exec('release_race_first', 'set local role service_role');
select * from dblink('release_race_first', pg_temp.switch_statement(false)) as switched(returned integer);
select dblink_send_query('release_race_second', pg_temp.release_statement(2));
select pg_temp.await_second_blocked('a release racing the switch');
select dblink_exec('release_race_first', 'commit');
do $$
declare
  v_message text;
  v_state record;
begin
  perform * from dblink_get_result('release_race_second', false) as result(number text);
  v_message := dblink_error_message('release_race_second');
  perform * from dblink_get_result('release_race_second', false) as done(number text);
  select * into v_state from dblink('release_race_setup', $read$
    select count(*) filter (where status = 'entwurf' and submitted_at is null),
      count(*) filter (where invoice_number is not null)
    from public.invoices where organization_id = '38130000-0000-4000-8000-000000000010'
  $read$) as state(drafts bigint, issued bigint);
  if position('stale_version' in coalesce(v_message, '')) = 0
    or (v_state.drafts, v_state.issued) is distinct from (2::bigint, 0::bigint)
  then
    raise exception 'a release racing the switch answered % and left % drafts and % issued', v_message,
      v_state.drafts, v_state.issued;
  end if;
end $$;

-- 2. The release first: the switch waits, then finds nothing waiting.
select * from dblink('release_race_setup', pg_temp.switch_statement(true)) as switched(returned integer);
select * from dblink('release_race_setup', $submit$
  select public.submit_invoice('38130000-0000-4000-8000-000000000001', '38130000-0000-4000-8000-000000000010',
    '38130000-0000-4000-8000-000000000101', 3, gen_random_uuid())
$submit$) as submitted(version integer);
select dblink_exec('release_race_first', 'begin');
select dblink_exec('release_race_first', 'set local role service_role');
select * from dblink('release_race_first', pg_temp.release_statement(4)) as released(number text);
select dblink_send_query('release_race_second', pg_temp.switch_statement(false));
select pg_temp.await_second_blocked('the switch racing a release');
select dblink_exec('release_race_first', 'commit');
do $$
declare
  v_returned integer;
  v_message text;
  v_status text;
begin
  select returned into v_returned
  from dblink_get_result('release_race_second', false) as result(returned integer);
  v_message := dblink_error_message('release_race_second');
  perform * from dblink_get_result('release_race_second', false) as done(returned integer);
  select status into v_status from dblink('release_race_setup', $read$
    select status from public.invoices where id = '38130000-0000-4000-8000-000000000101'
  $read$) as state(status text);
  if v_returned is distinct from 0 or v_status is distinct from 'ausgestellt' then
    raise exception 'the switch racing a release returned % (%), the invoice %', v_returned, v_message, v_status;
  end if;
end $$;

select dblink_exec('release_race_setup', statement) from release_race_cleanup;

select dblink_disconnect('release_race_second');
select dblink_disconnect('release_race_first');
select dblink_disconnect('release_race_setup');
rollback;
