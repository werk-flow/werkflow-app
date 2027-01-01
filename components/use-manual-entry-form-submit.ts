'use client';

import { useRef, useState } from 'react';

import { usePendingTask } from '@/hooks/use-server-action';
import { useBanner } from '@/components/ui/banner';
import {
  describeFailure,
  SHARED_FAILURE_MESSAGES,
  type FailureSentence,
} from '@werkflow/copy/action-messages';
import { getTimeEntries } from '@/lib/time-tracking/entry-read-actions';
import { addManualEntry } from '@/lib/time-tracking/entry-write-actions';
import { validateManualEntries } from '@/lib/time-tracking/validation';
import {
  describeTimeValidationFailure,
  TIME_VALIDATION_MESSAGES,
} from '@/lib/time-tracking/validation-messages';
import type {
  AddManualEntryResult,
  GetTimeEntriesResult,
  ManualEntryInput,
  TimeEntry,
} from '@/lib/time-tracking/types';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { PAST_DAY_EARLIER_VERSION_SAVED, submitPastDayTime } from '@/components/manual-entry-past-day';
import { sendUnderOperation, type CorrectionOperation } from '@/components/correction-operation';
import type {
  CorrectionTimelineCheck,
  CorrectionTimelineHandle,
} from '@/components/zeiterfassung/time-correction-dialog-timeline-section';
import {
  manualEntryFieldIds,
  NO_MANUAL_ENTRY_FIELD_ERRORS,
  planManualEntrySubmission,
  type BerlinDayRange,
  type ManualEntryFieldErrors,
  type ManualEntryFormValues,
} from '@/components/manual-entry-submission';

const MANUAL_ENTRY_ERROR_MESSAGES: Readonly<Partial<Record<string, string | FailureSentence>>> = {
  ...TIME_VALIDATION_MESSAGES,
  target_not_a_member: 'Der ausgewählte Mitarbeiter ist kein Mitglied dieser Organisation.',
  validation_failed: 'Die Validierung ist fehlgeschlagen.',
  insert_failed: 'Der Eintrag konnte nicht gespeichert werden.',
  job_not_found:
    'Der Auftrag wurde in dieser Organisation nicht gefunden. Wähle einen anderen Auftrag oder trage die Zeit ohne Auftrag ein.',
  job_not_assigned:
    'Die ausgewählte Person ist diesem Auftrag nicht zugewiesen. Wähle einen ihrer Aufträge oder trage die Zeit ohne Auftrag ein.',
  past_day_needs_reason:
    'Für einen vergangenen Tag braucht die Freigabe einen Grund. Gib ihn an und speichere erneut.',
};

/** A day that could not be read, for whatever reason, says so; a refusal keeps its own sentence. */
const DAY_READ_ERROR_MESSAGES: Readonly<Partial<Record<string, string>>> = {
  unexpected_error: SHARED_FAILURE_MESSAGES.load_failed,
};

/**
 * What the filed request records: whose time, on which day (`YYYY-MM-DD`), and whether it still holds
 * the start the form opened with, edited or not.
 */
export type FiledManualTime = { userId: string; day: string; holdsKeptStart: boolean };

/** What the form reports once the server confirmed the request: the entries it answered, and what was filed. */
export type ManualEntrySuccess = (entries: TimeEntry[], filed: FiledManualTime) => void | Promise<void>;

type ManualEntrySubmitInput = ManualEntryFormValues & {
  activeOrgId: string | null;
  isAdmin: boolean;
  currentUserId: string | null;
  canAssignJob: boolean;
  selectedJobId: string;
  /** The timeline of own time that needs a reason; null until its section loaded. */
  timelineRef: { current: CorrectionTimelineHandle | null };
  onSuccess: ManualEntrySuccess | undefined;
};

/**
 * The sentence for a refused save. A session open in another organization
 * names that organization when the server sent its name, which it does only
 * for a member of it.
 */
