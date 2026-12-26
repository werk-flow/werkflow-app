'use client';

import { useDeadlineRefresh } from '@/hooks/use-business-day-refresh';

import { useMemo } from 'react';
import { SectionError } from '@/components/ui/section-error';
import { UserPlus, UserRoundPlus } from 'lucide-react';
import { useAttentionCounts } from '@/components/realtime/attention-count-provider';
import { ListPage } from '@/components/shared/list-page';
import { PageActionProvider, usePageAction } from '@/components/shared/page-action';
import { RecordToolsMenu } from '@/components/shared/record-actions';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { UrlFlashBanner } from '@/components/ui/banner';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { getDefaultTimeTrackingSettings } from '@/lib/time-tracking/settings';
import { CreatePersonnelDialog } from './create-personnel-dialog';
import { useCreatePersonnelDialogForm } from './use-create-personnel-dialog-form';
import {
  type DirectoryTab,
  DirectoryContent,
  DirectoryFigures,
  hasInvitation,
  INVITATION,
  REFRESH,
} from './directory-frame';
import { useDirectoryFilters } from './directory-filters';
import { usePersonnelPreview } from './personnel-preview';
import { TeamManagementSection } from './team-management-section';
import { QualificationManagementSection } from './qualification-management-section';
import { MembersTable, memberRow, type OrgMember } from './members-table';
import { InvitationsTable, displayStatusFor, type Invite } from './invitations-table';
import { INVITE_PLACEMENT } from './list-placements';
import { InviteDialog } from './invite-dialog';
import { personnelRows, PersonnelRecordsSection } from './personnel-records-section';
import { useMemberStatus } from '@/hooks/use-member-status';
import { useOptimisticList } from '@/hooks/use-optimistic-list';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { useServerAction } from '@/hooks/use-server-action';
import type { RealtimeTable } from '@/lib/realtime/tables';
import type { OrgRole } from '@/lib/roles';
import type { PersonnelListEntry } from '@/lib/personnel/record-read-actions';
import type { DailyTarget } from '@/lib/personnel/targets';
import type { BreakPolicy } from '@/lib/time-tracking/settings';
import type { QualificationWorkspace } from '@/lib/qualifications/types';
import type { PendingJoinRequest } from '@/lib/org/types';
import { JoinRequestsSection } from './join-requests-section';
import { useMitarbeiterTabsRoleChange } from './use-mitarbeiter-tabs-role-change';

interface MitarbeiterTabsProps {
  membersFailed: boolean;
  invitesFailed: boolean;
  failedRegions: string[];
  members: OrgMember[];
  invites: Invite[];
  joinRequests: PendingJoinRequest[];
  personnelEntries: PersonnelListEntry[];
  personnelProfileNames: Record<string, string>;
  targetsByUserId?: Record<string, DailyTarget> | undefined;
  removalBlockedByUserId: Record<string, string>;
  nextHolderAccessChangeAt: string | null;
  currentUserId: string;
  currentUserRole: OrgRole;
  organizationId: string;
  breakPolicy: BreakPolicy | null;
  qualificationWorkspace: QualificationWorkspace | null;
}

// Reload server-rendered records and break-policy props. Member status
// refetches time entries itself, then recomputes when these props change.
// The subscription keys on the joined names (hooks/use-realtime-tables.ts),
// so a module constant subscribes exactly as the inline list did.
const MITARBEITER_TABS_REFRESH_TABLES = [
  'organization_invites',
  'organization_join_requests',
  'organization_settings',
  'employee_records',
  // Names and addresses, and who deleted their login.
  'profiles',
  'employment_conditions',
  'work_schedules',
  'organization_closure_days',
  'organization_responsibility_configurations',
  'organization_responsibility_assignments',
  'organization_responsibility_delegations',
  // A co-holder's access and role decide whether a removal strands a group (removalBlockedByUserId).
  'organization_members',
  'personnel_access_lifecycles',
  'personnel_onboarding_requirements',
  'teams',
  'team_memberships',
  'organization_capabilities',
  'employee_capabilities',
  'organization_qualification_settings',
] as const satisfies readonly RealtimeTable[];

