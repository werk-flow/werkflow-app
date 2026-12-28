'use client';

import { useDeadlineRefresh } from '@/hooks/use-business-day-refresh';

import { ErrorText } from '@/components/ui/error-text';

import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { EMPLOYEE_BACK } from './mitarbeiter-detail-labels';
import { ContextualDocumentsSection } from '@/components/dokumente/contextual-documents-section';
import { RegionLoadError } from '@/components/shared/region-load-error';
import type { PersonnelQualificationSummaryData } from './personnel-qualification-summary';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import type { RealtimeTable } from '@/lib/realtime/tables';
import type { PersonnelDetail } from '@/lib/personnel/actions';

import type { MemberDetail } from '@/lib/members/actions';
import type { OrgRole } from '@/lib/roles';
import type { BreakPolicy } from '@/lib/time-tracking/settings';
import type { Job, ProjectWithDetails } from '@/lib/jobs/types';
import type { OrganizationDocument } from '@/lib/documents/types';
import type { AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import type { OrgMemberOption } from '@/components/auftraege/shared/employee-multi-select';
import type { ResponsibilitySettingsData } from '@/lib/responsibilities/server';
import type { PersonnelLifecycleView } from '@/lib/personnel/lifecycle-actions';
import { MitarbeiterDetailAssignedJobs } from './mitarbeiter-detail-assigned-jobs';
import { memberHeader } from './mitarbeiter-detail-header';
import { MemberRemoveConfirmDialog } from './member-actions-menu-remove-dialog';
import { personnelSections } from './mitarbeiter-detail-personnel-sections';
import { MitarbeiterDetailProfileSection } from './mitarbeiter-detail-profile-section';
import { MitarbeiterDetailTimeCards } from './mitarbeiter-detail-time-cards';
import { useMitarbeiterDetailLiveTime, type MemberInitialWeek } from './use-mitarbeiter-detail-live-time';
import {
  useMitarbeiterDetailMemberActions,
  type MitarbeiterDetailMemberActions,
} from './use-mitarbeiter-detail-member-actions';

// The server props of the detail page that a change of these tables outdates.
const DETAIL_REFRESH_TABLES: readonly RealtimeTable[] = [
  'organization_settings',
  'employee_records',
  // The person's name and address.
  'profile_signals',
  'employment_conditions',
  'work_schedules',
  'teams',
  'team_memberships',
  'organization_capabilities',
  'employee_capabilities',
  // The removal block: the selected groups, each co-holder's access, and the
  // roles that make Admin and Büro default holders.
  'organization_members',
  'organization_responsibility_configurations',
  'organization_responsibility_assignments',
  'organization_responsibility_delegations',
  'personnel_access_lifecycles',
  'personnel_onboarding_requirements',
];

/** The live status and week cards of one member. */
function MitarbeiterDetailLiveTimeCards(input: Parameters<typeof useMitarbeiterDetailLiveTime>[0]) {
  const liveTime = useMitarbeiterDetailLiveTime(input);
  return <MitarbeiterDetailTimeCards liveTime={liveTime} />;
}

interface MitarbeiterDetailContentProps {
  member: MemberDetail;
  personnel: PersonnelDetail | null;
  personnelLoadFailed: boolean;
  /** Null when the names could not be read: the history says so with a retry. */
  actorNames: Record<string, string> | null;
  /** `null` when the jobs region failed to load. */
  jobs: Job[] | null;
  projects: ProjectWithDetails[];
  clientMap: Record<string, string>;
  jobAssignmentMap: Record<string, string[]>;
  members: OrgMemberOption[];
  organizationId: string;
  currentUserId: string;
  currentUserRole: OrgRole;
  isAdminOrManager: boolean;
  visibleColumns: AuftraegeColumnId[];
  /** `null` when the documents failed to load. */
  documents: OrganizationDocument[] | null;
  breakPolicy: BreakPolicy;
  /** `null` when the server read of the week failed. */
  initialWeek: MemberInitialWeek | null;
  /** `null` when the responsibility settings failed to load. */
  responsibilitySettings: ResponsibilitySettingsData | null;
  qualificationSummary: PersonnelQualificationSummaryData | null;
  lifecycle: PersonnelLifecycleView | null;
  canAdministerAccess: boolean;
}

function employeeFiles(
  { member, documents, isAdminOrManager }: MitarbeiterDetailContentProps,
  fullName: string,
) {
  return documents ? (
    <ContextualDocumentsSection
      title="Dokumente & Bilder"
      bare
      documents={documents}
      documentTarget={{ kind: 'employee', employeeId: member.userId }}
      contextLabel={fullName}
      emphasizeUpload={false}
      canUpload={isAdminOrManager}
      canManage={isAdminOrManager}
    />
  ) : (
    <RegionLoadError title="Dokumente und Bilder konnten nicht geladen werden" />
  );
}

function memberRegions(
  data: MitarbeiterDetailContentProps,
  fullName: string,
  memberActions: MitarbeiterDetailMemberActions,
) {
  const {
    member,
    personnel,
    personnelLoadFailed,
    isAdminOrManager,
    responsibilitySettings,
    initialWeek,
    breakPolicy,
    organizationId,
  } = data;
  const { jobs, projects, clientMap, jobAssignmentMap, members, visibleColumns } = data;
  const sections = personnelSections({
    ...data,
    canEdit: isAdminOrManager,
    member: { personnelLoadFailed, responsibilitySettings },
  });

  return {
    next: {
      region: (
        <MitarbeiterDetailLiveTimeCards
          // A new entry or exit date remounts the week with the refreshed targets.
          key={`${personnel?.record.entryDate ?? ''}:${personnel?.record.exitDate ?? ''}`}
          organizationId={organizationId}
          userId={member.userId}
          breakPolicy={breakPolicy}
          initialWeek={initialWeek}
        />
      ),
    },
    facts: [
      {
        id: 'profile',
        region: (
          <MitarbeiterDetailProfileSection
            member={member}
            fullName={fullName}
            canManage={memberActions.canManage}
            roleOptions={memberActions.roleOptions}
            onRoleChange={memberActions.handleRoleChange}
          />
        ),
      },
      ...sections.facts,
    ],
    main: [
      {
        id: 'jobs',
        region: (
          <MitarbeiterDetailAssignedJobs
            member={member}
            jobs={jobs}
            projects={projects}
            clientMap={clientMap}
            jobAssignmentMap={jobAssignmentMap}
            members={members}
            visibleColumns={visibleColumns}
            isAdminOrManager={isAdminOrManager}
          />
        ),
      },
      ...sections.main,
    ],

    side: {
      afterMain: sections.afterMain,
      afterFacts: [
        { id: 'files', state: { kind: 'ready' as const, content: employeeFiles(data, fullName) } },
      ],
    },
    groupHistory: true,
    history: sections.history,
  };
}

export function MitarbeiterDetailContent(data: MitarbeiterDetailContentProps) {
  const { member, personnel, personnelLoadFailed, responsibilitySettings, currentUserId, currentUserRole } =
    data;
  const fullName = [member.firstName, member.lastName].filter(Boolean).join(' ') || 'Unbekannt';

  const memberActions = useMitarbeiterDetailMemberActions({
    member,
    fullName,
    personnel,
    personnelLoadFailed,
    currentUserId,
    currentUserRole,
    responsibilitySettings,
  });

  const scheduleRefresh = useRealtimeRouterRefresh({ tables: DETAIL_REFRESH_TABLES });

  const nextHolderAccessChangeAt = responsibilitySettings?.nextHolderAccessChangeAt ?? null;
  const deadlineMs = nextHolderAccessChangeAt === null ? null : Date.parse(nextHolderAccessChangeAt);
  useDeadlineRefresh(deadlineMs === null ? [] : [deadlineMs], scheduleRefresh);

  const {
    removalBlockedMessage,
    showRemoveDialog,
    setShowRemoveDialog,
    isRemoving,
    actionError,
    handleRemove,
  } = memberActions;

  const header = memberHeader({ member, personnel, fullName, memberActions });
  return (
    <>
      <RecordPageFrame
        variant="standard"
        back={EMPLOYEE_BACK}
        number={fullName}
        tools={header.tools}
        state={{
          kind: 'ready',
          title: fullName,
          ...header.identity,
          feedback: actionError && !showRemoveDialog ? <ErrorText>{actionError}</ErrorText> : null,
          ...memberRegions(data, fullName, memberActions),
        }}
      />
      {showRemoveDialog && (
        <MemberRemoveConfirmDialog
          open={showRemoveDialog}
          onOpenChange={setShowRemoveDialog}
          memberName={fullName}
          removalBlockedMessage={removalBlockedMessage ?? undefined}
          error={actionError}
          isRemoving={isRemoving}
          onRemove={handleRemove}
        />
      )}
    </>
  );
}
