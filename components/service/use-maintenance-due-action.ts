'use client';

import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';

import { useClientRead, type ReadFailure } from '@/hooks/use-client-read';
import { useServerAction } from '@/hooks/use-server-action';
import { useBanner } from '@/components/ui/banner';
import { readInBackground } from '@/lib/data/background-read-client';
import type {
  MaintenanceDueItem,
  MaintenanceEvidenceOption,
  MaintenanceMissedVisitReason,
  MaintenanceNextAction,
  MaintenanceScopeOutcome,
} from '@/lib/maintenance/types';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { formatMinutesAsHoursInput } from '@/lib/jobs/planned-working';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import {
  dueActionErrorsById,
  dueActionReasonRequired,
  dueActionRefusal,
  dueActionRefusalHolds,
  missingDueActionFields,
  type MaintenanceDueActionKind,
  type MaintenanceDueActionValues,
  type MaintenanceDueRefusal,
  type MaintenanceDueRequiredField,
} from '@/lib/maintenance/due-action-fields';
import {
  DUE_ACTION_FAILED,
  dueActionErrorMessage,
  runMaintenanceDueAction,
} from './maintenance-due-action-state';
import { useFocusAfterRetry } from './maintenance-dialog-focus';

const NO_EVIDENCE: MaintenanceEvidenceOption[] = [];

type UseMaintenanceDueActionOptions = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  due: MaintenanceDueItem;
  defaultAction: MaintenanceDueActionKind;
  plannedDurationMinutes: number;
  /** The completing manager, the default owner of a next step. */
  currentActorId: string;
  onSaved: (() => void) | undefined;
};

export type MaintenanceDueActionController = MaintenanceDueActionValues & {
  setAction: (action: MaintenanceDueActionKind) => void;
  setReason: (reason: string) => void;
  setDate: (date: string) => void;
  setTime: (time: string) => void;
  setDurationHours: (durationHours: string) => void;
  setScopeOutcome: (scopeOutcome: MaintenanceScopeOutcome) => void;
  setCompletedOn: (completedOn: string) => void;
  setEvidenceIds: Dispatch<SetStateAction<string[]>>;
  setServiceCaseId: (serviceCaseId: string) => void;
  setMissedReason: (missedReason: MaintenanceMissedVisitReason) => void;
  setDefectsText: (defectsText: string) => void;
  setNextAction: (nextAction: MaintenanceNextAction) => void;
  setNextActionOwnerId: (ownerId: string) => void;
  setNextActionTargetDate: (targetDate: string) => void;
  setNextActionNote: (note: string) => void;
  evidence: MaintenanceEvidenceOption[];
  isEvidenceLoading: boolean;
  evidenceFailure: ReadFailure | null;
  /** „Erneut versuchen“ of a failed evidence read, the step a completion needs first. */
  evidenceRetryRef: RefObject<HTMLButtonElement | null>;
  error: string | null;
  fieldErrors: Partial<Record<MaintenanceDueRequiredField, string>>;
  isPending: boolean;
  showReason: boolean;
  reasonRequired: boolean;
  submit: () => void;
};

/** The evidence options of the due work's job, read while the dialog is open. */
function useMaintenanceEvidence(open: boolean, jobId: MaintenanceDueItem['jobId']) {
  const { data, loading, failure } = useClientRead({
    read: (signal) => readInBackground('maintenance-evidence-options', { jobId: jobId ?? '' }, signal),
    deps: [jobId],
    enabled: open && Boolean(jobId),
    failureMessage: 'Die Arbeitsnachweise konnten nicht geladen werden.',
  });
  const evidenceRetryRef = useRef<HTMLButtonElement>(null);
  useFocusAfterRetry(loading, () => evidenceRetryRef.current ?? document.getElementById('due-evidence'));
  return {
    evidence: data?.options ?? NO_EVIDENCE,
    // Without a job no evidence can load, so completing stays held as before the read.
    isEvidenceLoading: !jobId || loading,
    evidenceFailure: failure,
    evidenceRetryRef,
  };
}

/** What a finished visit records: its result, its day and the evidence for both. */
function useCompletionState() {
  const [scopeOutcome, setScopeOutcome] = useState<MaintenanceScopeOutcome>('complete');
  const [completedOn, setCompletedOn] = useState(formatBerlinLocalDate(new Date()));
  const [evidenceIds, setEvidenceIds] = useState<string[]>([]);
  return {
    values: { scopeOutcome, completedOn, evidenceIds },
    setters: { setScopeOutcome, setCompletedOn, setEvidenceIds },
  };
}

/** The appointment the schedule action books: the due date at eight, for the plan's duration. */
function useScheduleState(dueDate: string, plannedDurationMinutes: number) {
  const [date, setDate] = useState(dueDate);
  const [time, setTime] = useState('08:00');
  const [durationHours, setDurationHours] = useState(formatMinutesAsHoursInput(plannedDurationMinutes));
  return { values: { date, time, durationHours }, setters: { setDate, setTime, setDurationHours } };
}

