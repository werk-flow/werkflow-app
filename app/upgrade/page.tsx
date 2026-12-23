import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { getCachedMemberships, getCachedUser } from '@/lib/data/cached';
import { resolveActionContext } from '@/lib/org/action-context';
import {
  readOpenReservation,
  readOrganizationSubscription,
  userHasOrganizations,
} from '@/lib/subscription/helpers';
import { canAdminister } from '@/lib/org/can-administer';

import { UpgradeOffer } from './upgrade-offer';

export const metadata: Metadata = {
  title: 'Abo abschließen - WerkFlow',
};

/** The organization this page subscribes, or null for a new one; redirects whoever has nothing to pay. */
async function subscriptionTarget(userId: string): Promise<{ id: string; name: string } | null> {
  if (!(await userHasOrganizations(userId))) {
    const reservation = await readOpenReservation(userId);
    if (reservation?.holdsSubscription) redirect('/onboarding/create-organization');
    return null;
  }
  // An existing organization without a subscription: only its Admin starts one.
  const caller = await resolveActionContext();
  if (!caller.success) {
    // Both codes name an absence (no session, no current membership); a failed read throws into app/error.tsx.
    if (caller.error === 'not_authenticated' || caller.error === 'no_active_org') redirect('/dashboard');
    throw new Error(caller.error);
  }
  if (!canAdminister(caller.context.role)) redirect('/dashboard');
  const { orgId } = caller.context;
  // One Stripe ended after a failed first debit no longer runs: its Admin subscribes again here.
  if ((await readOrganizationSubscription(orgId))?.runsSubscription) redirect('/dashboard');
  const membership = (await getCachedMemberships(caller.context.userId)).find(
    (entry) => entry.orgId === orgId,
  );
  return { id: orgId, name: membership?.name ?? '' };
}

export default async function UpgradePage() {
  // An unavailable Auth service or a failed subscription read throws into
  // app/error.tsx with its retry: the offer is shown only to a caller whose
  // subscription was read and does not hold. Read per request: an entitlement
  // is never cached across requests.
  const {
    data: { user },
  } = await getCachedUser();

  if (!user) {
    redirect('/login');
  }

  const organization = await subscriptionTarget(user.id);

  return <UpgradeOffer organization={organization} />;
}