const getMemberId = (member: OrgMember) => member.user_id;
const getInviteId = (invite: Invite) => invite.id;
// The server lists invites newest first; a just-sent one lands on top.
function useMitarbeiterTabsLists(initialMembers: OrgMember[], initialInvites: Invite[]) {
  // Server props are the authority; the overlays hold a role change until the
  // refreshed list carries it and an invite just sent until the list has it.
  const memberList = useOptimisticList({
    items: initialMembers,
    getId: getMemberId,
    placement: { strategy: 'no-inserts' },
  });
  const inviteList = useOptimisticList({
    items: initialInvites,
    getId: getInviteId,
    placement: INVITE_PLACEMENT,
  });
  const members = useMemo(() => memberList.items.map((row) => row.item), [memberList.items]);
  const invites = useMemo(() => inviteList.items.map((row) => row.item), [inviteList.items]);
  return { memberList, inviteList, members, invites };
}

function useMitarbeiterPersonnelLookups(members: OrgMember[], personnelEntries: PersonnelListEntry[]) {
  const memberIds = useMemo(() => members.map((m) => m.user_id), [members]);

  // Personnel records that are not active members (future starters, non-login
  // personnel, exited people) get their own visibly distinct section.
  const personnelWithoutMembership = useMemo(() => {
    const memberIdSet = new Set(memberIds);
    return personnelEntries.filter((entry) => !entry.record.userId || !memberIdSet.has(entry.record.userId));
  }, [personnelEntries, memberIds]);
  const personnelByUserId = useMemo<Record<string, PersonnelListEntry>>(
    () =>
      Object.fromEntries(
        personnelEntries.flatMap((entry): [string, PersonnelListEntry][] =>
          entry.record.userId ? [[entry.record.userId, entry]] : [],
        ),
      ),
    [personnelEntries],
  );
  return { memberIds, personnelWithoutMembership, personnelByUserId };
}

type MitarbeiterMemberStatusOptions = Pick<MitarbeiterTabsProps, 'organizationId' | 'breakPolicy'> & {
  memberIds: string[];
};

function useMitarbeiterMemberStatus({
  organizationId,
  memberIds,
  breakPolicy,
}: MitarbeiterMemberStatusOptions) {
  const {
    statusMap,
    isLoading: isStatusLoading,
    isStale: isStatusStale,
    error: statusError,
    refetch: refetchStatus,
  } = useMemberStatus({
    organizationId,
    memberIds,
    // Without a policy the read stays disabled. No time is calculated from defaults.
    breakPolicy: breakPolicy ?? getDefaultTimeTrackingSettings(organizationId),
    enabled: Boolean(breakPolicy) && memberIds.length > 0,
  });

  const { run: retryStatus, isPending: isStatusRetryPending } = useServerAction(refetchStatus);

  // A failed status read must not read as "nobody works": the count is
  // withheld and the members tab names the failure with a retry.
  // `statusError` stays null when the read threw, so a stale map counts as failed too.
  const statusFailed = statusError !== null || isStatusStale;
  return {
    statusMap,
    isStatusLoading,
    refetchStatus,
    retryStatus,
    isStatusRetryPending,
    statusFailed,
  };
}

export function MitarbeiterTabs(props: MitarbeiterTabsProps) {
  return (
    <PageActionProvider
      key={JSON.stringify([props.organizationId, props.currentUserId, props.currentUserRole])}
    >
      <Directory data={props} />
    </PageActionProvider>
  );
}

