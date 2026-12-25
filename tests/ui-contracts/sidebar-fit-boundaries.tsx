import type { ReactElement } from 'react';
import { OrganizationProvider, useOrganization } from '@/components/organization/organization-context';
import { AuftraegePageSkeleton } from '@/components/loading-states/auftraege-page-skeleton';
import { aiNavEntry } from '@/components/sidebar/ai-nav-entry';
import { automationsNavEntry } from '@/components/sidebar/automations-nav-entry';
import { AppShell } from '@/components/sidebar/app-shell';
import { AppShellSkeleton } from '@/components/sidebar/app-shell-skeleton';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { OpenDialogProvider } from '@/components/ui/open-dialog-context';
import type { OrgRole } from '@/lib/roles';

declare global {
  interface Window {
    /** The role whose sidebar the fit contract renders. */
    sidebarFitRole: OrgRole;
    sidebarTasksOpen?: boolean;
    /** Shows the jobs page's loading screen in the page column. */
    sidebarJobsLoading?: boolean;
    /** The person's role in a second organization, with a button that switches there. */
    sidebarOtherRole?: OrgRole;
  }
}

// Match the organization the harness gives the attention count provider.
const ORGANIZATION = 'org-a';
const OTHER_ORGANIZATION = 'org-b';

function SwitchButton(): ReactElement {
  const { setActiveOrg } = useOrganization();
  return (
    <Button size="nav" onClick={() => void setActiveOrg(OTHER_ORGANIZATION)}>
      Organisation wechseln
    </Button>
  );
}

/**
 * The real app shell of one member, with the most a sidebar shows: the WerkFlow KI entry of a
 * released organization. The page column holds only the fixture heading.
 */
export function SidebarFitContractFixture(): ReactElement {
  return (
    <BannerProvider>
      <OrganizationProvider
        initialMemberships={[
          {
            orgId: ORGANIZATION,
            name: 'Musterbetrieb Haustechnik GmbH',
            uniqueCode: ORGANIZATION,
            role: window.sidebarFitRole,
            joinedAt: '2026-09-01T00:00:00Z',
          },
          ...(window.sidebarOtherRole
            ? [
                {
                  orgId: OTHER_ORGANIZATION,
                  name: 'Musterbetrieb Klima GmbH',
                  uniqueCode: OTHER_ORGANIZATION,
                  role: window.sidebarOtherRole,
                  joinedAt: '2026-09-01T00:00:00Z',
                },
              ]
            : []),
        ]}
        initialActiveOrgId={ORGANIZATION}
        initialActiveOrgCookieNeedsSync={false}
      >
        <OpenDialogProvider>
          <AppShell
            initialOrganizationId={ORGANIZATION}
            initialAttentionCounts={{
              actionableCount: window.sidebarTasksOpen ? 7 : 0,
              approvalsCount: 0,
              unreadNotificationCount: 0,
            }}
            serverNavEntries={[aiNavEntry([ORGANIZATION]), automationsNavEntry([ORGANIZATION])]}
          >
            <h1>Komponentenverträge</h1>
            {window.sidebarJobsLoading && <AuftraegePageSkeleton />}
            {window.sidebarOtherRole && <SwitchButton />}
          </AppShell>
        </OpenDialogProvider>
      </OrganizationProvider>
    </BannerProvider>
  );
}

/** The layout's static shell, the first frame of a page load before the member is known. */
export function AppShellSkeletonContractFixture(): ReactElement {
  return (
    <>
      <AppShellSkeleton />
      <h1 className="sr-only">Komponentenverträge</h1>
    </>
  );
}
