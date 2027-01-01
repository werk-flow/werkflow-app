'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';

import { useBanner } from '@/components/ui/banner';
import { useServerAction } from '@/hooks/use-server-action';
import { SHARED_FAILURE_MESSAGES } from '@werkflow/copy/action-messages';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { readInBackground } from '@/lib/data/background-read-client';
import { submitTimeCorrection } from '@/lib/time-corrections/actions';
import type { SubmitTimeCorrectionInput } from '@/lib/time-corrections/validation';
import type { TimeCorrectionFormOptions } from '@/lib/time-corrections/read-actions';
import type { TimeCorrectionKind } from '@/lib/time-corrections/types';
import {
  isDateInClosedPeriod,
  isEntryInClosedPeriod,
  type ClosedTimePeriod,
} from '@/lib/time-tracking/closed-period-dates';
import type { TimeEntry, TimeSegmentKind } from '@/lib/time-tracking/types';
import {
  formatBerlinLocalDateTime,
  formatBerlinLocalDate,
  getBusinessTodayIso,
} from '@werkflow/domain/berlin';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import {
  canChooseEntryCorrectionKind,
  entryCorrectionTarget,
  type HistoryWindow,
  type SplitInterval,
} from '@/lib/time-corrections/entry-source';
import { buildTimelineFacts } from '@/lib/time-corrections/timeline';
import type { CorrectionOperation } from '@/components/correction-operation';
import {
  buildTimeCorrectionProposedFacts,
  initialCorrectionTimes,
  validateTimeCorrectionTimes,
  type TimeCorrectionTimes,
} from './time-correction-dialog-facts';
import { sendTimeCorrection, TIME_CORRECTION_SAVE_FAILURE } from './time-correction-dialog-send';
import { useCorrectionTimeline, type CorrectionTimelineState } from './time-correction-dialog-timeline-state';

type TimeCorrectionFieldErrors = {
  person?: string | undefined;
  date?: string | undefined;
  startAt?: string | undefined;
  splitAt?: string | undefined;
  reason?: string | undefined;
};

// A time on a day of a closed period is refused with `period_closed`; the
// field says so before the request.
function closedPeriodTimeErrors(
  kind: TimeCorrectionKind,
  { startAt, splitAt, endAt }: TimeCorrectionTimes,
  closedPeriods: readonly ClosedTimePeriod[],
): Partial<Record<keyof TimeCorrectionTimes, string | undefined>> {
  if (kind === 'delete') return {};
  const closed = (value: string): string | undefined =>
    isDateInClosedPeriod(value.slice(0, 10), closedPeriods)
      ? SHARED_FAILURE_MESSAGES.period_closed
      : undefined;
  return {
    startAt: closed(startAt),
    splitAt: kind === 'split' ? closed(splitAt) : undefined,
    endAt: kind === 'split' ? closed(endAt) : undefined,
  };
}

type ShowBanner = ReturnType<typeof useBanner>['showBanner'];

// The dialog cannot work without its options: say so and close it.
function closeOnOptionsLoadFailure(showBanner: ShowBanner, setOpen: (nextOpen: boolean) => void): void {
  showBanner({
    variant: 'error',
    message: 'Die Korrekturmaske konnte nicht geladen werden.',
  });
  setOpen(false);
}

// The entry's person, or the caller's own record when the correction adds time.
function initialSubjectEmployeeRecordId(
  options: TimeCorrectionFormOptions,
  entry: TimeEntry | undefined,
): string {
  const sourcePerson = entry ? options.people.find((person) => person.userId === entry.userId) : null;
  return sourcePerson?.employeeRecordId ?? options.currentEmployeeRecordId;
}

type TimeCorrectionDialogSessionInput = {
  organizationId: string;
  entry: TimeEntry | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  showBanner: ShowBanner;
};

