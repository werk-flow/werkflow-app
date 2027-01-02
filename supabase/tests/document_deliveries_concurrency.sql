-- Two office members send one invoice at the same moment (werk-flow/werkflow-planning#1586). Both pages showed no
-- delivery. The second call waits for the first one's transaction and is then refused deliveries_changed, so the
-- customer gets one email.
--
-- 1. An email holds its transaction open: a manual record from the same page waits and is refused.
-- 2. A retry of that email holds its transaction open: an email from a page from before the retry waits and is refused.
--
-- The sessions need committed rows, so this file writes one synthetic organization through dblink connections and
-- deletes it at the start (a run that broke off) and at the end. The main session only orchestrates and rolls back.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('delivery_race_setup', 'dbname=postgres user=postgres');
select dblink_connect('delivery_race_first', 'dbname=postgres user=postgres');
select dblink_connect('delivery_race_second', 'dbname=postgres user=postgres');

create temporary table delivery_race_cleanup (statement text) on commit drop;
insert into delivery_race_cleanup values
  ('delete from public.organizations where id = ''38950000-0000-4000-8000-000000000010'''),
  ('delete from auth.users where id = ''38950000-0000-4000-8000-000000000001''');
select dblink_exec('delivery_race_setup', statement) from delivery_race_cleanup;

-- One Admin and one issued invoice with its filed original.
select dblink_exec('delivery_race_setup', $setup$
do $$
declare
  c_admin constant uuid := '38950000-0000-4000-8000-000000000001';
  c_org constant uuid := '38950000-0000-4000-8000-000000000010';
  c_invoice constant uuid := '38950000-0000-4000-8000-000000000101';
  c_original constant uuid := '38950000-0000-4000-8000-000000000301';
begin
  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at
  ) values
  (c_admin, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'delivery-race-admin@example.test', '', now(), '{}'::jsonb,
   '{"first_name":"Erika","last_name":"Musterfrau"}'::jsonb, now(), now());
  insert into public.organizations (id, name, admin_id, unique_code)
  values (c_org, 'Haustechnik Sonnenberg Versandrennen', c_admin, 'DELRACE');
  insert into public.clients (id, organization_id, name, client_type, address) values
  ('38950000-0000-4000-8000-000000000020', c_org, 'Hausverwaltung Lindenhof GmbH', 'gewerblich',
   'Hofweg 1, 10117 Berlin');
  insert into public.invoices (id, organization_id, client_id, recipient_client_id, service_start, service_end,
    line_net_cents, tax_cents, gross_cents, created_by, updated_by)
  values (c_invoice, c_org, '38950000-0000-4000-8000-000000000020', '38950000-0000-4000-8000-000000000020',
    date '2037-11-02', date '2037-11-02', 7200, 1368, 8568, c_admin, c_admin);
  insert into public.invoice_lines (organization_id, invoice_id, position, name, quantity, unit,
    unit_price_cents, tax_category, tax_rate_basis_points, net_cents)
  values (c_org, c_invoice, 1, 'Monteurstunde', 1, 'hour', 7200, 'S', 1900, 7200);
  perform public.issue_invoice(c_admin, c_org, c_invoice, 1, gen_random_uuid(),
    '{"organizationName":"Haustechnik Sonnenberg","profile":{},"files":{},"buyer":{}}',
    public.get_invoice_settings(c_org) ->> 'nextInvoiceNumber',
    (statement_timestamp() at time zone 'Europe/Berlin')::date, c_original,
    c_org || '/' || c_original || '/Rechnung.pdf', 'Rechnung.pdf', 4096, repeat('a', 64));
end $$
$setup$);

create function pg_temp.email_statement(p_shown integer) returns text language sql as $$
  select format($send$select public.request_shown_document_delivery('38950000-0000-4000-8000-000000000001',
    '38950000-0000-4000-8000-000000000010', gen_random_uuid(), 'invoice', '38950000-0000-4000-8000-000000000101',
    '38950000-0000-4000-8000-000000000301', 'erika.musterfrau@example.com', 'Rechnung', 'Guten Tag.',
    'Haustechnik Sonnenberg', '"Haustechnik Sonnenberg" <rechnung@werkflow.example>', null, %s)
    ->> 'deliveryId'$send$, p_shown);