function describeManualEntryFailure(
  result: Exclude<AddManualEntryResult, { success: true }>,
  targetUserId: string,
  currentUserId: string | null,
): string {
  if (result.error === 'working_in_other_org') {
    const isSelf = targetUserId === currentUserId;
    const place =
      'otherOrgName' in result && typeof result.otherOrgName === 'string'
        ? `in „${result.otherOrgName}“`
        : 'in einer anderen Organisation';
    const title = isSelf
      ? 'Bereits in anderer Organisation eingestempelt'
      : 'Mitarbeiter ist bereits in anderer Organisation eingestempelt';
    const message = isSelf
      ? `Du bist aktuell ${place} eingestempelt. Bitte stemple dort zuerst aus, bevor du hier startest.`
      : `Der ausgewählte Mitarbeiter ist aktuell ${place} eingestempelt. Bitte zuerst dort ausstempeln, bevor hier eine offene Arbeitszeit gestartet wird.`;

    // One failure, one surface: the inline error carries the full
    // explanation (the earlier extra top banner double-reported it).
    return `${title}: ${message}`;
  }
  return describeFailure(result, MANUAL_ENTRY_ERROR_MESSAGES, 'Der Eintrag konnte nicht gespeichert werden.');
}

/**
 * Checks the entries against the person's day, then saves them; reports a
 * refusal inline and a saved entry with a banner. A day that could not be read
 * saves nothing: it is unknown, not empty.
 */
async function saveManualEntries({
  organizationId,
  targetUserId,
  currentUserId,
  dateIso,
  entries,
  dayRange,
  isAdmin,
  canAssignJob,
  selectedJobId,
  setError,
  showBanner,
  onSuccess,
}: {
  organizationId: string;
  targetUserId: string;
  currentUserId: string | null;
  dateIso: string;
  entries: ManualEntryInput[];
  dayRange: BerlinDayRange;
  isAdmin: boolean;
  canAssignJob: boolean;
  selectedJobId: string;
  setError: (error: string | null) => void;
  showBanner: ReturnType<typeof useBanner>['showBanner'];
  onSuccess: ManualEntrySubmitInput['onSuccess'];
}): Promise<void> {
  const day = await getTimeEntries({ organizationId, ...dayRange, userId: targetUserId }).catch(
    (): GetTimeEntriesResult => ({ success: false, error: 'load_failed' }),
  );
  if (!day.success) {
    setError(describeFailure(day, DAY_READ_ERROR_MESSAGES, SHARED_FAILURE_MESSAGES.load_failed));
    return;
  }

  const validationResult = validateManualEntries(day.entries, entries, {
    allowFutureTimestamps: isAdmin,
  });
  if (!validationResult.valid) {
    setError(describeTimeValidationFailure(validationResult.failure));
    return;
  }

  const result = await addManualEntry({
    organizationId,
    targetUserId,
    entries,
    ...(canAssignJob && selectedJobId ? { jobId: selectedJobId } : {}),
  });

  if (result.success) {
    const isPendingResult = result.entries.some((e) => e.status === 'pending');
    showBanner({
      variant: 'success',
      message: isPendingResult
        ? 'Antrag wurde zur Genehmigung eingereicht.'
        : 'Eintrag erfolgreich erstellt!',
    });
    await onSuccess?.(result.entries, {
      userId: targetUserId,
      day: dateIso,
      holdsKeptStart: entries.some(({ entryType }) => entryType === 'clock_in'),
    });
  } else {
    setError(describeManualEntryFailure(result, targetUserId, currentUserId));
  }
}

/** Own time with a timeline goes in as a correction with its activities and reason; a refusal stays in the form. */
async function savePastDayTime({
  organizationId,
  userId,
  dateIso,
  timeline,
  reason,
  operationRef,
  setError,
  showBanner,
  onSuccess,
}: {
  organizationId: string;
  /** The person whose own time this is. */
  userId: string;
  dateIso: string;
  timeline: Extract<CorrectionTimelineCheck, { valid: true }>;
  reason: string;
  operationRef: { current: CorrectionOperation | null };
  setError: (error: string | null) => void;
  showBanner: ReturnType<typeof useBanner>['showBanner'];
  onSuccess: ManualEntrySubmitInput['onSuccess'];
}): Promise<void> {
  const { facts, holdsKeptStart } = timeline;
  // The content a retry compares: the day, every activity with its details, and the reason.
  const content = JSON.stringify([dateIso, facts(''), reason]);
  const outcome = await sendUnderOperation(operationRef, content, (operationId) =>
    submitPastDayTime({ organizationId, facts, reason, operationId }),
  );
  if (outcome.kind === 'failed') {
    setError(outcome.message);
    return;
  }
  if (outcome.kind === 'earlier-version-saved') {
    setError(PAST_DAY_EARLIER_VERSION_SAVED);
    return;
  }
  showBanner({ variant: 'success', message: 'Die Korrektur wurde zur Prüfung eingereicht.' });
  // The correction applies once the office approved it, so it answers no entries yet.
  await onSuccess?.([], { userId, day: dateIso, holdsKeptStart });
}

