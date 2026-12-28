import { execFileSync } from 'node:child_process';
import { uuidSchema } from '../../../../lib/validation/uuid';
import { requireEnv } from '../../../golden/support/env';
import { invoiceDeliverySeed, parseDeliverySeed } from '../invoice-delivery-fixtures';
import { surfaceFixture } from '../surface-fixtures';
import type { DialogOpener } from '../dialog-opener';

// Closed months cannot be created through the browser yet. Give the local audit world one saved
// copy of its synthetic invoice, with the same id on each visit to the dialog.
export const handoverRejectionOpener: DialogOpener = {
  trigger: async ({ page, world }) => {
    const host = new URL(requireEnv('NEXT_PUBLIC_SUPABASE_URL')).hostname;
    if (host !== '127.0.0.1' && host !== 'localhost')
      throw new Error('The saved handover fixture needs the local stack.');
    const seed = invoiceDeliverySeed(world, 'fresh');
    const { id } = parseDeliverySeed(await surfaceFixture(world, seed.name, seed.create));
    execFileSync(
      'docker',
      [
        'exec',
        '-i',
        'supabase_db_werkflow-app',
        'psql',
        '-U',
        'postgres',
        '-d',
        'postgres',
        '-v',
        'ON_ERROR_STOP=1',
        '-v',
        `org=${uuidSchema.parse(world.orgId)}`,
        '-v',
        `actor=${uuidSchema.parse(world.users.admin.id)}`,
        '-v',
        `invoice=${uuidSchema.parse(id)}`,
      ],
      {
        input: `
  begin;
  insert into public.accounting_mapping_versions(organization_id,version,chart,adviser_number,client_number,account_length,
    fiscal_year_start_month,reversal_style,customer_invoices_from,created_by)
  values (:'org',1,'SKR03',1234,123,4,1,'general_reversal','2025-11-01',:'actor') on conflict do nothing;
  insert into public.accounting_exports(id,organization_id,number,period_from,period_to,fiscal_year_start,
    covered_kinds,mapping_id,created_by,attempt_key)
  select :'invoice',:'org',1,'2025-11-01','2025-11-30','2025-01-01',array['customer_invoice'],id,:'actor',gen_random_uuid()
    from public.accounting_mapping_versions where organization_id=:'org' and version=1 on conflict do nothing;
  insert into public.accounting_export_facts(organization_id,source_id,is_reversal,export_id,invoice_id)
  values(:'org',:'invoice',false,:'invoice',:'invoice') on conflict do nothing;
  insert into public.accounting_export_items(organization_id,export_id,position,kind,source_id,is_reversal,document_number,
    document_date,purpose,account_number,contra_account_number,side,amount_cents)
  values(:'org',:'invoice',1,'customer_invoice',:'invoice',false,'RE-1','2025-11-10','revenue','10001','8400','debit',11900)
    on conflict do nothing;
  insert into public.accounting_export_partners(organization_id,export_id,account_number,holder_id,holder_kind,name)
  values(:'org',:'invoice','10001',:'invoice','company','Beispiel GmbH') on conflict do nothing;
  insert into public.accounting_export_events(organization_id,export_id,state,actor_id)
  values(:'org',:'invoice','draft',:'actor'),(:'org',:'invoice','handed_over',:'actor') on conflict do nothing;
  commit;`,
      },
    );
    await page.goto('/rechnungen/buchhaltung/2025-11?stapel=' + id);
    return page.getByRole('main').getByRole('button', { name: 'Abgelehnt', exact: true });
  },
  layer: (page) => page.getByRole('dialog', { name: 'Als abgelehnt eintragen' }),
};
