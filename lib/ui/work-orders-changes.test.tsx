import { expect, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { renderToStaticMarkup } from 'react-dom/server';

import { WorkOrdersSection } from '@/components/auftraege/job-detail/work-orders-section';
import { FieldScopeSection } from '@/components/auftraege/work-pack/field-scope-section';
import type { AcceptedScopeSection } from '@/lib/offers/accepted-scope';
import type { OrderChange, WorkOrder } from '@/lib/orders/types';
import { inertRouter } from '@/lib/testing/inert-router';

// The connected Auftragsumfang: the office reads the order, then each change with its Nachtrag's state
// and prices, then the sum with the released changes; the field reads the released change as scope.

const scope = (name: string, amountCents: number): AcceptedScopeSection[] => [
  {
    number: '1',
    title: name,
    netCents: amountCents,
    positions: [
      {
        number: '1.1',
        kind: 'free',
        name,
        description: '',
        quantity: '1',
        unit: 'piece',
        unitLabel: 'Stk.',
        unitPriceCents: amountCents,
        priceQuantity: 1,
        taxRateBasisPoints: 1900,
        amountCents,
      },
    ],
  },
];

const change = (offerNumber: string, decision: OrderChange['decision']): OrderChange => ({
  acceptanceId: `acceptance-${offerNumber}`,
  offerId: `offer-${offerNumber}`,
  offerNumber,
  revision: 1,
  acceptedByName: 'Erika Musterfrau',
  acceptedOn: '2026-12-02',
  extraTitle: 'Zusätzlicher Heizkörper Bad',
  decision,
  priceStatus: 'agreed',
  scope: scope('Heizkörper 600 x 1000', 45000),
  totals: { netCents: 45000, taxCents: 8550, grossCents: 53550 },
});

test('the office reads the order, each change with its state and the sum with the released changes', () => {
  const order: WorkOrder = {
    id: 'order-1',
    offerId: 'offer-1',
    work: { targetType: 'job', targetId: '95300000-0000-4000-8000-000000000201' },
    offerNumber: 'ANG-2026-001',
    revision: 1,
    acceptedByName: 'Erika Musterfrau',
    acceptedOn: '2026-11-28',
    convertedAt: '2026-11-28T09:00:00.000Z',
    convertedBy: null,
    scope: scope('Montagepauschale', 80000),
    totals: { netCents: 80000, taxCents: 15200, grossCents: 95200 },
    changes: [change('ANG-2026-012', 'released'), change('ANG-2026-013', 'open')],
    rateChanges: [
      {
        agreementId: 'agreement-1',
        priceDay: '2026-12-04',
        agreedAt: '2026-12-04T09:00:00.000Z',
        agreedBy: 'Max Muster',
        pricing: {
          condition: null,
          materialDiscountTenths: 0,
          rates: [
            {
              leistungId: '95300000-0000-4000-8000-000000000301',
              kind: 'arbeit',
              number: 'L-1',
              name: 'Monteurstunde',
              unit: 'hour',
              unitLabel: 'Std',
              taxRateBasisPoints: 1900,
              priceVersionId: '95300000-0000-4000-8000-000000000302',
              listPriceCents: 7183,
              priceCents: 7183,
              source: 'listenpreis',
            },
          ],
        },
        extraTitle: 'Absperrung Heizkreis 2',
        decision: 'released',
        priceStatus: 'agreed',
      },
    ],
    totalsWithChanges: { netCents: 125000, taxCents: 23750, grossCents: 148750 },
  };
  const markup = renderToStaticMarkup(
    <AppRouterContext.Provider value={inertRouter}>
      <WorkOrdersSection orders={[order]} extras={null} skontoTerms={null} />
    </AppRouterContext.Provider>,
  );
  for (const text of [
    'Aus Nachtragsangebot ',
    'ANG-2026-012',
    'Freigegeben',
    'ANG-2026-013',
    'Offen',
    'Mit dem Kunden vereinbart',
    'Mit freigegebenen Nachträgen',
    '1.487,50',
    'Nachtrag: Absperrung Heizkreis 2',
    'Nach Aufwand vereinbart am 04.12.2026 von Max Muster',
    '71,83',
  ]) {
    expect(markup).toContain(text);
  }
  expect(markup.indexOf('Montagepauschale')).toBeLessThan(markup.indexOf('ANG-2026-012'));
  // A change „nach Aufwand“ counts in no sum: the sum with the released changes stays the Nachtragsangebot's.
  expect(markup.indexOf('Absperrung Heizkreis 2')).toBeLessThan(
    markup.indexOf('Mit freigegebenen Nachträgen'),
  );
});

test('the field reads a released change after the order, with no amount', () => {
  const markup = renderToStaticMarkup(
    <FieldScopeSection
      scope={[
        {
          offerNumber: 'ANG-2026-012',
          workKind: 'job',
          change: true,
          timeAndMaterial: false,
          sections: [
            {
              number: '1',
              title: 'Nachtrag Bad',
              lines: [
                {
                  kind: 'position',
                  number: '1.1',
                  name: 'Heizkörper 600 x 1000',
                  description: '',
                  quantity: '1.000',
                  unitLabel: 'Stk.',
                },
              ],
            },
          ],
        },
      ]}
    />,
  );
  expect(markup).toContain('Nachtrag ANG-2026-012 · freigegeben');
  expect(markup).toContain('Heizkörper 600 x 1000');
  expect(markup).not.toContain('€');
});

test('the field reads a released change „nach Aufwand“ as text, without the order’s number or a rate', () => {
  const markup = renderToStaticMarkup(
    <FieldScopeSection
      scope={[
        {
          offerNumber: 'ANG-2026-001',
          workKind: 'job',
          change: true,
          timeAndMaterial: true,
          sections: [
            {
              number: '1',
              title: 'Absperrung Heizkreis 2',
              lines: [{ kind: 'text', name: 'Zweiten Heizkreis absperren', description: '' }],
            },
          ],
        },
      ]}
    />,
  );
  expect(markup).toContain('Nachtrag nach Aufwand · freigegeben');
  expect(markup).toContain('Zweiten Heizkreis absperren');
  expect(markup).not.toContain('ANG-2026-001');
  expect(markup).not.toContain('€');
});
