import assert from 'node:assert/strict';
import { expect, mock, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CALLER_ID, ORGANIZATION_A, installActionWorld } from '@/lib/testing/fixtures/action-boundary-world';
import { invoiceId, issuedDeliveryInvoice } from '@/lib/testing/fixtures/invoice-delivery-rows';

const fixture = 'INVOICE_DELIVERY_RENDER_FIXTURE';

async function renderWithFailedDefaults(): Promise<void> {
  const world = installActionWorld({});
  world.failingTables.add('clients');
  const { readIssuedInvoice } = await import('@/lib/invoices/reads');
  world.rpc = (call) => {
    if (call.name === 'get_invoice_with_billing_positions')
      return { data: issuedDeliveryInvoice(), error: null };
    return call.name === 'list_document_deliveries'
      ? {
          data: {
            total: 1,
            rows: [
              {
                id: crypto.randomUUID(),
                channel: 'manual',
                state: 'sent',
                recipient: null,
                subject: null,
                note: 'Per Post am 20.11.',
                attempts: 1,
                failureCode: null,
                outcomeUnknown: false,
                createdAt: '2037-11-20T12:00:00Z',
                sentAt: '2037-11-20T12:00:00Z',
                createdBy: null,
                retryFrom: null,
                retryUntil: null,
              },
            ],
          },
          error: null,
        }
      : { data: null, error: null };
  };
  mock.module('next/navigation', () => ({
    useRouter: () => ({ refresh: () => {} }),
    useSearchParams: () => new URLSearchParams(),
    usePathname: () => `/rechnungen/${invoiceId}`,
  }));
  const { InvoiceDeliverySection } = await import('@/components/rechnungen/invoice-delivery-section');
  const { BannerProvider } = await import('@/components/ui/banner');
  const invoice = await readIssuedInvoice(ORGANIZATION_A, invoiceId);
  assert.ok(invoice);
  const section = await InvoiceDeliverySection({
    caller: { userId: CALLER_ID, orgId: ORGANIZATION_A, isManagerOrAbove: true },
    invoice,
  });
  const markup = renderToStaticMarkup(createElement(BannerProvider, null, section));
  assert.match(markup, /Manuell versendet: Per Post am 20\.11\./, 'history survives the defaults failure');
  assert.match(markup, /Als manuell versendet markieren/);
  assert.match(markup, /Per E-Mail senden/);
}

if (process.env[fixture] === '1') {
  test('delivery history and manual recording survive a failed defaults read', renderWithFailedDefaults);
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
