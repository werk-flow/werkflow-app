import { useState } from 'react';
import { EntryDetailsDialog } from '@/components/kalender/entry-details-dialog';
import { MonthCellEntry } from '@/components/kalender/month-view/month-cell-entry';
import { Button } from '@/components/ui/button';
import { createSessionFromCalendarBlock } from '@/lib/time-tracking/calendar-blocks';
import type { InteractiveCalendarSession, WorkSession } from '@/lib/time-tracking/types';
import { monthCellItemsByDate } from '@/lib/calendar/month-cell-items';
import type { CalendarSurfaceActions } from '@/components/kalender/board/types';
import { calendarWorkBlock, type RecordedWorkBlock } from '../time-approval-boundaries';
import { useRouteProps } from '../route-props';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

const readWorkBlock = () => structuredClone(window.uiContractWorkBlock);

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

function recordedSession(recorded: RecordedWorkBlock): InteractiveCalendarSession {
  const { block, settings } = calendarWorkBlock(recorded);
  const session = createSessionFromCalendarBlock(block, new Date(), settings);
  return {
    ...session,
    employeeName: recorded.employeeName ?? null,
    jobId: recorded.jobId ?? session.jobId,
  };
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
        currentUserRole={recorded?.own ? 'employee' : 'buero'}
        currentUserId={recorded?.own ? 'contract-worker' : 'contract-office'}
        entryUserRole="employee"
        onRefresh={() => setRefreshes((count) => count + 1)}
      />
    </>
  );
}

mountFixture(
  <ContractPage>
    <EntryDetailsHost />
  </ContractPage>,
);