$$;
create function pg_temp.manual_statement(p_shown integer) returns text language sql as $$
  select format($record$select public.record_shown_manual_delivery('38950000-0000-4000-8000-000000000001',
    '38950000-0000-4000-8000-000000000010', gen_random_uuid(), 'invoice', '38950000-0000-4000-8000-000000000101',
    '38950000-0000-4000-8000-000000000301', 'per Post', %s)::text$record$, p_shown);
$$;
create temporary table delivery_race_second_pid on commit drop as
select pid from dblink('delivery_race_second', 'select pg_backend_pid()') as second(pid integer);
select dblink_exec('delivery_race_second', 'set role service_role');
create temporary table delivery_race_email (id text) on commit drop;

-- Sends p_statement from the second session, waits until the first one blocks it, lets that one commit and expects
-- the refusal. One delivery with p_attempts attempts is left.
create function pg_temp.expect_second_refused(p_label text, p_statement text, p_attempts bigint) returns void
language plpgsql as $$
declare
  v_pid integer := (select pid from delivery_race_second_pid);
  v_deadline timestamptz := clock_timestamp() + interval '10 seconds';
  v_message text;
  v_left record;
begin
  perform dblink_send_query('delivery_race_second', p_statement);
  while cardinality(pg_blocking_pids(v_pid)) = 0 loop
    if clock_timestamp() > v_deadline then
      raise exception '% never waited for the first session', p_label;
    end if;
  end loop;
  perform dblink_exec('delivery_race_first', 'commit');
  perform * from dblink_get_result('delivery_race_second', false) as result(id text);
  v_message := dblink_error_message('delivery_race_second');
  perform * from dblink_get_result('delivery_race_second', false) as done(id text);
  select * into v_left from dblink('delivery_race_setup', $read$
    select count(*), sum(attempts) from public.document_deliveries
    where organization_id = '38950000-0000-4000-8000-000000000010'
  $read$) as state(deliveries bigint, attempts bigint);
  if position('deliveries_changed' in coalesce(v_message, '')) = 0
    or (v_left.deliveries, v_left.attempts) is distinct from (1::bigint, p_attempts)
  then
    raise exception '% answered % and left % deliveries with % attempts', p_label, v_message, v_left.deliveries,
      v_left.attempts;
  end if;
end;
$$;

-- 1. The email first.
select dblink_exec('delivery_race_first', 'begin');
select dblink_exec('delivery_race_first', 'set local role service_role');
insert into delivery_race_email
select id from dblink('delivery_race_first', pg_temp.email_statement(0)) as sent(id text);
select pg_temp.expect_second_refused('a manual record racing an email', pg_temp.manual_statement(0), 1);

-- 2. Its retry first.
select * from dblink('delivery_race_setup', (select format(
  'select public.settle_document_delivery(''38950000-0000-4000-8000-000000000010'', %L, 1, ''failed'', null,
    ''email_provider_503'')', id) from delivery_race_email)) as settled(done boolean);
select dblink_exec('delivery_race_first', 'begin');
select dblink_exec('delivery_race_first', 'set local role service_role');
select * from dblink('delivery_race_first', (select format(
  'select public.retry_document_delivery(''38950000-0000-4000-8000-000000000001'',
    ''38950000-0000-4000-8000-000000000010'', %L, 1) ->> ''attempt''', id) from delivery_race_email))
  as retried(attempt text);
select pg_temp.expect_second_refused('an email racing a retry', pg_temp.email_statement(1), 2);

select dblink_exec('delivery_race_setup', statement) from delivery_race_cleanup;

select dblink_disconnect('delivery_race_second');
select dblink_disconnect('delivery_race_first');
select dblink_disconnect('delivery_race_setup');
rollback;
