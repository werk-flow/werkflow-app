import { AccountingHandoverFixture } from './accounting-handover-fixture';
import { OrganizationExportSection } from '@/components/settings/organization-export/organization-export-section';
import { OrganizationExportSkeleton } from '@/components/loading-states/organization-export-skeleton';
import { KnowledgeFixture } from './knowledge-fixture';
import { PersonnelSettings } from '@/components/settings/personnel-settings';
import { PersonnelSettingsSkeleton } from '@/components/loading-states/personnel-settings-skeleton';
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { AccountingMonthFixture } from './accounting-month-fixture';
import { MaintenanceContractFixture } from './maintenance-contract-boundaries';
import { AccountSecuritySettings } from '@/components/settings/account-security-settings';
import { AccountSecuritySkeleton } from '@/components/loading-states/account-security-skeleton';
import type { EmailChangeWizardState } from '@/lib/settings/email-change.types';
import { emailChangeState } from './email-change-service-boundaries';
import { AccountingSettings } from '@/components/settings/accounting-settings';
import { AccountingSettingsSkeleton } from '@/components/loading-states/accounting-settings-skeleton';
import { accountingForm, invoiceCases } from '@/lib/settings/accounting';
import { Activity, useEffect, useReducer, useState, type ReactElement } from 'react';
import { TimeSettings } from '@/components/settings/time-settings';
import { TimeSettingsSkeleton } from '@/components/loading-states/time-settings-skeleton';
import { InvoiceSettingsPage } from '@/components/settings/invoice-settings';
import { InvoiceSettingsSkeleton } from '@/components/loading-states/invoice-settings-skeleton';
import { JobPreferences } from '@/components/settings/job-preferences';
import { DocumentSettings } from '@/components/settings/document-settings';
import { OrganizationSettings } from '@/components/settings/organization-settings-form';
import { ProfileSettings } from '@/components/settings/profile-settings-form';
import { SettingsFrame } from '@/components/settings/settings-frame';
import { SettingsLoadError } from '@/components/settings/settings-load-error';
import { FileInput } from '@/components/ui/file-input';
import { Input } from '@/components/ui/input';
import { UserProfileProvider } from '@/components/user/user-profile-context';
import { getSettingsRoute } from '@/lib/settings/sections';
import { OrganizationProvider, useOrganization } from '@/components/organization/organization-context';
import { AuftraegePageSkeleton } from '@/components/loading-states/auftraege-page-skeleton';
import {
  EinstellungenContentSkeleton,
  EinstellungenPageSkeleton,
} from '@/components/loading-states/einstellungen-page-skeleton';
import { JobPreferencesSkeleton } from '@/components/loading-states/job-preferences-skeleton';
import { DocumentSettingsSkeleton } from '@/components/loading-states/document-settings-skeleton';
import { OrganizationSettingsSkeleton } from '@/components/loading-states/organization-settings-skeleton';
import { ProfileSettingsSkeleton } from '@/components/loading-states/profile-settings-skeleton';
import { aiNavEntry } from '@/components/sidebar/ai-nav-entry';
import { automationsNavEntry } from '@/components/sidebar/automations-nav-entry';
import { AppShell } from '@/components/sidebar/app-shell';
import { AppShellSkeleton } from '@/components/sidebar/app-shell-skeleton';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { OpenDialogProvider } from '@/components/ui/open-dialog-context';
import { EMPTY_COMPANY_PROFILE_DETAILS } from '@/lib/company-profile/profile';
import type { OrganizationDeletionScope, OrganizationRetentionRefusal } from '@/lib/org/types';
import type { OrgRole } from '@/lib/roles';
import { ContractPathname, usePathname } from './service-boundaries';