/** Validates the manual entry form, saves the entries and reports the outcome. */
export function useManualEntrySubmit(input: ManualEntrySubmitInput): {
  handleSubmit: (e: React.FormEvent) => Promise<void>;
  isPending: boolean;
  error: string | null;
  fieldErrors: ManualEntryFieldErrors;
  showTimelineErrors: boolean;
} {
  const { activeOrgId, isAdmin, isAdminOrManager, currentUserId, selectedUserId, canAssignJob } = input;
  const { selectedJobId, onSuccess } = input;
  const { run: runPendingTask, isPending } = usePendingTask();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<ManualEntryFieldErrors>(NO_MANUAL_ENTRY_FIELD_ERRORS);
  // An earlier day's timeline shows its rows' errors after the first press of „Speichern“.
  const [attempted, setAttempted] = useState(false);
  const { showBanner } = useBanner();
  // One operation id per form, with the content that may have been saved
  // under it: a retry after a lost response replays the saved correction, and
  // an edit since then must not pass as saved.
  const operationRef = useRef<CorrectionOperation | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors(NO_MANUAL_ENTRY_FIELD_ERRORS);

    if (!activeOrgId) {
      setError('Keine Organisation ausgewählt.');
      return;
    }

    // An untouched or incomplete form sends nothing: it marks the fields instead.
    const plan = planManualEntrySubmission(input);
    if (input.needsReason) setAttempted(true);
    // A timeline still loading sends nothing, and says so at the button.
    if (input.needsReason && !input.timelineRef.current) {
      setError('Die Zeitleiste lädt noch. Bitte speichere gleich noch einmal.');
      return;
    }
    const timelineCheck = input.needsReason ? (input.timelineRef.current?.check() ?? null) : null;
    if (plan.kind === 'invalid' || (timelineCheck && !timelineCheck.valid)) {
      const errors = plan.kind === 'invalid' ? plan.fieldErrors : NO_MANUAL_ENTRY_FIELD_ERRORS;
      setFieldErrors(errors);
      if (timelineCheck && !timelineCheck.valid && timelineCheck.message) setError(timelineCheck.message);
      focusFirstInvalidField(
        manualEntryFieldIds(errors, timelineCheck && !timelineCheck.valid ? timelineCheck.fieldErrors : {}),
      );
      return;
    }

    const targetUserId = isAdminOrManager ? selectedUserId : currentUserId;
    if (!targetUserId) return setError('Keine Benutzerinformation verfügbar.');

    void runPendingTask(async () => {
      try {
        if (plan.kind === 'past-day') {
          // Such time always carries its checked timeline (needsReason above).
          if (!timelineCheck?.valid) return;
          await savePastDayTime({
            organizationId: activeOrgId,
            userId: targetUserId,
            dateIso: plan.dateIso,
            timeline: timelineCheck,
            reason: plan.reason,
            operationRef,
            setError,
            showBanner,
            onSuccess,
          });
          return;
        }
        await saveManualEntries({
          organizationId: activeOrgId,
          targetUserId,
          currentUserId,
          dateIso: plan.dateIso,
          entries: plan.entries,
          dayRange: plan.dayRange,
          isAdmin,
          canAssignJob,
          selectedJobId,
          setError,
          showBanner,
          onSuccess,
        });
      } catch {
        setError(SHARED_FAILURE_MESSAGES.unexpected_error);
      }
    });
  };

  return { handleSubmit, isPending, error, fieldErrors, showTimelineErrors: attempted };
}
