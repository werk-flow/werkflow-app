import { PeriodRecordFixture } from './time-period-record-fixture';
import { TimeOverviewFixture, TimePeriodsFixture } from './time-overview-fixture';
// Hosts of the immediate-feedback contracts: each renders one real product
// surface over the isolated server state in the matching boundary module. A
// route refresh re-reads that state as new props, as a server render would.
import { RealtimeProvider } from '@/components/realtime/realtime-provider';
import { AreaNav } from '@/components/shared/area-nav';
import { OpenDialogProvider } from '@/components/ui/open-dialog-context';
import { startTransition, useEffect, useState } from 'react';
import { AnfragenContent } from '@/components/anfragen/anfragen-content';
import { KiMemory } from '@/components/ki/ki-memory';
import { RequestFactsCard } from '@/components/anfragen/request-facts-card';
import { WorkArtifactsSection } from '@/components/auftraege/artifacts/work-artifacts-section';
import { JobMaterialsSection } from '@/components/inventar/job-materials-section';
import { EntryDetailsDialog } from '@/components/kalender/entry-details-dialog';
import { MonthCellEntry } from '@/components/kalender/month-view/month-cell-entry';
import { useClientRelationSections } from '@/components/kunden/client-relation-sections';
import { AccountDeletionCard } from '@/components/settings/account-deletion-card';
import { AiSettings } from '@/components/settings/ai-settings-card';
import { standbyRuleGroup } from '@/components/settings/standby-rule-card';
import { FormGroupBody } from '@/components/shared/form-body';
import { OwnQualificationOverview } from '@/components/mitarbeiter/own-qualification-overview';
import {
  OwnQualificationRows,
  OwnQualificationRowsSkeleton,
} from '@/components/mitarbeiter/own-qualification-rows';
import { QualificationManagementSection } from '@/components/mitarbeiter/qualification-management-section';
import { MitarbeiterTabs } from '@/components/mitarbeiter/mitarbeiter-tabs';
import { MitarbeiterPageSkeleton } from '@/components/loading-states/mitarbeiter-page-skeleton';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import { memberStatusOf, type MemberStatus } from '@/lib/time-tracking/member-day';
import { TeamManagementSection } from '@/components/mitarbeiter/team-management-section';
import { EquipmentDetailContent } from '@/components/service/equipment-detail-content';
import { ServiceCaseEvidenceLink } from '@/components/service/service-case-evidence-link';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { ManualEntryButton } from '@/components/zeiterfassung/manual-entry-button';
import { PendingApprovals } from '@/components/zeiterfassung/pending-approvals';
import { TimeAccountList } from '@/components/zeiterfassung/time-account-list';
import { MissingTimeAccountsCard } from '@/components/zeiterfassung/time-account-opening-form';
import { AreaForm } from '@/components/shared/area-form';
import { PageBody } from '@/components/shared/page-shell';
import { TimeAccountSettingsPlaceholder } from '@/components/loading-states/time-account-settings-skeleton';
import { SETTINGS_DESCRIPTION } from '@/components/zeiterfassung/time-account-settings-copy';
import { describePolicyVersions } from '@/lib/time-accounts/policy-versions';
import { ContractPathname } from './service-boundaries';
import { holdWrite } from './held-write-boundary';
import { TimeAccountSettingsContent } from '@/components/zeiterfassung/time-account-settings';
import { payrollCodesByKey } from '@/lib/time-accounts/payroll-mapping';
import { TimeAreaFrame, TimeAreaTabs } from '@/components/zeiterfassung/time-area-frame';
import {
  EmployeeTimePolicyAssignments,
  PendingTimeAccountAdjustments,
} from '@/components/zeiterfassung/time-account-settings-sections';
import { TimeCorrectionRequests } from '@/components/zeiterfassung/time-correction-requests';
import { CorrectionTimelineFields } from '@/components/zeiterfassung/time-correction-dialog-timeline';
import { useCorrectionTimeline } from '@/components/zeiterfassung/time-correction-dialog-timeline-state';
import {
  parseRequestListQuery,
  type RequestListEntry,
  type RequestStatusFilter,
} from '@/lib/requests/list-page';
import type { ClientRequest } from '@/lib/requests/types';
import type { OwnQualificationProfile } from '@/lib/qualifications/types';
import type { ServiceCaseDetail } from '@/lib/service-cases/types';
import { NO_RECORDED_VISIT } from '@/lib/work-artifacts/types';
import type { TimeAccountSettingsData } from '@/lib/time-accounts/queries';
import type { StandbyRuleSettings } from '@/lib/time-tracking/standby-rule-read';
import { createSessionFromCalendarBlock } from '@/lib/time-tracking/calendar-blocks';
import type { WorkSession } from '@/lib/time-tracking/types';
import { monthCellItemsByDate } from '@/lib/calendar/month-cell-items';
import type { CalendarSurfaceActions } from '@/components/kalender/board/types';
import { CLOCK_USER_ID } from './clock-state-fixture';
import { clientRelationContractId } from './client-relation-boundaries';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';
import { useSearchParams } from './list-navigation-service-boundaries';
import { materialContractItem, materialContractLocation } from './material-boundaries';
import { OnCallDialogsHost, OnCallWeekHost } from './on-call-boundaries';
import { readServiceEvidenceContract, serviceEvidenceOptions } from './service-evidence-boundaries';
import { calendarWorkBlock, type RecordedWorkBlock } from './time-approval-boundaries';
import { approvedCustomerReport, CONTRACT_REPORT } from './work-artifact-boundaries';

