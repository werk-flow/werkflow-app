import { useEffect, useReducer, type ReactElement } from 'react';
import { SettingsFrame } from '@/components/settings/settings-frame';
import { SettingsNav, SettingsNavColumn } from '@/components/settings/settings-nav';
import { FormGroupsLayout, FormPair } from '@/components/shared/form-layout';
import { PageShell } from '@/components/shared/page-shell';
import { Field } from '@/components/ui/field';
import { FileInput } from '@/components/ui/file-input';
import { Input } from '@/components/ui/input';
import { UserProfileProvider } from '@/components/user/user-profile-context';
import { getSettingsNavigation } from '@/lib/settings/sections';
import { OrganizationProvider, useOrganization } from '@/components/organization/organization-context';
import { AuftraegePageSkeleton } from '@/components/loading-states/auftraege-page-skeleton';
import { EinstellungenPageSkeleton } from '@/components/loading-states/einstellungen-page-skeleton';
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
    sidebarSettings?: 'section' | 'form' | 'loading';
    /** Shows the jobs page's loading screen in the page column. */
    sidebarJobsLoading?: boolean;
    /** The person's role in a second organization, with a button that switches there. */
    sidebarOtherRole?: OrgRole;
  }
}

// Match the organization the harness gives the attention count provider.
const ORGANIZATION = 'org-a';
const OTHER_ORGANIZATION = 'org-b';
const PROFILE = {
  id: '00000000-0000-4000-8000-0000000000c1',
  firstName: 'Mara',
  lastName: 'Muster',
  email: 'mara@example.com',
  avatarPath: null,
  avatarUrl: null,
};

// Next's link boundary renders anchors. Let the browser own Back and update the
// fixture on the same history changes the router would publish.
function SettingsFixture() {
  const [, navigate] = useReducer((version: number) => version + 1, 0);
  useEffect(() => {
    function follow(event: MouseEvent) {
      const link = event.target instanceof Element && event.target.closest('a');
      if (!link || !link.pathname.startsWith('/einstellungen/')) return;
      event.preventDefault();
      history.pushState(null, '', link.href);
      navigate();
    }
    const back = () => navigate();
    document.addEventListener('click', follow);
    window.addEventListener('popstate', back);
    return () => {
      document.removeEventListener('click', follow);
      window.removeEventListener('popstate', back);
    };
  }, []);
  if (window.sidebarSettings === 'loading')
    return (
      <UserProfileProvider initialProfile={PROFILE}>
        <EinstellungenPageSkeleton />
      </UserProfileProvider>
    );
  if (window.sidebarSettings === 'section')
    return (
      <SettingsFrame>
        <div style={{ height: 1600 }} />
        <FileInput buttonLabel="Datei auswählen" fileName={null} onSelect={() => undefined} />
      </SettingsFrame>
    );

  const nav = getSettingsNavigation(window.sidebarFitRole);
  return (
    <PageShell rail={<SettingsNavColumn {...nav} />}>
      <FormGroupsLayout
        header={{ title: 'Profil', description: 'Persönliche Einstellungen', nav: <SettingsNav {...nav} /> }}
        primary="name"
        groups={[
          {
            id: 'name',
            title: 'Persönliche Angaben',
            state: {
              kind: 'ready',
              sections: [
                {
                  fields: (
                    <FormPair>
                      <Field label="Vorname" density="form">
                        <Input defaultValue="Mara" />
                      </Field>
                      <Field label="Nachname" density="form">
                        <Input defaultValue="Muster" />
                      </Field>
                    </FormPair>
                  ),
                },
              ],
              submit: { label: 'Speichern', pending: false },
              onSubmit: () => undefined,
            },
          },
        ]}
      />
    </PageShell>
  );
}

function SwitchButton(): ReactElement {
  const { setActiveOrg } = useOrganization();
  return (
    <Button size="nav" onClick={() => void setActiveOrg(OTHER_ORGANIZATION)}>
      Organisation wechseln
    </Button>
  );
}

/**
 * The real app shell of one member, with the most a sidebar shows: the entries of WerkFlow KI and
 * „Automationen“ of a released organization, which the shell itself keeps from a field worker. The page column holds only the fixture heading.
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
            {window.sidebarSettings ? <SettingsFixture /> : <h1>Komponentenverträge</h1>}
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
