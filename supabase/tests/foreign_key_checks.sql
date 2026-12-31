-- Boat only, werk-flow/werkflow-planning#1408. Double both the new organization's facts
-- and the bookings that reference them. Only the booking insert reads the measured indexes.
begin;

-- One batch per organization. The first 16 supply 80,000 facts before the first ANALYZE.
create temporary table batches as
select n, gen_random_uuid() as org, gen_random_uuid() as client, gen_random_uuid() as mapping,
  gen_random_uuid() as batch, case n when 17 then 1000 when 18 then 2000 when 19 then 4000 else 5000 end as size
from generate_series(1, 19) n;

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('14080000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'export-check@example.test', '', now(), '{}',
  '{"first_name":"Erika","last_name":"Musterfrau"}', now(), now());
insert into public.organizations (id, name, admin_id, unique_code)
select org, 'Testbetrieb ' || n, '14080000-0000-4000-8000-000000000001', 'FKTEST' || lpad(n::text, 2, '0')
from batches;
insert into public.clients (id, organization_id, name)
select client, org, 'Testkunde ' || n from batches;
insert into public.accounting_mapping_versions (id, organization_id, version, chart, adviser_number, client_number,
  account_length, fiscal_year_start_month, reversal_style, customer_invoices_from, created_by)
select mapping, org, 1, 'SKR04', 1001, 1, 4, 1, 'reversed_booking', '2037-01-01',
  '14080000-0000-4000-8000-000000000001' from batches;
insert into public.accounting_exports (id, organization_id, number, period_from, period_to, fiscal_year_start,
  covered_kinds, mapping_id, created_by, attempt_key)
select batch, org, 1, '2037-01-01', '2037-01-31', '2037-01-01', array['customer_invoice'], mapping,
  '14080000-0000-4000-8000-000000000001', gen_random_uuid() from batches;

-- As in accounting_exports.sql, seed issued invoices directly. Restore triggers before either side of the FK.
set local session_replication_role = replica;
insert into public.invoices (organization_id, client_id, recipient_client_id, status, invoice_number, issue_date,
  issued_at, issue_snapshot, line_net_cents, tax_cents, gross_cents)
select org, client, client, 'ausgestellt', 'R-' || i, '2037-01-01', '2037-01-01 12:00+01', '{}', 10000, 1900, 11900
from batches cross join lateral generate_series(1, size) i;
set local session_replication_role = origin;
analyze public.invoices;

create function pg_temp.fill_facts(new_orgs boolean) returns void language sql as $$
  insert into public.accounting_export_facts (organization_id, source_id, is_reversal, export_id, invoice_id)
  select b.org, i.id, false, b.batch, i.id from batches b join public.invoices i on i.organization_id = b.org
  where (b.n > 16) = new_orgs;
$$;
select pg_temp.fill_facts(false);
analyze public.accounting_export_facts;
select pg_temp.fill_facts(true);

-- Use the exact INSERT from the month close (20271222120056_answer_months_and_previews_for_the_accountant.sql:408).
-- Measure the enclosing SELECT so its buffers include the immediate FK triggers after the INSERT finishes.
do $$
declare
  statement text;
begin
  select substring(prosrc from 'insert into public[.]accounting_export_items [^;]+;') into strict statement
  from pg_proc where oid = 'app_private.write_accounting_export(uuid,uuid,uuid,date,date,text,uuid,jsonb)'::regprocedure;
  execute format('create function pg_temp.write_items(p_organization_id uuid, v_id uuid,
    v_lines app_private.accounting_export_line[]) returns void language sql as %L', statement);
end $$;

create function pg_temp.measure(phase text) returns void language plpgsql as $$
declare
  org_index constant regclass := 'public.accounting_export_facts_organization_idx';
  fact_key constant regclass := 'public.accounting_export_facts_pkey';
  items constant regclass := 'public.accounting_export_items';
  b record;
  lines app_private.accounting_export_line[];
  probe jsonb;
  check_index text;
  plan jsonb;
  inserted bigint;
  org_scans bigint;
  key_scans bigint;
  candidates bigint;
begin
  for b in select * from batches where n > 16 order by size loop
    select array_agg(jsonb_populate_record(null::app_private.accounting_export_line, jsonb_build_object(
      'kind', 'customer_invoice', 'source_id', i.id, 'is_reversal', false, 'document_number', i.invoice_number,
      'document_date', i.issue_date, 'purpose', 'revenue', 'tax_category', 'S', 'tax_rate_basis_points', 1900,
      'account_number', '10001', 'contra_account_number', '4400', 'side', 'debit', 'amount_cents', i.gross_cents
    )) order by i.invoice_number) into lines from public.invoices i where i.organization_id = b.org;

    -- PostgreSQL 17 RI_FKey_check's lookup for one concrete key. A cached plan can differ, so also
    -- count the scans and index entries the real triggers read, leaving plan_cache_mode alone.
    execute 'explain (format json) select 1 from only public.accounting_export_facts x
      where source_id = $1 and is_reversal = $2 and organization_id = $3 for key share of x'
      into probe using (lines[1]).source_id, false, b.org;
    check_index := jsonb_path_query_first(probe, '$.**."Index Name"') #>> '{}';
    if phase = 'stale' and check_index is distinct from 'accounting_export_facts_organization_idx' then
      raise exception 'stale fact check must use the organization index for % bookings: %', b.size, probe;
    end if;

    inserted := pg_stat_get_xact_tuples_inserted(items);
    org_scans := pg_stat_get_xact_numscans(org_index);
    key_scans := pg_stat_get_xact_numscans(fact_key);
    candidates := pg_stat_get_xact_tuples_returned(org_index);
    execute 'explain (analyze, buffers, timing off, summary off, format json) select pg_temp.write_items($1, $2, $3)'
      into plan using b.org, b.batch, lines;
    raise notice '% rows=% buffers=% check_index=% org_scans=% key_scans=% org_entries=%',
      phase, pg_stat_get_xact_tuples_inserted(items) - inserted,
      (plan #>> '{0,Plan,Shared Hit Blocks}')::bigint + (plan #>> '{0,Plan,Shared Read Blocks}')::bigint,
      check_index, pg_stat_get_xact_numscans(org_index) - org_scans, pg_stat_get_xact_numscans(fact_key) - key_scans,
      pg_stat_get_xact_tuples_returned(org_index) - candidates;
  end loop;
end $$;

savepoint before_bookings;
select pg_temp.measure('stale');
rollback to savepoint before_bookings;
analyze public.accounting_export_facts;
select pg_temp.measure('analyzed');
rollback;