declare global {
  interface Window {
    /** The role whose sidebar the fit contract renders. */
    sidebarFitRole: OrgRole;
    accountMail?: 'verify_current' | 'verify_new' | 'failed';
    readAccountMail?: (result: Partial<EmailChangeWizardState> | null) => void;
    refreshAccounting: (result?: 'failed') => void;
    accountingState?: 'saved' | 'failed' | 'empty' | 'loading';
    sidebarTasksOpen?: boolean;
    sidebarSettings?: 'section' | 'loading';
    /** After a navigation, a page with its own frame shows its loading file until the spec calls this. */
    sidebarSettingsLoaded?: () => void;
    /** The membership read of the settings failed. */
    sidebarSettingsFailed?: boolean;
    /** Refreshes the organization page with a failed read of its organization, or with one that worked again. */
    failOrganizationRead?: (failed: boolean) => void;
    /** Refreshes the organization page with a deletion scope that these records now refuse. */
    retainOrganization?: (refusals: OrganizationRetentionRefusal[]) => void;
    /** How many page titles each commit of a navigation left in view. */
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

/** `pages` are the mounted settings pages, the last visited one first; `current` is where the person is. */
type SettingsVisit = { pages: string[]; current: string; loading: boolean };

/** Like the router: what the person leaves is hidden and stays mounted, a page they open anew loads first. */
function visitSettings(visit: SettingsVisit, current: string | 'loaded'): SettingsVisit {
  if (current === 'loaded') return { ...visit, loading: false };
  if (!current.startsWith('/einstellungen/')) return { ...visit, current };
  const others = visit.pages.filter((page) => page !== current);
  return { pages: [current, ...others], current, loading: others.length === visit.pages.length };
}

// Next's link boundary renders anchors. Let the browser own Back and update the
// fixture on the same history changes the router would publish.
function SettingsFixture() {
  const [visit, navigate] = useReducer(visitSettings, {
    pages: [window.location.pathname],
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
  const inSettings = visit.current === visit.pages[0];
  if (window.sidebarSettings === 'loading')
    return (
      <UserProfileProvider initialProfile={PROFILE}>
        <EinstellungenPageSkeleton />
      </UserProfileProvider>
    );
  return (
    <UserProfileProvider initialProfile={PROFILE}>
      <ContractPathname value={visit.current}>
        <Activity mode={inSettings ? 'visible' : 'hidden'}>
          <SettingsFrame>
            {visit.pages.map((path, index) => (
              <Activity key={path} mode={index === 0 ? 'visible' : 'hidden'}>
                <SettingsRoute path={path} loading={index === 0 && visit.loading} />
              </Activity>
            ))}
          </SettingsFrame>
          <RenderedPath />
        </Activity>
        {!inSettings && <h1>Aufträge</h1>}
      </ContractPathname>
    </UserProfileProvider>
  );
}

/** The path the settings last rendered with: React renders a hidden part later than the visible page. */
function RenderedPath(): ReactElement {
  return <output hidden>{usePathname()}</output>;
}

function AccountingFixture() {
  const [read, setRead] = useState<'failed' | 'refreshed'>();
  const refreshed = read === 'refreshed';
  useEffect(() => {
    window.refreshAccounting = (result) => setRead(result ?? 'refreshed');
  }, []);
  if (!refreshed && window.accountingState === 'loading') return <AccountingSettingsSkeleton />;
  const empty = window.accountingState === 'empty';
  const mapping = accountingForm({
    version: empty ? 0 : refreshed ? 3 : 2,
    saved_at: empty ? null : '2026-12-15T12:00:00Z',
    saved_by_name: empty ? null : refreshed ? 'Jan Muster' : 'Mara Muster',
    settings: empty
      ? null
      : {
          adviser_number: 1234567,
          client_number: 10815,
          chart: 'SKR03',
          reversal_style: 'general_reversal',
          account_length: 4,
          fiscal_year_start_month: 1,
          customer_invoices_from: '2026-09-01',
        },
    accounts: empty
      ? []
      : [refreshed ? '4400' : '8400', '8300', '8290', '1718', '', refreshed ? '4321' : '', '1718'].flatMap(
          (account_number, i) =>
            account_number ? [{ ...invoiceCases[i], account_number, tax_key: null }] : [],
        ),
    invoice_cases: empty ? [] : [invoiceCases[4]],
  });
  return (
    <RealtimeProvider>
      <AccountingSettings
        organizationId={ORGANIZATION}
        mapping={(read ?? window.accountingState) === 'failed' ? null : mapping}
      />
    </RealtimeProvider>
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
  const [deletionScope, setDeletionScope] = useState(DELETION_SCOPE);
  useEffect(() => {
    window.retainOrganization = (retentionRefusals) =>
      setDeletionScope({ ...DELETION_SCOPE, retentionRefusals });
    window.failOrganizationRead = (failed) => setOrganization(failed ? null : { ...ORGANIZATION_READ });
  }, []);
  const isAdmin = window.sidebarFitRole === 'admin';
  return (
    <OrganizationSettings
      organizationId={ORGANIZATION}
      role={window.sidebarFitRole}
      organization={organization}
      deletionScope={isAdmin ? deletionScope : null}
      aiSwitch={isAdmin ? { released: true, enabled: true, revision: 1 } : null}
      aiMemoryHref="/einstellungen/organisation/ki-wissen"
    />
  );
}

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

function AccountRoute() {
  const [failed, fail] = useState(window.accountMail === 'failed');
  const [mail, setMail] = useState(() =>
    emailChangeState(window.accountMail === 'failed' ? 'idle' : (window.accountMail ?? 'idle')),
  );
  useEffect(() => {
    window.readAccountMail = (result) => {
      fail(result === null);
      if (result)
        setMail((previous) =>
          result.step === 'idle' ? emailChangeState('idle') : { ...previous, ...result },
        );
    };
  }, []);
  return (
    <AccountSecuritySettings
      initialEmailChangeState={failed ? null : mail}
      accountDeletion={{
        organizationId: ORGANIZATION,
        organizationName: 'Musterbetrieb Haustechnik GmbH',
        state:
          window.sidebarFitRole === 'admin'
            ? { kind: 'admin', organizationDeletable: true }
            : { kind: 'member', requestedAt: null },
      }}
    />
  );
}

/** What the router puts into the area's layout: the route's loading file, then its page. */
function SettingsRoute({ path, loading }: { path: string; loading: boolean }): ReactElement {
  const { section, ownsFrame, knowledge } = getSettingsRoute(path);
  if (path === '/einstellungen') return <EinstellungenContentSkeleton />;
  if (window.sidebarSettingsFailed) return <SettingsLoadError />;
  if (ownsFrame && section.slug === 'konto-sicherheit')
    return loading ? <AccountSecuritySkeleton /> : <AccountRoute />;
  if (section.slug === 'buchhaltung') return loading ? <AccountingSettingsSkeleton /> : <AccountingFixture />;
  if (knowledge) return <KnowledgeFixture organizationId={ORGANIZATION} loading={loading} />;
  if (ownsFrame && section.slug === 'organisation')
    return loading ? <OrganizationSettingsSkeleton /> : <OrganizationRoute />;
  if (ownsFrame && section.slug === 'datenexport')
    return loading ? (
      <OrganizationExportSkeleton />
    ) : (
      <OrganizationExportSection organizationId={ORGANIZATION} exports={[]} />
    );
  if (ownsFrame && section.slug === 'mitarbeiter')
    return loading ? <PersonnelSettingsSkeleton /> : <PersonnelRoute />;
  if (ownsFrame && section.slug === 'profil')
    return loading ? <ProfileSettingsSkeleton /> : <ProfileSettings />;
  if (ownsFrame && section.slug === 'rechnungen') return loading ? <InvoiceSettingsSkeleton /> : INVOICES;
  if (ownsFrame && section.slug === 'zeiterfassung')
    return loading ? <TimeSettingsSkeleton /> : <TimeRoute />;
  if (ownsFrame && section.slug === 'dokumente') return loading ? <DocumentSettingsSkeleton /> : DOCUMENTS;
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
      <Input aria-label="Vorname" />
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
            {window.handoverView ? (
              <AccountingHandoverFixture />
            ) : window.monthView ? (
              <AccountingMonthFixture />
            ) : window.maintenanceContract ? (
              <MaintenanceContractFixture world={window.maintenanceContract} />
            ) : window.sidebarSettings ? (
              <SettingsFixture />
            ) : (
              <h1>Komponentenverträge</h1>
            )}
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
