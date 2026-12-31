import { execFileSync } from 'node:child_process';
import { uuidSchema } from '../../../lib/validation/uuid';
import { requireEnv } from '../../golden/support/env';

function writeAccountingFixture(organizationId: string, actorId: string, sql: string): void {
  const host = new URL(requireEnv('NEXT_PUBLIC_SUPABASE_URL')).hostname;
  if (host !== '127.0.0.1' && host !== 'localhost')
    throw new Error('The accounting months fixture needs the local stack.');
  const psql = ['exec', '-i', 'supabase_db_werkflow-app', 'psql', '-U', 'postgres', '-d', 'postgres'];
  const variables = [
    '--set=ON_ERROR_STOP=1',
    `--set=org=${uuidSchema.parse(organizationId)}`,
    `--set=actor=${uuidSchema.parse(actorId)}`,
  ];
  execFileSync('docker', [...psql, ...variables], { input: `begin;\n${sql}\ncommit;` });
}

/**
 * Half a year of months the accountant has accepted, for the loading view of the month list and for the demo
 * company. A company without accounts sees one sentence there instead of its table. No role may write a handover
 * directly, and neither company has a document of an ended month, so the local database's owner stores them.
 */
export function prepareAccountingMonths(organizationId: string, actorId: string): void {
  writeAccountingFixture(
    organizationId,
    actorId,
    `
  insert into public.accounting_mapping_versions(organization_id,version,chart,adviser_number,client_number,account_length,
    fiscal_year_start_month,reversal_style,customer_invoices_from,created_by)
  values (:'org',1,'SKR03',1234,123,4,1,'general_reversal','2025-05-01',:'actor') on conflict do nothing;
  with stored as (
    insert into public.accounting_exports(organization_id,number,period_from,period_to,fiscal_year_start,
      covered_kinds,mapping_id,created_by,attempt_key)
    select :'org',row_number() over (order by month),month,(month + interval '1 month - 1 day')::date,'2025-01-01',
      array['customer_invoice'],m.id,:'actor',gen_random_uuid()
    from public.accounting_mapping_versions m
    cross join generate_series('2025-05-01'::timestamp,'2025-10-01','1 month') given
    cross join lateral (select given::date as month) day
    where m.organization_id=:'org' and m.version=1
    on conflict do nothing returning id
  )
  insert into public.accounting_export_events(organization_id,export_id,state,actor_id)
  select :'org',stored.id,reached.state,:'actor'
  from stored cross join unnest(array['draft','handed_over','accepted']) with ordinality reached(state,place)
  order by reached.place;
  `,
  );
}

/** Issue dates in the app are today's. Only the local audit world can supply an ended month on every run. */
export function prepareOpenAccountingMonth(organizationId: string, actorId: string): string {
  writeAccountingFixture(
    organizationId,
    actorId,
    `
  select public.save_accounting_mapping(:'actor', :'org',
    (select coalesce(max(version), 0) from public.accounting_mapping_versions where organization_id = :'org'),
    gen_random_uuid(), '{"chart":"SKR03","adviser_number":1234,"client_number":123,"account_length":4,
      "fiscal_year_start_month":1,"reversal_style":"general_reversal","customer_invoices_from":"2025-11-01"}',
    '[{"purpose":"revenue","tax_category":"S","tax_rate_basis_points":1900,"account_number":"8400"}]');

  -- Two missing customer numbers, a name too long for DATEV and a deposit without a ledger account.
  select gen_random_uuid() as bakery, gen_random_uuid() as family, gen_random_uuid() as housing,
    gen_random_uuid() as builder \\gset
  insert into public.clients(id, organization_id, name, client_type) values
    (:'bakery', :'org', 'Bäckerei Möhring', 'gewerblich'),
    (:'family', :'org', 'Familie Cramer', 'gewerblich'),
    (:'housing', :'org', 'Wohnungsbaugenossenschaft Neuhausen und Umgebung e. G.', 'gewerblich'),
    (:'builder', :'org', 'Bauverein Musterstadt', 'gewerblich');
  select public.save_accounting_partner_account(:'actor', :'org', customer, null, 0, gen_random_uuid(),
    jsonb_build_object('holder_kind', 'company', 'account_number', number))
  from (values (:'housing'::uuid, '10001'), (:'builder'::uuid, '10002')) accounts(customer, number);

  -- As in accounting_months.sql, insert historic issued rows only inside this local transaction.
  set local session_replication_role = replica;
  with issued as (
    insert into public.invoices(organization_id, kind, client_id, recipient_client_id, status, invoice_number,
      issue_date, issued_at, issue_snapshot, line_net_cents, tax_cents, gross_cents)
    select :'org', kind, c.id, c.id, 'ausgestellt', 'RE-2025-00' || day, make_date(2025, 11, day),
      now(), jsonb_build_object('buyer', jsonb_build_object('name', c.name)), 10000, rate, 10000 + rate
    from (values (23, :'bakery'::uuid, 'rechnung', 1900), (22, :'family'::uuid, 'rechnung', 1900),
      (21, :'housing'::uuid, 'rechnung', 1900), (20, :'builder'::uuid, 'anzahlungsrechnung', 700),
      (19, :'builder'::uuid, 'rechnung', 1900)) docs(day, customer, kind, rate)
    join public.clients c on c.id = customer and c.organization_id = :'org'
    returning id, tax_cents
  )
  insert into public.invoice_lines(organization_id, invoice_id, position, name, quantity, unit, unit_price_cents,
    tax_category, tax_rate_basis_points, net_cents)
  select :'org', id, 1, 'Heizung', 1, 'flat_rate', 10000, 'S', tax_cents, 10000 from issued;
  set local session_replication_role = origin;
  `,
  );
  return '/rechnungen/buchhaltung/2025-11';
}
