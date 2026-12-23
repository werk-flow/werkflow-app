'use client';

import type { ReactNode } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import { skeletonProps } from '@/components/ui/skeleton';
import { roleNameOf, type RoleNamedHref } from '@/lib/ui/nav-names';

/** A page's title where it repeats the navigation's name for the member's role. */
export function RoleName({ href }: { href: RoleNamedHref }): ReactNode {
  const { activeOrg } = useOrganization();
  return roleNameOf(href, activeOrg?.role) ?? <span {...skeletonProps('block h-5 w-24')} />;
}