/** The Mängel and next step of a partial or unresolved visit; the owner starts as the completing manager. */
function useNextActionState(currentActorId: string) {
  const [defectsText, setDefectsText] = useState('');
  const [nextAction, setNextAction] = useState<MaintenanceNextAction | null>(null);
  const [nextActionOwnerId, setNextActionOwnerId] = useState(currentActorId);
  const [nextActionTargetDate, setNextActionTargetDate] = useState('');
  const [nextActionNote, setNextActionNote] = useState('');
  return {
    values: { defectsText, nextAction, nextActionOwnerId, nextActionTargetDate, nextActionNote },
    setters: {
      setDefectsText,
      setNextAction,
      setNextActionOwnerId,
      setNextActionTargetDate,
      setNextActionNote,
    },
  };
}

type SaveFailure = { message: string; refusal: MaintenanceDueRefusal | null };

/** A refusal stands at its field until that choice changes, any other failure above the buttons. */
function useSaveFailure(values: MaintenanceDueActionValues) {
  const [failure, setFailure] = useState<SaveFailure | null>(null);
  const latestValues = useRef(values);
  useEffect(() => {
    latestValues.current = values;
  });
  const refusal = failure?.refusal;
  const refusals: MaintenanceDueActionController['fieldErrors'] =
    failure && refusal && dueActionRefusalHolds(refusal, values) ? { [refusal.field]: failure.message } : {};
  return {
    error: failure && !refusal ? failure.message : null,
    refusals,
    clear: () => setFailure(null),
    show: (code: string) => {
      const message = dueActionErrorMessage(code);
      const refused = dueActionRefusal(code, values);
      // The choice changed or left the form during the save: its refusal is over, but nothing was saved.
      if (refused && !dueActionRefusalHolds(refused, latestValues.current)) {
        setFailure({ message: DUE_ACTION_FAILED, refusal: null });
        return;
      }
      setFailure({ message, refusal: refused });
      if (refused) focusFirstInvalidField(dueActionErrorsById({ [refused.field]: message }));
    },
  };
}

/** Collected values, the evidence read and the submit of the due-work action dialog. */
export function useMaintenanceDueAction({
  open,
  onOpenChange,
  due,
  defaultAction,
  plannedDurationMinutes,
  currentActorId,
  onSaved,
}: UseMaintenanceDueActionOptions): MaintenanceDueActionController {
  const [action, setAction] = useState<MaintenanceDueActionKind>(defaultAction);
  const [reason, setReason] = useState('');
  const schedule = useScheduleState(due.dueDate, plannedDurationMinutes);
  const completion = useCompletionState();
  const [serviceCaseId, setServiceCaseId] = useState('');
  const [missedReason, setMissedReason] = useState<MaintenanceMissedVisitReason>('customer_absent');
  const nextStep = useNextActionState(currentActorId);
  const [attempted, setAttempted] = useState(false);
  const idempotencyKey = useRef(crypto.randomUUID());
  const evidenceRead = useMaintenanceEvidence(open, due.jobId);
  const values: MaintenanceDueActionValues = {
    action,
    reason,
    ...schedule.values,
    ...completion.values,
    serviceCaseId,
    missedReason,
    ...nextStep.values,
  };
  const failure = useSaveFailure(values);
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(async () => {
    // A lost answer fails like an unexpected refusal; the choice and the retry key stay.
    const result = await runMaintenanceDueAction(due, values, idempotencyKey.current).catch(() => ({
      success: false as const,
      error: 'unexpected_error',
    }));
    if (!result.success) {
      failure.show(result.error);
      return;
    }
    onOpenChange(false);
    showBanner({ variant: 'success', message: 'Änderung gespeichert.' });
    // Without a caller's live read, the action's response renders the route.
    onSaved?.();
  });
  // The reason field is hidden for schedule, so it must never count as missing there.
  const showReason = action !== 'schedule';
  const reasonRequired = dueActionReasonRequired(values);
  const missingFields = missingDueActionFields(values, reasonRequired);
  const fieldErrors = attempted ? { ...failure.refusals, ...missingFields } : {};

  /** Another action starts without the marked fields and the failure of the one before it. */
  function changeAction(next: MaintenanceDueActionKind): void {
    setAction(next);
    setAttempted(false);
    failure.clear();
  }

  function submit(): void {
    // Nothing completes without the evidence read: point to its retry, whose message stays.
    if (action === 'complete' && evidenceRead.evidenceFailure) {
      evidenceRead.evidenceRetryRef.current?.focus();
      return;
    }
    setAttempted(true);
    if (focusFirstInvalidField(dueActionErrorsById(missingFields))) return;
    // Only a new save ends the answer of the last one.
    failure.clear();
    void run();
  }

  return {
    ...values,
    setAction: changeAction,
    setReason,
    ...schedule.setters,
    ...completion.setters,
    setServiceCaseId,
    setMissedReason,
    ...nextStep.setters,
    ...evidenceRead,
    error: failure.error,
    fieldErrors,
    isPending,
    showReason,
    reasonRequired,
    submit,
  };
}
