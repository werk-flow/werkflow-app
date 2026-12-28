// Saving the edit draft of the calendar entry details dialog: the changed
// times, the new breaks and the removed breaks go to the server in one call,
// which saves the block whole or not at all.

import { SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import { saveEntryBlock } from '@/lib/time-tracking/entry-block-actions';
import { isEntryInClosedPeriod, type ClosedTimePeriod } from '@/lib/time-tracking/closed-period-dates';
import { isUuid } from '@/lib/validation/uuid';
import type { TimeEntry } from '@/lib/time-tracking/types';
import type { EntryDetailsCommandContext } from './entry-details-commands';
import { formatActionError } from './entry-details-labels';
import { applyDatePart, validateEntryDetailsTimeline, type EditableBreak } from './entry-details-timeline';
import type { EntryDetailsDraft } from './use-entry-details-draft';
import type { EntryDetailsSnapshot } from './use-entry-details-session';

type BlockEdit = Parameters<typeof saveEntryBlock>[0];
type EntryChange = BlockEdit['changes'][number];

/** The new time of an entry whose time was changed. */
function movedEntry(entry: TimeEntry | null, edited: Date | null): EntryChange[] {
  return entry && edited && edited.getTime() !== new Date(entry.timestamp).getTime()
    ? [{ id: entry.id, timestamp: edited.toISOString() }]
    : [];
}

/**
 * The recorded breaks of a block that shows the automatic rule's breaks instead: nobody edits them,
 * and they go with the block to the day chosen for it.
 */
function movedHiddenBreaks(
  { startEntry, sessionEntriesForReview }: EntryDetailsSnapshot,
  day: Date | null,
): EntryChange[] {
  if (!day) return [];
  return sessionEntriesForReview
    .filter(({ id, entryType }) => id !== startEntry?.id && ['break_start', 'break_end'].includes(entryType))
    .flatMap((entry) =>
      movedEntry(entry, applyDatePart(new Date(entry.timestamp), day, entry.timestamp, entry.entryType)),
    );
}

/** What the draft changes in the recorded block. */
function collectBlockChanges(
  snapshot: EntryDetailsSnapshot,
  draft: EntryDetailsDraft,
): Pick<BlockEdit, 'changes' | 'addedBreaks' | 'removedIds'> | null {
  const { startEntry, actualClockOutEntry, isAutomaticBreakMode } = snapshot;
  const editedBreaks = isAutomaticBreakMode ? [] : draft.editedBreaks;
  if ((draft.editedClockIn && !startEntry) || (draft.editedClockOut && !actualClockOutEntry)) return null;
  for (const { isNew, breakStartEntry, breakEndEntry, breakEnd } of editedBreaks) {
    if (!isNew && (!breakStartEntry || (breakEnd && !breakEndEntry))) return null;
  }
  const changes = [
    ...movedEntry(startEntry, draft.editedClockIn),
    ...movedEntry(actualClockOutEntry, draft.editedClockOut),
    ...editedBreaks.flatMap((workBreak) => [
      ...movedEntry(workBreak.breakStartEntry, workBreak.breakStart),
      ...movedEntry(workBreak.breakEndEntry, workBreak.breakEnd),
    ]),
    ...(isAutomaticBreakMode ? movedHiddenBreaks(snapshot, draft.editedBlockDate) : []),
  ];
  const removedIds: string[] = [];
  for (const { breakStartEntry, breakEndEntry } of isAutomaticBreakMode ? [] : draft.removedBreaks) {
    if (!breakStartEntry) return null;
    removedIds.push(breakStartEntry.id);
    // Without a clock-out the block ends with its last break, so that end stays, closes the block
    // and goes with it to the chosen day.
    if (
      breakEndEntry &&
      !actualClockOutEntry &&
      breakEndEntry.id === snapshot.interactiveSession.clockOut?.id
    ) {
      const recordedEnd = new Date(breakEndEntry.timestamp);
      const end =
        draft.editedBlockDate && applyDatePart(recordedEnd, draft.editedBlockDate, recordedEnd, 'clock_out');
      const [move] = movedEntry(breakEndEntry, end);
      changes.push({ ...move, id: breakEndEntry.id, entryType: 'clock_out', jobId: null });
    } else if (breakEndEntry) removedIds.push(breakEndEntry.id);
  }
  return {
    changes,
    addedBreaks: editedBreaks.flatMap(({ isNew, breakStart, breakEnd }) =>
      isNew && breakEnd ? [{ start: breakStart.toISOString(), end: breakEnd.toISOString() }] : [],
    ),
    removedIds,
  };
}

/**
 * True when the block or a time the draft moves it to lies in a closed
 * period: the server refuses the save with `period_closed`, so the dialog
 * says so before the first request.
 */
function touchesClosedPeriod(
  snapshot: EntryDetailsSnapshot,
  { changes, addedBreaks }: Pick<BlockEdit, 'changes' | 'addedBreaks'>,
  closedPeriods: readonly ClosedTimePeriod[],
): boolean {
  if (!closedPeriods.length) return false;
  const closed = (entry: Pick<TimeEntry, 'entryType' | 'timestamp'>) =>
    isEntryInClosedPeriod(entry, closedPeriods);
  const changed = new Map(changes.map((change) => [change.id, change]));
  for (const entry of snapshot.sessionEntriesForReview) {
    if (closed(entry)) return true;
    const change = changed.get(entry.id);
    if (!change) continue;
    const entryType = change.entryType ?? entry.entryType;
    const timestamp = change.timestamp ?? entry.timestamp;
    if (closed({ entryType, timestamp })) return true;
  }
  return addedBreaks.some(
    ({ start, end }) =>
      closed({ entryType: 'break_start', timestamp: start }) ||
      closed({ entryType: 'break_end', timestamp: end }),
  );
}

export function saveEntryDetailsEdit({
  context,
  snapshot,
  draft,
  displayedBreaks,
  closedPeriods,
}: {
  context: EntryDetailsCommandContext;
  snapshot: EntryDetailsSnapshot;
  draft: EntryDetailsDraft;
  displayedBreaks: EditableBreak[];
  closedPeriods: readonly ClosedTimePeriod[];
}): void {
  const { runAction, showBanner, setError, onOpenChange, onRefresh } = context;
  const { hasCanonicalSegment, entryOrganizationId, entryUserId } = snapshot;
  setError(null);

  if (hasCanonicalSegment) {
    draft.setIsEditing(false);
    setError('Kanonische Zeitsegmente können hier nicht bearbeitet werden.');
    return;
  }

  const validationError = validateEntryDetailsTimeline({
    editedClockIn: draft.editedClockIn,
    editedClockOut: draft.editedClockOut,
    displayedBreaks,
    clockInDate: snapshot.clockInDate,
    clockOutDate: snapshot.clockOutDate,
    isClockedOut: snapshot.isClockedOut,
    dayEntries: snapshot.interactiveSession.dayEntries ?? snapshot.sessionEntriesForReview,
    clockOutId: snapshot.actualClockOutEntry?.id,
  });
  if (validationError) {
    setError(validationError);
    return;
  }
  const edit = collectBlockChanges(snapshot, draft);
  if (!edit) {
    setError(formatActionError('invalid_input'));
    return;
  }
  if (touchesClosedPeriod(snapshot, edit, closedPeriods)) {
    setError(SHARED_FAILURE_MESSAGES.period_closed);
    return;
  }

  // The calendar closes a block nobody clocked out of with an end of its own, which is no recorded entry.
  const recorded = snapshot.sessionEntriesForReview.filter((entry) => isUuid(entry.id));
  const recordedIds = new Set(recorded.map((entry) => entry.id));
  const writtenIds = [...edit.changes.map((change) => change.id), ...edit.removedIds];
  if (!entryOrganizationId || !entryUserId || writtenIds.some((id) => !recordedIds.has(id))) {
    setError(formatActionError('invalid_input'));
    return;
  }

  void runAction('save', async () => {
    try {
      if (writtenIds.length + edit.addedBreaks.length > 0) {
        const result = await saveEntryBlock({
          organizationId: entryOrganizationId,
          userId: entryUserId,
          entries: recorded.map((entry) => ({ id: entry.id, version: entry.updatedAt })),
          ...edit,
        });
        if (!result.success) {
          setError(formatActionError(result));
          return;
        }
      }
      onOpenChange(false);
      showBanner({
        variant: 'success',
        message: 'Arbeitszeit wurde gespeichert.',
      });
      onRefresh();
    } catch {
      setError('Die Änderung konnte nicht gespeichert werden. Bitte versuche es erneut.');
    }
  });
}
