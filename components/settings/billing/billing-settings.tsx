'use client';

import Link from 'next/link';
import type { ReactElement } from 'react';

import { useSettingsHeader } from '@/components/settings/use-settings-header';
import { FormGroup, FormGroupsPage, FormLayout } from '@/components/shared/form-layout';
import { Button } from '@/components/ui/button';
import { useGroupRead } from '@/hooks/use-group-read';
import type { SubscriptionView, WerkflowInvoiceView } from '@/lib/werkflow-billing/billing-view';
import { BillingInvoices } from './billing-invoices';
import { OUTLOOK_GROUP, SUBSCRIPTION_GROUP } from './billing-parts';
import { BillingSubscription } from './billing-subscription';

/** An organization without a WerkFlow subscription yet, such as a pilot organization. */
const NO_SUBSCRIPTION = {
  kind: 'empty',
  empty: {
    title: 'Noch kein Abo',
    reason:
      'Deine Organisation nutzt WerkFlow ohne Abo. Mit einem Abo findest du hier deine Rechnungen, die nächste Zahlung und die Kündigung.',
    action: (
      <Button variant="outline" asChild>
        <Link href="/upgrade">Abo abschließen</Link>
      </Button>
    ),
  },
} as const;

const NOT_LOADED = {
  kind: 'failed',
  message: 'Abo und Rechnungen konnten nicht geladen werden',
} as const;

/** Einstellungen → Abonnement & Abrechnung, for Admin. A failed refresh keeps what the last one showed. */
export function BillingSettings({
  organizationId,
  billing,
}: {
  organizationId: string;
  /** Null when the read failed. `outlook` asks the payment service and streams in on its own. */
  billing: {
    subscription: SubscriptionView | null;
    invoices: readonly WerkflowInvoiceView[];
    outlook: ReactElement | null;
  } | null;
}) {
  const header = useSettingsHeader('abonnement-abrechnung');
  const { shown, stale } = useGroupRead(billing, organizationId);
  const nothing = shown?.subscription === null && shown.invoices.length === 0;
  // Nothing is worth keeping there, so a failed refresh shows itself.
  if (!shown || (stale.stale && nothing)) return <FormLayout header={header} state={NOT_LOADED} />;
  if (nothing) return <FormLayout header={header} state={NO_SUBSCRIPTION} />;
  const { subscription, invoices, outlook } = shown;
  return (
    <FormGroupsPage header={header}>
      {subscription ? (
        <>
          <BillingSubscription organizationId={organizationId} subscription={subscription} stale={stale} />
          <FormGroup
            id={OUTLOOK_GROUP.id}
            title={OUTLOOK_GROUP.title}
            first={false}
            covered={stale.stale}
            primary={false}
            stale={stale}
            state={{ kind: 'read', content: outlook }}
          />
        </>
      ) : (
        <FormGroup
          id={SUBSCRIPTION_GROUP.id}
          title={SUBSCRIPTION_GROUP.title}
          first
          primary={false}
          stale={stale}
          state={NO_SUBSCRIPTION}
        />
      )}
      <BillingInvoices organizationId={organizationId} invoices={invoices} stale={stale} />
    </FormGroupsPage>
  );
}
