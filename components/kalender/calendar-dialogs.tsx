'use client';

import { useEffect } from 'react';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import type { useBanner } from '@/components/ui/banner';
import type { CalendarBoardRow } from '@/lib/calendar/board';
import type { CalendarJob } from '@/lib/jobs/types';
import { isOrgRole, type OrgRole } from '@/lib/roles';
import type { InteractiveCalendarSession, TimeEntry } from '@/lib/time-tracking/types';
import { ShortcutsHelp } from './board/shortcuts-help';
import { CalendarEntryDialog } from './calendar-entry-dialog';
import { CalendarTimeCorrectionDialog } from './calendar-time-correction-dialog';
import { lazyDispatchIssueDialog } from './dispatch-issue-dialog-lazy';
import { JobEventPopover } from './job-event-popover';
import type { CalendarMember } from './members';
import type { CalendarMutations } from './mutations/use-calendar-mutations';
import { lazyParkingContextDialog } from './parking-context-dialog-lazy';
import { ParkingContextOverlay } from './parking-context-overlay';
import type { CalendarData } from './use-calendar-data';
import { useOpenDialogs, useSetDialogs, type CalendarAddEntry } from './calendar-open-dialogs';
import type { CalendarPanels } from './use-calendar-overlays';
import type { CalendarViewScope } from './use-calendar-view-scope';
import type { ParkFlowState } from './use-park-flow';

const { Dialog: EntryDetailsDialog } = lazyDialog(() =>
  import('./entry-details-dialog').then((mod) => mod.EntryDetailsDialog),
);

const lazyScheduleParkedDialog = lazyDialog(() =>
  import('./schedule-parked-dialog').then((mod) => mod.ScheduleParkedDialog),
);

/** The open Parkplatz offers all three dialogs on every card, so opening it downloads them. */
function useParkplatzDialogDownloads(parkplatzOpen: boolean): void {
  useEffect(() => {
    if (!parkplatzOpen) return;
    lazyScheduleParkedDialog.preload();
    lazyParkingContextDialog.preload();
    lazyDispatchIssueDialog.preload();
  }, [parkplatzOpen]);
}

type ShowBanner = ReturnType<typeof useBanner>['showBanner'];

/** The details of the selected session, with the names the calendar already holds. */
function EntryDetailsOverlay({
  session,
  members,
  data,
  currentUserId,
  currentUserRole,
  onClose,
}: {
  session: InteractiveCalendarSession;
  members: CalendarMember[];
  data: CalendarData;
  currentUserId: string;
  currentUserRole: OrgRole;
  onClose: () => void;
}): React.JSX.Element {
  const entryUserRole = members.find(
    (member) => member.user_id === (session.clockIn?.userId || session.clockOut?.userId),
  )?.role;
  return (
    <EntryDetailsDialog
      open
      onOpenChange={(open) => !open && onClose()}
      session={session}
      currentUserRole={currentUserRole}
      currentUserId={currentUserId}
      onRefresh={data.handleSilentRefresh}
      jobName={
        session.jobId ? (data.range.jobs.find((job) => job.id === session.jobId)?.title ?? null) : null
      }
      entryUserRole={entryUserRole !== undefined && isOrgRole(entryUserRole) ? entryUserRole : undefined}
    />
  );
}

/** The dispatch of a parked job, offered to the people the job names. */
function ParkedDispatchOverlay({
  job,
  onClose,
  onIssued,
}: {
  job: CalendarJob;
  onClose: () => void;
  onIssued: () => void;
}): React.JSX.Element {
  return (
    <lazyDispatchIssueDialog.Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      target={{ jobId: job.jobId ?? job.id }}
      defaultRecipientUserIds={job.assignedUserIds}
      onIssued={onIssued}
    />
  );
}

/** The entry dialog a surface gesture opened, with the day, time and person of that gesture. */
function AddEntryOverlay({
  addEntry,
  onClose,
  onManualEntrySuccess,
  onJobSuccess,
}: {
  addEntry: CalendarAddEntry;
  onClose: () => void;
  onManualEntrySuccess: (entries: TimeEntry[]) => void;
  onJobSuccess: () => void;
}): React.JSX.Element {
  return (
    <CalendarEntryDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      preselectedDate={new Date(`${addEntry.date}T12:00:00`)}
      preselectedUserId={addEntry.userId}
      preselectedClockInTime={addEntry.time}
      preselectedClockOutTime={addEntry.endTime}
      onManualEntrySuccess={onManualEntrySuccess}
      onJobSuccess={onJobSuccess}
    />
  );
}