// The state that restarts with every opening of the dialog: the loaded form
// options, the person and job selection, and the last save failure.
function useTimeCorrectionDialogSession({
  organizationId,
  entry,
  open,
  onOpenChange,
  showBanner,
}: TimeCorrectionDialogSessionInput) {
  // Callers pass an inline onOpenChange; a stable setOpen keeps a parent
  // re-render (a live update) from rerunning the opening effect, which would
  // reload the options and clear the selection.
  const onOpenChangeRef = useRef(onOpenChange);
  useEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  });
  const setOpen = useCallback((nextOpen: boolean) => onOpenChangeRef.current(nextOpen), []);
  // One operation per opening, with the content that may have been saved
  // under it: a retry after a lost response replays the saved request instead
  // of reporting a conflict, and an edit since then must not pass as saved.
  const operationRef = useRef<CorrectionOperation | null>(null);
  const [loadedOptions, setLoadedOptions] = useState<{
    organizationId: string;
    value: TimeCorrectionFormOptions;
  } | null>(null);
  const options = loadedOptions?.organizationId === organizationId ? loadedOptions.value : null;
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [subjectEmployeeRecordId, setSubjectEmployeeRecordId] = useState('');
  const [targetEmployeeRecordId, setTargetEmployeeRecordId] = useState('');
  const [jobId, setJobId] = useState(entry?.jobId ?? 'none');
  // Save failures stay inside the dialog at the point of action; the dialog
  // never closes on failure.
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    // Over GET: opening the dialog never queues behind a save.
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- every opening starts from a clean selection while the form options load
    setLoadingOptions(true);
    operationRef.current = null;
    setLoadedOptions(null);
    setSubmitError(null);
    setSubjectEmployeeRecordId('');
    setTargetEmployeeRecordId('');
    setJobId(entry?.jobId ?? 'none');

    void readInBackground('time-correction-form-options', { organizationId }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!result.success) {
          closeOnOptionsLoadFailure(showBanner, setOpen);
          return;
        }
        setLoadedOptions({ organizationId, value: result.options });
        const subjectId = initialSubjectEmployeeRecordId(result.options, entry);
        setSubjectEmployeeRecordId(subjectId);
        setTargetEmployeeRecordId(subjectId);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        closeOnOptionsLoadFailure(showBanner, setOpen);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingOptions(false);
      });

    return () => controller.abort();
  }, [entry, open, organizationId, setOpen, showBanner]);

  return {
    setOpen,
    options,
    loadingOptions,
    subjectEmployeeRecordId,
    setSubjectEmployeeRecordId,
    targetEmployeeRecordId,
    setTargetEmployeeRecordId,
    jobId,
    setJobId,
    submitError,
    setSubmitError,
    operationRef,
  };
}

/** What the form filed, for a caller that acts only on one kind of request. */
export type FiledTimeCorrection = { kind: TimeCorrectionKind };

type TimeCorrectionDialogFormInput = {
  history: HistoryWindow | undefined;
  interval: SplitInterval | null | undefined;
  organizationId: string;
  entry: TimeEntry | undefined;
  onSubmitted: ((filed: FiledTimeCorrection) => void) | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  closedPeriods: readonly ClosedTimePeriod[];
};

export type TimeCorrectionDialogForm = {
  setOpen: (nextOpen: boolean) => void;
  options: TimeCorrectionFormOptions | null;
  loadingOptions: boolean;
  submitting: boolean;
  submitError: string | null;
  submit: () => Promise<void>;
  kind: TimeCorrectionKind;
  allowBreak: boolean;
  canChooseKind: (kind: TimeCorrectionKind) => boolean;
  isOffice: boolean;
  setKind: (value: TimeCorrectionKind) => void;
  startAt: string;
  setStartAt: (value: string) => void;
  splitAt: string;
  setSplitAt: (value: string) => void;
  endAt: string;
  reason: string;
  setReason: (value: string) => void;
  subjectEmployeeRecordId: string;
  setSubjectEmployeeRecordId: (value: string) => void;
  targetEmployeeRecordId: string;
  setTargetEmployeeRecordId: (value: string) => void;
  jobId: string;
  setJobId: (value: string) => void;
  activityKind: TimeSegmentKind;
  setActivityKind: (value: TimeSegmentKind) => void;
  fieldErrors: TimeCorrectionFieldErrors;
  /** Added time: the Berlin day its timeline starts on, `YYYY-MM-DD`, '' while none is chosen. */
  dateIso: string;
  setDateIso: (value: string) => void;
  timeline: CorrectionTimelineState;
  /** „Speichern“ was pressed: the timeline's rows show their errors. */
  showTimelineErrors: boolean;
};

