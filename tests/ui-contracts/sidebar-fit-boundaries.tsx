import { Activity, useEffect, useReducer, type ReactElement } from 'react';
import { JobPreferences } from '@/components/settings/job-preferences';
import { SettingsFrame } from '@/components/settings/settings-frame';
import { SettingsLoadError } from '@/components/settings/settings-load-error';
import { SettingsNav, SettingsNavColumn } from '@/components/settings/settings-nav';
import { FormGroupsLayout, FormPair } from '@/components/shared/form-layout';
import { PageShell } from '@/components/shared/page-shell';
import { Field } from '@/components/ui/field';
import { FileInput } from '@/components/ui/file-input';
import { Input } from '@/components/ui/input';
import { UserProfileProvider } from '@/components/user/user-profile-context';
import { getSettingsNavigation, getSettingsRoute } from '@/lib/settings/sections';
import { OrganizationProvider, useOrganization } from '@/components/organization/organization-context';
import { AuftraegePageSkeleton } from '@/components/loading-states/auftraege-page-skeleton';
import { EinstellungenPageSkeleton } from '@/components/loading-states/einstellungen-page-skeleton';
import { JobPreferencesSkeleton } from '@/components/loading-states/job-preferences-skeleton';
import { aiNavEntry } from '@/components/sidebar/ai-nav-entry';
import { AppShell } from '@/components/sidebar/app-shell';
import { AppShellSkeleton } from '@/components/sidebar/app-shell-skeleton';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { OpenDialogProvider } from '@/components/ui/open-dialog-context';
import type { OrgRole } from '@/lib/roles';
import { ContractPathname, usePathname } from './service-boundaries';

declare global {
  interface Window {
    /** The role whose sidebar the fit contract renders. */
    sidebarFitRole: OrgRole;
    sidebarTasksOpen?: boolean;
    sidebarSettings?: 'section' | 'form' | 'loading';
    /** After a navigation, a page with its own frame shows its loading file until the spec calls this. */
    sidebarSettingsLoaded?: () => void;
    /** The membership read of the settings failed. */
    sidebarSettingsFailed?: boolean;
    /** How many page titles each commit of a navigation left on the page. */
    settingsTitleCounts?: number[];
    /** Every page title the settings showed since the page load. */
    settingsTitles?: Set<string | null>;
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

/** `path` is the settings page that is mounted, `current` where the person is. */
type SettingsVisit = { path: string; current: string; loading: boolean };

/** Like the router: another area hides the settings and keeps them mounted, another settings page loads first. */
function visitSettings(visit: SettingsVisit, current: string | 'loaded'): SettingsVisit {
  if (current === 'loaded') return { ...visit, loading: false };
  const returns = visit.current !== visit.path && current === visit.path;
  if (returns || !current.startsWith('/einstellungen/')) return { ...visit, current };
  return { path: current, current, loading: true };
}

// Next's link boundary renders anchors. Let the browser own Back and update the
// fixture on the same history changes the router would publish.
function SettingsFixture() {
  const [visit, navigate] = useReducer(visitSettings, {
    path: window.location.pathname,
    current: window.location.pathname,
    loading: false,
  });
  useEffect(() => {
    window.sidebarSettingsLoaded = () => navigate('loaded');
  }, []);
  useEffect(() => {
    function follow(event: MouseEvent) {
      const link = event.target instanceof Element && event.target.closest('a');
      if (!link || !/^\/(einstellungen\/|auftraege$)/.test(link.pathname)) return;
      event.preventDefault();
      history.pushState(null, '', link.href);
      navigate(link.pathname);
    }
    const back = () => navigate(window.location.pathname);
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
      <UserProfileProvider initialProfile={PROFILE}>
        <ContractPathname value={visit.current}>
          <Activity mode={visit.current === visit.path ? 'visible' : 'hidden'}>
            <SettingsFrame>
              <SettingsRoute path={visit.path} loading={visit.loading} />
            </SettingsFrame>
            <RenderedPath />
          </Activity>
          {visit.current !== visit.path && <h1>Aufträge</h1>}
        </ContractPathname>
      </UserProfileProvider>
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

/** The path the settings last rendered with: React renders a hidden part later than the visible page. */
function RenderedPath(): ReactElement {
  return <output hidden>{usePathname()}</output>;
}

/** What the router puts into the area's layout: the route's loading file, then its page. */
function SettingsRoute({ path, loading }: { path: string; loading: boolean }): ReactElement {
  const { section, ownsFrame } = getSettingsRoute(path);
  if (window.sidebarSettingsFailed) return <SettingsLoadError />;
  if (ownsFrame && loading) return <JobPreferencesSkeleton />;
  if (section.slug === 'auftraege-projekte')
    return (
      <JobPreferences
        organizationId={ORGANIZATION}
        organizationName="Musterbetrieb Haustechnik GmbH"
        columns={['nr', 'bezeichnung']}
        lookahead={window.sidebarFitRole === 'admin' ? { days: 14 } : null}
      />
    );
  return (
    <>
      <div style={{ height: 1600 }} />
      <FileInput buttonLabel="Datei auswählen" fileName={null} onSelect={() => undefined} />
    </>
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
            serverNavEntry={aiNavEntry([ORGANIZATION])}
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
