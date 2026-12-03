import { AcceptedScopeList } from '@/components/angebote/offer-decision';
import { InvoiceFromWorkButton } from '@/components/auftraege/billing/invoice-from-work-button';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import { TextLink } from '@/components/ui/text-link';
import { billingReviewHref } from '@/lib/orders/billing-types';
import type { WorkExtras } from '@/lib/orders/extra-types';
import type { WorkOrder } from '@/lib/orders/types';
import { formatBerlin, formatGermanDate } from '@/lib/utils';
import { WorkExtrasSection } from './work-extras-section';

/**
 * „Auftragsumfang“ of a job or project for Admin and Büro: each accepted offer
 * it was converted from, with its prices, linked to the offer and its
 * revision, the way to its billing review and „Alles Offene abrechnen“, which
 * bills everything that remains in one step. The baseline never changes.
 * Work without an order shows nothing.
 */
export function WorkOrdersSection({
  orders,
  extras,
}: {
  orders: WorkOrder[] | 'failed';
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
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <SectionTitle id="work-orders-title" className="mr-auto">
            Auftragsumfang
          </SectionTitle>
          <TextLink href={billingReviewHref(first.work)}>Abrechnung prüfen</TextLink>
          <InvoiceFromWorkButton work={first.work} />
        </div>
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