/** The correction a drag of recorded time asks for. */
function TimeCorrectionOverlay({
  organizationId,
  data,
  mutations,
  boardRows,
}: Pick<CalendarDialogsProps, 'organizationId' | 'data' | 'mutations' | 'boardRows'>) {
  if (!mutations.timeCorrectionDraft) return null;
  return (
    <CalendarTimeCorrectionDialog
      organizationId={organizationId}
      draft={mutations.timeCorrectionDraft}
      rows={boardRows}
      onClose={mutations.closeTimeCorrection}
      onSubmitted={data.handleSilentRefresh}
    />
  );
}

type CalendarDialogsProps = {
  organizationId: string;
  panels: CalendarPanels;
  parkFlow: ParkFlowState;
  data: CalendarData;
  viewScope: CalendarViewScope;
  mutations: CalendarMutations;
  members: CalendarMember[];
  boardRows: CalendarBoardRow[];
  isAdminOrManager: boolean;
  currentUserId: string;
  currentUserRole: OrgRole;
  showBanner: ShowBanner;
  announce: (message: string) => void;
  onManualEntrySuccess: (entries: TimeEntry[]) => void;
};

/**
 * The calendar's dialogs and popover. Each one opens from the
 * overlay state; the Parkplatz context dialog settles the park flow that a
 * drag or a card command started.
 */
export function CalendarDialogs(props: CalendarDialogsProps): React.JSX.Element {
  const { panels, parkFlow, data, viewScope, mutations, members, boardRows, isAdminOrManager } = props;
  const { currentUserId, currentUserRole, showBanner, onManualEntrySuccess } = props;
  const { announce } = props;
  const { helpOpen, selectedSession, openCard, addEntry, parkedDispatchJob } = useOpenDialogs();
  const setDialogs = useSetDialogs();
  const { parkingContextJob, scheduleParkedJob, setScheduleParkedJob } = parkFlow;
  const { handleSilentRefresh } = data;
  useParkplatzDialogDownloads(isAdminOrManager && panels.parkplatzOpen);
  const boardRowsForForms = isAdminOrManager ? boardRows : [];
  return (
    <>
      <TimeCorrectionOverlay {...props} />

      {isAdminOrManager && parkingContextJob && (
        <ParkingContextOverlay
          job={parkingContextJob}
          parkFlow={parkFlow}
          data={data}
          showBanner={showBanner}
        />
      )}

      {isAdminOrManager && parkedDispatchJob && (
        <ParkedDispatchOverlay
          job={parkedDispatchJob}
          onClose={() => setDialogs({ parkedDispatchJob: null })}
          onIssued={() => {
            setDialogs({ parkedDispatchJob: null });
            handleSilentRefresh();
          }}
        />
      )}

      {isAdminOrManager && scheduleParkedJob && (
        <lazyScheduleParkedDialog.Dialog
          open
          onOpenChange={(open) => !open && setScheduleParkedJob(null)}
          job={scheduleParkedJob}
          rows={boardRowsForForms}
          onSchedule={(input) => parkFlow.handleScheduleParked(scheduleParkedJob, input)}
        />
      )}

      {isAdminOrManager && addEntry && (
        <AddEntryOverlay
          addEntry={addEntry}
          onClose={() => setDialogs({ addEntry: null })}
          onManualEntrySuccess={onManualEntrySuccess}
          onJobSuccess={() => {
            setDialogs({ addEntry: null });
            announce('Eintrag wurde angelegt.');
            handleSilentRefresh();
          }}
        />
      )}

      <JobEventPopover
        card={openCard}
        onClose={() => setDialogs({ openCard: null })}
        memberNames={viewScope.memberNameMap}
        canEditPlanning={isAdminOrManager}
        rows={boardRowsForForms}
        mutations={isAdminOrManager ? mutations : null}
        onPark={isAdminOrManager ? parkFlow.handlePark : null}
      />

      {selectedSession && (
        <EntryDetailsOverlay
          session={selectedSession}
          members={members}
          data={data}
          currentUserId={currentUserId}
          currentUserRole={currentUserRole}
          onClose={() => setDialogs({ selectedSession: null })}
        />
      )}
      <ShortcutsHelp
        canEditPlanning={isAdminOrManager}
        open={helpOpen}
        onOpenChange={(open) => setDialogs({ helpOpen: open })}
      />
    </>
  );
}
