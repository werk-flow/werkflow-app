import { AcceptedScopeList, ScopeTotalsList } from '@/components/angebote/offer-decision';
import { InvoiceFromWorkButton } from '@/components/auftraege/billing/invoice-from-work-button';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import { Badge } from '@/components/ui/badge';
import { TextLink } from '@/components/ui/text-link';
import { billingReviewHref } from '@/lib/orders/billing-types';
import {
  EXTRA_DECISION_BADGE,
  EXTRA_DECISION_LABELS,
  EXTRA_PRICE_BADGE,
  EXTRA_PRICE_STATUS_LABELS,
  type WorkExtras,
} from '@/lib/orders/extra-types';
import type { OrderChange, WorkOrder } from '@/lib/orders/types';
import { formatBerlin, formatGermanDate } from '@/lib/utils';
import { WorkExtrasSection } from './work-extras-section';
import { WorkSkontoTerms, type WorkSkontoTermsState } from './work-skonto-terms';

/**
 * „Auftragsumfang“ of a job or project for Admin and Büro: the work's agreed
 * „Skonto für Anzahlung“, each accepted offer it was converted from, with its
 * prices, linked to the offer and its revision, then each change from an
 * accepted Nachtragsangebot with its Nachtrag's state, the sum with the
 * released changes, the way to its billing review and „Alles Offene
 * abrechnen“, which bills everything that remains in one step. The baseline
 * never changes. Work without an order shows nothing.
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
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <SectionTitle id="work-orders-title" className="mr-auto">
            Auftragsumfang
          </SectionTitle>
          <TextLink href={billingReviewHref(first.work)}>Abrechnung prüfen</TextLink>
          <InvoiceFromWorkButton work={first.work} />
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
            {order.changes.map((change) => (
              <OrderChangeBlock key={change.acceptanceId} change={change} />
            ))}
            {order.totalsWithChanges && (
              <ScopeTotalsList totals={order.totalsWithChanges} title="Mit freigegebenen Nachträgen" />
            )}
          </div>
        ))}
      </section>
      {extras && <WorkExtrasSection extras={extras} />}
    </>
  );
}

/** A change to the order: the Nachtrag, its accepted Nachtragsangebot and its Auftragsumfang with prices. */
function OrderChangeBlock({ change }: { change: OrderChange }) {
  return (
    <div className="space-y-3 border-t pt-3">
      <div className="space-y-1 wrap-anywhere">
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 font-medium">{`Nachtrag: ${change.extraTitle}`}</p>
          <Badge variant={EXTRA_DECISION_BADGE[change.decision]}>
            {EXTRA_DECISION_LABELS[change.decision]}
          </Badge>
          <Badge variant={EXTRA_PRICE_BADGE[change.priceStatus]}>
            {EXTRA_PRICE_STATUS_LABELS[change.priceStatus]}
          </Badge>
        </div>
        <p className="text-muted-foreground">
          {'Aus Nachtragsangebot '}
          <TextLink href={`/angebote/${change.offerId}`}>{change.offerNumber}</TextLink>
          {`, Revision ${change.revision}, angenommen von ${change.acceptedByName} am ${formatGermanDate(change.acceptedOn)}`}
        </p>
      </div>
      <AcceptedScopeList scope={change.scope} totals={change.totals} />
    </div>
  );
}
