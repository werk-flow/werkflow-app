import { useEffect, useReducer, useState, type ReactElement } from 'react';
import { JobPreferences } from '@/components/settings/job-preferences';
import { DocumentSettings } from '@/components/settings/document-settings';
import { InvoiceSettingsPage } from '@/components/settings/invoice-settings';
import { OrganizationSettings } from '@/components/settings/organization-settings-form';
import { OrganizationExportSection } from '@/components/settings/organization-export/organization-export-section';
import { PersonnelSettings } from '@/components/settings/personnel-settings';
import { AreaPicker } from '@/components/settings/area-picker';
import { TimeSettings } from '@/components/settings/time-settings';
import { ProfileSettings } from '@/components/settings/profile-settings-form';
import { SettingsFrame } from '@/components/settings/settings-frame';
import { FileInput } from '@/components/ui/file-input';
import { UserProfileProvider } from '@/components/user/user-profile-context';
import { getSettingsRoute } from '@/lib/settings/sections';
import { OrganizationProvider, useOrganization } from '@/components/organization/organization-context';
import { AuftraegePageSkeleton } from '@/components/loading-states/auftraege-page-skeleton';
import { EinstellungenPageSkeleton } from '@/components/loading-states/einstellungen-page-skeleton';
import { JobPreferencesSkeleton } from '@/components/loading-states/job-preferences-skeleton';
import { DocumentSettingsSkeleton } from '@/components/loading-states/document-settings-skeleton';
import { InvoiceSettingsSkeleton } from '@/components/loading-states/invoice-settings-skeleton';
import { OrganizationExportSkeleton } from '@/components/loading-states/organization-export-skeleton';
import { OrganizationSettingsSkeleton } from '@/components/loading-states/organization-settings-skeleton';
import { TimeSettingsSkeleton } from '@/components/loading-states/time-settings-skeleton';
import { PersonnelSettingsSkeleton } from '@/components/loading-states/personnel-settings-skeleton';
import { ProfileSettingsSkeleton } from '@/components/loading-states/profile-settings-skeleton';
import { aiNavEntry } from '@/components/sidebar/ai-nav-entry';
import { AppShell } from '@/components/sidebar/app-shell';
import { AppShellSkeleton } from '@/components/sidebar/app-shell-skeleton';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { OpenDialogProvider } from '@/components/ui/open-dialog-context';
import { EMPTY_COMPANY_PROFILE_DETAILS } from '@/lib/company-profile/profile';
import type { OrganizationDeletionScope } from '@/lib/org/types';
import type { OrgRole } from '@/lib/roles';