const FEEDBACK_FIXTURES = [
  'correction-history',
  'time-approvals',
  'time-approval-echo',
  'entry-details',
  'manual-entry',
  'material-plan',
  'material-cancelled-project',
  'material-use',
  'material-use-off-page',
  'request-list',
  'client-relations',
  'directory',
  'team-qualifications',
  'own-qualifications',
  'own-qualifications-unlinked',
  'own-qualifications-columns',
  'service-evidence-link',
  'on-call-dialogs',
  'on-call-week',
  'equipment-actions',
  'period-record',
  'period-record-loading',
  'period-record-admin',
  'period-record-office',
  'period-record-approver',
  'period-record-ready',
  'period-record-reclosed',
  'period-record-open-office',
  'period-record-open-approver',
  'period-list',
  'period-list-loading',
  'period-list-approver',
  'own-account',
  'time-account-list',
  'time-account-list-buero',
  'time-account-bulk-opening',
  'time-account-no-employees',
  'time-account-approvals',
  'time-account-individual-rule',
  'time-rules-admin',
  'time-rules-loading',
  'time-rules-buero',
  'work-artifact-report',
  'correction-timeline',
  'work-artifact-customer-decision',
  'account-deletion',
  'ai-settings',
  'ki-memory',
  'time-standby-rule-admin',
  'time-standby-rule-buero',
] as const;
export type FeedbackFixtureName = (typeof FEEDBACK_FIXTURES)[number];

export function isFeedbackFixture(name: string): name is FeedbackFixtureName {
  return FEEDBACK_FIXTURES.some((fixture) => fixture === name);
}

/** Route props over the boundary state; a router refresh reads them again. */
function useRouteProps<Props>(read: () => Props): Props {
  const [props, setProps] = useState(read);
  useEffect(() => {
    const reread = (): void => setProps(read());
    window.addEventListener(ROUTE_REFRESH_EVENT, reread);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, reread);
  }, [read]);
  return props;
}

const readMaterialLines = () => structuredClone(window.uiContractMaterial.lines);
const readWorkBlock = () => structuredClone(window.uiContractWorkBlock);
const readClientRelations = () =>
  window.uiContractClientRelationsReadFails ? null : structuredClone(window.uiContractClientRelations);
// Not cloned: a read that returns the same roles keeps their identity, as a
// refresh with unchanged server props does.
const readClientSiteRoles = () => window.uiContractClientSiteRoles;
const readQualifications = () => structuredClone(window.uiContractQualifications);
const readTimeAccounts = () => structuredClone(window.uiContractTimeAccounts);
const readAccountDeletion = () => structuredClone(window.uiContractAccountDeletion);
const readAiSwitch = () => structuredClone(window.uiContractAiSwitch);
const readMemory = () => (window.uiContractMemoryReadFails ? null : structuredClone(window.uiContractMemory));

function AiSettingsHost(): React.JSX.Element {
  const state = useRouteProps(readAiSwitch);
  return (
    <BannerProvider>
      <AiSettings organizationId="00000000-0000-4000-8000-0000000000a1" state={state} />
    </BannerProvider>
  );
}

function AccountDeletionHost(): React.JSX.Element {
  const state = useRouteProps(readAccountDeletion);
  return (
    <BannerProvider>
      <AccountDeletionCard
        organizationId="00000000-0000-4000-8000-0000000000a1"
        organizationName="Haustechnik Krämer GmbH"
        state={state}
      />
    </BannerProvider>
  );
}

