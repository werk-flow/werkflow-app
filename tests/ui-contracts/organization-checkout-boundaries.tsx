// The two Checkout screens on inert payment actions: each start waits at the write gate until the spec
// answers it. The other fixtures keep the stand-ins of service-boundaries.ts.
import { useEffect, useState } from 'react';

import UpgradeLoading from '@/app/upgrade/loading';
import CheckoutCancelledLoading from '@/app/upgrade/abgebrochen/loading';
import { CancelledCheckout } from '@/app/upgrade/abgebrochen/cancelled-checkout';
import { UpgradeOffer } from '@/app/upgrade/upgrade-offer';
import { holdWrite } from './held-write-boundary';
import {
  startFurtherOrganizationCheckout as startFurtherElsewhere,
  startOrganizationCheckout as startFirstElsewhere,
  startSubscriptionCheckout as startExistingElsewhere,
} from './service-boundaries';

export type CheckoutFixtureName = 'checkout-first' | 'checkout-existing' | 'checkout-cancelled';

const ORGANIZATION = {
  id: '10000000-0000-4000-8000-000000000001',
  name: 'Sanitär-Heizungs-Klimatechnik Musterbetriebsgesellschaft Donaudampfschifffahrtsstraße',
};
const LOADING_EVENT = 'ui-contract:checkout-loading';

type Refusal = { success: false; error: string };

async function hold(kind: string, input: unknown): Promise<Refusal> {
  const refusal = await holdWrite(kind, input);
  if (refusal === null) throw new Error('No contract opens a Checkout.');
  if (refusal === 'thrown') throw new Error('Simulated payment connection failure.');
  return { success: false, error: refusal };
}

const held = (): boolean => window.uiContractFixture.startsWith('checkout-');

export async function startOrganizationCheckout(): Promise<Refusal> {
  return held() ? hold('first', null) : startFirstElsewhere();
}

export async function startSubscriptionCheckout(organizationId: string): Promise<Refusal> {
  return held() ? hold('existing', organizationId) : startExistingElsewhere();
}

export async function startFurtherOrganizationCheckout(organizationId: string): Promise<Refusal> {
  return held() ? hold('further', organizationId) : startFurtherElsewhere();
}

/** The screen, or its route's loading page while the spec holds it there. */
export function CheckoutContractFixture({ name }: { name: CheckoutFixtureName }): React.JSX.Element {
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const toggle = (): void => setLoading((shown) => !shown);
    window.addEventListener(LOADING_EVENT, toggle);
    return () => window.removeEventListener(LOADING_EVENT, toggle);
  }, []);
  if (name === 'checkout-cancelled')
    return loading ? (
      <CheckoutCancelledLoading />
    ) : (
      <CancelledCheckout adminOrganizationId={ORGANIZATION.id} />
    );
  if (loading) return <UpgradeLoading />;
  return <UpgradeOffer organization={name === 'checkout-first' ? null : ORGANIZATION} />;
}