// Every field error of a submit: a missing person or reason, an incomplete or
// unordered time, then a time in a closed period.
function timeCorrectionFieldErrors(
  kind: TimeCorrectionKind,
  recordedAt: string,
  recordedEnd: string | undefined,
  times: TimeCorrectionTimes,
  closedPeriods: readonly ClosedTimePeriod[],
  subjectEmployeeRecordId: string,
  reason: string,
): TimeCorrectionFieldErrors {
  const timeErrors = validateTimeCorrectionTimes(kind, recordedAt, times, recordedEnd);
  const closedErrors = closedPeriodTimeErrors(kind, times, closedPeriods);
  const startAt = timeErrors.startAt ?? closedErrors.startAt;
  const splitAt = timeErrors.splitAt ?? closedErrors.splitAt;
  return {
    person: subjectEmployeeRecordId ? undefined : 'Bitte wähle eine Person aus.',
    // A split shows its start and end as facts, so what is wrong with them stands at the one time it asks for.
    ...(kind === 'split'
      ? { splitAt: splitAt ?? startAt ?? timeErrors.endAt ?? closedErrors.endAt }
      : { startAt }),
    reason: reason.trim() ? undefined : 'Bitte gib einen Grund an.',
  };
}

// The field ids in form order, for focusFirstInvalidField.
function timeCorrectionFieldIds(errors: TimeCorrectionFieldErrors): Record<string, string | undefined> {
  return {
    'time-correction-person': errors.person,
    'time-correction-date': errors.date,
    'time-correction-start-date': errors.startAt,
    'time-correction-split-date': errors.splitAt,
    'time-correction-reason': errors.reason,
  };
}

// The fields of one correction, from the entry it starts with.
function useTimeCorrectionFieldState(
  { entry, interval, history, closedPeriods }: TimeCorrectionDialogFormInput,
  options: TimeCorrectionFormOptions | null,
) {
  const callerRole = options?.people.find(
    (person) => person.employeeRecordId === options.currentEmployeeRecordId,
  )?.role;
  const isOffice = callerRole !== undefined && canDoOfficeWork(callerRole);
  // A deletion and a reassignment read the whole history.
  const { canDelete, canReassign } = useMemo(() => {
    const shown = history && { ...history, closedPeriods };
    const canChoose = (kind: TimeCorrectionKind) =>
      !!entry && canChooseEntryCorrectionKind(entry, interval, isOffice, kind, shown);
    return { canDelete: canChoose('delete'), canReassign: canChoose('reassign') };
  }, [entry, interval, isOffice, history, closedPeriods]);
  const canChooseKind = (kind: TimeCorrectionKind) => {
    // A split keeps the recorded start and end, so it needs both. Outside the history the end is unknown.
    if (kind === 'split' && !interval) return false;
    if (kind === 'delete') return canDelete;
    if (kind === 'reassign') return canReassign;
    return !!entry && canChooseEntryCorrectionKind(entry, interval, isOffice, kind);
  };
  const [selected, setKind] = useState<TimeCorrectionKind>('edit');
  const kind = !entry ? 'add' : canChooseKind(selected) ? selected : 'edit';
  const [initialTimes] = useState(() =>
    initialCorrectionTimes(
      interval?.start.timestamp ?? entry?.timestamp ?? new Date().toISOString(),
      interval?.end.timestamp,
    ),
  );
  const [startAt, setStartAt] = useState(() =>
    entry ? formatBerlinLocalDateTime(entry.timestamp) : initialTimes.startAt,
  );
  const [splitAt, setSplitAt] = useState(initialTimes.splitAt);
  const [reason, setReason] = useState('');
  const [activityKind, setActivityKind] = useState<TimeSegmentKind>(entry?.activityKind ?? 'work');
  const [fieldErrors, setFieldErrors] = useState<TimeCorrectionFieldErrors>({});
  return {
    kind,
    isOffice,
    canChooseKind,
    allowBreak: !interval?.besideBreak,
    setKind,
    // A row at midnight edits that boundary, but splits the entire segment.
    startAt: kind === 'split' ? initialTimes.startAt : startAt,
    setStartAt,
    splitAt,
    setSplitAt,
    endAt: initialTimes.endAt,
    reason,
    setReason,
    activityKind,
    setActivityKind,
    fieldErrors,
    setFieldErrors,
  };
}