function KiMemoryHost(): React.JSX.Element {
  const note = useRouteProps(readMemory);
  return <KiMemory organizationId="00000000-0000-4000-8000-0000000000a1" note={note} />;
}

const STANDBY_RULE_ORGANIZATION = '00000000-0000-4000-8000-0000000000a1';

/** A rule switched off from December, after the carried-over rule that counted standby. */
const STANDBY_RULE: StandbyRuleSettings = {
  lines: [
    {
      id: 'switch',
      effectiveFrom: '2026-12-01',
      countsAsWorkingTime: false,
      previousCountsAsWorkingTime: true,
      carriedOver: false,
      recordedByName: 'Anna Admin',
      recordedAt: '2026-11-28T09:30:00.000Z',
    },
    {
      id: 'carried-over',
      effectiveFrom: '1970-01-01',
      countsAsWorkingTime: true,
      previousCountsAsWorkingTime: null,
      carriedOver: true,
      recordedByName: null,
      recordedAt: '2026-11-01T06:00:00.000Z',
    },
  ],
  ruleCount: 2,
  countsToday: false,
  zeitkontoFollowsRule: true,
  today: '2026-12-03',
};

function TimeAccountListHost({ isAdmin }: { isAdmin: boolean }): React.JSX.Element {
  const accounts = useRouteProps(readTimeAccounts);
  return (
    <TimeAccountList
      accounts={accounts}
      today="2026-11-02"
      suggestedStartDate="2026-09-01"
      isAdmin={isAdmin}
    />
  );
}

const readPendingAdjustments = () => structuredClone(window.uiContractPendingAdjustments);

function TimeAccountApprovalsHost(): React.JSX.Element {
  return <PendingTimeAccountAdjustments pendingAdjustments={useRouteProps(readPendingAdjustments)} />;
}

/** The organization's rule and one exception, so each person's row has a single rule button. */
const versions = describePolicyVersions([{ version: 1, effective_from: '2026-09-01' }], '2026-11-02');
const ONE_EXCEPTION_RULE: TimeAccountSettingsData = {
  policies: [
    { id: 'contract-rule', name: 'Organisationsregel', isDefault: true, version: 1, versions },
    { id: 'contract-exception', name: 'Teilzeit', isDefault: false, version: 1, versions },
  ],
  employeeCount: 1,
  openAccountCount: 1,
  payrollMapping: null,
  payrollCodes: payrollCodesByKey(null),
  suggestedStartDate: '2026-09-01',
  missingAccounts: [],
  employees: [
    { employeeRecordId: 'contract-worker-record', employeeName: 'Kevin Kontrakt', assignedPolicyId: null },
  ],
  accounts: [],
  pendingAdjustments: [],
};

function RulesHost({ isAdmin, loading = false }: { isAdmin: boolean; loading?: boolean }) {
  const office = { isAdmin, canProposeAdjustments: true, canManage: true, managementReadFailed: false };
  const [access, setAccess] = useState(() => Promise.resolve(office));
  const [path, setPath] = useState('/zeiterfassung/zeitkonto');
  return (
    <ContractPathname value={path}>
      <div
        onClickCapture={(event) => {
          if (!(event.target instanceof HTMLAnchorElement)) return;
          event.preventDefault();
          setPath(event.target.pathname);
          setAccess(holdWrite('access', null).then(() => ({ ...office, canManage: false })));
        }}
      >
        <TimeAreaFrame nav={<TimeAreaTabs access={access} />}>
          {loading ? (
            <TimeAccountSettingsPlaceholder admin={isAdmin} />
          ) : (
            <AreaForm description={SETTINGS_DESCRIPTION}>
              <TimeAccountSettingsContent
                access={office}
                settings={{ ...ONE_EXCEPTION_RULE, accounts: window.uiContractTimeAccounts }}
              />
            </AreaForm>
          )}
        </TimeAreaFrame>
      </div>
    </ContractPathname>
  );
}

const readOpeningSettings = () => ({
  missingAccounts: structuredClone(window.uiContractMissingAccounts),
  suggestedStartDate: window.uiContractSuggestedStart,
});

