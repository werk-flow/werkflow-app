-- Two sessions close the same period at once. The second waits for the first and then finds nothing left, so no
-- invoice stands in two batches. A close that waits while an invoice is issued is refused, because its page did not show
-- that one. What a batch holds is in accounting_exports.sql.
\connect postgres supabase_admin
begin;
set local search_path = public, extensions, pg_temp;
create extension if not exists dblink with schema extensions;
select dblink_connect('export_first', 'dbname=postgres user=postgres');
select dblink_connect('export_second', 'dbname=postgres user=postgres');

create temporary table export_cleanup (statement text) on commit drop;
insert into export_cleanup values ($cleanup$
  delete from public.organizations where id = '10671000-0000-4000-8000-000000000010';
  delete from auth.users where id in ('10671000-0000-4000-8000-000000000001', '10671000-0000-4000-8000-000000000002');
$cleanup$);
select dblink_exec('export_first', statement) from export_cleanup;
select dblink_exec('export_first', $setup$
do $$
declare
  actor constant uuid := '10671000-0000-4000-8000-000000000001';
  org constant uuid := '10671000-0000-4000-8000-000000000010';
  customer constant uuid := '10671000-0000-4000-8000-000000000020';
  invoice constant uuid := '10671000-0000-4000-8000-000000000101';
  later constant uuid[] := array['10671000-0000-4000-8000-000000000102', '10671000-0000-4000-8000-000000000103'];
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select ('10671000-0000-4000-8000-00000000000' || n)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated',
    'authenticated', 'export-race-' || n || '@example.test', '', now(), '{}',
    '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now() from generate_series(1, 2) n;
  insert into public.organizations (id, name, admin_id, unique_code) values (org, 'Heizung West', actor, 'EXPRACE');
  insert into public.organization_members (organization_id, user_id, role)
  values (org, '10671000-0000-4000-8000-000000000002', 'buero');
  insert into public.clients (id, organization_id, name, client_type, address)
  values (customer, org, 'Hausverwaltung Eiche', 'gewerblich', 'Hofweg 1, 10117 Berlin');
  insert into public.invoices (id, organization_id, client_id, recipient_client_id, service_start, service_end,
    line_net_cents, tax_cents, gross_cents, created_by, updated_by)
  select draft, org, customer, customer, '2037-01-01', '2037-01-01', 10000, 1900, 11900, actor, actor
  from unnest(invoice || later) draft;
  insert into public.invoice_lines (organization_id, invoice_id, position, name, quantity, unit, unit_price_cents,
    tax_category, tax_rate_basis_points, net_cents)
  select org, draft, 1, 'Heizung', 1, 'flat_rate', 10000, 'S', 1900, 10000 from unnest(invoice || later) draft;
  perform public.issue_invoice(actor, org, invoice, 1, gen_random_uuid(),
    '{"organizationName":"Heizung West","profile":{},"files":{},"buyer":{"name":"Hausverwaltung Eiche"}}',
    public.get_invoice_next_number(org, invoice) ->> 'nextInvoiceNumber',
    (clock_timestamp() at time zone 'Europe/Berlin')::date);
  perform public.save_accounting_mapping(actor, org, 0, gen_random_uuid(), '{"chart":"SKR03","adviser_number":1001,
      "client_number":1,"account_length":4,"fiscal_year_start_month":1,"reversal_style":"general_reversal",
      "customer_invoices_from":"2026-01-01"}',
    '[{"purpose":"revenue","tax_category":"S","tax_rate_basis_points":1900,"account_number":"8400"}]');
  perform public.save_accounting_partner_account(actor, org, customer, null, 0, gen_random_uuid(),
    '{"account_number":"10001","holder_kind":"company"}');
end $$
$setup$);

do $$
declare
  second_pid integer;
  close_period constant text := $close$select public.close_accounting_export(%1$L, '10671000-0000-4000-8000-000000000010',
    gen_random_uuid(), i.issue_date, i.issue_date, public.preview_accounting_export(%1$L,
    '10671000-0000-4000-8000-000000000010', i.issue_date, i.issue_date) ->> 'fingerprint') from public.invoices i
    where i.id = '10671000-0000-4000-8000-000000000101'$close$;
