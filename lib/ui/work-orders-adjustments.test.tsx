import { expect, test } from 'bun:test';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { renderToStaticMarkup } from 'react-dom/server';

import { AcceptedScopeList } from '@/components/angebote/offer-decision';
import { WorkOrdersSection } from '@/components/auftraege/job-detail/work-orders-section';
import {
  workSkontoTermsState,
  type WorkSkontoTermsState,
} from '@/components/auftraege/job-detail/work-skonto-terms';
import { BannerProvider } from '@/components/ui/banner';
import type { WorkOrder } from '@/lib/orders/types';
import { inertRouter } from '@/lib/testing/inert-router';

// Job and project pages both render WorkOrdersSection, which shares the offer's scope renderer.
test('the office work scope renders Nachlass and Zuschlag with the same amounts as the offer', () => {
  const order: WorkOrder = {
    id: 'order-1',
    offerId: 'offer-1',
    work: { targetType: 'job', targetId: '95200000-0000-4000-8000-000000000201' },
    offerNumber: 'ANG-2026-001',
    revision: 1,
    acceptedByName: 'Erika Musterfrau',
    acceptedOn: '2026-11-28',
    convertedAt: '2026-11-28T09:00:00.000Z',
    convertedBy: null,
    totals: { netCents: 1050, taxCents: 200, grossCents: 1250 },
    changes: [],
    rateChanges: [],
    totalsWithChanges: null,
    scope: [
      {
        number: '1',
        title: 'Heizung',
        netCents: 1050,
        positions: [
          {
            kind: 'adjustment',
            number: '1.1',
            name: 'Stammkunde',
            description: 'Vereinbart',
            amountCents: -450,
            adjustment: { direction: 'rabatt' },
            taxSplit: [{ taxRateBasisPoints: 1900, amountCents: -450 }],
          },
          {
            kind: 'adjustment',
            number: '1.2',
            name: 'Kleinmenge',
            description: '',
            amountCents: 1500,
            adjustment: { direction: 'zuschlag' },
            taxSplit: [{ taxRateBasisPoints: 1900, amountCents: 1500 }],
          },
        ],
      },
    ],
  };
  const offer = renderToStaticMarkup(<AcceptedScopeList scope={order.scope} totals={order.totals} />);
  // „Alles Offene abrechnen“ beside the scope uses the router and the app banner.
  const renderOrder = (terms: WorkSkontoTermsState | null) =>
    renderToStaticMarkup(
      <AppRouterContext.Provider value={inertRouter}>
        <BannerProvider>
          <WorkOrdersSection
            orders={[order]}
            extras={null}
            offerWork={{ baseline: true, customer: true }}
            skontoTerms={terms}
          />
        </BannerProvider>
      </AppRouterContext.Provider>,
    );
  for (const [tiers, label] of [
    [[], 'Ohne Skonto für Anzahlung'],
    [[{ prepaymentShareBasisPoints: 5000, skontoBasisPoints: 500 }], '5 % Skonto bei 50 % Anzahlung'],
  ] as const) {
    const markup = renderOrder(workSkontoTermsState({ success: true, tiers: [...tiers] }));
    expect(markup).toContain('Auftragsumfang');
    expect(markup).toContain(label);
    expect(markup).not.toContain('data-slot="section-error"');
  }
  const work = renderOrder(null);
  expect(work).toContain(offer);
  for (const markup of [offer, work]) {
    expect(markup).toContain('Nachlass');
    expect(markup).toContain('Zuschlag');
    expect(markup).toContain('1.1 Stammkunde');
    expect(markup).toContain('1.2 Kleinmenge');
    expect(markup).toContain('-4,50');
    expect(markup).toContain('15,00');
  }
});