type ProposedFacts = SubmitTimeCorrectionInput['proposedFacts'];
type CorrectionPlan = { fieldErrors: TimeCorrectionFieldErrors; proposedFacts: ProposedFacts | null };

/** A correction of an entry: its fields' errors, else the facts it proposes. */
function planEntryCorrection(
  entry: TimeEntry,
  interval: SplitInterval | null | undefined,
  fields: Pick<
    TimeCorrectionDialogForm,
    'kind' | 'startAt' | 'splitAt' | 'endAt' | 'reason' | 'activityKind'
  >,
  people: {
    closedPeriods: readonly ClosedTimePeriod[];
    subjectEmployeeRecordId: string;
    targetEmployeeRecordId: string;
    jobId: string;
  },
): CorrectionPlan {
  const { kind, startAt, splitAt, endAt } = fields;
  const times = { startAt, splitAt, endAt };
  const split = kind === 'split' ? interval : undefined;
  const opening = split?.start ?? entry;
  const recordedEnd = split?.end.timestamp;
  const fieldErrors = timeCorrectionFieldErrors(
    kind,
    opening.timestamp,
    recordedEnd,
    times,
    people.closedPeriods,
    people.subjectEmployeeRecordId,
    fields.reason,
  );
  if (focusFirstInvalidField(timeCorrectionFieldIds(fieldErrors)))
    return { fieldErrors, proposedFacts: null };
  return {
    fieldErrors,
    proposedFacts: buildTimeCorrectionProposedFacts({
      kind,
      entry: opening,
      recordedEnd,
      // A reassignment proposes the entry's time for the new person.
      baseEmployeeRecordId:
        kind === 'reassign' ? people.targetEmployeeRecordId : people.subjectEmployeeRecordId,
      jobId: people.jobId,
      activityKind: fields.activityKind,
      ...times,
    }),
  };
}

/**
 * Added time: the person, the day, every activity of the timeline and the
 * reason, else the timeline's facts. A day of a closed period is marked
 * before the request.
 */
function planAddedTime(input: {
  dateIso: string;
  timeline: CorrectionTimelineState;
  closedPeriods: readonly ClosedTimePeriod[];
  subjectEmployeeRecordId: string;
  reason: string;
}): CorrectionPlan {
  const { resolved, fieldErrors: timelineErrors } = input.timeline.validate();
  const segments = resolved.valid ? resolved.segments : [];
  const touchesClosedDay = segments.some((segment) =>
    [segment.startedAt, new Date(segment.endedAt.getTime() - 1)].some((instant) =>
      isDateInClosedPeriod(formatBerlinLocalDate(instant), input.closedPeriods),
    ),
  );
  const fieldErrors: TimeCorrectionFieldErrors = {
    person: input.subjectEmployeeRecordId ? undefined : 'Bitte wähle eine Person aus.',
    date: !input.dateIso
      ? 'Bitte wähle ein Datum.'
      : touchesClosedDay
        ? SHARED_FAILURE_MESSAGES.period_closed
        : undefined,
    reason: input.reason.trim() ? undefined : 'Bitte gib einen Grund an.',
  };
  const invalid = focusFirstInvalidField({
    'time-correction-person': fieldErrors.person,
    'time-correction-date': fieldErrors.date,
    ...timelineErrors,
    'time-correction-reason': fieldErrors.reason,
  });
  return {
    fieldErrors,
    proposedFacts: invalid ? null : buildTimelineFacts(segments, input.subjectEmployeeRecordId),
  };
}

/** Added time: its day, its timeline, and whether „Speichern“ was pressed, which shows the rows' errors. */
function useAddedTimeState(input: {
  organizationId: string;
  subjectEmployeeRecordId: string;
  enabled: boolean;
}) {
  const [dateIso, setDateIso] = useState(getBusinessTodayIso);
  const [attempted, setAttempted] = useState(false);
  const timeline = useCorrectionTimeline({
    organizationId: input.organizationId,
    employeeRecordId: input.subjectEmployeeRecordId || undefined,
    dateIso: /^\d{4}-\d{2}-\d{2}$/.test(dateIso) ? dateIso : null,
    enabled: input.enabled && Boolean(input.subjectEmployeeRecordId),
  });
  return { dateIso, setDateIso, timeline, attempted, setAttempted };
}

