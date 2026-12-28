import { execFileSync } from 'node:child_process';
import { uuidSchema } from '../../../lib/validation/uuid';
import { requireEnv } from '../../golden/support/env';
import type { TestWorld } from '../../golden/support/world';

/**
 * Half a year of months the accountant has accepted, for the loading view of the month list. A company without
 * accounts sees one sentence there instead of its table. No role may write a handover directly, and the world
 * has no document of an ended month, so the local database's owner stores them. Only that list's own check
 * imports this file, so a change here selects no other audit group.
 */
export function prepareAccountingMonths(world: TestWorld): void {
  const host = new URL(requireEnv('NEXT_PUBLIC_SUPABASE_URL')).hostname;
  if (host !== '127.0.0.1' && host !== 'localhost')
    throw new Error('The accounting months fixture needs the local stack.');
  const psql = ['exec', '-i', 'supabase_db_werkflow-app', 'psql', '-U', 'postgres', '-d', 'postgres'];
  const variables = [
    '--set=ON_ERROR_STOP=1',
    `--set=org=${uuidSchema.parse(world.orgId)}`,
    `--set=actor=${uuidSchema.parse(world.users.admin.id)}`,
  ];
  execFileSync('docker', [...psql, ...variables], {
    input: `
  begin;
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
  commit;`,
  });
}
