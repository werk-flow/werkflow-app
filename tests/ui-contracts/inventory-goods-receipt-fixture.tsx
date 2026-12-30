import { useState } from 'react';
import type { ReceivableLine } from '@/components/inventar/use-goods-receipt';
import { GoodsReceiptDialog } from '@/components/inventar/goods-receipt-dialog';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import type { PurchaseOrderDetail, PurchaseOrderLine } from '@/lib/inventory/order-schemas';

const line = (id: string, position: number, shortText: string, quantity: number): PurchaseOrderLine => ({
  id,
  position,
  supplierArticleNumber: null,
  shortText,
  itemId: `${id.slice(0, -1)}9`,
  quantity,
  unit: 'piece',
  unitText: 'Stück',
  baseQuantity: quantity,
  baseUnit: 'piece',
  receivedBaseQuantity: 0,
  priceCents: null,
  priceQuantity: 1,
});

const LINES = [
  line('43400000-0000-4000-8000-000000000001', 1, 'Kupferrohr 15 mm', 25),
  line('43400000-0000-4000-8000-000000000002', 2, 'Rohrschelle 15 mm', 10),
];

// The order goes to a Lager that is no longer active, so the receipt starts without a place.
export const ORDER: PurchaseOrderDetail = {
  id: '43400000-0000-4000-8000-000000000010',
  state: 'bestellt',
  supplierName: 'Rohrhandel Weserland',
  supplierOrderNumber: 'NR-4711',
  kommission: null,
  target: {
    kind: 'location',
    id: '43400000-0000-4000-8000-000000000020',
    label: 'Altes Lager',
    href: '/inventar',
  },
  createdAt: '2026-01-01T07:00:00.000Z',
  createdByName: 'Martin Krämer',
  cancelledAt: null,
  cancelledByName: null,
  hasRecordedUse: false,
  lines: LINES,
  receipts: [],
  locations: [{ id: '43400000-0000-4000-8000-000000000021', name: 'Hauptlager' }],
};

const RECEIVABLE: ReceivableLine[] = LINES.map((entry) => ({
  ...entry,
  baseQuantity: entry.quantity,
  baseUnit: 'piece',
  open: entry.quantity,
}));

export function GoodsReceiptContractFixture() {
  const [open, setOpen] = useState(false);
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <Field label="Andere Eingabe" htmlFor="other-invalid" error="Prüfe diese Eingabe.">
          <Input id="other-invalid" defaultValue="falsch" readOnly />
        </Field>
        <Button onClick={() => setOpen(true)}>Wareneingang öffnen</Button>
        <GoodsReceiptDialog order={ORDER} lines={RECEIVABLE} open={open} onOpenChange={setOpen} />
      </main>
    </BannerProvider>
  );
}