function TimeAccountBulkOpeningHost({ empty }: { empty: boolean }): React.JSX.Element {
  const { missingAccounts: pending, suggestedStartDate } = useRouteProps(readOpeningSettings);
  const missingAccounts = empty ? [] : pending;
  const [employees] = useState(missingAccounts);
  const accounts = employees
    .filter(
      (employee) => !missingAccounts.some((item) => item.employeeRecordId === employee.employeeRecordId),
    )
    .map(({ employeeRecordId, employeeName }) => ({
      id: employeeRecordId,
      employeeRecordId,
      employeeName,
      currentBalanceMinutes: 0,
      version: 1,
      openedOn: suggestedStartDate,
      canCorrectOpenedOn: true,
      openingCorrections: [],
    }));
  return (
    <MissingTimeAccountsCard
      settings={{
        openAccountCount: accounts.length,
        employeeCount: employees.length,
        missingAccounts,
        accounts,
        suggestedStartDate,
      }}
      today="2026-11-02"
    />
  );
}

const orphanClockIn: WorkSession = {
  clockIn: {
    id: 'contract-orphan-in',
    userId: 'contract-worker',
    organizationId: 'contract-organization',
    entryType: 'clock_in',
    timestamp: '2026-10-01T06:00:00.000Z',
    isManual: false,
    jobId: null,
    status: 'approved',
    reviewedBy: null,
    reviewedAt: null,
    createdAt: '2026-10-01T06:00:00.000Z',
    updatedAt: '2026-10-01T06:00:00.000Z',
  },
  clockOut: null,
  durationMinutes: null,
  jobId: null,
  isOrphan: true,
  pendingState: 'none',
};

const EMPLOYEE_CALENDAR: CalendarSurfaceActions = {
  isManager: false,
  onOpenCard: () => {},
  onAddEntry: () => {},
  onPark: () => {},
  closedPeriods: [],
  approvalHolder: null,
};

/** The block's line in the employee's month view. */
function MonthBlock({ recorded, onOpen }: { recorded: RecordedWorkBlock; onOpen: () => void }) {
  const { block, settings } = calendarWorkBlock(recorded);
  const nowTick = Date.now();
  const { itemsByDate } = monthCellItemsByDate({
    jobs: [],
    blocksByUser: new Map([[block.userId, [block]]]),
    nameByUser: new Map(),
    nowTick,
    range: { from: '2020-01-01', to: '2099-12-31' },
  });
  return [...itemsByDate.values()]
    .flat()
    .map((item) => (
      <MonthCellEntry
        key={item.key}
        item={item}
        full
        draggable={false}
        canManage={false}
        isAdminOrManager={false}
        nowTick={nowTick}
        organizationSettings={settings}
        actions={EMPLOYEE_CALENDAR}
        startDrag={() => {}}
        onSessionClick={onOpen}
      />
    ));
}

function recordedSession(recorded: RecordedWorkBlock): WorkSession {
  const { block, settings } = calendarWorkBlock(recorded);
  return createSessionFromCalendarBlock(block, new Date(), settings);
}

/** The calendar opens the dialog from a block; an open modal hides the page heading from the fixture check. */
function EntryDetailsHost(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [refreshes, setRefreshes] = useState(0);
  const recorded = useRouteProps(readWorkBlock);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Eintrag öffnen</Button>
      {recorded && <MonthBlock recorded={recorded} onOpen={() => setOpen(true)} />}
      <output aria-label="Kalender neu gelesen">{refreshes}</output>
      <EntryDetailsDialog
        open={open}
        onOpenChange={setOpen}
        session={recorded ? recordedSession(recorded) : orphanClockIn}
        currentUserRole="buero"
        currentUserId="contract-office"
        entryUserRole="employee"
        onRefresh={() => setRefreshes((count) => count + 1)}
      />
    </>
  );
}

const MATERIAL_ITEMS = [materialContractItem];
const MATERIAL_LOCATIONS = [materialContractLocation];

/** The material section; `items` is the loaded catalog page, which may lack a line's article. */
export function MaterialPlanHost({
  items = MATERIAL_ITEMS,
}: {
  items?: typeof MATERIAL_ITEMS;
}): React.JSX.Element {
  const lines = useRouteProps(readMaterialLines);
  return (
    <JobMaterialsSection
      {...(window.uiContractFixture === 'material-cancelled-project'
        ? { projectId: 'contract-project', workCancelled: true }
        : { jobId: 'contract-job' })}
      initialLines={lines}
      inventoryItems={items}
      locations={MATERIAL_LOCATIONS}
      isAdminOrManager
    />
  );
}

