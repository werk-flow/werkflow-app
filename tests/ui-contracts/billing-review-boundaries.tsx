import { useState } from 'react';
import { BillingReviewContent } from '@/components/auftraege/billing/billing-review-content';
import { BillingReviewPage } from '@/components/auftraege/billing/billing-review-page';
import { Button } from '@/components/ui/button';
import type { BillingReview, BillingSource, BillingStep } from '@/lib/orders/billing-types';

// „Abrechnung prüfen“ of a made-up job (docs/features/jobs-and-projects.md):
// one ordered Montage, used pipe, and one saved step; a refresh brings
// Lena's approved time after a Zeitkorrektur lowered it, another a released
// Nachtrag's radiator. The save answers
// through the write gate (billing-review-service-boundaries.ts); the page's
// refreshes are held until the spec lets them land: one that adds a used
// fitting without a step, one with a step another person saved, and the one
// after the own save.

const montage: BillingSource = {
  kind: 'auftragsumfang',
  id: '95500000-0000-4000-8000-000000000301',
  number: '2.1',
  name: 'Montagepauschale',
  detail: null,
  unit: 'hour',
  unitLabel: 'Std.',
  available: 8_000,
  handedOn: { billable: 0, excluded: 0 },
  price: { unitPriceCents: 6800, priceQuantity: 1, taxRateBasisPoints: 1900 },
  rateLeistungId: null,
  heldAtPrices: [],
  taxRateBasisPoints: 1900,
  cost: null,
  includedIn: null,
  notBillable: false,
};

const pipe: BillingSource = {
  kind: 'material',
  id: '95500000-0000-4000-8000-000000000601',
  number: null,
  name: 'Kupferrohr 15 mm',
  detail: null,
  unit: 'meter',
  unitLabel: 'm',
  available: 12_500,
  handedOn: { billable: 0, excluded: 0 },
  price: { unitPriceCents: 1500, priceQuantity: 1, taxRateBasisPoints: 1900 },
  rateLeistungId: null,
  heldAtPrices: [],
  taxRateBasisPoints: 1900,
  cost: { amountCents: 800, priceQuantity: 1 },
  includedIn: null,
  notBillable: false,
};

/** Material planned from the order: the form prefills it as excluded. */
const fitting: BillingSource = {
  ...pipe,
  id: '95500000-0000-4000-8000-000000000602',
  name: 'Pressfitting 15 mm',
  unit: 'piece',
  unitLabel: 'Stk.',
  available: 4_000,
  includedIn: 'auftragsumfang',
};

/** Lena's approved time after a Zeitkorrektur lowered it below the 4,5 h a step billed at 72 €. */
const lenaTime: BillingSource = {
  kind: 'time',
  id: '95500000-0000-4000-8000-000000000201:95500000-0000-4000-8000-000000000701',
  number: null,
  name: 'Arbeitszeit',
  detail: 'Lena Monteurin',
  unit: 'hour',
  unitLabel: 'Std',
  available: 4_000,
  handedOn: { billable: 4_500, excluded: 0 },
  price: { unitPriceCents: 7200, priceQuantity: 1, taxRateBasisPoints: 1900 },
  rateLeistungId: '95500000-0000-4000-8000-000000000801',
  heldAtPrices: [{ unitPriceCents: 7200, priceQuantity: 1, taxRateBasisPoints: 1900, thousandths: 4_500 }],
  taxRateBasisPoints: 1900,
  cost: { amountCents: 4200, priceQuantity: 1 },
  includedIn: null,
  notBillable: false,
};

/** A line of a released change from an accepted Nachtragsangebot, at its own price. */
const radiator: BillingSource = {
  ...montage,
  kind: 'nachtrag',
  id: '95500000-0000-4000-8000-000000000911',
  number: '1.1',
  name: 'Heizkörper 600 x 1000',
  unit: 'piece',
  unitLabel: 'Stk.',
  available: 2_000,
  price: { unitPriceCents: 45000, priceQuantity: 1, taxRateBasisPoints: 1900 },
};

/** A credit line of the same change: open, negative, and no Zeitkorrektur. */
const radiatorCredit: BillingSource = {
  ...radiator,
  id: '95500000-0000-4000-8000-000000000912',
  number: '1.2',
  name: 'Gutschrift Altgerät',
  available: -1_000,
  price: { unitPriceCents: 5000, priceQuantity: 1, taxRateBasisPoints: 1900 },
};

