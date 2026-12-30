import type { updatePlanningCalendarEntry as ServerUpdatePlanning } from '@/lib/planning/actions';
import type { updateJob as ServerUpdateJob } from '@/lib/jobs/actions';
import type { PlanningConflict } from '@/lib/planning/types';
import { holdWrite, unexpectedWrite } from './held-write-boundary';
import { reviewTimeCorrectionContract } from './time-approval-boundaries';
import { answerReads } from './background-read-boundaries';

/**
 * The write boundary of the calendar views' contracts (P1-24a): every
 * mutation the optimistic owner can issue is held here until the test
 * completes it, so the contract proves optimism, rollback, Undo and the
 * release of refresh ownership against the real components.
 */
/** A saved visit answers with its new version, one higher per held call. */
type Result =
  | { success: true; version: number }
  | { success: false; error: string; conflicts?: PlanningConflict[]; fingerprint?: string };
type HeldCall = {
  kind: 'planning' | 'status' | 'job' | 'park' | 'unpark' | 'entries';
  id: string;
  input: unknown;
};
const held: Array<{ resolve: (result: Result) => void; reject: (error: Error) => void }> = [];
declare global {
  interface Window {
    calendarWriteContract: {
      calls: HeldCall[];
      complete: (index: number, outcome: 'success' | 'failure' | 'reject', error?: string) => void;
      /** Refuses the write with one warning, whose text is its fingerprint too. */
      warn: (index: number, error: 'planning_warning' | 'stale_assessment', message: string) => void;
    };
  }
}
window.calendarWriteContract = {
  calls: [],
  complete(index, outcome, error = 'update_failed') {
    const call = held[index];
    if (!call) throw new Error(`No held calendar write ${index}`);
    if (outcome === 'reject') call.reject(new Error('controlled transport failure'));
    else
      call.resolve(outcome === 'success' ? { success: true, version: 4 + index } : { success: false, error });
  },
  warn(index, error, message) {
    const conflict: PlanningConflict = {
      kind: 'overlap',
      severity: 'warning',
      employeeRecordId: null,
      localDate: null,
      message,
      details: {},
    };
    held[index]?.resolve({ success: false, error, conflicts: [conflict], fingerprint: message });
  },
};
function hold(call: HeldCall): Promise<Result> {
  window.calendarWriteContract.calls.push(call);
  return new Promise((resolve, reject) => held.push({ resolve, reject }));
}

export function updatePlanningCalendarEntry(
  occurrenceId: string,
  input: Parameters<typeof ServerUpdatePlanning>[1],
): Promise<Result> {
  return hold({ kind: 'planning', id: occurrenceId, input });
}
export function setPlanningOccurrenceStatus(
  occurrenceId: string,
  status: string,
  reason: string,
  shownVersion?: number,
): Promise<Result> {
  return hold({ kind: 'status', id: occurrenceId, input: { status, reason, shownVersion } });
}
// The edit dialog's other writes; no contract drives them.
export const reschedulePlanningSeries = unexpectedWrite;
export const extendPlanningSeriesHorizon = unexpectedWrite;
export function updateJob(jobId: string, input: Parameters<typeof ServerUpdateJob>[1]): Promise<Result> {
  return hold({ kind: 'job', id: jobId, input });
}
export function createPlanningEntry(input: unknown): Promise<Result> {
  return hold({ kind: 'planning', id: 'create', input }).then((result) =>
    result.success ? { ...result, occurrenceIds: ['visit'] } : result,
  );
}
/** The `time-correction-form-options` background read of the correction dialog. */
export function readTimeCorrectionFormOptionsContract(): unknown {
  return {
    success: true,
    options: {
      currentEmployeeRecordId: 'manager-record',
      people: [
        { userId: 'worker', employeeRecordId: 'r1', name: 'Alex Test' },
        { userId: 'worker-2', employeeRecordId: 'r2', name: 'Bea Zwei' },
      ],
    },
  };
}
export async function submitTimeCorrection(input: unknown): Promise<unknown> {
  const result = await hold({ kind: 'entries', id: 'correction', input });
  return result.success
    ? { success: true, status: 'submitted', requestId: 'request', replayed: false }
    : result;
}
// `@/lib/time-corrections/actions` for the correction approval card.
export const reviewTimeCorrection = reviewTimeCorrectionContract;
export async function reviewTimeCorrectionsBatch(input: unknown) {
  const refusal = await holdWrite('review-time-corrections-batch', input);
  return refusal ? { success: false, error: refusal } : { success: true };
}
export const withdrawTimeCorrection = unexpectedWrite;
export async function resubmitTimeCorrection(input: unknown) {
  const refusal = await holdWrite('resubmit-time-correction', input);
  return refusal ? { success: false, error: refusal } : { success: true };
}
export function parkWorkTarget(input: unknown): Promise<Result> {
  return hold({ kind: 'park', id: 'park', input });
}
// A parked job's context edit; no contract drives it.
export const setJobParkingContext = unexpectedWrite;
export function unparkJobIntoSchedule(input: unknown): Promise<Result> {
  return hold({ kind: 'unpark', id: 'unpark', input });
}

// These contracts exercise the reads and dialogs without persisting dispatch changes.
export const previewBatchReschedule = unexpectedWrite;
export const batchReschedule = unexpectedWrite;

answerReads({
  'time-correction-form-options': () => readTimeCorrectionFormOptionsContract(),
});
