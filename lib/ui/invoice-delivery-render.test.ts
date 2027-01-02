import assert from 'node:assert/strict';
import { expect, test } from 'bun:test';
import { ORGANIZATION_A, installActionWorld } from '@/lib/testing/fixtures/action-boundary-world';
import { invoiceId, issuedDeliveryInvoice } from '@/lib/testing/fixtures/invoice-delivery-rows';

const fixture = 'INVOICE_DELIVERY_RENDER_FIXTURE';

async function readWithFailedDefaults(): Promise<void> {
  const world = installActionWorld({});
  world.failingTables.add('clients');
  const { readIssuedInvoice } = await import('@/lib/invoices/reads');
  let total = 1;
  world.rpc = (call) => {
    if (call.name === 'get_invoice_with_billing_positions')
      return { data: issuedDeliveryInvoice(), error: null };
    return call.name === 'list_document_deliveries'
      ? {
          data: {
            total,
            attempts: total,
            rows: Array.from({ length: Math.min(total, 50) }, () => ({
              id: crypto.randomUUID(),
              channel: total > 1 ? 'email' : 'manual',
              state: total > 1 ? 'failed' : 'sent',
              recipient: null,
              subject: null,
              note: 'Per Post am 20.11.',
              attempts: 1,
              failureCode: null,
              outcomeUnknown: false,
              createdAt: '2037-11-20T12:00:00Z',
              sentAt: total > 1 ? null : '2037-11-20T12:00:00Z',
              createdBy: null,
              retryFrom: null,
              retryUntil: null,
            })),
          },
          error: null,
        }
      : { data: null, error: null };
  };
  const { readInvoiceDeliveryState } = await import('@/lib/invoices/delivery-defaults');
  const invoice = await readIssuedInvoice(ORGANIZATION_A, invoiceId);
  assert.ok(invoice);
  const state = await readInvoiceDeliveryState({ orgId: ORGANIZATION_A, isManagerOrAbove: true }, invoice);
  assert.equal(state.list?.entries[0]?.note, 'Per Post am 20.11.', 'history survives the defaults failure');
  total = 50;
  const earlier = {
    id: crypto.randomUUID(),
    organization_id: ORGANIZATION_A,
    invoice_id: invoice.id,
    state: 'sent',
    channel: 'manual',
  };
  const unknown = {
    ...earlier,
    channel: 'email',
    state: 'failed',
    recipient_email: 'post@lindenhof.example',
    created_at: '2037-11-19T12:00:00Z',
    dispatched_at: null,
    outcome_unknown_at: '2037-11-19T12:00:05Z',
  };
  world.tables.document_deliveries = [
    { ...earlier, organization_id: crypto.randomUUID() },
    { ...earlier, invoice_id: crypto.randomUUID() },
    { ...unknown, organization_id: crypto.randomUUID() },
    { ...unknown, invoice_id: crypto.randomUUID() },
    { ...unknown, outcome_unknown_at: null },
  ];
  const history = async () =>
    (await readInvoiceDeliveryState({ orgId: ORGANIZATION_A, isManagerOrAbove: true }, invoice)).list;
  world.failingTables.add('document_deliveries');
  assert.equal((await history())?.entries.length, 50, 'a complete page needs no earlier lookup');
  total = 51;
  assert.equal(await history(), null, 'a failed lookup must not claim there was no delivery');
  world.failingTables.delete('document_deliveries');
  const rejected = await history();
  assert.equal(rejected?.earlierSent, false);
  assert.equal(rejected?.earlierEmail, null);
  world.tables.document_deliveries.push(unknown);
  const uncertain = await history();
  assert.equal(uncertain?.entries.length, 50);
  assert.equal(uncertain?.earlierSent, false);
  assert.deepEqual(uncertain?.earlierEmail, {
    state: 'failed',
    recipient: unknown.recipient_email,
    createdAt: unknown.created_at,
    sentAt: null,
  });
  world.tables.document_deliveries.push(earlier);
  const manual = await history();
  assert.equal(manual?.earlierSent, true);
  assert.deepEqual(manual?.earlierEmail, uncertain.earlierEmail, 'a manual send cannot settle an email');
  world.failingTables.clear();
  const { readInvoicePhone } = await import('@/lib/invoices/invoice-payment-read');
  const customer = { id: crypto.randomUUID(), organization_id: ORGANIZATION_A, phone: '123' };
  const recipient = { ...customer, id: invoice.recipient.id, phone: '456' };
  const parties = { ...invoice, client: { ...invoice.client, id: customer.id } };
  world.tables.clients = [
    { ...recipient, organization_id: crypto.randomUUID(), phone: '789' },
    customer,
    recipient,
  ];
  const phone = () => readInvoicePhone(ORGANIZATION_A, parties);
  assert.deepEqual(await phone(), { phone: '456', href: 'tel:456' });
  for (const value of ['  ', '030 12345678 oder 030 87654321']) {
    recipient.phone = value;
    assert.deepEqual(await phone(), { phone: '123', href: 'tel:123' });
  }
  customer.phone = '';
  assert.equal(await phone(), null);
  world.failingTables.add('clients');
  assert.equal(await phone(), 'failed');
  assert.equal(state.sendMode, 'unknown', 'the office can still send, and no channel is claimed');
}

if (process.env[fixture] === '1') {
  test('delivery history and manual recording survive a failed defaults read', readWithFailedDefaults);
} else {
  test('delivery history and manual recording survive a failed defaults read', async () => {
    const child = Bun.spawn([process.execPath, 'test', import.meta.path], {
      cwd: `${import.meta.dir}/../..`,
      env: { ...process.env, [fixture]: '1' },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect(code, `${stdout}\n${stderr}`).toBe(0);
  });
}