/** An error is about what was sent: the next change of its field takes it and the refusal back. */
function changingIn(
  setFieldErrors: Dispatch<SetStateAction<TimeCorrectionFieldErrors>>,
  setSubmitError: (error: null) => void,
) {
  return <Values extends unknown[]>(
      errors: ReadonlyArray<keyof TimeCorrectionFieldErrors>,
      change: (...values: Values) => void,
    ) =>
    (...values: Values) => {
      setFieldErrors((current) => ({
        ...current,
        ...Object.fromEntries(errors.map((field) => [field, undefined])),
      }));
      setSubmitError(null);
      change(...values);
    };
}

/** The times of the activities decide whether the day touches a closed month. */
function changingTimeline(
  timeline: CorrectionTimelineState,
  changing: ReturnType<typeof changingIn>,
): CorrectionTimelineState {
  return {
    ...timeline,
    updateRow: changing(['date'], timeline.updateRow),
    addRow: changing(['date'], timeline.addRow),
    removeRow: changing(['date'], timeline.removeRow),
    insertBreak: changing(['date'], timeline.insertBreak),
  };
}

export function useTimeCorrectionDialogForm(input: TimeCorrectionDialogFormInput): TimeCorrectionDialogForm {
  const { organizationId, entry, interval, onSubmitted, closedPeriods } = input;
  const { showBanner } = useBanner();
  const session = useTimeCorrectionDialogSession({ ...input, showBanner });
  const { operationRef, setSubmitError, ...sessionState } = session;
  const { setOpen, subjectEmployeeRecordId, targetEmployeeRecordId, jobId } = sessionState;
  const { run: runSubmit, isPending: submitting } = useServerAction(submitTimeCorrection);
  const { setFieldErrors, ...fields } = useTimeCorrectionFieldState(input, session.options);
  const { kind, reason, setReason } = fields;
  const { dateIso, setDateIso, timeline, attempted, setAttempted } = useAddedTimeState({
    organizationId,
    subjectEmployeeRecordId,
    enabled: input.open && !entry,
  });

  const source = useMemo(() => entryCorrectionTarget(entry), [entry]);

  const submit = async () => {
    if (!entry) setAttempted(true);
    const plan = entry
      ? planEntryCorrection(entry, interval, fields, {
          closedPeriods,
          subjectEmployeeRecordId,
          targetEmployeeRecordId,
          jobId,
        })
      : planAddedTime({ dateIso, timeline, closedPeriods, subjectEmployeeRecordId, reason });
    setFieldErrors(plan.fieldErrors);
    if (!plan.proposedFacts) return;
    if (entry && isEntryInClosedPeriod(entry, closedPeriods)) {
      setSubmitError(SHARED_FAILURE_MESSAGES.period_closed);
      return;
    }

    setSubmitError(null);
    try {
      const answer = await sendTimeCorrection(
        operationRef,
        {
          organizationId,
          subjectEmployeeRecordId,
          kind,
          reason,
          source: kind === 'add' || kind === 'missed_clock' ? null : source,
          proposedFacts: plan.proposedFacts,
        },
        runSubmit,
      );
      if (!answer.saved) {
        setSubmitError(answer.message);
        return;
      }
      showBanner({ variant: 'success', message: answer.message });
      setOpen(false);
      setReason('');
      onSubmitted?.({ kind });
    } catch {
      setSubmitError(TIME_CORRECTION_SAVE_FAILURE);
    }
  };

  const changing = changingIn(setFieldErrors, setSubmitError);
  return {
    ...sessionState,
    setSubjectEmployeeRecordId: changing(['person'], sessionState.setSubjectEmployeeRecordId),
    setTargetEmployeeRecordId: changing([], sessionState.setTargetEmployeeRecordId),
    setJobId: changing([], sessionState.setJobId),
    submitting,
    submit,
    ...fields,
    setKind: changing(['startAt', 'splitAt'], fields.setKind),
    setStartAt: changing(['startAt'], fields.setStartAt),
    setSplitAt: changing(['splitAt'], fields.setSplitAt),
    setReason: changing(['reason'], setReason),
    setActivityKind: changing([], fields.setActivityKind),
    dateIso,
    setDateIso: changing(['date'], setDateIso),
    timeline: changingTimeline(timeline, changing),
    showTimelineErrors: attempted,
  };
}