export function contractRequest(
  id: string,
  summary: string,
  status: ClientRequest['status'],
  callback: { dueAt: string; overdue: boolean } = { dueAt: '2026-10-01T10:00:00.000Z', overdue: false },
): RequestListEntry {
  return {
    request: {
      id,
      organizationId: 'contract-organization',
      requestNumber: null,
      clientId: null,
      contactId: null,
      siteId: null,
      equipmentId: null,
      callerName: 'Ines Imhof',
      callerPhone: null,
      callerEmail: null,
      callerAddress: null,
      summary,
      details: null,
      category: 'wartung',
      urgency: 'normal',
      source: 'telefon',
      status,
      assignedTo: null,
      receivedAt: '2026-10-01T08:00:00.000Z',
      callbackDueAt: callback.dueAt,
      closedReason: null,
      closedNote: null,
      closedBy: null,
      closedAt: null,
      convertedJobId: null,
      convertedProjectId: null,
      convertedOfferId: null,
      convertedBy: null,
      convertedAt: null,
      createdBy: null,
      createdAt: '2026-10-01T08:00:00.000Z',
      updatedAt: '2026-10-01T08:00:00.000Z',
    },
    clientName: null,
    assigneeName: null,
    convertedLabel: null,
    callbackOverdue: callback.overdue,
  };
}

// The first open request's promised callback had passed when the page was
// read; the second one's passes at noon, with no database event.
const REQUESTS = [
  {
    ...contractRequest('contract-request-open', 'Heizung fällt aus', 'offen', {
      dueAt: '2026-10-01T10:00:00.000Z',
      overdue: true,
    }),
    assigneeName: 'Erika Musterfrau',
  },
  contractRequest('contract-request-due', 'Wartung bestätigen', 'offen', {
    dueAt: '2026-10-01T12:00:00.000Z',
    overdue: false,
  }),
  contractRequest('contract-request-closed', 'Rückruf zur Abrechnung', 'geschlossen'),
];
const NEWER_REQUEST = contractRequest('contract-request-newer', 'Therme tropft', 'offen');
const STATUSES_BY_FILTER: Record<RequestStatusFilter, readonly ClientRequest['status'][]> = {
  aktiv: ['offen', 'in_klaerung'],
  umgewandelt: ['umgewandelt'],
  geschlossen: ['geschlossen'],
  alle: ['offen', 'in_klaerung', 'umgewandelt', 'geschlossen'],
};

/** The server page for the committed URL: status scope and search apply before the list renders. `neu` is a refresh after another manager's request, `ohne` one after a request left the list, `fehler` one that failed. */
function RequestListHost(): React.JSX.Element {
  const searchParams = useSearchParams();
  const query = parseRequestListQuery(Object.fromEntries(searchParams.entries()));
  const search = query.search.toLocaleLowerCase('de');
  const entries = [...(searchParams.has('neu') ? [NEWER_REQUEST] : []), ...REQUESTS].filter(
    (entry) =>
      !searchParams.getAll('ohne').includes(entry.request.id) &&
      STATUSES_BY_FILTER[query.status].includes(entry.request.status) &&
      entry.request.summary.toLocaleLowerCase('de').includes(search),
  );
  const due = REQUESTS[1];
  return (
    <>
      {searchParams.has('fehler') ? (
        <AnfragenContent activeOrgId="contract-organization" query={query} failed />
      ) : (
        <AnfragenContent
          activeOrgId="contract-organization"
          query={query}
          entries={entries}
          total={entries.length}
          hasAnyRequest
        />
      )}
      {due && (
        <section aria-label="Anfragedetails">
          <RequestFactsCard
            request={due.request}
            assigneeName="Erika Musterfrau"
            callbackOverdue={due.callbackOverdue}
            equipment={null}
            billingParties={{ hasClient: false, versions: [], site: null, accessContacts: [] }}
            isEditable={false}
          />
        </section>
      )}
    </>
  );
}

function ClientRelationsHost(): React.JSX.Element {
  const relations = useRouteProps(readClientRelations);
  const siteRoles = useRouteProps(readClientSiteRoles);
  const sections = useClientRelationSections({
    clientId: clientRelationContractId,
    clientAddress: null,
    relations,
    siteRoles,
    equipment: [],
    equipmentLoadFailed: false,
    doNotContact: null,
    onRequestContact: () => undefined,
    isCheckingContact: () => false,
  });
  return (
    <div className="grid gap-6">
      {sections.contacts}
      {sections.sites}
      {sections.dialogs}
    </div>
  );
}

