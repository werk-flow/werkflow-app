import { cache } from 'react';
import { redirect } from 'next/navigation';

import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { resolvePageMembership } from '@/lib/org/page-context';

// The header and the page can render independently. Share the role check only within this request.
export const requireTemplateOrganization = cache(async () => {
  const { membership } = await resolvePageMembership();
  if (!membership) redirect('/login');
  if (!canDoOfficeWork(membership.role)) redirect('/dashboard');
  return membership.orgId;
});
