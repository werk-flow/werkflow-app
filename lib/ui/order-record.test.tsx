// Rule test: an order's page offers exactly what its state allows. „Wareneingang buchen“ is the only filled
// step while a line has something open, „Stornieren“ stands while nothing arrived and nothing was used, and
// a failed read of the receipts leaves the order readable. The file spawns itself: the replaced modules stay
// in the child.
import assert from 'node:assert/strict';
import { expect, mock, test } from 'bun:test';
import type { PurchaseOrderDetail, PurchaseOrderLine } from '@/lib/inventory/order-schemas';

const FIXTURE_FLAG = 'ORDER_RECORD_FIXTURE';
const RECEIVE = 'Wareneingang buchen';
const CANCEL = 'Stornieren';

const LINE: PurchaseOrderLine = {
  id: 'line-1',
  position: 1,
  supplierArticleNumber: 'GC-4711',
  shortText: 'Kupferrohr 15 mm',
  itemId: 'item-1',
  quantity: 5,
  unit: 'bar',
  unitText: 'Stange',
  baseQuantity: 25,
  baseUnit: 'meter',
  receivedBaseQuantity: 0,
  priceCents: 1290,
  priceQuantity: 10,
};

const ORDER: PurchaseOrderDetail = {
  id: 'order-1',
  state: 'bestellt',
  supplierName: 'Rohrhandel Weserland',
  supplierOrderNumber: 'RW-20418',
  kommission: null,
  target: {
    kind: 'job',
    id: 'job-1',
    label: 'AUF-2026-12 · Bad Erdgeschoss',
    href: '/auftraege/AUF-2026-12',
  },
  createdAt: '2026-01-01T07:00:00.000Z',
  createdByName: 'Martin Krämer',
  cancelledAt: null,
  cancelledByName: null,
  hasRecordedUse: false,
  lines: [
    LINE,
    { ...LINE, id: 'line-2', position: 2, shortText: 'Rohrschelle', itemId: null, baseQuantity: null },
  ],
  receipts: [],
  locations: [],
};

async function runFixture(): Promise<void> {
  mock.module('server-only', () => ({}));
  mock.module('@/lib/inventory/order-actions', () => ({
    cancelPurchaseOrder: () => assert.fail('no write'),
  }));
  mock.module('@/hooks/use-realtime-router-refresh', () => ({ useRealtimeRouterRefresh: () => {} }));
  // The failed receipts' retry reads the router; nothing here presses it.
  const navigation = await import('next/navigation');
  mock.module('next/navigation', () => ({ ...navigation, useRouter: () => ({ refresh: () => {} }) }));
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { BannerProvider } = await import('@/components/ui/banner');
  const { PurchaseOrderDetailView } = await import('@/components/inventar/order-detail-view');
  const page = (order: Partial<PurchaseOrderDetail>) =>
    renderToStaticMarkup(
      <BannerProvider>
        <PurchaseOrderDetailView order={{ ...ORDER, ...order }} />
      </BannerProvider>,
    );
  const offers = (order: Partial<PurchaseOrderDetail>) =>
    [RECEIVE, CANCEL].filter((label) => page(order).includes(label));

  assert.deepEqual(offers({}), [RECEIVE, CANCEL], 'an ordered one takes goods and can be cancelled');
  assert.ok(
    page({}).includes('2 von 2 Positionen sind noch offen.'),
    'a line without an article is open too',
  );
  assert.deepEqual(offers({ state: 'warenkorb' }), [CANCEL], 'a basket takes no goods');
  assert.deepEqual(offers({ state: 'geliefert' }), [], 'a delivered order has no step');
  assert.deepEqual(offers({ state: 'storniert' }), [], 'a cancelled order has no step');
  assert.deepEqual(
    offers({ lines: [{ ...LINE, itemId: null, baseQuantity: null }] }),
    [CANCEL],
    'an order without a matching article says why and can be cancelled',
  );

  const partial = page({ state: 'teilweise_geliefert', lines: [{ ...LINE, receivedBaseQuantity: 10 }] });
  assert.ok(partial.includes(RECEIVE) && !partial.includes(CANCEL), 'goods arrived: no way to cancel');
  assert.ok(partial.includes('10 von 25'), 'a line shows what arrived of it');

  assert.ok(page({ lines: [LINE] }).includes('= 25 Meter'), 'a converted line names its base quantity');
  assert.ok(
    !page({ lines: [{ ...LINE, quantity: 25, unit: 'meter', unitText: 'Meter' }] }).includes('Basiseinheit'),
    'a line in the base unit does not say its quantity twice',
  );
  assert.ok(page({}).includes('Kein Artikel zugeordnet'), 'a line that cannot arrive says why');

  const used = page({ hasRecordedUse: true });
  assert.ok(used.includes(RECEIVE), 'a recorded use does not stop a receipt');
  assert.ok(!used.includes(`${CANCEL}</button>`), 'a recorded use withdraws the cancel step');
  assert.ok(used.includes('Deshalb lässt sie sich nicht mehr stornieren.'), 'and the page says why');

  const failed = page({ receipts: null });
  assert.ok(
    failed.includes('Die Wareneingänge konnten nicht geladen werden'),
    'the receipts name their failure',
  );
  assert.ok(failed.includes('Kupferrohr 15 mm') && failed.includes(RECEIVE), 'the order stays usable');
}

if (process.env[FIXTURE_FLAG] === '1') {
  await runFixture();
} else {
  test('an order offers the receipt and the cancel step its state allows', async () => {
    const child = Bun.spawn([process.execPath, import.meta.path], {
      cwd: `${import.meta.dir}/../..`,
      env: { ...process.env, [FIXTURE_FLAG]: '1' },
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
