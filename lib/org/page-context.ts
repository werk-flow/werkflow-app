import type { User } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { getCachedMemberships, getUserWithMemberships } from '@/lib/data/cached';
import { CURRENT_ORG_COOKIE, selectActiveMembership } from '@/lib/org/action-context';
import type { UserOrg } from '@/lib/org/types';

/** The signed-in caller of a page and the membership the page renders for. */
export type PageMembership = {
  user: User;
  /** The active membership with its role; null when the caller belongs to no current organization. */
  membership: UserOrg | null;
};

/**
 * The page-side twin of `resolveActionContext`: the verified user and the
 * active membership, with the role from the same membership read. A page
 * without a session redirects to the login; the page decides what a caller
 * without an organization or with the wrong role sees.
 */
export async function resolvePageMembership(): Promise<PageMembership> {
  const [caller, cookieStore] = await Promise.all([getUserWithMemberships(), cookies()]);
  if (!caller) redirect('/login');
  const memberships = await getCachedMemberships(caller.user.id, caller);
  return {
    user: caller.user,
    membership: selectActiveMembership(memberships, cookieStore.get(CURRENT_ORG_COOKIE)?.value),
  };
}