function useDirectoryData(props: MitarbeiterTabsProps) {
  const {
    members: initialMembers,
    invites: initialInvites,
    personnelEntries,
    currentUserId,
    currentUserRole,
    organizationId,
    breakPolicy,
    nextHolderAccessChangeAt,
    targetsByUserId,
    removalBlockedByUserId,
    membersFailed,
    invitesFailed,
  } = props;
  const { memberList, inviteList, members, invites } = useMitarbeiterTabsLists(
    initialMembers,
    initialInvites,
  );
  const { handleRoleChange, busyIds } = useMitarbeiterTabsRoleChange({
    members,
    initialMembers,
    updateMember: memberList.update,
    revertMember: memberList.revert,
  });

  const { memberIds, personnelWithoutMembership, personnelByUserId } = useMitarbeiterPersonnelLookups(
    members,
    personnelEntries,
  );
  const status = useMitarbeiterMemberStatus({
    organizationId,
    memberIds,
    breakPolicy,
  });

  const scheduleRefresh = useRealtimeRouterRefresh({ tables: MITARBEITER_TABS_REFRESH_TABLES });

  const deadlineMs = nextHolderAccessChangeAt === null ? null : Date.parse(nextHolderAccessChangeAt);
  useDeadlineRefresh(deadlineMs === null ? [] : [deadlineMs], scheduleRefresh);

  const { approvalsCount } = useAttentionCounts();
  const pending = invites.filter((invite) => displayStatusFor(invite) === 'pending').length;
  const table = {
    members,
    currentUserId,
    currentUserRole,
    onRoleChange: handleRoleChange,
    statusMap: breakPolicy ? status.statusMap : {},
    isStatusLoading: Boolean(breakPolicy) && status.isStatusLoading,
    isStatusUnavailable: !breakPolicy || status.statusFailed,
    busyMemberIds: busyIds,
    targetsByUserId,
    personnelByUserId,
    removalBlockedByUserId,
  };
  const rows = members.map((member) => memberRow(member, table));
  const totals = {
    ...(!membersFailed && {
      members: members.length,
      ...(!table.isStatusUnavailable &&
        !table.isStatusLoading && { working: rows.filter((row) => row.status === 'working').length }),
    }),
    ...(!invitesFailed && pending > 0 && { invitations: pending, pending }),
    approvals: approvalsCount,
  };
  const { refresh } = useRouterRefresh();
  const onRefresh = async () => {
    refresh();
    if (breakPolicy && members.length) await status.refetchStatus();
  };
  return { table, rows, personnelWithoutMembership, inviteList, status, totals, onRefresh };
}

