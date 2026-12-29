'use client';

import { useState } from 'react';
import { SubmissionNotes } from './pending-approvals-layout';
import type { PendingSession, ChangeRequestWithDetails } from '@/lib/time-tracking/types';
import type { OrgRole } from '@/lib/roles';
import { ChangeRequestRow, SessionRequestRow } from './pending-approvals-cards';

// Union type for all request types
type PendingApprovalItem =
  | { type: 'session'; data: PendingSession; retained?: boolean }
  | { type: 'edit'; data: ChangeRequestWithDetails }
  | { type: 'delete'; data: ChangeRequestWithDetails };

// Combine and sort all items by creation date
export function combinePendingApprovalItems(
  sessions: PendingSession[],
  changeRequests: ChangeRequestWithDetails[],
): PendingApprovalItem[] {
  const allItems: PendingApprovalItem[] = [
    ...sessions.map((s) => ({ type: 'session' as const, data: s })),
    ...changeRequests.map((r) => ({
      type: r.changeType,
      data: r,
    })),
  ].sort((a, b) => {
    const dateA =
      a.type === 'session'
        ? new Date(a.data.clockIn?.createdAt || a.data.clockOut?.createdAt || 0)
        : new Date(a.data.createdAt);
    const dateB =
      b.type === 'session'
        ? new Date(b.data.clockIn?.createdAt || b.data.clockOut?.createdAt || 0)
        : new Date(b.data.createdAt);
    return dateB.getTime() - dateA.getTime();
  });
  return allItems;
}

type PendingApprovalsListProps = {
  allItems: PendingApprovalItem[];
  onRefresh: () => void;
  reviewPendingSession: (session: PendingSession, decision: 'approved' | 'rejected') => Promise<void>;
  reviewPendingChangeRequest: (
    request: ChangeRequestWithDetails,
    decision: 'approve' | 'reject',
  ) => Promise<void>;
  currentUserRole: OrgRole;
  currentUserId: string;
};

export function PendingApprovalsList({
  allItems,
  onRefresh,
  reviewPendingSession,
  reviewPendingChangeRequest,
  currentUserRole,
  currentUserId,
}: PendingApprovalsListProps) {
  // Only the editor survives a removal. Its keyed row owns neither a decision nor a place in the count.
  const [edited, setEdited] = useState<PendingSession>();
  const items = [...allItems];
  if (edited && !allItems.some((item) => item.type === 'session' && item.data.id === edited.id))
    items.push({ type: 'session', data: edited, retained: true });
  // Hidden while empty: PendingApprovals shows one empty state for all permitted queues.
  if (!items.length) return null;
  return (
    <>
      {allItems.length > 0 && <SubmissionNotes />}
      <ul className="divide-y" hidden={!allItems.length}>
        {items.map((item) => {
          if (item.type === 'session') {
            return (
              <SessionRequestRow
                key={`session-${item.data.id}`}
                session={item.data}
                editing={edited?.id === item.data.id}
                onEditingChange={(active) => setEdited(active ? item.data : undefined)}
                decisions={
                  item.retained
                    ? undefined
                    : {
                        onApprove: () => void reviewPendingSession(item.data, 'approved'),
                        onReject: () => void reviewPendingSession(item.data, 'rejected'),
                      }
                }
                onRefresh={onRefresh}
                currentUserRole={currentUserRole}
                currentUserId={currentUserId}
              />
            );
          }

          return (
            <ChangeRequestRow
              key={`change-${item.data.id}`}
              request={item.data}
              type={item.type}
              onApprove={() => void reviewPendingChangeRequest(item.data, 'approve')}
              onReject={() => void reviewPendingChangeRequest(item.data, 'reject')}
            />
          );
        })}
      </ul>
    </>
  );
}