declare global {
  interface Window {
    /** The role whose sidebar the fit contract renders. */
    sidebarFitRole: OrgRole;
    sidebarTasksOpen?: boolean;
    sidebarSettings?: 'section' | 'loading';
    /** After a navigation, a page with its own frame shows its loading file until the spec calls this. */
    sidebarSettingsLoaded?: () => void;
    /** Refreshes the organization page with a failed read of its organization, or with one that worked again. */
    failOrganizationRead?: (failed: boolean) => void;
    /** How many page titles each commit of a navigation left on the page. */
    settingsTitleCounts?: number[];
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
  const [version, navigate] = useReducer((version: number) => version + 1, 0);
  const [loaded, setLoaded] = useState(0);
  useEffect(() => {
    window.sidebarSettingsLoaded = () => setLoaded(version);
  }, [version]);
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
  return (
    <UserProfileProvider initialProfile={PROFILE}>
      <SettingsFrame>
        <SettingsRoute loading={loaded !== version} />
      </SettingsFrame>
    </UserProfileProvider>
  );
}

const ORGANIZATION_READ = {
  name: 'Musterbetrieb Haustechnik GmbH',
  uniqueCode: 'ABC234',
  createdAtLabel: '1. September 2026',
  memberCount: 12,
};
const DELETION_SCOPE: OrganizationDeletionScope = {
  members: 12,
  openInvites: 0,
  clients: 3,
  projects: 1,
  jobs: 5,
  employeeRecords: 2,
  documents: 4,
  retainedDocuments: 0,
  timeTrackedPeople: 0,
  closedPeriods: 0,
  payrollExports: 0,
  retentionRefusals: [],
};

function OrganizationRoute(): ReactElement {
  const [organization, setOrganization] = useState<typeof ORGANIZATION_READ | null>(ORGANIZATION_READ);
  useEffect(() => {
    window.failOrganizationRead = (failed) => setOrganization(failed ? null : { ...ORGANIZATION_READ });
  }, []);
  const isAdmin = window.sidebarFitRole === 'admin';
  return (
    <OrganizationSettings
      organizationId={ORGANIZATION}
      role={window.sidebarFitRole}
      organization={organization}
      deletionScope={isAdmin ? DELETION_SCOPE : null}
      aiSwitch={isAdmin ? { released: true, enabled: true, revision: 1 } : null}
      aiMemoryHref="/einstellungen/organisation/ki-wissen"
    />
  );
}

const DOCUMENTS = (
  <DocumentSettings
    organizationId={ORGANIZATION}
    profile={{
      version: 0,
      updatedAt: null,
      details: EMPTY_COMPANY_PROFILE_DETAILS,
      files: { logo: null, stationery_first: null, stationery_following: null },
    }}
  />
);

const INVOICES = (
  <InvoiceSettingsPage
    organizationId={ORGANIZATION}
    canEdit
    read={{
      version: 0,
      paymentDueDays: 14,
      discountDays: null,
      discountBasisPoints: null,
      releaseRequired: false,
      numbering: {
        numberYear: 2037,
        series: [],
        kinds: { rechnung: '', anzahlungsrechnung: '', abschlagsrechnung: '', schlussrechnung: '' },
      },
    }}
  />
);

function TimeRoute(): ReactElement {
  return (
    <TimeSettings
      organizationId={ORGANIZATION}
      role={window.sidebarFitRole}
      breakRule={{
        breakMode: 'manual',
        autoBreakThresholdMinutes: 360,
        autoBreakDurationMinutes: 30,
        secondStepEnabled: false,
        secondStepThresholdMinutes: 540,
        secondStepDurationMinutes: 45,
      }}
      standbyRule={null}
      standbyAllowance={null}
      holidayRegion="NW"
      closureDays={[]}
    />
  );
}

/** Without its responsibilities the page still has its frame, the templates and „Vorlage“. */
function PersonnelRoute(): ReactElement {
  return (
    <PersonnelSettings
      organizationId={ORGANIZATION}
      role={window.sidebarFitRole}
      templates={[]}
      responsibilities={null}
    />
  );
}

/** What the router puts into the area's layout: the route's loading file, then its page. */
function SettingsRoute({ loading }: { loading: boolean }): ReactElement {
  const { section, ownsFrame } = getSettingsRoute(window.location.pathname);
  if (ownsFrame && section.slug === 'organisation')
    return loading ? <OrganizationSettingsSkeleton picker={AreaPicker} /> : <OrganizationRoute />;
  if (ownsFrame && section.slug === 'profil')
    return loading ? <ProfileSettingsSkeleton picker={AreaPicker} /> : <ProfileSettings />;
  if (ownsFrame && section.slug === 'rechnungen')
    return loading ? <InvoiceSettingsSkeleton picker={AreaPicker} /> : INVOICES;
  if (ownsFrame && section.slug === 'zeiterfassung')
    return loading ? <TimeSettingsSkeleton picker={AreaPicker} /> : <TimeRoute />;
  if (ownsFrame && section.slug === 'mitarbeiter')
    return loading ? <PersonnelSettingsSkeleton picker={AreaPicker} /> : <PersonnelRoute />;
  if (ownsFrame && section.slug === 'datenexport')
    return loading ? (
      <OrganizationExportSkeleton picker={AreaPicker} />
    ) : (
      <OrganizationExportSection organizationId={ORGANIZATION} exports={[]} />
    );
  if (ownsFrame && section.slug === 'dokumente')
    return loading ? <DocumentSettingsSkeleton picker={AreaPicker} /> : DOCUMENTS;
  if (ownsFrame)
    return loading ? (
      <JobPreferencesSkeleton picker={AreaPicker} />
    ) : (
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
