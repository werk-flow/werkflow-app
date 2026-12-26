import { Workflow } from 'lucide-react';

import type { ServerNavEntry } from './server-nav-entry';

/**
 * The sidebar entry „Automationen“ for the released organizations where the member is Admin or Büro. The
 * app layout renders it on the server, so nobody else's start-up loads its label, icon or route.
 */
export function automationsNavEntry(organizationIds: readonly string[]): ServerNavEntry {
  return {
    href: '/automationen',
    label: 'Automationen',
    group: 'Start',
    icon: <Workflow className="size-4.5" />,
    organizationIds,
    officeOnly: true,
  };
}
