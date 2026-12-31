'use client';

import { useState, type ReactElement } from 'react';
import { ApprovalSections, type ApprovalSectionsProps } from './approval-sections';
import { HistoryColumns, HistoryLoading } from './entry-history-skeleton';
import { EntryHistory, SectionPlaceholder, TimeCorrectionRequests } from './zeiterfassung-lazy-sections';
import { ZeiterfassungDashboard } from './zeiterfassung-dashboard';
import { TimeCorrectionRequestsSkeleton } from './time-correction-requests-skeleton';
import { TimeViewTabs } from './time-view-tabs';
import { TimeViews } from './zeiterfassung-dashboard-layout';

import type { MemberListEntry } from '@/lib/members/profile-name';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { timeViewOf, type TimeView } from '@/components/zeiterfassung/time-view';
import type { ZeiterfassungOverview } from '@/lib/time-tracking/types';

interface ZeiterfassungContentProps extends ApprovalSectionsProps {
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
  const office = canDoOfficeWork(currentUserRole);
  const content = {
    overview: (
      <ZeiterfassungDashboard
        organizationId={organizationId}
        userId={userId}
        initialOverview={initialOverview}
      />
    ),
    approvals: (
      <ApprovalSections
        organizationId={organizationId}
        userId={userId}
        canApproveTime={canApproveTime}
        canApproveLeave={canApproveLeave}
        isAdmin={isAdmin}
        currentUserRole={currentUserRole}
      />
    ),
    history: (
      <HistoryColumns
        office={office}
        corrections={
          <SectionPlaceholder value={<TimeCorrectionRequestsSkeleton mode="history" />}>
            <TimeCorrectionRequests organizationId={organizationId} mode="history" />
          </SectionPlaceholder>
        }
      >
        <SectionPlaceholder value={<HistoryLoading office={office} />}>
          <EntryHistory organizationId={organizationId} members={members} showDirectEntryChanges={office} />
        </SectionPlaceholder>
      </HistoryColumns>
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
