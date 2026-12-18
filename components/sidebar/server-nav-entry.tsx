'use client';

import { createContext, useContext } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import type { NavGroupName } from './sidebar-nav-items';

/**
 * A sidebar entry the server renders, shown below „Aufgaben“ in the member's organizations in
 * `organizationIds` only. The layout passes it only when one exists, so no other member's start-up
 * carries its label, icon or route.
 */
export type ServerNavEntry = {
  href: string;
  label: string;
  group: NavGroupName;
  icon: React.ReactNode;
  organizationIds: readonly string[];
};

export const ServerNavEntryContext = createContext<ServerNavEntry | undefined>(undefined);

/** The server's sidebar entry where the active organization shows it, else null. */
export function useShownServerNavEntry(): ServerNavEntry | null {
  const { activeOrg } = useOrganization();
  const serverEntry = useContext(ServerNavEntryContext);
  return serverEntry && activeOrg && serverEntry.organizationIds.includes(activeOrg.orgId)
    ? serverEntry
    : null;
}
