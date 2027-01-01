import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { rpcArgs } from '../../../lib/supabase/rpc-args';
import { createAdminClient } from '../../golden/support/db/shared';
import { dismissDialog } from '../../golden/support/steps/interaction';
import { confirmed, openMenuItem } from '../../golden/support/steps/shared';
import type { TestWorld } from '../../golden/support/world';
import { nextSupplierRegistration, uploadInvoices, uploadLayer } from './invoice-steps';
import type { DialogOpener } from './dialog-opener';
import { surfaceFixture } from './surface-fixtures';

const review = 'Mit Gutschrift freigeben';
const giveUp = 'Nicht mehr erwarten';
const choose = 'Gutschrift zuordnen';
const takeBack = 'Zuordnung der Gutschrift zurücknehmen';
const route = (id: string) => '/rechnungen/eingang/' + id;
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function partDelivery(world: TestWorld) {
  const db = createAdminClient();
  const actor = { p_actor_id: world.users.admin.id, p_organization_id: world.orgId };
  const number = 'B-' + randomUUID().slice(0, 8);
  const { data: supplier } = await db
    .from('inventory_suppliers')
    .insert({ organization_id: world.orgId, name: 'Rohrhandel ' + number })
    .select('id')
    .single()
    .throwOnError();
  const { itemId, locationId } = world.inventory;
  const { data: order } = await db
    .rpc(
      'create_purchase_order',
      rpcArgs('create_purchase_order', {
        ...actor,
        p_operation_id: randomUUID(),
        p_supplier_id: supplier.id,
        p_job_id: null,
        p_project_id: null,
        p_location_id: locationId,
        p_state: 'bestellt',
        p_supplier_order_number: number,
        p_kommission: null,
        p_lines: [
          {
            itemId,
            supplierArticleNumber: 'NR-1',
            quantity: 4,
            unit: 'piece',
            unitText: 'Stück',
            priceCents: 100,
            priceQuantity: 1,
          },
        ],
      }),
    )
    .throwOnError();
  const { data: line } = await db
    .from('inventory_purchase_order_lines')
    .select('id')
    .eq('organization_id', world.orgId)
    .eq('order_id', order)
    .single()
    .throwOnError();
  await db
    .rpc('book_goods_receipt', {
      ...actor,
      p_order_id: order,
      p_operation_id: randomUUID(),
      p_expected_received_lines: [{ orderLineId: line.id, receivedBaseQuantity: 0 }],
      p_lines: [{ orderLineId: line.id, quantity: 2, unit: 'piece', locationId }],
    })
    .throwOnError();
  return { actor, number, supplier_id: supplier.id };
}

async function documentFor(page: Page, order: Awaited<ReturnType<typeof partDelivery>>, note = false) {
  await page.goto('/rechnungen/eingang');
  const { actor, number, supplier_id } = order;
  const [saved] = await Promise.all([
    nextSupplierRegistration(page, actor.p_organization_id),
    uploadInvoices(page, [note ? 'Gutschrift.xml' : 'Lieferung.xml']),
  ]);
  await expect(uploadLayer(page)).toContainText('1 Rechnung ist aufgenommen.');
  await dismissDialog(uploadLayer(page));
  const id = saved.supplier_invoice_id;
  const tax = { tax_category: 'S', tax_rate_basis_points: 1900 };
  const amounts = note ? { net_cents: 400, tax_cents: 76 } : { net_cents: 600, tax_cents: 114 };
  await createAdminClient()
    .rpc('review_supplier_invoice', {
      ...actor,
      p_supplier_invoice_id: id,
      p_expected_version: 1,
      p_attempt_key: randomUUID(),
      p_value_source: 'typed',
      p_values: {
        ...amounts,
        supplier_id,
        invoice_number: (note ? 'GS-' : 'RE-') + number,
        kind: note ? 'credit_note' : 'invoice',
        gross_cents: note ? 476 : 714,
        taxes: [{ ...tax, ...amounts }],
        lines: note
          ? []
          : [
              {
                ...tax,
                order_number: number,
                article_number: 'NR-1',
                name: 'Rohrschelle',
                quantity: 4,
                unit: 'H87',
                unit_price_cents: 150,
                net_cents: 600,
              },
            ],
      },
    })
    .throwOnError();
  return id;
}

