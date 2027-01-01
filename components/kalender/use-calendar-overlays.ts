'use client';

import { useCallback, useMemo, useState } from 'react';
import { isOrgRole } from '@/lib/roles';
import type { WorkSession } from '@/lib/time-tracking/types';
import { useOrganization } from '@/components/organization/organization-context';
import { useClosedTimePeriods } from '@/components/zeiterfassung/use-closed-time-periods';
import { useTimeApprovalHolder } from '@/components/zeiterfassung/use-time-approval-holder';
import type { CalendarSurfaceActions } from './board/types';
import { useSetDialogs } from './calendar-open-dialogs';
import { memberDisplayName, type CalendarMember } from './members';

/** Which panel stands beside the calendar. */
export function useCalendarPanels() {
  const [parkplatzOpen, setParkplatzOpen] = useState(false);
  const [dispatchPanelOpen, setDispatchPanelOpen] = useState(false);
  return {
    parkplatzOpen,
    setParkplatzOpen,
    dispatchPanelOpen,
    setDispatchPanelOpen,
  };
}

export type CalendarPanels = ReturnType<typeof useCalendarPanels>;

/** What a gesture on a calendar surface opens: the card popover, the entry dialog, the park flow or the session details. */
export function useCalendarSurfaceActions({
  isAdminOrManager,
  onPark,
  members,
}: {
  isAdminOrManager: boolean;
  onPark: CalendarSurfaceActions['onPark'];
  members: CalendarMember[];
}): { surfaceActions: CalendarSurfaceActions; handleSessionClick: (session: WorkSession) => void } {
  const setDialogs = useSetDialogs();
  // The calendar is scoped to the active organization, so its closed periods are that organization's.
  const { activeOrgId } = useOrganization();
  const closedPeriods = useClosedTimePeriods(activeOrgId);
  const approvalHolder = useTimeApprovalHolder(activeOrgId, isAdminOrManager);
  const surfaceActions = useMemo<CalendarSurfaceActions>(
    () => ({
      isManager: isAdminOrManager,
      onOpenCard: (job, element, row, details) =>
        setDialogs({ openCard: { job, anchor: element, row, details } }),
      onAddEntry: (input) => setDialogs({ addEntry: input }),
      onPark,
      closedPeriods,
      approvalHolder,
    }),
    [onPark, isAdminOrManager, setDialogs, closedPeriods, approvalHolder],
  );

  const handleSessionClick = useCallback(
    (session: WorkSession) => {
      const sessionUserId = session.clockIn?.userId || session.clockOut?.userId;
      const sessionMember = members.find((member) => member.user_id === sessionUserId);
      setDialogs({
        selectedSession: {
          ...session,
          employeeName: sessionMember ? memberDisplayName(sessionMember) : null,
          ...(sessionMember && isOrgRole(sessionMember.role) ? { employeeRole: sessionMember.role } : {}),
        },
      });
    },
    [members, setDialogs],
  );
  return { surfaceActions, handleSessionClick };
}
