import { RegionLoadError } from '@/components/shared/region-load-error';
import { formatScreenEuroCents } from '@/lib/document-rendering/format';
import { formatGermanDate } from '@/lib/utils';
import { readWerkflowBillingOutlook } from '@/lib/werkflow-billing/billing-page';
import type { StripePaymentMethodSummary } from '@/lib/werkflow-billing/stripe-subscriptions';
import { OutlookFacts } from './billing-parts';

const CARD_BRANDS: Readonly<Record<string, string>> = {
  visa: 'Visa',
  mastercard: 'Mastercard',
  amex: 'American Express',
  cartes_bancaires: 'Cartes Bancaires',
  diners: 'Diners Club',
  discover: 'Discover',
  jcb: 'JCB',
  unionpay: 'UnionPay',
};

function paymentMethodText(method: StripePaymentMethodSummary | null): string {
  if (!method) return 'Keine Zahlungsart hinterlegt';
  const ending = (lastFour: string | null) => (lastFour ? `, endet auf ${lastFour}` : '');
  switch (method.kind) {
    case 'sepa_debit':
      return `SEPA-Lastschrift${ending(method.lastFour)}`;
    case 'card':
      return `${CARD_BRANDS[method.brand] ?? 'Karte'}${ending(method.lastFour)}`;
    case 'other':
      return 'Andere Zahlungsart';
    default: {
      const _exhaustive: never = method;
      return _exhaustive;
    }
  }
}

/** Stripe's next renewal and the payment method; fails on its own, with a retry. */
export async function BillingOutlook({ organizationId }: { organizationId: string }) {
  const result = await readWerkflowBillingOutlook(organizationId);
  if (!result.success) {
    return (
      <RegionLoadError title="Nächste Zahlung konnte nicht geladen werden">
        Der Zahlungsdienst ist gerade nicht erreichbar. Deine Rechnungen unten sind vollständig.
      </RegionLoadError>
    );
  }
  const { upcoming = null, paymentMethod = null } = result.outlook ?? {};
  return (
    <OutlookFacts
      // A cancelled or ended subscription renews no more.
      dueAt={upcoming ? formatGermanDate(upcoming.dueAt) : 'Entfällt, WerkFlow bucht nichts mehr ab'}
      amount={upcoming && formatScreenEuroCents(upcoming.amountCents)}
      paymentMethod={paymentMethodText(paymentMethod)}
    />
  );
}