export async function purchasingCredit(page: Page, world: TestWorld): Promise<void> {
  const order = await partDelivery(world);
  const id = await documentFor(page, order);
  await page.goto(route(id));
  const main = page.getByRole('main');
  await expect(main).toContainText('2 Stück mehr berechnet als geliefert');
  await expect(main).toContainText('0,50 € je Stück teurer als bestellt');
  await button(page, review).click();
  const dialog = page.getByRole('dialog', { name: review });
  await expect(dialog.getByLabel('Erwartete Gutschrift, brutto')).toHaveValue('4,76');
  await dialog.getByRole('button', { name: 'Freigeben', exact: true }).click();
  await expect(button(page, choose)).toBeVisible();
  const balance = async () =>
    (
      await createAdminClient()
        .rpc('list_open_item_page', { ...order.actor, p_side: 'supplier', p_search: order.number })
        .throwOnError()
    ).data;
  await expect
    .poll(balance)
    .toMatchObject({ total: 1, rows: [{ id, open_cents: 714, expected_credit_cents: 476 }] });
  const note = await documentFor(page, order, true);
  await page.goto(route(note));
  await expect(main).toContainText('2,38 € offen');
  await button(page, 'Freigeben und zuordnen').click();
  await expect
    .poll(balance)
    .toMatchObject({ total: 1, rows: [{ id, open_cents: 238, expected_credit_cents: 0 }] });
  await page.goto(route(id));
  await expect(main).toContainText('Freigegeben');
  await expect(button(page, choose)).toHaveCount(0);
  // The set-off goes back alone: both documents are open again, and the credit stays assigned.
  const setOff = confirmed(
    page.getByRole('region', { name: 'Zahlungen', exact: true }).getByRole('listitem'),
  );
  const undo = await openMenuItem(
    setOff.getByRole('button', { name: 'Aktionen öffnen' }),
    page.getByRole('menuitem', { name: 'Zurücknehmen' }),
  );
  await undo.click();
  const reversal = page.getByRole('dialog');
  await reversal.getByLabel('Grund').fill('Falsche Rechnung');
  await reversal.getByRole('button', { name: 'Zurücknehmen', exact: true }).click();
  await expect(setOff).toContainText('Falsche Rechnung');
  await expect.poll(balance).toMatchObject({
    total: 2,
    rows: [
      { id, open_cents: 714, credit_cents: 0, expected_credit_cents: 0 },
      { id: note, open_cents: 0, credit_cents: 476 },
    ],
  });
}

const names = { expect: review, assign: choose, giveUp, takeBack };
export function creditOpener(kind: keyof typeof names): DialogOpener {
  const name = names[kind];
  const item = kind === 'takeBack' ? 'Zurücknehmen' : kind === 'giveUp' ? name : null;
  const menu = (page: Page) =>
    page
      .getByRole('region', { name: 'Erwartete Gutschrift', exact: true })
      .getByRole('button', { name: 'Aktionen öffnen', exact: true });
  return {
    trigger: async ({ page, world }) => {
      const invoice = await surfaceFixture(world, `commercial.credit-${kind}`, async () => {
        const order = await partDelivery(world);
        const id = await documentFor(page, order);
        if (kind !== 'expect') {
          const db = createAdminClient();
          const { data: expectation } = await db
            .rpc('expect_supplier_credit', {
              ...order.actor,
              p_attempt_key: randomUUID(),
              p_supplier_invoice_id: id,
              p_expected_version: 2,
              p_gross_cents: 476,
              p_reason: 'Teillieferung',
              p_approve: true,
            })
            .throwOnError();
          const note = await documentFor(page, order, true);
          await db
            .rpc('decide_supplier_invoice', {
              ...order.actor,
              p_attempt_key: randomUUID(),
              p_supplier_invoice_id: note,
              p_expected_version: 2,
              p_decision: 'approve',
            })
            .throwOnError();
          if (kind === 'takeBack')
            await db
              .rpc('assign_supplier_credit_note', {
                ...order.actor,
                p_attempt_key: randomUUID(),
                p_expected_credit_id: expectation,
                p_expected_open_cents: 476,
                p_credit_note_id: note,
                p_credit_note_version: 3,
                p_expected_covered_cents: 476,
                p_expected_set_off_cents: 476,
                p_approve: false,
              })
              .throwOnError();
        }
        return id;
      });
      await page.goto(route(invoice));
      return item ? openMenuItem(menu(page), page.getByRole('menuitem', { name: item })) : button(page, name);
    },
    ...(item && { returnFocus: ({ page }) => menu(page) }),
    layer: (page) => page.getByRole('dialog', { name, exact: true }),
  };
}
