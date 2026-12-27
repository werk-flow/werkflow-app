'use client';

import { useState } from 'react';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import type { OrgRole } from '@/lib/roles';
import { ApprovalListSkeleton } from './vacation-approvals-layout';
import { TimeCorrectionRequests } from './time-correction-requests';
import { PendingApprovals, VacationApprovals } from './zeiterfassung-lazy-sections';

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
  const [approvedSlot, setApprovedSlot] = useState<HTMLDivElement | null>(null);
  return (
    <div className="flex flex-col gap-6 md:gap-7">
      {canApproveLeave && (
        <VacationApprovals
          plansWork={canDoOfficeWork(currentUserRole)}
          approvedSlot={canApproveTime ? approvedSlot : undefined}
        />
      )}
      {canApproveTime && (
        <>
          <TimeCorrectionRequests organizationId={organizationId} mode="approvals" />
          <PendingApprovals
            organizationId={organizationId}
            isAdmin={isAdmin}
            currentUserRole={currentUserRole}
            currentUserId={userId}
          />
        </>
      )}
      {canApproveTime && canApproveLeave && (
        <div className="contents" ref={setApprovedSlot}>
          {!approvedSlot && <ApprovalListSkeleton pending={false} />}
        </div>
      )}
    </div>
  );
}