function step(id: string, number: number, createdBy: string): BillingStep {
  return {
    id,
    number,
    correctsStepId: null,
    createdAt: '2026-12-02T08:00:00+00:00',
    createdBy,
    positions: [
      {
        id: `${id.slice(0, -3)}501`,
        sourceKind: 'auftragsumfang',
        sourceId: montage.id,
        name: montage.name,
        quantity: '1.000',
        unit: 'hour',
        unitLabel: 'Std.',
        decision: 'billable',
        exclusionReason: null,
        unitPriceCents: 6800,
        priceQuantity: 1,
        taxRateBasisPoints: 1900,
        amountCents: 6800,
        detail: null,
        costCents: null,
        costBasis: null,
      },
    ],
  };
}

const firstStep = step('95500000-0000-4000-8000-000000000401', 1, 'Max Mustermann');

const order = { id: '95500000-0000-4000-8000-000000000101', offerNumber: 'ANG-2026-014' };

const initial: BillingReview = {
  work: {
    targetType: 'job',
    targetId: '95500000-0000-4000-8000-000000000201',
    number: 'AUF-2026-031',
    title: 'Heizung Hofweg 1',
    href: '/auftraege/AUF-2026-031',
    customer: { id: '95500000-0000-4000-8000-000000000021', name: 'Max Mustermann' },
  },
  orders: [{ ...order, sources: [montage] }],
  chargingBasis: null,
  projectOrdered: false,
  festpreis: null,
  changes: [],
  material: [pipe],
  time: [],
  timeRevision: 7,
  steps: [firstStep],
};

const handedOnOne = { ...montage, handedOn: { billable: 2_000, excluded: 0 } };

const refreshes: Record<string, (review: BillingReview) => BillingReview> = {
  'Projektauftrag laden': (review) => ({
    ...review,
    orders: [],
    chargingBasis: null,
    projectOrdered: true,
    steps: [],
  }),
  'Grundlage aktualisieren': (review) => ({
    ...review,
    chargingBasis: { kind: 'nach_aufwand', version: 2 },
    material: [
      { ...pipe, price: { ...pipe.price, unitPriceCents: 1600, priceQuantity: 1, taxRateBasisPoints: 1900 } },
    ],
  }),
  'Verbrauch aktualisieren': (review) => ({ ...review, material: [...review.material, fitting] }),
  'Zeitkorrektur laden': (review) => ({ ...review, time: [lenaTime] }),
  'Nachtrag freigeben': (review) => ({
    ...review,
    changes: [
      {
        id: '95500000-0000-4000-8000-000000000901',
        offerNumber: 'ANG-2026-022',
        title: 'Zusätzlicher Heizkörper Bad',
        sources: [radiator, radiatorCredit],
      },
    ],
  }),
  'Fremden Schritt laden': (review) => ({
    ...review,
    orders: [{ ...order, sources: [handedOnOne] }],
    steps: [...review.steps, step('95500000-0000-4000-8000-000000000411', 2, 'Erika Musterfrau')],
  }),
  'Alles zurücknehmen': (review) => ({
    ...review,
    steps: [
      ...review.steps,
      {
        ...firstStep,
        id: '95500000-0000-4000-8000-000000000431',
        number: 2,
        correctsStepId: firstStep.id,
        positions: firstStep.positions.map((position) => ({
          ...position,
          id: '95500000-0000-4000-8000-000000000531',
          quantity: '-1.000',
          amountCents: -6800,
        })),
      },
    ],
  }),
  'Gespeicherten Schritt laden': (review) => ({
    ...review,
    steps: [
      ...review.steps,
      step('95500000-0000-4000-8000-000000000421', review.steps.length + 1, 'Max Mustermann'),
    ],
  }),
};

export function BillingReviewContractFixture(): React.JSX.Element {
  const [review, setReview] = useState(initial);
  const [basisMode, setBasisMode] = useState(false);
  return (
    <main className="space-y-4 p-4">
      <h1>Komponentenverträge</h1>
      <Button
        onClick={() => {
          setBasisMode(true);
          setReview({ ...initial, orders: [], chargingBasis: { kind: 'nach_aufwand', version: 1 } });
        }}
      >
        Grundlage öffnen
      </Button>
      {Object.entries(refreshes).map(([label, refresh]) => (
        <Button key={label} variant="outline" onClick={() => setReview(refresh)}>
          {label}
        </Button>
      ))}
      {review.projectOrdered ? (
        <BillingReviewPage result={{ success: true, review }} />
      ) : (
        <BillingReviewContent key={basisMode ? 'basis' : 'order'} review={review} />
      )}
    </main>
  );
}
