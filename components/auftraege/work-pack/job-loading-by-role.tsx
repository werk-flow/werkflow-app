'use client';

import type { ReactNode } from 'react';
import { useOrganization } from '@/components/organization/organization-context';

/** Both skeletons are server markup. Choosing one needs only the shell's current role. */
export function JobLoadingByRole({ office, field }: { office: ReactNode; field: ReactNode }) {
  return useOrganization().activeOrg?.role === 'employee' ? field : office;
}
