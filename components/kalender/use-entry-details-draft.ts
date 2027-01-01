'use client';

import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { entryBusinessDate } from '@werkflow/domain/time-entries';
import type { TimeEntry } from '@/lib/time-tracking/types';
import { parseIsoLocalDate } from '@/lib/utils';

import {
  applyDatePart,
  buildEditableBreaks,
  buildNewEditableBreak,
  moveBreakToDay,
  pickedBlockDay,
  type EditableBreak,
} from './entry-details-timeline';
import type { EntryDetailsSnapshot } from './use-entry-details-session';

/**
 * The times of the entry details dialog and the handlers that change them: the typed ones while
 * somebody edits, else the recorded ones as last read.
 */
export type EntryDetailsDraft = {
  isEditing: boolean;
  setIsEditing: Dispatch<SetStateAction<boolean>>;
  error: string | null;
  setError: Dispatch<SetStateAction<string | null>>;
  editedClockIn: Date | null;
  setEditedClockIn: (value: Date) => void;
  editedClockOut: Date | null;
  setEditedClockOut: (value: Date) => void;
  editedBreaks: EditableBreak[];
  removedBreaks: EditableBreak[];
  editedBlockDate: Date | null;
  /** The block's entries as the form opened with them: a save refuses when one has changed since. */
  readOpenedEntries: () => TimeEntry[];
  handleStartEdit: () => void;
  handleCancelEdit: () => void;
  handleAddBreak: () => void;
  handleStartEditWithBreak: () => void;
  handleRemoveBreak: (key: string) => void;
  handleBreakChange: (key: string, field: 'breakStart' | 'breakEnd', value: Date) => void;
  handleBlockDateChange: (nextDate: Date | undefined) => void;
};

type DraftTimes = Pick<
  EntryDetailsDraft,
  'editedClockIn' | 'editedClockOut' | 'editedBreaks' | 'editedBlockDate'
>;

/**
 * The recorded or typed times as the dialog shows them: on the day the person chose for the block,
 * else on their own day, which the date field then shows as midnight on the device. The recorded
 * block may change while the form is open, so its day counts only for a draft without any time.
 */
function timesOnBlockDay(
  times: DraftTimes,
  blockReferenceDate: Date | null,
  clockInTimestamp: string | null,
  clockOutTimestamp: string | null,
): DraftTimes {
  const { editedClockIn, editedClockOut, editedBreaks, editedBlockDate: chosenDay } = times;
  if (!chosenDay) {
    const draftTime = editedClockIn ?? editedClockOut ?? editedBreaks[0]?.breakStart;
    const reference = draftTime ?? blockReferenceDate;
    if (!reference) return times;
    const start = draftTime ? editedClockIn : clockInTimestamp;
    const end = draftTime ? editedClockOut : clockOutTimestamp;
    const day =
      !start && end
        ? entryBusinessDate({ entryType: 'clock_out', timestamp: reference.toISOString() })
        : formatBerlinLocalDate(reference);
    return { ...times, editedBlockDate: parseIsoLocalDate(day) ?? null };
  }
  return {
    editedClockIn:
      editedClockIn && applyDatePart(editedClockIn, chosenDay, clockInTimestamp ?? editedClockIn, 'clock_in'),
    editedClockOut:
      editedClockOut &&
      applyDatePart(editedClockOut, chosenDay, clockOutTimestamp ?? editedClockOut, 'clock_out'),
    editedBreaks: editedBreaks.map((workBreak) => moveBreakToDay(workBreak, chosenDay)),
    editedBlockDate: chosenDay,
  };
}

type DraftBreakEdits = {
  editedBreaks: EditableBreak[];
  setEditedBreaks: Dispatch<SetStateAction<EditableBreak[]>>;
  setRemovedBreaks: Dispatch<SetStateAction<EditableBreak[]>>;
};

/** The edits of one break. */
function draftBreakHandlers({
  editedBreaks,
  setEditedBreaks,
  setRemovedBreaks,
}: DraftBreakEdits): Pick<EntryDetailsDraft, 'handleRemoveBreak' | 'handleBreakChange'> {
  const handleRemoveBreak = (key: string) => {
    const targetBreak = editedBreaks.find((workBreak) => workBreak.key === key);
    if (targetBreak && !targetBreak.isNew) {
      setRemovedBreaks((current) =>
        current.some((workBreak) => workBreak.key === key) ? current : [...current, targetBreak],
      );
    }
    setEditedBreaks((prev) => prev.filter((workBreak) => workBreak.key !== key));
  };

  const handleBreakChange = (key: string, field: 'breakStart' | 'breakEnd', value: Date) => {
    setEditedBreaks((prev) =>
      prev.map((workBreak) =>
        workBreak.key === key
          ? {
              ...workBreak,
              [field]: value,
            }
          : workBreak,
      ),
    );
  };

  return { handleRemoveBreak, handleBreakChange };
}

/** The block's entries as the form opened or an edit began; a refetch in between never replaces them. */
function useOpenedEntries(
  open: boolean,
  entries: TimeEntry[],
): { read: () => TimeEntry[]; remember: () => void } {
  const opened = useRef(entries);
  useEffect(() => {
    if (open) opened.current = entries;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on open only, as the draft's own reset
  }, [open]);
  return {
    read: () => opened.current,
    remember: () => {
      opened.current = entries;
    },
  };
}

/**
 * The times the dialog shows. The typed ones count only while somebody edits: a dialog that is only
 * read follows every refresh of the recorded block.
 */
