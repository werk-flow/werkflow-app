import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { getCachedMemberships, getCachedUser } from '@/lib/data/cached';
import { readOpenReservation, userHasOrganizations } from '@/lib/subscription/helpers';
import { canAdminister } from '@/lib/org/can-administer';

import { CancelledCheckout } from './cancelled-checkout';

export const metadata: Metadata = {
  title: 'Zahlung abgebrochen - WerkFlow',
};

// Where a cancelled Checkout of a reservation returns (werk-flow/werkflow-planning#500).
// It takes nothing from the query string: the caller's own records decide.
// A payer without an organization goes back to /upgrade, which offers the
// first organization's Checkout. An Admin who cancelled a further
// organization's Checkout sees that nothing was charged and starts it again
// here, never the active organization's own subscription.

/** An organization the caller administers, to pay the further one from; redirects whoever has none. */
async function furtherOrganizationPayer(userId: string): Promise<string> {
  if (!(await userHasOrganizations(userId))) redirect('/upgrade');
  const reservation = await readOpenReservation(userId);
  // Paid meanwhile, in another tab or before Stripe's back link: name it.
  if (reservation?.holdsSubscription) redirect('/onboarding/create-organization');
  const admin = (await getCachedMemberships(userId)).find((membership) => canAdminister(membership.role));
  if (!reservation || !admin) redirect('/dashboard');
  return admin.orgId;
}

export default async function CheckoutCancelledPage() {
  // A failed read throws into app/error.tsx with its retry.
  const {
    data: { user },
  } = await getCachedUser();
  if (!user) redirect('/login');

  const adminOrganizationId = await furtherOrganizationPayer(user.id);

  return <CancelledCheckout adminOrganizationId={adminOrganizationId} />;
}
