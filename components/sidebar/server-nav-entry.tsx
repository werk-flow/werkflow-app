'use client';

import { createContext, useContext } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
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
  /** Admin and Büro only: a role that changes while the app is open takes the entry away at once. */
  officeOnly?: true;
};

export const ServerNavEntryContext = createContext<readonly ServerNavEntry[]>([]);

/** The server's sidebar entries the active organization shows, in the order the layout names them. */
export function useShownServerNavEntries(): ServerNavEntry[] {
  const { activeOrg } = useOrganization();
  const entries = useContext(ServerNavEntryContext);
  if (!activeOrg) return [];
  const office = canDoOfficeWork(activeOrg.role);
  return entries.filter(
    (entry) => entry.organizationIds.includes(activeOrg.orgId) && (office || !entry.officeOnly),
  );
}
