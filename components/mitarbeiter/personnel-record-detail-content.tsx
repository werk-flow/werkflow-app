'use client';

import { RecordPageFrame } from '@/components/shared/record-page-frame';
import { EMPLOYEE_BACK } from './mitarbeiter-detail-labels';
import { personnelSections } from './mitarbeiter-detail-personnel-sections';
import { PersonnelInviteDialog } from '@/components/mitarbeiter/personnel-invite-dialog';
import { AccessStateBadge, EmploymentStateBadge } from '@/components/mitarbeiter/personnel-state-badges';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { formatEmployeeRecordName, getAccessState, getEmploymentState } from '@/lib/personnel/types';
import type { PersonnelDetail } from '@/lib/personnel/actions';
import type { PersonnelQualificationSummaryData } from './personnel-qualification-summary';
import type { PersonnelLifecycleView } from '@/lib/personnel/lifecycle-actions';

interface PersonnelRecordDetailContentProps {
  detail: PersonnelDetail;
  /** Null when the names could not be read: the history says so with a retry. */
  actorNames: Record<string, string> | null;
  canEdit: boolean;
  qualificationSummary: PersonnelQualificationSummaryData | null;
  /** `null` when the lifecycle failed to load. */
  lifecycle: PersonnelLifecycleView | null;
  canAdministerAccess: boolean;
}

/**
 * Detail surface for personnel records without an active membership: future
 * starters, personnel without app access, and exited people. Members with an
 * active login keep the richer Mitarbeiter detail (clock status, jobs, docs).
 */
export function PersonnelRecordDetailContent({
  detail,
  actorNames,
  canEdit,
  qualificationSummary,
  lifecycle,
  canAdministerAccess,
}: PersonnelRecordDetailContentProps) {
  const { record, hasPendingInvite } = detail;

  useRealtimeRouterRefresh({
    tables: [
      'employee_records',
      // The person's name, address and whether they deleted their login.
      'profile_signals',
      'employment_conditions',
      'work_schedules',
      'organization_invites',
      'teams',
      'team_memberships',
      'organization_capabilities',
      'employee_capabilities',
    ],
  });

  const name = formatEmployeeRecordName(record, detail.profileName);
  const employmentState = getEmploymentState(record);
  const accessState = getAccessState(record, hasPendingInvite, detail.loginDeleted);

  const sections = personnelSections({
    personnel: detail,
    actorNames,
    canEdit,
    qualificationSummary,
    lifecycle,
    canAdministerAccess,
  });
  const invite = canEdit && accessState === 'ohne_zugang' && !detail.loginDeleted;
  return (
    <RecordPageFrame
      variant="standard"
      back={EMPLOYEE_BACK}
      number={name}
      state={{
        kind: 'ready',
        title: name,
        customer: record.employeeNumber ? `Personalnummer ${record.employeeNumber}` : detail.profileEmail,
        badges: (
          <span className="flex flex-wrap items-center gap-1.5">
            {invite && <EmploymentStateBadge state={employmentState} />}
            <AccessStateBadge state={accessState} />
          </span>
        ),
        next: invite
          ? {
              title: 'Organisationszugang',
              content: (
                <div className="grid md:block">
                  <PersonnelInviteDialog recordId={record.id} personName={name} />
                </div>
              ),
            }
          : { title: 'Beschäftigungsstatus', detail: <EmploymentStateBadge state={employmentState} /> },
        facts: sections.facts,
        main: sections.main,
        side: { afterMain: sections.afterMain },
        history: sections.history,
      }}
    />
  );
}