function useDirectoryResults(
  props: MitarbeiterTabsProps,
  data: ReturnType<typeof useDirectoryData>,
  filters: ReturnType<typeof useDirectoryFilters>,
) {
  const { membersFailed, invitesFailed, qualificationWorkspace, personnelProfileNames } = props;
  const { table, rows, personnelWithoutMembership, inviteList } = data;
  const { tab, query, matches, miss } = filters;
  const visible =
    tab === 'members' && !membersFailed
      ? rows.filter((row) => matches(row.name, row.email) && (!query.value || query.value === row.status))
      : [];
  const extra =
    tab === 'members' && !membersFailed && !query.value
      ? personnelRows(personnelWithoutMembership, personnelProfileNames).filter((row) =>
          matches(row.name, row.number),
        )
      : [];
  const { preview, detail } = usePersonnelPreview([...visible, ...extra], JSON.stringify([tab, query]));
  function results(qualifications?: React.ReactNode) {
    switch (tab) {
      case 'members':
        if (membersFailed) return <RegionLoadError title="Die Mitarbeiter konnten nicht geladen werden" />;
        if (!visible.length && !extra.length && miss) return miss;
        return (
          <>
            {(visible.length > 0 || !extra.length) && (
              <MembersTable
                rows={visible}
                preview={preview}
                members={table.members}
                currentUserId={table.currentUserId}
                currentUserRole={table.currentUserRole}
                onRoleChange={table.onRoleChange}
                statusMap={table.statusMap}
                isStatusLoading={table.isStatusLoading}
                isStatusUnavailable={table.isStatusUnavailable}
                busyMemberIds={table.busyMemberIds}
                targetsByUserId={table.targetsByUserId}
                personnelByUserId={table.personnelByUserId}
                removalBlockedByUserId={table.removalBlockedByUserId}
              />
            )}
            <PersonnelRecordsSection rows={extra} preview={preview} />
          </>
        );
      case 'invitations':
        return invitesFailed ? (
          <RegionLoadError title="Die Einladungen konnten nicht geladen werden" />
        ) : (
          <InvitationsTable
            rows={inviteList.items}
            filter={(item) => matches(item.email) && (!query.value || query.value === displayStatusFor(item))}
            miss={miss}
          />
        );
      case 'teams':
        return qualificationWorkspace ? (
          <TeamManagementSection
            teams={qualificationWorkspace.teams}
            employees={qualificationWorkspace.employees}
            teamMemberships={qualificationWorkspace.teamMemberships}
            filters={filters}
          />
        ) : (
          <RegionLoadError title="Die Teams konnten nicht geladen werden" />
        );
      case 'qualifications':
        return qualifications ?? <RegionLoadError title="Die Qualifikationen konnten nicht geladen werden" />;
    }
  }
  return { results, detail };
}
function Directory({ data: props }: { data: MitarbeiterTabsProps }) {
  const { membersFailed, members, failedRegions, breakPolicy, joinRequests, qualificationWorkspace } = props;
  const data = useDirectoryData(props);
  const { totals, status, onRefresh } = data;
  const filters = useDirectoryFilters();
  const { tab } = filters;
  const { results, detail } = useDirectoryResults(props, data, filters);
  return (
    <DirectoryPage
      members={membersFailed ? null : members.length}
      tab={tab}
      working={totals.working}
      onRefresh={onRefresh}
    >
      <InviteDialog list={data.inviteList} />
      {qualificationWorkspace ? (
        <QualificationManagementSection
          isAdmin={qualificationWorkspace.isAdmin}
          capabilities={qualificationWorkspace.capabilities}
          employees={qualificationWorkspace.employees}
          employeeCapabilities={qualificationWorkspace.employeeCapabilities}
          apprenticeWarningEnabled={qualificationWorkspace.apprenticeWarningEnabled}
          filters={filters}
          frame={frame}
        />
      ) : (
        frame()
      )}
    </DirectoryPage>
  );
  function frame(qualifications?: React.ReactNode, grant?: React.ReactElement) {
    const pane = tab === 'qualifications' ? grant : detail;
    return (
      <DirectoryContent
        tab={tab}
        counts={totals}
        onChange={filters.changeTab}
        figures={<DirectoryFigures totals={totals} open={filters.open} />}
        search={{ ...filters.search, onRefresh }}
        phoneFilter={filters.tools.phoneFilter}
        filters={filters.tools.filters}
        chips={filters.tools.chips}
        notice={
          <>
            {failedRegions.map((region) => (
              <RegionLoadError key={region} title={`Nicht geladen: ${region}`} />
            ))}
            {breakPolicy && status.statusFailed && (
              <SectionError
                title="Der Arbeitsstatus konnte nicht geladen werden"
                onRetry={() => void status.retryStatus()}
                retryPending={status.isStatusRetryPending}
              >
                Wer gerade arbeitet, ist deshalb vielleicht nicht aktuell.
              </SectionError>
            )}
            <JoinRequestsSection requests={joinRequests} />
          </>
        }
        detail={pane}
        results={{ kind: 'ready', content: results(qualifications) }}
      />
    );
  }
}
function DirectoryPage({
  tab,
  members,
  working,
  onRefresh,
  children,
}: {
  tab: DirectoryTab;
  members: number | null;
  working: number | undefined;
  onRefresh: () => Promise<void>;
  children: React.ReactNode;
}) {
  const form = useCreatePersonnelDialogForm();
  const invite = usePageAction();
  const primary = hasInvitation(tab);
  const actions = [
    {
      id: 'personnel',
      label: 'Personalakte anlegen',
      icon: UserRoundPlus,
      onClick: () => form.handleOpenChange(true),
    },
    ...(!primary
      ? [{ id: 'invite', label: INVITATION.label, icon: UserPlus, onClick: () => invite.setOpen(true) }]
      : []),
  ];

  const summary =
    members === null
      ? 'Mitglieder nicht geladen'
      : `${members} ${members === 1 ? 'Mitglied' : 'Mitglieder'}${working === undefined ? '' : ` · ${working} ${working === 1 ? 'arbeitet' : 'arbeiten'} gerade`}`;
  const menu = <RecordToolsMenu menu={actions} />;
  const content = (
    <>
      {' '}
      <UrlFlashBanner
        paramKey="removed_member"
        messageTemplate="„{name}“ wurde aus der Organisation entfernt."
      />
      <CreatePersonnelDialog form={form} />
      {children}
    </>
  );
  const phoneRefresh = { label: REFRESH, onRefresh };
  if (primary)
    return (
      <ListPage
        title="Mitarbeiter"
        summary={summary}
        menu={menu}
        primary={{ ...INVITATION, kind: 'action', onClick: () => invite.setOpen(true) }}
        phoneRefresh={phoneRefresh}
      >
        {content}
      </ListPage>
    );
  return tab === 'teams' ? (
    <ListPage title="Mitarbeiter" summary={summary} menu={menu}>
      {content}
    </ListPage>
  ) : (
    <ListPage title="Mitarbeiter" summary={summary} menu={menu} phoneRefresh={phoneRefresh}>
      {content}
    </ListPage>
  );
}
