import { AcceptedScopeList } from '@/components/angebote/offer-decision';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import { TextLink } from '@/components/ui/text-link';
import { billingReviewHref } from '@/lib/orders/billing-types';
import type { WorkExtras } from '@/lib/orders/extra-types';
import type { WorkOrder } from '@/lib/orders/types';
import { formatBerlin, formatGermanDate } from '@/lib/utils';
import { WorkExtrasSection } from './work-extras-section';
import { WorkSkontoTerms, type WorkSkontoTermsState } from './work-skonto-terms';

/**
 * „Auftragsumfang“ of a job or project for Admin and Büro: the work's agreed
 * „Skonto für Anzahlung“, each accepted offer it was converted from, with its
 * prices, linked to the offer and its revision, and the way to its billing
 * review. The baseline never changes. Work without an order shows nothing.
 */
export function WorkOrdersSection({
  orders,
  extras,
  skontoTerms,
}: {
  orders: WorkOrder[] | 'failed';
  /** The work's agreed tiers; null where the page read none, as for work without an order of its own. */
  skontoTerms: WorkSkontoTermsState | null;
  /** The work's Nachträge, null for work that can hold none; a job of an ordered project holds them without an order of its own. */
  extras: WorkExtras | null | 'failed';
}) {
  if (orders === 'failed') {
    return (
      <RegionLoadError title="Der Auftragsumfang konnte nicht geladen werden">
        Versuche es in einem Moment erneut.
      </RegionLoadError>
    );
  }
  const [first] = orders;
  if (!first) {
    return extras ? <WorkExtrasSection extras={extras} /> : null;
  }
  return (
    <>
      <section aria-labelledby="work-orders-title" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionTitle id="work-orders-title">Auftragsumfang</SectionTitle>
          <TextLink href={billingReviewHref(first.work)}>Abrechnung prüfen</TextLink>
        </div>
        {skontoTerms && <WorkSkontoTerms terms={skontoTerms} />}
        {orders.map((order) => (
          <div key={order.id} className="space-y-3 rounded-lg border bg-card p-4 text-sm shadow-xs">
            <div className="space-y-1 wrap-anywhere">
              <p className="font-medium">
                {'Aus Angebot '}
                <TextLink href={`/angebote/${order.offerId}`}>{order.offerNumber}</TextLink>
                {`, Revision ${order.revision}, angenommen von ${order.acceptedByName} am ${formatGermanDate(order.acceptedOn)}`}
              </p>
              <p className="text-muted-foreground">
                {`Übernommen am ${formatBerlin(order.convertedAt, 'date')}`}
                {order.convertedBy ? ` von ${order.convertedBy}` : ''}
              </p>
            </div>
            <AcceptedScopeList scope={order.scope} totals={order.totals} />
          </div>
        ))}
      </section>
      {extras && <WorkExtrasSection extras={extras} />}
    </>
  );
}