begin
  perform dblink_exec('export_first', 'begin');
  perform dblink_exec('export_first', 'set local role service_role');
  perform dblink_exec('export_second', 'set role service_role');
  select pid into strict second_pid from dblink('export_second', 'select pg_backend_pid()') as session(pid integer);
  perform * from dblink('export_first', format(close_period, '10671000-0000-4000-8000-000000000001')) as first(id uuid);
  perform dblink_send_query('export_second', format(close_period, '10671000-0000-4000-8000-000000000002'));
  while cardinality(pg_blocking_pids(second_pid)) = 0 loop
    if dblink_is_busy('export_second') = 0 then
      raise exception 'the second close never waited for the first';
    end if;
  end loop;
  perform dblink_exec('export_first', 'commit');
  perform * from dblink_get_result('export_second', false) as second(id uuid);
  if dblink_error_message('export_second') !~ 'accounting_export_empty' then
    raise exception 'the second close must find nothing left: %', dblink_error_message('export_second');
  end if;
  perform * from dblink_get_result('export_second', false) as done(id uuid);
  if (select count(*) from public.accounting_exports where organization_id = '10671000-0000-4000-8000-000000000010')
    is distinct from 1::bigint then
    raise exception 'only the first close may leave a batch';
  end if;
end $$;

-- The page showed the second invoice alone. The first session holds the accounting lock and issues the third one.
do $race$
declare
  second_pid integer;
  issue constant text := $issue$do $body$ begin
    perform public.issue_invoice('10671000-0000-4000-8000-000000000001', '10671000-0000-4000-8000-000000000010', %1$L, 1,
      gen_random_uuid(), '{"organizationName":"Heizung West","profile":{},"files":{},"buyer":{"name":"Hausverwaltung Eiche"}}',
      public.get_invoice_next_number('10671000-0000-4000-8000-000000000010', %1$L) ->> 'nextInvoiceNumber',
      (clock_timestamp() at time zone 'Europe/Berlin')::date);
  end $body$ $issue$;
begin
  select pid into strict second_pid from dblink('export_second', 'select pg_backend_pid()') as session(pid integer);
  perform dblink_exec('export_first', format(issue, '10671000-0000-4000-8000-000000000102'::uuid));
  perform dblink_exec('export_first', 'begin');
  perform * from dblink('export_first', $lock$select app_private.lock_accounting('10671000-0000-4000-8000-000000000010',
    '10671000-0000-4000-8000-000000000001')::text$lock$) as locked(done text);
  perform dblink_send_query('export_second', $close$select public.close_accounting_export(
    '10671000-0000-4000-8000-000000000002', '10671000-0000-4000-8000-000000000010', gen_random_uuid(), i.issue_date,
    i.issue_date, public.preview_accounting_export('10671000-0000-4000-8000-000000000002',
    '10671000-0000-4000-8000-000000000010', i.issue_date, i.issue_date) ->> 'fingerprint') from public.invoices i
    where i.id = '10671000-0000-4000-8000-000000000102'$close$);
  while cardinality(pg_blocking_pids(second_pid)) = 0 loop
    if dblink_is_busy('export_second') = 0 then
      raise exception 'the close never waited for the accounting lock';
    end if;
  end loop;
  perform dblink_exec('export_first', format(issue, '10671000-0000-4000-8000-000000000103'::uuid));
  perform dblink_exec('export_first', 'commit');
  perform * from dblink_get_result('export_second', false) as closed(id uuid);
  if dblink_error_message('export_second') !~ 'accounting_export_changed' then
    raise exception 'a close must not take an invoice its page did not show: %', dblink_error_message('export_second');
  end if;
  perform * from dblink_get_result('export_second', false) as done(id uuid);
  if (select count(*) from public.accounting_exports where organization_id = '10671000-0000-4000-8000-000000000010')
    is distinct from 1::bigint then
    raise exception 'a refused close must leave no batch';
  end if;
end $race$;

