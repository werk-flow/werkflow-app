import assert from 'node:assert/strict';
import {
  CALLER_ID,
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
  signInAs,
} from './action-boundary-world';
import { comparedLine, comparisonFixture } from './supplier-invoice-comparison';
import { tradeUnitCodeTable } from '@/lib/inventory/trade-unit-codes';

const world = installActionWorld({
  employee_records: [{ id: CALLER_ID, user_id: CALLER_ID, organization_id: ORGANIZATION_A }],
  work_leads: [
    { organization_id: ORGANIZATION_A, project_id: CALLER_ID, employee_record_id: CALLER_ID, ended_at: null },
  ],
});
const { readInvoiceComparison } = await import('@/lib/incoming-invoices/comparison-server');
const { readEntityOptions } = await import('@/lib/jobs/option-server');
const { linkSupplierInvoiceOrder } = await import('@/lib/incoming-invoices/order-link-actions');
const invoiceId = comparedLine().line_id;
const orderId = '41270000-0000-4000-8000-000000000002';
const link = (invoice = invoiceId, order = orderId) =>
  linkSupplierInvoiceOrder({ invoiceId: invoice, orderId: order, attemptKey: CALLER_ID });
const options = (supplierInvoiceId = invoiceId, organizationId = ORGANIZATION_A) =>
  readEntityOptions({
    kind: 'supplier-invoice-orders',
    supplierInvoiceId,
    organizationId,
    query: 'B-',
    offset: 50,
  });
const refuseAll = async (id = invoiceId) => {
  assert.equal(await readInvoiceComparison(id), null);
  assert.equal((await options(id)).success, false);
  assert.equal((await link(id)).success, false);
};
signInAs(world, 'employee');
await refuseAll();
world.memberships = [];
await refuseAll();
assert.equal(world.adminClientRequests, 0);
const refused = (message: string) => ({ data: null, error: { code: 'P0001', message } });
world.rpc = ({ name, args }) => {
  assert.equal(args.p_actor_id, CALLER_ID);
  assert.equal(args.p_organization_id, ORGANIZATION_A);
  if (args.p_supplier_invoice_id !== invoiceId) return refused('supplier_invoice_not_found');
  if (name === 'get_supplier_invoice_comparison') {
    assert.deepEqual(args.p_unit_codes, tradeUnitCodeTable());
    return { data: comparisonFixture, error: null };
  }
  if (name === 'list_orders_for_supplier_invoice') {
    assert.equal(args.p_search, 'B-');
    assert.equal(args.p_page, 2);
    return {
      data: {
        total: 101,
        rows: ['warenkorb', 'storniert'].map((state, i) => ({
          id: i ? orderId : CALLER_ID,
          state,
          order_number: 'B-' + i,
          ordered_on: '2026-12-01',
          job_id: CALLER_ID,
          job_number: 'A-1',
          job_title: 'Bad',
          project_id: null,
          project_number: null,
          project_name: null,
          location_name: null,
        })),
      },
      error: null,
    };
  }
  assert.equal(name, 'link_supplier_invoice_order');
  assert.equal(args.p_attempt_key, CALLER_ID);
  if (args.p_order_id !== orderId)
    return refused(args.p_order_id === ORGANIZATION_B ? 'order_not_found' : 'supplier_mismatch');
  return { data: CALLER_ID, error: null };
};
for (const role of ['admin', 'buero'] as const) {
  signInAs(world, role);
  world.activeOrganizationCookie = ORGANIZATION_B;
  await refuseAll(ORGANIZATION_B);
  assert.equal((await options(invoiceId, ORGANIZATION_B)).success, false);
  assert.deepEqual(await readInvoiceComparison(invoiceId), comparisonFixture);
  const page = await options();
  assert.ok(page.success && page.hasMore);
  for (const word of ['Warenkorb', 'Storniert', '01.12.2026', 'A-1', 'Bad', 'B-0'])
    assert.ok(JSON.stringify(page.options).includes(word));
  assert.equal((await link()).success, true);
  assert.deepEqual(await link(invoiceId, ORGANIZATION_B), { success: false, error: 'order_not_found' });
  assert.deepEqual(await link(invoiceId, CALLER_ID), { success: false, error: 'supplier_mismatch' });
}
world.rpc = () => ({ data: {}, error: null });
await refuseAll();
