'use client';

import { useState, type ReactElement } from 'react';
import { EntryHistory, PendingApprovals, VacationApprovals } from './zeiterfassung-lazy-sections';
import { ZeiterfassungDashboard } from './zeiterfassung-dashboard';
import { TimeCorrectionRequests } from './time-correction-requests';
import { TimeViewTabs } from './time-view-tabs';
import { TimeViews } from './zeiterfassung-dashboard-layout';

import type { MemberListEntry } from '@/lib/members/profile-name';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { type OrgRole } from '@/lib/roles';
import { timeViewOf, type TimeView } from '@/components/zeiterfassung/time-view';
import type { ZeiterfassungOverview } from '@/lib/time-tracking/types';

interface ZeiterfassungContentProps {
  organizationId: string;
  userId: string;
  canApproveTime: boolean;
  canApproveLeave: boolean;
  isAdmin: boolean;
  currentUserRole: OrgRole;
  initialView: TimeView;
  /** Members for the history filter (admin/manager only) */
  members?: MemberListEntry[];
  /** Null when a server read of the overview failed: the day shows the failure with retry. */
  initialOverview: ZeiterfassungOverview | null;
}

export function ZeiterfassungContent({
  organizationId,
  userId,
  canApproveTime,
  canApproveLeave,
  isAdmin,
  currentUserRole,
  initialView,
  members = [],
  initialOverview,
}: ZeiterfassungContentProps) {
  const [chosen, setView] = useState(initialView);
  const approves = canApproveTime || canApproveLeave;
  // A person can lose the right to approve while „Anträge“ is open.
  const view = timeViewOf(chosen, approves);
  const timeApprovals = canApproveTime ? (
    <>
      <TimeCorrectionRequests organizationId={organizationId} mode="approvals" />
      <PendingApprovals
        organizationId={organizationId}
        isAdmin={isAdmin}
        currentUserRole={currentUserRole}
        currentUserId={userId}
      />
    </>
  ) : null;
  const content = {
    overview: (
      <ZeiterfassungDashboard
        organizationId={organizationId}
        userId={userId}
        initialOverview={initialOverview}
      />
    ),
    approvals: canApproveLeave ? (
      <VacationApprovals plansWork={canDoOfficeWork(currentUserRole)}>{timeApprovals}</VacationApprovals>
    ) : (
      <div className="flex flex-col gap-7">{timeApprovals}</div>
    ),
    history: (
      <div className="space-y-8">
        <TimeCorrectionRequests organizationId={organizationId} mode="history" />
        <EntryHistory
          organizationId={organizationId}
          members={members}
          showDirectEntryChanges={canDoOfficeWork(currentUserRole)}
        />
      </div>
    ),
  } satisfies Record<TimeView, ReactElement>;

  return (
    <TimeViews>
      <TimeViewTabs
        approves={approves}
        value={view}
        onChange={setView}
        panel={{ kind: 'ready', content: content[view] }}
      />
    </TimeViews>
  );
}
