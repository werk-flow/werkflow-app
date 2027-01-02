import { Activity, useEffect, useState } from 'react';
import { BillingReviewPage } from '@/components/auftraege/billing/billing-review-page';
import { Button } from '@/components/ui/button';
import type { HeldBillingPosition } from '@/lib/invoices/billing-step-lines';
import type { BillingReview, BillingSource, BillingStep } from '@/lib/orders/billing-types';
import { z } from '@/lib/zod';
import { savedStepId } from './billing-review-service-boundaries';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

// „Abrechnung prüfen“ of a made-up job (docs/features/jobs-and-projects.md):
// one ordered Montage, used pipe, and one saved step; a refresh brings
// Lena's approved time after a Zeitkorrektur lowered it, another a released
// Nachtrag's radiator. The save answers
// through the write gate (billing-review-service-boundaries.ts); the page's
// refreshes are held until the spec lets them land: one that adds a used
// fitting without a step, one with a step another person saved, and those
// after the own save. The route's read can also fail, as a server page passes it
// on, until the page asks for it again.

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
        id: `${id.slice(0, -3)}5${id.slice(-2)}`,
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

/** The first step's Montage on an issued Abschlagsrechnung, then also on the Schlussrechnung's draft. */
const abschlag: HeldBillingPosition = {
  positionId: '95500000-0000-4000-8000-000000000501',
  invoiceId: '95500000-0000-4000-8000-000000001001',
  invoiceNumber: 'RE-2026-041',
  kind: 'abschlagsrechnung',
  status: 'ausgestellt',
  submitted: false,
};
const schlussDraft: HeldBillingPosition = {
  ...abschlag,
  invoiceId: '95500000-0000-4000-8000-000000001002',
  invoiceNumber: null,
  kind: 'schlussrechnung',
  status: 'entwurf',
};
/** A plain Rechnung's draft that holds one position. */
const plainDraft = (positionId: string, invoiceId: string): HeldBillingPosition => ({
  ...schlussDraft,
  positionId,
  invoiceId,
  kind: 'rechnung',
});
/** Of the first step's three positions the Schlussrechnung holds one, which an Abschlagsrechnung may still take. */
const partlyInvoiced = [
  schlussDraft,
  plainDraft('95500000-0000-4000-8000-000000000502', '95500000-0000-4000-8000-000000001003'),
];
const secondStepInvoiced = [
  ...partlyInvoiced,
  plainDraft('95500000-0000-4000-8000-000000000511', '95500000-0000-4000-8000-000000001004'),
];
const invoiceRefreshes: Record<string, HeldBillingPosition[]> = {
  'Rechnungen entfernen': [],
  'Abschlag laden': [abschlag],
  'Schluss laden': [schlussDraft, abschlag],
  'Schluss vorlegen': [{ ...schlussDraft, submitted: true }, abschlag],
  'Eine Position offen lassen': partlyInvoiced,
  'Rechnung an Schritt 2 laden': secondStepInvoiced,
  'Letzte Position laden': [
    ...secondStepInvoiced,
    plainDraft('95500000-0000-4000-8000-000000000503', '95500000-0000-4000-8000-000000001005'),
  ],
};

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
  omittedTime: { withoutEnd: 1, pending: 1, targetType: 'job', href: '/auftraege/AUF-2026-031' },
  steps: [firstStep],
};

/** The first step's correction, which hands back `quantity` of its 1 Std. */
const correction = (quantity: string, amountCents: number): BillingStep => ({
  ...firstStep,
  id: savedStepId(2),
  number: 2,
  correctsStepId: firstStep.id,
  positions: firstStep.positions.map((position) => ({
    ...position,
    id: '95500000-0000-4000-8000-000000000531',
    quantity,
    amountCents,
  })),
});

/** The pipe the last press billed, in thousandths: a refresh after the save shows it as handed on. */
function billedPipe(): number {
  const input = window.uiContractWrites.calls.at(-1)?.input;
  const parsed = z
    .object({ positions: z.array(z.object({ sourceId: z.string(), quantity: z.string() })) })
    .parse(input);
  return 1000 * Number(parsed.positions.find(({ sourceId }) => sourceId === pipe.id)?.quantity ?? 0);
}

const handedOnOne = { ...montage, handedOn: { billable: 2_000, excluded: 0 } };

function fixedReview(withoutEnd: number, pending: number): BillingReview {
  const part = withoutEnd + pending > 0 ? 24_000 : 0;
  const festpreis = {
    id: '95500000-0000-4000-8000-000000000801',
    version: 1,
    name: 'Spülkasten tauschen',
    fixedPriceCents: 48_000,
    handedOn: { billable: part, excluded: 0 },
    taxRateBasisPoints: 1900,
    unitLabel: 'Psch.',
  };
  return {
    ...initial,
    orders: [],
    material: [],
    chargingBasis: { kind: 'festpreis', version: 1 },
    festpreis,
    omittedTime: part ? { withoutEnd, pending, targetType: 'job', href: initial.work.href } : null,
    time:
      withoutEnd && pending
        ? [
            {
              ...lenaTime,
              available: 1000,
              handedOn: { billable: 0, excluded: 0 },
              heldAtPrices: [],
              includedIn: 'festpreis',
            },
          ]
        : [],
    steps: part
      ? [
          {
            ...firstStep,
            positions: firstStep.positions.map((position) => ({
              ...position,
              sourceKind: 'festpreis',
              sourceId: festpreis.id,
              name: festpreis.name,
              unit: 'flat_rate',
              unitLabel: festpreis.unitLabel,
              unitPriceCents: part,
              amountCents: part,
            })),
          },
        ]
      : [],
  };
}

