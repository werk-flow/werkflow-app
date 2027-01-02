import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { BillingSettingsSkeleton } from '@/components/loading-states/billing-settings-skeleton';
import { BillingOutlook } from '@/components/settings/billing/billing-outlook';
import { OutlookFacts } from '@/components/settings/billing/billing-parts';
import { BillingSettings } from '@/components/settings/billing/billing-settings';
import type { WerkflowBilling } from '@/lib/werkflow-billing/billing-page';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';

// Einstellungen → Abonnement & Abrechnung of a made-up organization. A refresh reads what the spec set last.
declare global {
  interface Window {
    /** Null for a failed read, left out for a running subscription with two invoices. */
    billingRead?: WerkflowBilling | null;
  }
}

const invoice = (number: string, month: string) => ({
  id: `00000000-0000-4000-8000-00000000${number}`,
  number: `MUSTER-${number}`,
  issueDate: `2026-${month}-15`,
  isStorno: false,
  lineNames: ['WerkFlow Monatsabo'],
  servicePeriod: { start: `2026-${month}-15`, end: `2026-${month}-28` },
  grossCents: 49900,
  dueCents: 0,
});
const RUNNING: WerkflowBilling = {
  subscription: {
    state: { kind: 'active', renewsAt: '2027-01-15T09:00:00Z' },
    canCancel: true,
    canResume: false,
    canSubscribe: false,
  },
  invoices: [invoice('0012', '12'), invoice('0011', '11')],
};
const currentRead = () => (window.billingRead === undefined ? RUNNING : window.billingRead);

export function BillingRoute({ loading }: { loading: boolean }): ReactElement {
  const [read, setRead] = useState(() => ({ billing: currentRead() }));
  const [outlook, setOutlook] = useState<ReactElement>(<OutlookFacts />);
  useEffect(() => {
    // The page awaits it behind Suspense; here its answer takes the placeholder's place.
    const readOutlook = () => void BillingOutlook({ organizationId: 'org-a' }).then(setOutlook);
    const refresh = () => {
      setRead({ billing: currentRead() });
      readOutlook();
    };
    readOutlook();
    window.addEventListener(ROUTE_REFRESH_EVENT, refresh);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refresh);
  }, []);
  const billing = useMemo(() => read.billing && { ...read.billing, outlook }, [read, outlook]);
  if (loading) return <BillingSettingsSkeleton />;
  return <BillingSettings organizationId="org-a" billing={billing} />;
}