type DirectoryContract = React.ComponentProps<typeof MitarbeiterTabs> & {
  loading: boolean;
  statusMap: Record<string, MemberStatus>;
};
declare global {
  interface Window {
    directoryContract: DirectoryContract;
  }
}
const policy = getDefaultTimeTrackingSettings('contract-organization');
const joined = '2026-01-01T10:00:00Z';
const day = memberStatusOf([], policy, '2026-01-01');
function readDirectory(): DirectoryContract {
  window.directoryContract ??= {
    loading: false,
    membersFailed: false,
    invitesFailed: false,
    failedRegions: [],
    members: [
      {
        user_id: 'admin',
        role: 'admin',
        first_name: 'Ada',
        last_name: 'Adler',
        email: 'ada@example.test',
        joined_at: joined,
      },
      {
        user_id: 'worker',
        role: 'employee',
        first_name: 'Tim',
        last_name: 'Tanner',
        email: 'tim@example.test',
        joined_at: joined,
      },
    ],
    invites: [
      {
        id: 'one',
        email: 'einladung@example.test',
        status: 'pending',
        invited_role: 'employee',
        created_at: joined,
        expires_at: '2999-01-01T00:00:00Z',
        accepted_at: null,
      },
    ],
    joinRequests: [{ id: 'request', name: 'Rita Requester', email: null, requestedAt: joined }],
    personnelEntries: [],
    personnelProfileNames: {},
    removalBlockedByUserId: {},
    nextHolderAccessChangeAt: null,
    currentUserId: 'admin',
    currentUserRole: 'admin',
    organizationId: 'contract-organization',
    breakPolicy: policy,
    statusMap: { admin: { ...day, status: 'working', isClockedIn: true }, worker: day },
    qualificationWorkspace: { ...readQualifications(), isAdmin: true, apprenticeWarningEnabled: false },
  };
  return structuredClone(window.directoryContract);
}
function DirectoryHost() {
  const props = useRouteProps(readDirectory);
  // Next updates its search parameter context after a native history push, in a transition.
  useEffect(() => {
    const back = () => {
      window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
    };
    const push = history.pushState.bind(history);
    history.pushState = (...args) => {
      push(...args);
      startTransition(back);
    };
    window.addEventListener('popstate', back);
    return () => {
      history.pushState = push;
      window.removeEventListener('popstate', back);
    };
  }, []);
  return props.loading ? <MitarbeiterPageSkeleton /> : <MitarbeiterTabs {...props} />;
}

function TeamQualificationHost(): React.JSX.Element {
  const workspace = useRouteProps(readQualifications);
  return (
    <>
      <section aria-label="Teams">
        <TeamManagementSection
          teams={workspace.teams}
          teamMemberships={workspace.teamMemberships}
          employees={workspace.employees}
        />
      </section>
      <section aria-label="Qualifikationen">
        <QualificationManagementSection
          capabilities={workspace.capabilities}
          employeeCapabilities={workspace.employeeCapabilities}
          employees={workspace.employees}
          apprenticeWarningEnabled={false}
          isAdmin
        />
      </section>
    </>
  );
}

/** The boundary's one certificate under names longer than a phone is wide, one without a place to break. */
function longOwnQualifications(): OwnQualificationProfile {
  const { employees, capabilities, employeeCapabilities } = readQualifications();
  const [employee] = employees;
  const [definition] = capabilities;
  const [record] = employeeCapabilities;
  if (!employee || !definition || !record) throw new Error('The qualification boundary is empty.');
  return {
    employee,
    teamNames: ['Kundendienst, Wartung und Notdienst für Großanlagen im Landkreis und in der Region'],
    capabilities: [
      'Sachkunde für die Prüfung von Rückflussverhinderern und Systemtrennern in Trinkwasseranlagen',
      'Trinkwassererwärmungsanlagenwartungsbefähigungsnachweis',
    ].map((name) => ({
      definition: { ...definition, name },
      record: { ...record, id: name, validUntil: '2040-12-31' },
    })),
  };
}

function OwnQualificationHost({ profile }: { profile: OwnQualificationProfile | null }): React.JSX.Element {
  return (
    <RealtimeProvider>
      <OwnQualificationOverview profile={profile} />
    </RealtimeProvider>
  );
}

