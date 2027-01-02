import { Suspense } from 'react';

import { BillingOutlook } from '@/components/settings/billing/billing-outlook';
import { OutlookFacts } from '@/components/settings/billing/billing-parts';
import { BillingSettings } from '@/components/settings/billing/billing-settings';
import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import { readSettingsSectionMembership } from '@/lib/settings/section-access';
import { readWerkflowBilling } from '@/lib/werkflow-billing/billing-page';

// Only Admin opens this section; Büro and employees go to their profile
// (lib/settings/sections.ts). Each read and action checks the Admin again
// (werk-flow/werkflow-planning#252).
export default async function BillingSettingsPage() {
  const { membership } = await readSettingsSectionMembership('abonnement-abrechnung');
  const result = await readWerkflowBilling(membership.orgId);
  return (
    <>
      {/* A cancellation from another session or Stripe's signals reaches this page, also after a failed read. */}
      <LiveRouteRefresh tables={['werkflow_billing_page_signals']} />
      <BillingSettings
        organizationId={membership.orgId}
        billing={
          result.success
            ? {
                ...result.billing,
                outlook: result.billing.subscription && (
                  <Suspense fallback={<OutlookFacts />}>
                    <BillingOutlook organizationId={membership.orgId} />
                  </Suspense>
                ),
              }
            : null
        }
      />
    </>
  );
}
