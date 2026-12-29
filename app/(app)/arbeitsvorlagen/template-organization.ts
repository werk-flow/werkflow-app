import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

import { getCachedMemberships, getCachedUser } from '@/lib/data/cached';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolveActiveOrgId } from '@/lib/org/cookies';

// The header and the page can render independently. Share the role check only within this request.
export const requireTemplateOrganization = cache(async () => {
  const [
    {
      data: { user },
    },
    cookieStore,
  ] = await Promise.all([getCachedUser(), cookies()]);
  if (!user) redirect('/login');
  const [activeOrgId, memberships] = await Promise.all([
    resolveActiveOrgId(cookieStore, user.id),
    getCachedMemberships(user.id),
  ]);
  if (!activeOrgId) redirect('/login');
  const currentUserRole = memberships.find((membership) => membership.orgId === activeOrgId)?.role;
  if (currentUserRole === undefined || !canDoOfficeWork(currentUserRole)) redirect('/dashboard');

  return activeOrgId;
});
