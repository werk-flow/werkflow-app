import { AcceptedScopeList, ScopeTotalsList } from '@/components/angebote/offer-decision';
import { InvoiceFromWorkButton } from '@/components/auftraege/billing/invoice-from-work-button';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { SectionTitle } from '@/components/shared/section-title';
import { StatusPill } from '@/components/shared/status-pill';
import { TextLink } from '@/components/ui/text-link';
import { billingReviewHref } from '@/lib/orders/billing-types';
import {
  EXTRA_DECISION_LABELS,
  EXTRA_PRICE_STATUS_LABELS,
  type ExtraOfferWork,
  type WorkExtras,
} from '@/lib/orders/extra-types';
import type { OrderChange, OrderRateChange, WorkOrder } from '@/lib/orders/types';
import { formatBerlin, formatGermanDate } from '@/lib/utils';
import { ChargingRates } from './work-charging-basis-section';
import { WorkExtrasSection } from './work-extras-section';
import { WorkSkontoTerms, type WorkSkontoTermsState } from './work-skonto-terms';

/**
 * „Auftragsumfang“ of a job or project for Admin and Büro: the work's agreed
 * „Skonto für Anzahlung“, each accepted offer it was converted from, with its
 * prices, linked to the offer and its revision, then each change from an
 * accepted Nachtragsangebot with its Nachtrag's state, each change agreed
 * „nach Aufwand“ with its frozen rates, the sum with the released
 * Nachtragsangebote, the way to its billing review and „Alles Offene
 * abrechnen“, which bills everything that remains in one step. The baseline
 * never changes. Work without an order shows nothing.
 */
export function WorkOrdersSection({
  orders,
  extras,
  offerWork,
  skontoTerms,
}: {
  orders: WorkOrder[] | 'failed';
  /** The work's agreed tiers; null where the page read none, as for work without an order of its own. */
  skontoTerms: WorkSkontoTermsState | null;
  /** The work's Nachträge, null for work that can hold none; a job of an ordered project holds them without an order of its own. */
  extras: WorkExtras | null | 'failed';
  /** What a new Nachtragsangebot needs of the work, from the page's reads. */
  offerWork: ExtraOfferWork;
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
    return extras ? <WorkExtrasSection extras={extras} offerWork={offerWork} /> : null;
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
            {order.rateChanges.map((change) => (
              <OrderRateChangeBlock key={change.agreementId} change={change} />
            ))}
            {order.totalsWithChanges && (
              <ScopeTotalsList totals={order.totalsWithChanges} title="Mit freigegebenen Nachträgen" />
            )}
          </div>
        ))}
      </section>
      {extras && <WorkExtrasSection extras={extras} offerWork={offerWork} />}
    </>
  );
}

/** A change's Nachtrag with its decision and price status. */
function ChangeHeading({ change }: { change: OrderChange | OrderRateChange }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="min-w-0 font-medium">{`Nachtrag: ${change.extraTitle}`}</p>
      <StatusPill domain="extraDecision" state={change.decision}>
        {EXTRA_DECISION_LABELS[change.decision]}
      </StatusPill>
      <StatusPill domain="extraPrice" state={change.priceStatus}>
        {EXTRA_PRICE_STATUS_LABELS[change.priceStatus]}
      </StatusPill>
    </div>
  );
}

/** A change agreed „nach Aufwand“: who agreed it when, and the rates it froze, which count in no sum. */
function OrderRateChangeBlock({ change }: { change: OrderRateChange }) {
  return (
    <div className="space-y-3 border-t pt-3 wrap-anywhere">
      <div className="space-y-1">
        <ChangeHeading change={change} />
        <p className="text-muted-foreground">
          {`Nach Aufwand vereinbart am ${formatBerlin(change.agreedAt, 'date')}`}
          {change.agreedBy ? ` von ${change.agreedBy}` : ''}
        </p>
        <p className="text-muted-foreground">
          {`Sätze vom ${formatGermanDate(change.priceDay)}. Nicht in den Summen enthalten.`}
        </p>
      </div>
      <ChargingRates pricing={change.pricing} />
    </div>
  );
}

/** A change to the order: the Nachtrag, its accepted Nachtragsangebot and its Auftragsumfang with prices. */
function OrderChangeBlock({ change }: { change: OrderChange }) {
  return (
    <div className="space-y-3 border-t pt-3">
      <div className="space-y-1 wrap-anywhere">
        <ChangeHeading change={change} />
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
