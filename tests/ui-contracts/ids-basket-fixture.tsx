import { useEffect, useState } from 'react';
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
// an article that counts in Stück while the shop delivers Meter; lines 3 and 4
// take their EAN and catalog proposals as they stand.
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
  {
    position: 3,
    line: storedLine('BO10', 'Bogen 15 mm', '4', 'PCE'),
    unit: 'piece',
    unitLabel: 'Stück',
    shopPrice: null,
    comparison: null,
    proposal: {
      choice: 'gtin',
      article: {
        id: '944c0000-0000-4000-8000-000000000013',
        name: 'Bogen 15 mm',
        unit: 'piece',
        purchaseUnit: null,
      },
    },
    initialChoice: 'gtin',
    withoutArticleAllowed: true,
  },
  {
    position: 4,
    line: storedLine('MU15', 'Muffe 15 mm', '6', 'PCE'),
    unit: 'piece',
    unitLabel: 'Stück',
    shopPrice: null,
    comparison: null,
    proposal: {
      choice: 'catalog',
      catalogArticle: { id: '944c0000-0000-4000-8000-000000000014', name: 'Muffe 15 mm', unit: 'piece' },
    },
    initialChoice: 'catalog',
    withoutArticleAllowed: true,
  },
];

export const BASKET: IdsBasketDetail = {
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
  omdLookup: { status: 'none' },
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

// The OMD lookup: line 1 maps through its reference, line 2's article number
// matches nothing, so the page offers „Beim Großhandel nachschlagen“. After the
// confirm, the refreshed basket proposes the catalog row the lookup wrote.
const UNKNOWN_LINE: IdsBasketLineView = {
  position: 2,
  line: storedLine('NR-1801', 'Kupferrohr 18 mm', '20', 'MTR'),
  unit: 'meter',
  unitLabel: 'Meter',
  shopPrice: null,
  comparison: null,
  proposal: { choice: 'item' },
  initialChoice: 'item',
  withoutArticleAllowed: true,
};
const [REFERENCE_LINE] = LINES;
const LOOKUP_BASKET: IdsBasketDetail = {
  ...BASKET,
  lines: REFERENCE_LINE ? [REFERENCE_LINE, UNKNOWN_LINE] : [UNKNOWN_LINE],
  omdLookup: { status: 'offered', articles: 1 },
};
const LOOKED_UP_BASKET: IdsBasketDetail = {
  ...LOOKUP_BASKET,
  lines: LOOKUP_BASKET.lines.map((view) =>
    view.position === UNKNOWN_LINE.position
      ? {
          ...view,
          proposal: {
            choice: 'catalog',
            catalogArticle: {
              id: '944c0000-0000-4000-8000-000000000015',
              name: 'Kupferrohr 18 mm für Testanlagen',
              unit: 'meter',
            },
          },
          initialChoice: 'catalog',
        }
      : view,
  ),
  omdLookup: { status: 'none' },
};

export function IdsBasketOmdContractFixture() {
  const [basket, setBasket] = useState(LOOKUP_BASKET);
  useEffect(() => {
    window.uiContractIdsBasketRefresh = () => setBasket(LOOKED_UP_BASKET);
    window.uiContractIdsBasketLoginRead = (status) =>
      setBasket({
        ...LOOKUP_BASKET,
        omdLookup: status === 'failed' ? { status } : { status, articles: 1 },
      });
    return () => {
      window.uiContractIdsBasketRefresh = undefined;
      window.uiContractIdsBasketLoginRead = undefined;
    };
  }, []);
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <IdsBasketTakeover basket={basket} />
      </main>
    </BannerProvider>
  );
}
