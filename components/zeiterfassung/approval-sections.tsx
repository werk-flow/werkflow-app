'use client';

import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import type { OrgRole } from '@/lib/roles';
import { PendingApprovalsSkeleton } from './pending-approvals-layout';
import { ApprovalListSkeleton, VacationApprovalsSkeleton } from './vacation-approvals-layout';
import { TimeCorrectionRequestsSkeleton } from './time-correction-requests-skeleton';
import {
  PendingApprovals,
  SectionPlaceholder,
  TimeCorrectionRequests,
  VacationApprovals,
} from './zeiterfassung-lazy-sections';

export interface ApprovalSectionsProps {
  organizationId: string;
  userId: string;
  canApproveTime: boolean;
  canApproveLeave: boolean;
  isAdmin: boolean;
  currentUserRole: OrgRole;
}

export function ApprovalSections({
  organizationId,
  userId,
  canApproveTime,
  canApproveLeave,
  isAdmin,
  currentUserRole,
}: ApprovalSectionsProps) {
  // Start the three reads independently. The single vacation view places its approved rows
  // after the time decisions in the DOM, so keyboard and reading order match the screen.
  const [leaveEmpty, setLeaveEmpty] = useState(false);
  const [correctionsEmpty, setCorrectionsEmpty] = useState(false);
  const [barSlot, setBarSlot] = useState<HTMLDivElement | null>(null);
  const [approvedSlot, setApprovedSlot] = useState<HTMLDivElement | null>(null);
  const [approvedContent, setApprovedContent] = useState<HTMLDivElement | null>(null);
  const plansWork = canDoOfficeWork(currentUserRole);

  // The slot mounts before the download finishes. Keep its placeholder until the portal
  // commits, even when the loaded section has no approved rows to show.
  function placeApproved(section: ReactNode) {
    if (!approvedSlot) return null;
    return createPortal(
      <div className="contents" ref={setApprovedContent}>
        {section}
      </div>,
      approvedSlot,
    );
  }

  return (
    <div className="flex flex-col gap-6 md:gap-7">
      {canApproveLeave && (
        <SectionPlaceholder
          value={
            canApproveTime ? (
              <ApprovalListSkeleton pending plansWork={plansWork} />
            ) : (
              <VacationApprovalsSkeleton plansWork={plansWork} />
            )
          }
        >
          <VacationApprovals
            onEmptyChange={setLeaveEmpty}
            plansWork={plansWork}
            placeApproved={canApproveTime ? placeApproved : undefined}
          />
        </SectionPlaceholder>
      )}
      {canApproveTime && (
        <>
          <SectionPlaceholder value={<TimeCorrectionRequestsSkeleton mode="approvals" />}>
            <TimeCorrectionRequests
              organizationId={organizationId}
              mode="approvals"
              barSlot={barSlot}
              onEmptyChange={setCorrectionsEmpty}
            />
          </SectionPlaceholder>
          <SectionPlaceholder value={<PendingApprovalsSkeleton />}>
            <PendingApprovals
              otherQueuesEmpty={correctionsEmpty && (!canApproveLeave || leaveEmpty)}
              organizationId={organizationId}
              isAdmin={isAdmin}
              currentUserRole={currentUserRole}
              currentUserId={userId}
            />
          </SectionPlaceholder>
        </>
      )}
      {canApproveTime && canApproveLeave && (
        <div className="contents" ref={setApprovedSlot}>
          {!approvedContent && <ApprovalListSkeleton pending={false} />}
        </div>
      )}
      {/* The selection bar reserves space after the last section, even when leave follows the corrections. */}
      {canApproveTime && <div className="contents" ref={setBarSlot} />}
    </div>
  );
}
