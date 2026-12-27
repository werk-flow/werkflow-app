'use client';

import { useMemo } from 'react';

import { getAutomaticBreakRanges, type AutomaticBreakRange } from '@/lib/time-tracking/settings';
import type { TimeEntry } from '@/lib/time-tracking/types';
import {
  applyDatePart,
  buildDraftEntry,
  buildEditableBreaks,
  getBlockWorkMinutes,
  getBreakMinutesInBlock,
  type EditableBreak,
} from './entry-details-timeline';
import type { EntryDetailsDraft } from './use-entry-details-draft';
import type { EntryDetailsSnapshot } from './use-entry-details-session';

export type EntryDetailsDisplayedBreaks = {
  displayedBreaks: EditableBreak[];
  /** The minutes a shown break takes of the block, as the totals count it. */
  breakMinutes: (workBreak: EditableBreak) => number;
  totalBreakMinutes: number;
  totalWorkMinutes: number | null;
};

/** The automatic breaks as breaks the dialog can show. */
function automaticEditableBreaks(
  automaticBreaks: AutomaticBreakRange[],
  entryUserId: string | undefined,
  entryOrganizationId: string | null,
): EditableBreak[] {
  const automaticEntry = (id: string, entryType: 'break_start' | 'break_end', at: Date) => ({
    ...buildDraftEntry(id, entryType, at, entryUserId, entryOrganizationId ?? undefined),
    isManual: false,
  });
  return buildEditableBreaks(
    automaticBreaks.map((automaticBreak, index) => {
      const suffix = index === 0 ? '' : `-${index + 1}`;
      return {
        breakStart: automaticEntry(`auto-break${suffix}-start`, 'break_start', automaticBreak.breakStart),
        breakEnd: automaticEntry(`auto-break${suffix}-end`, 'break_end', automaticBreak.breakEnd),
      };
    }),
  );
}

/**
 * Where a closed block ends that no clock-out closes: with its last break, or where the next work
 * began. An edited end of that break is the block's end. On a new day the shown end keeps its time;
 * the save moves only the end of a break, never the start of the next work.
 */
function endWithoutClockOut(
  end: TimeEntry | null,
  editedBreaks: EditableBreak[],
  editedBlockDate: Date | null,
): Date | null {
  if (!end) return null;
  const lastBreak = editedBreaks.find((workBreak) => workBreak.breakEndEntry?.id === end.id);
  if (lastBreak?.breakEnd) return lastBreak.breakEnd;
  const recordedEnd = new Date(end.timestamp);
  return editedBlockDate
    ? applyDatePart(recordedEnd, editedBlockDate, end.timestamp, end.entryType)
    : recordedEnd;
}

/**
 * The breaks the dialog shows (the draft, or the one derived from the
 * organization's automatic break rule) and the block totals that follow. Only
 * an open block and its open break run until now.
 */
export function useEntryDetailsDisplayedBreaks(
  snapshot: EntryDetailsSnapshot,
  draft: EntryDetailsDraft,
): EntryDetailsDisplayedBreaks {
  const {
    interactiveSession,
    isAutomaticBreakMode,
    clockInDate,
    clockOutDate,
    entryUserId,
    entryOrganizationId,
  } = snapshot;
  const { breakPolicy, breakDayPosition, clockOut: endEntry, boundaryAt } = interactiveSession;
  const { editedClockIn, editedClockOut, editedBreaks, editedBlockDate } = draft;

  const blockStart = editedClockIn ?? clockInDate;
  const blockEnd = useMemo(
    () =>
      editedClockOut ??
      clockOutDate ??
      endWithoutClockOut(endEntry, editedBreaks, editedBlockDate) ??
      (boundaryAt ? new Date(boundaryAt) : new Date()),
    [editedClockOut, clockOutDate, endEntry, editedBreaks, editedBlockDate, boundaryAt],
  );

  const automaticDisplayBreaks = useMemo(
    () =>
      isAutomaticBreakMode
        ? automaticEditableBreaks(
            getAutomaticBreakRanges(blockStart, blockEnd, breakPolicy, breakDayPosition),
            entryUserId,
            entryOrganizationId,
          )
        : [],
    [
      blockStart,
      blockEnd,
      breakPolicy,
      breakDayPosition,
      entryUserId,
      entryOrganizationId,
      isAutomaticBreakMode,
    ],
  );
  // A delegate gets the computed breaks alone, without the rest of the day's minutes.
  const displayedBreaks = !isAutomaticBreakMode
    ? editedBreaks
    : !draft.isEditing && !breakDayPosition && interactiveSession.breaks
      ? buildEditableBreaks(interactiveSession.breaks)
      : automaticDisplayBreaks;
  const breakMinutes = (workBreak: EditableBreak) => getBreakMinutesInBlock(workBreak, blockStart, blockEnd);
  const totalBreakMinutes = displayedBreaks.reduce((total, workBreak) => total + breakMinutes(workBreak), 0);
  const totalWorkMinutes = blockStart ? getBlockWorkMinutes(blockStart, blockEnd, displayedBreaks) : null;

  return { displayedBreaks, breakMinutes, totalBreakMinutes, totalWorkMinutes };
}
