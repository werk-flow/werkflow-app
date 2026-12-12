import { IdsBasketTakeover } from '@/components/inventar/ids-basket-takeover';
import { BannerProvider } from '@/components/ui/banner';
import type { IdsBasketDetail, IdsBasketLineView, StoredBasketLine } from '@/lib/ids/basket-schemas';

const storedLine = (
  articleNumber: string,
  shortText: string,
  quantity: string,
  unitCode: string,
): StoredBasketLine => ({
  kind: null,
  articleNumber,
  gtin: null,
  quantity,
  unitCode,
  shortText,
  netPrice: null,
  priceBasis: null,
  notice: null,
  errorCode: null,
  errorText: null,
  technicalClarification: false,
  hasRawMaterialSurcharge: false,
});

// Line 1 maps through its supplier reference in its own unit; line 2's EAN names
// an article that counts in Stück while the shop delivers Meter.
const LINES: IdsBasketLineView[] = [
  {
    position: 1,
    line: storedLine('KR15-50', 'Kupferrohr 15 mm', '50', 'MTR'),
    unit: 'meter',
    unitLabel: 'Meter',
    shopPrice: { cents: 427, priceQuantity: 1 },
    comparison: { articleCents: 400, differencePermille: 68 },
    proposal: {
      choice: 'reference',
      article: {
        id: '944c0000-0000-4000-8000-000000000011',
        name: 'Kupferrohr 15 mm',
        unit: 'meter',
        purchaseUnit: null,
      },
    },
    initialChoice: 'reference',
    withoutArticleAllowed: false,
  },
  {
    position: 2,
    line: storedLine('RS15', 'Rohrschelle 15 mm', '10', 'MTR'),
    unit: 'meter',
    unitLabel: 'Meter',
    shopPrice: null,
    comparison: null,
    proposal: {
      choice: 'gtin',
      article: {
        id: '944c0000-0000-4000-8000-000000000012',
        name: 'Rohrschelle 15 mm',
        unit: 'piece',
        purchaseUnit: null,
      },
    },
    initialChoice: 'gtin',
    withoutArticleAllowed: true,
  },
];

const BASKET: IdsBasketDetail = {
  id: '944c0000-0000-4000-8000-000000000001',
  state: 'empfangen',
  supplierName: 'Rohrhandel Weserland',
  target: {
    kind: 'job',
    id: '944c0000-0000-4000-8000-000000000002',
    label: 'A-1024 Bad EG',
    href: '/auftraege/A-1024',
  },
  returnKind: 'bestellt',
  returnFlagMissing: false,
  header: {
    supplierOrderNumber: 'NR-4711',
    kommission: 'Bad EG',
    deliveryDate: null,
    deliveryWeek: null,
    deliveryYear: null,
    modeOfShipment: null,
    driverNote: null,
  },
  receivedAt: '2026-12-10T08:00:00.000Z',
  orderId: null,
  lines: LINES,
};

export function IdsBasketContractFixture() {
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <IdsBasketTakeover basket={BASKET} />
      </main>
    </BannerProvider>
  );
}