function useShownTimes(isEditing: boolean, typed: DraftTimes, snapshot: EntryDetailsSnapshot): DraftTimes {
  const { clockInDate, clockOutDate, sessionBreaks, isAutomaticBreakMode } = snapshot;
  const { blockReferenceDate, clockInTimestamp, clockOutTimestamp } = snapshot;
  const { editedClockIn, editedClockOut, editedBreaks, editedBlockDate } = typed;
  return useMemo(() => {
    const times = isEditing
      ? { editedClockIn, editedClockOut, editedBreaks, editedBlockDate }
      : {
          editedClockIn: clockInDate,
          editedClockOut: clockOutDate,
          editedBreaks: isAutomaticBreakMode ? [] : buildEditableBreaks(sessionBreaks),
          editedBlockDate: null,
        };
    return timesOnBlockDay(times, blockReferenceDate, clockInTimestamp, clockOutTimestamp);
  }, [
    isEditing,
    editedClockIn,
    editedClockOut,
    editedBreaks,
    editedBlockDate,
    clockInDate,
    clockOutDate,
    isAutomaticBreakMode,
    sessionBreaks,
    blockReferenceDate,
    clockInTimestamp,
    clockOutTimestamp,
  ]);
}

/** Gives the draft one new break between two times, once both stand. */
function addBreakBetween(
  start: Date | null,
  end: Date | null,
  setEditedBreaks: (breaks: EditableBreak[]) => void,
): void {
  if (start && end) setEditedBreaks([buildNewEditableBreak(start, end)]);
}

type EntryDetailsDraftOptions = {
  open: boolean;
  startInEditMode: boolean;
  snapshot: EntryDetailsSnapshot;
};

export function useEntryDetailsDraft({
  open,
  startInEditMode,
  snapshot,
}: EntryDetailsDraftOptions): EntryDetailsDraft {
  const { isAutomaticBreakMode, sessionBreaks, clockInDate, clockOutDate, hasCanonicalSegment } = snapshot;
  const [error, setError] = useState<string | null>(null);
  // The times as recorded, or as typed since. A new day of the block stands beside them and is never
  // worked into them: a date typed digit by digit passes through days that would change them for good.
  const [editedClockIn, setEditedClockIn] = useState<Date | null>(null);
  const [editedClockOut, setEditedClockOut] = useState<Date | null>(null);
  const [editedBreaks, setEditedBreaks] = useState<EditableBreak[]>([]);
  const [removedBreaks, setRemovedBreaks] = useState<EditableBreak[]>([]);
  /** The day the person chose for the block; null while its times stand on their own day. */
  const [editedBlockDate, setEditedBlockDate] = useState<Date | null>(null);
  const openedEntries = useOpenedEntries(open, snapshot.sessionEntriesForReview);
  const [isEditing, setIsEditing] = useState(startInEditMode && !hasCanonicalSegment);

  useEffect(() => {
    if (!open) return;

    // Keyed on open only: Realtime-driven session refetches replace the
    // snapshot props with equal content mid-dialog, and re-running this reset
    // then wipes (and remounts) the edit draft under the user's typing — the
    // refresh-interrupted-dialog defect class. handleStartEdit re-seeds the
    // draft from the current snapshot when editing begins, so the snapshot
    // values are deliberately read without being dependencies here.

    setIsEditing(startInEditMode && !hasCanonicalSegment);
    setError(null);
    setEditedClockIn(clockInDate);
    setEditedClockOut(clockOutDate);
    setEditedBreaks(isAutomaticBreakMode ? [] : buildEditableBreaks(sessionBreaks));
    setRemovedBreaks([]);
    setEditedBlockDate(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see the keyed-on-open note above
  }, [open]);

  const blockTimes = useShownTimes(
    isEditing,
    { editedClockIn, editedClockOut, editedBreaks, editedBlockDate },
    snapshot,
  );

  const restartDraft = (editing: boolean) => {
    setIsEditing(editing);
    setEditedClockIn(clockInDate);
    setEditedClockOut(clockOutDate);
    setEditedBreaks(buildEditableBreaks(sessionBreaks));
    setRemovedBreaks([]);
    setEditedBlockDate(null);
    openedEntries.remember();
    setError(null);
  };

  /** A refusal is about the times it was sent with: the next change takes it back. */
  const changing =
    <Value>(change: (value: Value) => void) =>
    (value: Value) => {
      setError(null);
      change(value);
    };
  const breakHandlers = draftBreakHandlers({ editedBreaks, setEditedBreaks, setRemovedBreaks });

  return {
    isEditing,
    setIsEditing,
    error,
    setError,
    ...blockTimes,
    setEditedClockIn: changing(setEditedClockIn),
    setEditedClockOut: changing(setEditedClockOut),
    removedBreaks,
    readOpenedEntries: openedEntries.read,
    handleStartEdit: () => restartDraft(true),
    handleCancelEdit: () => restartDraft(false),
    handleAddBreak: () => {
      setError(null);
      addBreakBetween(blockTimes.editedClockIn, blockTimes.editedClockOut, setEditedBreaks);
    },
    handleStartEditWithBreak: () => {
      restartDraft(true);
      addBreakBetween(clockInDate, clockOutDate, setEditedBreaks);
    },
    handleBlockDateChange: changing((nextDate) => {
      const day = nextDate && pickedBlockDay(nextDate, blockTimes.editedBlockDate);
      if (day) setEditedBlockDate(day);
    }),
    handleRemoveBreak: changing(breakHandlers.handleRemoveBreak),
    handleBreakChange: (key, field, value) => {
      setError(null);
      breakHandlers.handleBreakChange(key, field, value);
    },
  };
}