-- A rejection that waits for acceptance is still valid. Keep both actors and answers.
do $$
declare
  org constant uuid := '10671000-0000-4000-8000-000000000010';
  admin_id constant uuid := '10671000-0000-4000-8000-000000000001';
  office constant uuid := '10671000-0000-4000-8000-000000000002';
  batch uuid;
  second_pid integer;
  day date;
  shown text;
  successor uuid;
  retry uuid;
  key constant uuid := gen_random_uuid();
  correction constant text := 'select public.close_accounting_export(%L,%L,%L,%L,%L,%L,%L)';
  answer constant text := 'select public.record_accounting_export_state(%L,%L,%L,gen_random_uuid(),%L,%L)::text';
begin
  select id into strict batch from public.accounting_exports where organization_id = org;
  select pid into strict second_pid from dblink('export_second', 'select pg_backend_pid()') as session(pid integer);
  perform * from dblink('export_first', format(answer, admin_id, org, batch, 'handed_over', null)) as sent(done text);
  perform dblink_exec('export_first', 'begin');
  perform * from dblink('export_first', format(answer, admin_id, org, batch, 'accepted', null)) as accepted(done text);
  perform dblink_send_query('export_second', format(answer, office, org, batch, 'rejected', 'Konto falsch'));
  while cardinality(pg_blocking_pids(second_pid)) = 0 loop
    if dblink_is_busy('export_second') = 0 then raise exception 'rejection never waited for acceptance'; end if;
  end loop;
  perform dblink_exec('export_first', 'commit');
  perform * from dblink_get_result('export_second') as rejected(done text);
  perform * from dblink_get_result('export_second') as done(result text);
  if (select count(*) from public.accounting_export_events where export_id = batch and organization_id = org
      and ((state = 'accepted' and actor_id = admin_id) or
        (state = 'rejected' and actor_id = office and reason = 'Konto falsch'))) is distinct from 2::bigint then
    raise exception 'both simultaneous answers must remain on the batch';
  end if;

  -- Both offices see one changed file. Only the first can take its facts, even with late invoices alongside.
  perform * from dblink('export_first', format($map$select public.save_accounting_mapping(%L,%L,1,gen_random_uuid(),
    '{"chart":"SKR03","adviser_number":1001,"client_number":1,"account_length":4,"fiscal_year_start_month":1,
      "reversal_style":"general_reversal","customer_invoices_from":"2026-01-01"}',
    '[{"purpose":"revenue","tax_category":"S","tax_rate_basis_points":1900,"account_number":"8401"}]')$map$,
    admin_id, org)) as saved(version integer);
  select period_from into strict day from public.accounting_exports where organization_id = org and id = batch;
  -- Release the preview's membership lock before the other session deletes the test organization at cleanup.
  select fingerprint into strict shown from dblink('export_first',
    format($q$select public.preview_accounting_export(%L,%L,%L,%L,%L) ->> 'fingerprint'$q$,
      admin_id, org, day, day, batch)) as preview(fingerprint text);
  perform dblink_exec('export_first', 'begin');
  select id into strict successor from dblink('export_first',
    format(correction, admin_id, org, key, day, day, shown, batch)) as winner(id uuid);
  perform dblink_send_query('export_second', format(correction, office, org, gen_random_uuid(), day, day, shown, batch));
  while cardinality(pg_blocking_pids(second_pid)) = 0 loop
    if dblink_is_busy('export_second') = 0 then raise exception 'the other correction never waited'; end if;
  end loop;
  perform dblink_exec('export_first', 'commit');
  perform * from dblink_get_result('export_second', false) as lost(id uuid);
  if dblink_error_message('export_second') !~ 'accounting_export_not_rejected' then
    raise exception 'only a rejected batch can be replaced: %', dblink_error_message('export_second');
  end if;
  perform * from dblink_get_result('export_second', false) as done(id uuid);
  select id into strict retry from dblink('export_first',
    format(correction, admin_id, org, key, day, day, shown, batch)) as replay(id uuid);
  if retry is distinct from successor
    or (select count(*) from public.accounting_exports where organization_id = org and replaces_export_id = batch)
      is distinct from 1::bigint
    or (select array_agg(export_id) from public.accounting_export_facts where organization_id = org)
      is distinct from array[successor] then
    raise exception 'the correction and its replay must leave exactly one owner and one successor';
  end if;
end $$;

select dblink_exec('export_first', statement) from export_cleanup;
select dblink_disconnect('export_first');
select dblink_disconnect('export_second');
rollback;