/** The service-case detail around the evidence link: its live read is the boundary state. */
function ServiceEvidenceHost(): React.JSX.Element {
  const [evidence, setEvidence] = useState<ServiceCaseDetail['evidence']>([]);
  return (
    <ServiceCaseEvidenceLink
      serviceCase={{ id: 'contract-service-case', version: 1, jobId: 'contract-job', evidence }}
      options={serviceEvidenceOptions.filter(
        (option) => !evidence.some((item) => item.revisionId === option.revisionId),
      )}
      isStale={false}
      invalidate={() => undefined}
      refresh={async () => setEvidence(readServiceEvidenceContract())}
    />
  );
}

/** A forgotten day's timeline whose person can change, with a check of what a save would send. */
function CorrectionTimelineHost(): React.JSX.Element {
  const [employeeRecordId, setEmployeeRecordId] = useState('contract-person-a');
  const [checked, setChecked] = useState('');
  const timeline = useCorrectionTimeline({
    organizationId: 'contract-organization',
    employeeRecordId,
    dateIso: '2026-10-26',
    enabled: true,
  });
  return (
    <>
      <Button type="button" onClick={() => setEmployeeRecordId('contract-person-b')}>
        Andere Person
      </Button>
      <Button
        type="button"
        onClick={() => {
          const { resolved } = timeline.validate();
          setChecked(resolved.valid ? `${resolved.segments.length} Tätigkeiten` : 'unvollständig');
        }}
      >
        Prüfen
      </Button>
      <output aria-label="Prüfergebnis">{checked}</output>
      <CorrectionTimelineFields
        timeline={timeline}
        showErrors={false}
        subjectUserId={employeeRecordId === 'contract-person-a' ? 'contract-user-a' : 'contract-user-b'}
      />
    </>
  );
}

