import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';

type WriteError = { message: string } | null;

/**
 * Whether the database refused a write function call, so its transaction
 * rolled back and wrote nothing: the function raised (`P0001`) or a
 * constraint refused a row (class `23`). A transport failure, a gateway error
 * or a timeout carries no such code and leaves the outcome unknown.
 */
export function isConfirmedWriteRefusal(error: { code?: string } | null): boolean {
  const code = error?.code ?? '';
  return code === 'P0001' || code.startsWith('23');
}

/**
 * A retry key reused for another request: `app_private.claim_write_attempt`
 * raises it in every write function that takes a key, so every module passes
 * it on without listing it.
 */
const ATTEMPT_CHANGED = 'attempt_changed';

/**
 * The failure of one call of a database write function for a module whose
 * function raises the codes in `refusals` under its lock: a listed refusal,
 * or a reused retry key, reaches the caller as its code; anything else is
 * logged and becomes the action's own failure code.
 */
export function writeRefusalFor(
  refusals: ReadonlySet<string>,
): (error: WriteError, failureCode: string, logLabel: string) => ActionFailure {
  return (error, failureCode, logLabel) => {
    if (error && (refusals.has(error.message) || error.message === ATTEMPT_CHANGED)) {
      return { success: false, error: error.message };
    }
    logError(logLabel, error);
    return { success: false, error: failureCode };
  };
}

/**
 * The result of one call of a database write function that returns the saved
 * row: the row's data, or the failure `writeRefusalFor` names. A call that
 * returns no row fails with the action's own code.
 */
export function rowWriteResultFor<Row, Data extends object>(
  refusals: ReadonlySet<string>,
  toData: (row: Row) => Data,
): (
  outcome: { data: Row | null; error: WriteError },
  failureCode: string,
  logLabel: string,
) => ActionResult<Data> {
  const refusal = writeRefusalFor(refusals);
  return (outcome, failureCode, logLabel) => {
    if (outcome.error || !outcome.data) return refusal(outcome.error, failureCode, logLabel);
    return { success: true, ...toData(outcome.data) };
  };
}
