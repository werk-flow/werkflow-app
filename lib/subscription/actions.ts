'use server';

import { randomUUID } from 'node:crypto';
import { redirect } from 'next/navigation';
import type { ActionResult } from '@/lib/action-result';
import { getAuthenticatedUser, getCachedMemberships } from '@/lib/data/cached';
import { resolveActionContextFor } from '@/lib/org/action-context';
import { openCheckout, type CheckoutFailureCode } from '@/lib/subscription/checkout';
import { readOpenReservation, userHasOrganizations } from '@/lib/subscription/helpers';
import { uuidSchema } from '@/lib/validation/uuid';
import { canAdminister } from '@/lib/org/can-administer';

// The monthly subscription starts in Stripe Checkout (werk-flow/werkflow-planning#248).
// A success answers Checkout's URL, which the browser opens; Stripe's signals
// then record the subscription (lib/werkflow-billing/signals/).

export type StartCheckoutResult = ActionResult<
  { checkoutUrl: string },
  'not_authenticated' | 'not_a_member' | 'not_authorized' | 'organization_exists' | CheckoutFailureCode
>;

/**
 * A Checkout for the caller's first organization, before it exists: the
 * subscription reserves the organization's id, and the caller creates the
 * organization after paying. A caller who already paid continues to that step.
 */
// separate-writes: outside-system — begin_werkflow_checkout claims the attempt before Stripe creates the session, and finish_werkflow_checkout stores that session after; a subscription read again at Stripe is recorded on its own, as its signal would record it.
export async function startOrganizationCheckout(): Promise<StartCheckoutResult> {
  const user = await getAuthenticatedUser();
  if (!user) return { success: false, error: 'not_authenticated' };
  try {
    if (await userHasOrganizations(user.id)) return { success: false, error: 'organization_exists' };
  } catch {
    return { success: false, error: 'checkout_failed' };
  }
  return reservationCheckout(user);
}

/**
 * A Checkout for a further organization (werk-flow/werkflow-planning#495),
 * which only an Admin of an organization the caller belongs to starts; it
 * reserves the new organization's id as for the first one.
 */
// separate-writes: outside-system — begin_werkflow_checkout claims the attempt before Stripe creates the session, and finish_werkflow_checkout stores that session after; a subscription read again at Stripe is recorded on its own, as its signal would record it.
export async function startFurtherOrganizationCheckout(organizationId: string): Promise<StartCheckoutResult> {
  const parsedOrganizationId = uuidSchema.safeParse(organizationId);
  if (!parsedOrganizationId.success) return { success: false, error: 'not_a_member' };
  const caller = await resolveActionContextFor(parsedOrganizationId.data);
  if (!caller.success) return caller;
  if (!canAdminister(caller.context.role)) return { success: false, error: 'not_authorized' };
  const user = await getAuthenticatedUser();
  if (!user) return { success: false, error: 'not_authenticated' };
  return reservationCheckout(user);
}

/** The Checkout of the caller's open reservation, or of a new one; a paid one goes on to naming it. */
async function reservationCheckout(user: {
  id: string;
  email?: string | null;
}): Promise<StartCheckoutResult> {
  let reservation;
  try {
    reservation = await readOpenReservation(user.id);
  } catch {
    return { success: false, error: 'checkout_failed' };
  }

  const outcome = await openCheckout({
    organizationId: reservation?.organizationId ?? randomUUID(),
    userId: user.id,
    email: user.email ?? null,
    name: null,
    linked: false,
  });
  if (outcome.ok) return { success: true, checkoutUrl: outcome.url };
  if (outcome.code === 'already_subscribed') redirect('/onboarding/create-organization');
  return { success: false, error: outcome.code };
}

/** A Checkout for an existing organization, which only its Admin starts. */
// separate-writes: outside-system — begin_werkflow_checkout claims the attempt before Stripe creates the session, and finish_werkflow_checkout stores that session after; a subscription read again at Stripe is recorded on its own, as its signal would record it.
export async function startSubscriptionCheckout(organizationId: string): Promise<StartCheckoutResult> {
  const parsedOrganizationId = uuidSchema.safeParse(organizationId);
  if (!parsedOrganizationId.success) return { success: false, error: 'not_a_member' };
  const caller = await resolveActionContextFor(parsedOrganizationId.data);
  if (!caller.success) return caller;
  const { userId, orgId, role } = caller.context;
  if (!canAdminister(role)) return { success: false, error: 'not_authorized' };

  const user = await getAuthenticatedUser();
  const membership = (await getCachedMemberships(userId)).find((entry) => entry.orgId === orgId);
  const outcome = await openCheckout({
    organizationId: orgId,
    userId,
    email: user?.email ?? null,
    name: membership?.name ?? null,
    linked: true,
  });
  return outcome.ok ? { success: true, checkoutUrl: outcome.url } : { success: false, error: outcome.code };
}