function FeedbackSurface({ name }: { name: FeedbackFixtureName }): React.JSX.Element {
  switch (name) {
    case 'correction-history':
      return <TimeCorrectionRequests organizationId="contract-organization" mode="history" />;
    case 'time-approvals':
      // The page scrolls inside its column, which anchors the selection's bar. On a bare body the bar
      // moves out of view as soon as its menu locks the scroll.
      return (
        <div className="flex h-dvh flex-col">
          <PageBody>
            <PendingApprovals
              organizationId="contract-organization"
              isAdmin
              currentUserRole="admin"
              currentUserId="contract-admin"
            />
            <TimeCorrectionRequests organizationId="contract-organization" mode="approvals" />
          </PageBody>
        </div>
      );
    case 'time-approval-echo':
      // The live list with Realtime: the spec emits through the fake channel (calendar-service-boundaries.tsx).
      return (
        <OpenDialogProvider>
          <RealtimeProvider>
            <PendingApprovals
              organizationId="contract-organization"
              isAdmin={false}
              currentUserRole="buero"
              currentUserId="contract-office"
            />
          </RealtimeProvider>
        </OpenDialogProvider>
      );
    case 'entry-details':
      return <EntryDetailsHost />;
    case 'manual-entry':
      return (
        <RealtimeProvider>
          {/* The area's tabs follow the button in the head, as in the layout. */}
          <TimeAreaFrame
            nav={
              <AreaNav
                items={[{ href: '/zeiterfassung/zeitkonto', label: 'Zeitkonto' }]}
                ariaLabel="Arbeitszeitmanagement"
              />
            }
          >
            <ManualEntryButton currentUserId={CLOCK_USER_ID} />
          </TimeAreaFrame>
        </RealtimeProvider>
      );
    case 'material-cancelled-project':
    case 'material-plan':
    case 'material-use':
      return <MaterialPlanHost />;
    case 'material-use-off-page':
      return <MaterialPlanHost items={[]} />;
    case 'request-list':
      return <RequestListHost />;
    case 'client-relations':
      return <ClientRelationsHost />;
    case 'directory':
      return <DirectoryHost />;
    case 'team-qualifications':
      return <TeamQualificationHost />;
    case 'own-qualifications':
      return <OwnQualificationHost profile={longOwnQualifications()} />;
    case 'own-qualifications-unlinked':
      return <OwnQualificationHost profile={null} />;
    case 'own-qualifications-columns':
      // The table while loading, with a valid entry and with one whose validity has not begun.
      return (
        <>
          <OwnQualificationRowsSkeleton />
          {['2026-06-01', '2025-12-31'].map((today) => (
            <OwnQualificationRows
              key={today}
              capabilities={longOwnQualifications().capabilities}
              today={today}
            />
          ))}
        </>
      );
    case 'service-evidence-link':
      return <ServiceEvidenceHost />;
    case 'on-call-week':
      return <OnCallWeekHost />;
    case 'on-call-dialogs':
      return <OnCallDialogsHost />;
    case 'equipment-actions':
      return (
        <RealtimeProvider>
          <EquipmentDetailContent
            initial={window.uiContractEquipment}
            documents={[]}
            documentsLoadFailed={false}
            openFindings={window.equipmentFindingsFailed ? null : []}
          />
        </RealtimeProvider>
      );
    case 'period-record':
    case 'period-record-loading':
    case 'period-record-admin':
    case 'period-record-office':
    case 'period-record-approver':
    case 'period-record-ready':
    case 'period-record-reclosed':
    case 'period-record-open-office':
    case 'period-record-open-approver':
      return <PeriodRecordFixture name={name} />;
    case 'period-list':
    case 'period-list-loading':
    case 'period-list-approver':
      return (
        <ContractPathname value="/zeiterfassung/perioden">
          <TimeAreaFrame nav={null}>
            <TimePeriodsFixture
              loading={name === 'period-list-loading'}
              isOffice={name !== 'period-list-approver'}
            />
          </TimeAreaFrame>
        </ContractPathname>
      );
    case 'own-account':
      return <TimeOverviewFixture />;
    case 'time-account-list':
      return <TimeAccountListHost isAdmin />;
    case 'time-account-list-buero':
      return <TimeAccountListHost isAdmin={false} />;
    case 'time-account-bulk-opening':
    case 'time-account-no-employees':
      return <TimeAccountBulkOpeningHost empty={name === 'time-account-no-employees'} />;
    case 'time-account-approvals':
      return <TimeAccountApprovalsHost />;
    case 'time-rules-loading':
      return <RulesHost isAdmin loading />;
    case 'time-rules-admin':
    case 'time-rules-buero':
      return <RulesHost isAdmin={name === 'time-rules-admin'} />;
    case 'time-account-individual-rule':
      return <EmployeeTimePolicyAssignments settings={ONE_EXCEPTION_RULE} today="2026-11-02" />;
    case 'correction-timeline':
      return <CorrectionTimelineHost />;
    case 'work-artifact-report':
      // A worker's job work pack with the visit window the page read from today's time records.
      return (
        <WorkArtifactsSection
          targetType="job"
          targetId="00000000-0000-4000-8000-000000000151"
          initialArtifacts={[]}
          isManager={false}
          currentUserId="contract-worker"
          documents={[]}
          recordedVisit={window.uiContractRecordedVisit ?? NO_RECORDED_VISIT}
        />
      );
    case 'work-artifact-customer-decision':
      return <CustomerDecisionHost />;
    case 'account-deletion':
      return <AccountDeletionHost />;
    case 'ai-settings':
      return <AiSettingsHost />;
    case 'ki-memory':
      return <KiMemoryHost />;
    case 'time-standby-rule-admin':
    case 'time-standby-rule-buero':
      return (
        <FormGroupBody
          {...standbyRuleGroup({
            settings: STANDBY_RULE,
            organizationId: STANDBY_RULE_ORGANIZATION,
            canEdit: name === 'time-standby-rule-admin',
          })}
          primary={false}
        />
      );
  }
}

/**
 * A job's approved, customer-facing Arbeitsbericht as the assigned field worker
 * opens it, or as an Admin who reviews when the spec sets the viewer.
 */
function CustomerDecisionHost(): React.JSX.Element {
  const [report] = useState(() => {
    const detail = window.uiContractWorkArtifacts.detail ?? approvedCustomerReport();
    window.uiContractWorkArtifacts.detail = detail;
    return detail;
  });
  const revision = report.revisions[0];
  const manager = window.uiContractWorkArtifactViewer === 'admin';
  return (
    <WorkArtifactsSection
      targetType="job"
      targetId={CONTRACT_REPORT.jobId}
      initialArtifacts={revision ? [{ ...report, currentRevision: revision }] : []}
      isManager={manager}
      currentUserId={manager ? 'contract-admin' : 'contract-worker'}
      documents={[]}
      recordedVisit={NO_RECORDED_VISIT}
    />
  );
}

export function FeedbackContractFixture({ name }: { name: FeedbackFixtureName }): React.JSX.Element {
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <FeedbackSurface name={name} />
      </main>
    </BannerProvider>
  );
}
