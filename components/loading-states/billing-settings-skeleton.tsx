'use client';

import type { ReactElement } from 'react';

import {
  CANCEL_SUBSCRIPTION,
  INVOICE_PDF,
  BillingInvoiceRow,
  BillingInvoiceRows,
  INVOICES_GROUP,
  OUTLOOK_GROUP,
  OutlookFacts,
  RENEWS_MONTHLY,
  SUBSCRIPTION_GROUP,
  SubscriptionHeading,
  SubscriptionNote,
} from '@/components/settings/billing/billing-parts';
import { useSettingsHeader } from '@/components/settings/use-settings-header';
import { FormGroupsLayout } from '@/components/shared/form-layout';
import { StatusPill } from '@/components/ui/badge';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';

const INVOICE = (
  <BillingInvoiceRow
    loading
    purpose="WerkFlow Monatsabo"
    details="Nr. 0000-0000 vom 01.01.2026 · Zeitraum 01.01.2026 bis 31.01.2026"
    amount="000,00 €"
    pdf={
      <ButtonSkeleton variant="outline" size="sm">
        {INVOICE_PDF}
      </ButtonSkeleton>
    }
  />
);

/** Einstellungen → Abonnement & Abrechnung while it loads: a running subscription with two invoices. */
export function BillingSettingsSkeleton(): ReactElement {
  const header = useSettingsHeader('abonnement-abrechnung');
  return (
    <FormGroupsLayout
      header={header}
      groups={[
        {
          ...SUBSCRIPTION_GROUP,
          heading: (
            <SubscriptionHeading
              loading
              pill={
                <StatusPill domain="subscription" state="active">
                  Aktiv
                </StatusPill>
              }
            />
          ),
          state: {
            kind: 'loading',
            sections: [{ fields: <SubscriptionNote loading text={RENEWS_MONTHLY} /> }],
            submit: { label: CANCEL_SUBSCRIPTION },
          },
        },
        { ...OUTLOOK_GROUP, state: { kind: 'loading', sections: [{ fields: <OutlookFacts /> }] } },
        {
          ...INVOICES_GROUP,
          state: {
            kind: 'loading',
            sections: [
              {
                fields: (
                  <BillingInvoiceRows>
                    {INVOICE}
                    {INVOICE}
                  </BillingInvoiceRows>
                ),
              },
            ],
          },
        },
      ]}
    />
  );
}