const refreshes: Record<string, (review: BillingReview) => BillingReview> = {
  'Festpreis öffnen': () => fixedReview(0, 0),
  'Ohne Ende': () => fixedReview(1, 0),
  'Ohne Freigabe': () => fixedReview(0, 1),
  'Beides und eine Stunde': () => fixedReview(1, 1),
  'Projektauftrag laden': (review) => ({
    ...review,
    orders: [],
    chargingBasis: null,
    projectOrdered: true,
    steps: [],
  }),
  'Aufwand ohne Verbrauch': (review) => ({
    ...review,
    orders: [],
    chargingBasis: { kind: 'nach_aufwand', version: 1 },
    material: [],
    omittedTime: null,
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
  'Zeitkorrektur laden': (review) => ({ ...review, time: [lenaTime], omittedTime: null }),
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
  'Drei Positionen laden': (review) => ({
    ...review,
    steps: review.steps.map((saved) =>
      saved.id === firstStep.id
        ? {
            ...saved,
            positions: [
              ...saved.positions,
              ...[pipe, fitting].flatMap((source, index) =>
                firstStep.positions.map((position) => ({
                  ...position,
                  id: `95500000-0000-4000-8000-00000000050${index + 2}`,
                  sourceKind: source.kind,
                  sourceId: source.id,
                  name: source.name,
                })),
              ),
            ],
          }
        : saved,
    ),
  }),
  'Alles zurücknehmen': (review) => ({ ...review, steps: [...review.steps, correction('-1.000', -6800)] }),
  'Hälfte zurücknehmen': (review) => ({
    ...review,
    steps: [...review.steps, correction('-0.500', -3400)],
  }),
  'Gespeicherten Schritt laden': (review) => ({
    ...review,
    material: review.material.map((source) => ({
      ...source,
      handedOn:
        source.id === pipe.id
          ? { billable: billedPipe(), excluded: 0 }
          : { billable: 0, excluded: source.available },
    })),
    steps: [
      ...review.steps,
      step(savedStepId(review.steps.length + 1), review.steps.length + 1, 'Max Mustermann'),
    ],
  }),
};

export function BillingReviewContractFixture(): React.JSX.Element {
  const [review, setReview] = useState(initial);
  const [held, setHeld] = useState<HeldBillingPosition[]>([]);
  const [finalIssued, setFinalIssued] = useState(false);
  const [basisMode, setBasisMode] = useState(false);
  const [shown, setShown] = useState(true);
  const [readFails, setReadFails] = useState<'review' | 'invoices' | null>(null);
  // The page's own retry reads the route again, and that read succeeds.
  useEffect(() => {
    const read = () => setReadFails(null);
    window.addEventListener(ROUTE_REFRESH_EVENT, read);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, read);
  }, []);
  return (
    <main className="space-y-4 p-4">
      <h1>Komponentenverträge</h1>
      <Button
        onClick={() => {
          setBasisMode(true);
          setReview({
            ...initial,
            orders: [],
            steps: [],
            omittedTime: null,
            chargingBasis: { kind: 'nach_aufwand', version: 1 },
          });
        }}
      >
        Grundlage öffnen
      </Button>
      {Object.entries(refreshes).map(([label, refresh]) => (
        <Button key={label} variant="outline" onClick={() => setReview(refresh)}>
          {label}
        </Button>
      ))}
      {Object.entries(invoiceRefreshes).map(([label, positions]) => (
        <Button key={label} variant="outline" onClick={() => setHeld(positions)}>
          {label}
        </Button>
      ))}
      {/* Written by hand, it holds no position of a step. */}
      <Button variant="outline" onClick={() => setFinalIssued(!finalIssued)}>
        {finalIssued ? 'Schlussrechnung stornieren' : 'Schlussrechnung ausstellen'}
      </Button>
      <Button variant="outline" onClick={() => setReadFails('review')}>
        Abruf scheitern lassen
      </Button>
      <Button variant="outline" onClick={() => setReadFails('invoices')}>
        Rechnungsabruf scheitern lassen
      </Button>
      {/* A left page stays mounted but hidden, as Next keeps it (cacheComponents). */}
      <Button variant="outline" onClick={() => setShown(!shown)}>
        {shown ? 'Seite verlassen' : 'Zurück zur Seite'}
      </Button>
      <Activity mode={shown ? 'visible' : 'hidden'}>
        <BillingReviewPage
          key={basisMode ? 'basis' : 'order'}
          result={
            readFails === 'review' ? { success: false, error: 'load_failed' } : { success: true, review }
          }
          invoiced={
            readFails === 'invoices'
              ? { success: false, error: 'load_failed' }
              : { success: true, positions: held, finalIssued }
          }
        />
      </Activity>
    </main>
  );
}
