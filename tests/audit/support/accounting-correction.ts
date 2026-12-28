import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, type Locator, type Page } from '@playwright/test';
import { ACCOUNTING_HANDOVER_LABELS } from '../../../lib/accounting/months';
import { uuidSchema } from '../../../lib/validation/uuid';
import { requireEnv } from '../../golden/support/env';
import { createAdminClient } from '../../golden/support/db/shared';
import { confirmed, openMenuItem, SHARED_COPY } from '../../golden/support/steps/shared';
import type { TestWorld } from '../../golden/support/world';

// Issuing through the UI always dates an invoice today. Insert two synthetic past invoices
// as in accounting_months.sql, only inside this audit's local organization.
export function prepareCorrectionMonth(world: TestWorld, invoices: readonly [string, string]): void {
  const host = new URL(requireEnv('NEXT_PUBLIC_SUPABASE_URL')).hostname;
  if (host !== '127.0.0.1' && host !== 'localhost')
    throw new Error('The accounting journey needs the local stack.');
  const customer = randomUUID();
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
      '--set=ON_ERROR_STOP=1',
      '--set=org=' + uuidSchema.parse(world.orgId),
      '--set=actor=' + uuidSchema.parse(world.users.admin.id),
      '--set=customer=' + customer,
      '--set=one=' + invoices[0],
      '--set=two=' + invoices[1],
    ],
    {
      input: `
      begin;
      insert into public.clients(id,organization_id,name,client_type) values(:'customer',:'org','Heizung Test GmbH','gewerblich');
      set local session_replication_role = replica;
      insert into public.invoices(id,organization_id,kind,client_id,recipient_client_id,status,invoice_number,issue_date,
        issued_at,issue_snapshot,line_net_cents,tax_cents,gross_cents)
      select id,:'org','rechnung',:'customer',:'customer','ausgestellt',number,'2025-11-10','2025-11-10T12:00:00Z',
        '{"buyer":{"name":"Heizung Test GmbH","address":{"lines":["Hofweg 1"],"postalCode":"10117","city":"Berlin","countryCode":"DE"}}}',
        10000,1900,11900 from (values (:'one'::uuid,'RE-A1'),(:'two'::uuid,'RE-A2')) given(id,number);
      insert into public.invoice_lines(organization_id,invoice_id,position,name,quantity,unit,unit_price_cents,
        tax_category,tax_rate_basis_points,net_cents)
      select :'org',id,1,'Wartung',1,'piece',10000,'S',1900,10000 from unnest(array[:'one'::uuid,:'two'::uuid]) id;
      set local session_replication_role = origin;
      select public.save_accounting_mapping(:'actor',:'org',0,gen_random_uuid(),
        '{"chart":"SKR03","adviser_number":1234,"client_number":123,"account_length":4,"fiscal_year_start_month":1,
          "reversal_style":"general_reversal","customer_invoices_from":"2025-11-01"}',
        '[{"purpose":"revenue","tax_category":"S","tax_rate_basis_points":1900,"account_number":"8400"}]');
      select public.save_accounting_partner_account(:'actor',:'org',:'customer',null,0,gen_random_uuid(),
        '{"holder_kind":"company","account_number":"10001"}');
      commit;`,
    },
  );
}

export async function expectCorrectionOwners(
  org: string,
  invoices: readonly string[],
  successor: string,
): Promise<void> {
  const { data } = await createAdminClient()
    .from('accounting_export_facts')
    .select('invoice_id, export_id')
    .eq('organization_id', org)
    .in('invoice_id', invoices)
    .order('invoice_id')
    .throwOnError();
  expect(data).toEqual(invoices.toSorted().map((invoice_id) => ({ invoice_id, export_id: successor })));
}

export function handoverJourney(page: Page) {
  const main = page.getByRole('main');
  const button = (name: string) => main.getByRole('button', { name, exact: true });
  const link = (name: string) => main.getByRole('link', { name, exact: true });
  const reject = 'Als abgelehnt eintragen';
  const dialog = page.getByRole('dialog', { name: reject });
  const download = 'Dateien herunterladen';
  return {
    main,
    replaced: 'Ersetzt durch Übergabe 2',
    accepted: ACCOUNTING_HANDOVER_LABELS.accepted,
    summary: '2 Belege ändern sich. Übergabe 1 gilt danach als ersetzt.',
    difference: 'Konto 8401 statt 8400',
    saved: 'Die Angaben wurden gespeichert.',
    close: button('Abschließen'),
    send: button('Als übergeben eintragen'),
    accept: button('Angenommen'),
    reject: button('Abgelehnt'),
    reason: dialog.getByRole('textbox'),
    submit: dialog.getByRole('button', { name: reject }),
    accounts: link('Konten öffnen'),
    review: link('Korrektur prüfen'),
    account: confirmed(page.getByRole('row').filter({ hasText: /^Rechnungen mit 19 % USt/ })).getByRole(
      'textbox',
      { name: 'Konto', exact: true },
    ),
    save: button(SHARED_COPY.action.save),
    previous: link('ersetzt Übergabe 1'),
    next: link('Ersetzt durch Übergabe 2'),
    async zip(replaced = false) {
      const action: Locator = replaced
        ? await openMenuItem(button('Weitere Aktionen'), page.getByRole('menuitem', { name: download }))
        : button(download);
      const [file] = await Promise.all([page.waitForEvent('download'), action.click()]);
      return readFile(await file.path());
    },
  };
}
