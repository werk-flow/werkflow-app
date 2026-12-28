import { useState } from 'react';

import { StockCountView } from '@/components/inventar/stock-count-view';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import type { StockCount } from '@/lib/inventory/stock-count';

const SIPHON = { itemId: '33400000-0000-4000-8000-000000000003', name: 'Siphon', sku: 'S-3' };
const ARTICLES = [
  {
    itemId: 'a3400000-0000-4000-8000-000000000001',
    name: 'Kupferrohr 15 mm WWWWWWWWWWWWWWWWWWWWWWW',
    sku: 'K-15',
  },
  {
    itemId: '13400000-0000-4000-8000-000000000002',
    name: 'Rohrschelle 15 mm',
    sku: 'R-15',
  },
  SIPHON,
];

export const COUNT: StockCount = {
  id: '33400000-0000-4000-8000-000000000004',
  status: 'open',
  locationId: '33400000-0000-4000-8000-000000000005',
  locationName: 'Werkstattlager',
  locationType: 'storage',
  revision: 1,
  reviewedRevision: null,
  bookedAt: null,
  bookedBy: null,
  lines: ARTICLES.map((article) => ({
    ...article,
    unit: 'piece',
    onHand: 10,
    counted: null,
    reviewedOnHand: null,
  })),
};

export function InventoryStockCountContractFixture() {
  const [count, setCount] = useState(COUNT);
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <Field label="Andere Eingabe" htmlFor="other-invalid" error="Prüfe diese Eingabe.">
          <Input id="other-invalid" defaultValue="falsch" readOnly />
        </Field>
        <Button
          type="button"
          onClick={() =>
            setCount((shown) => ({
              ...shown,
              lines: shown.lines.map((line) => ({
                ...line,
                onHand: line.onHand + 1,
                reviewedOnHand: line.counted === null ? null : line.onHand + 1,
              })),
            }))
          }
        >
          Neuen Stand laden
        </Button>
        <Button
          type="button"
          onClick={() => {
            window.uiContractChangedItemId = SIPHON.itemId;
            setCount({
              ...COUNT,
              lines: [{ ...SIPHON, unit: 'piece', onHand: 10, reviewedOnHand: null, counted: 12 }],
            });
          }}
        >
          Zählung mit Differenz laden
        </Button>
        <StockCountView count={count} />
      </main>
    </BannerProvider>
  );
}
