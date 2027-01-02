import type { ActionFailure } from '@/lib/action-result';
import { logError } from '@/lib/logging';

/** The refusals of the customer reference check inside the work edit functions. */
export const CUSTOMER_REFERENCE_REFUSALS = [
  'client_not_found',
  'site_requires_client',
  'site_not_found',
  'site_client_mismatch',
  'contact_requires_client',
  'contact_not_found',
  'contact_client_mismatch',
] as const;

/**
 * Whether the database kept a job or project because of its history: lifecycle events, blockers,
 * dependencies, Arbeitsnachweise, requests, a Projektleitung or recorded time
 * (`app_private.prevent_historic_work_delete`), a step that was ever ticked
 * (`app_private.prevent_planning_history_change`), or any other record that still names the work,
 * such as an Anlage, a Servicefall, a Wartung, an Übergabe or a wholesaler order: its foreign key refuses.
 */
export function isWorkHistoryRefusal(error: { code: string; message: string }): boolean {
  return (
    error.message === 'work_with_history_cannot_be_deleted' ||
    error.message === 'planning history is append-only' ||
    (error.code === '23503' && error.message.startsWith('update or delete on table'))
  );
}

/**
 * The failure of a work write function: a refusal the function names is the
 * action's own code, anything else is logged and becomes the fallback.
 */
export function workWriteFailure(
  label: string,
  error: { message: string },
  refusals: readonly string[],
  fallback: string,
): ActionFailure {
  if (refusals.includes(error.message)) return { success: false, error: error.message };
  logError(label, error);
  return { success: false, error: fallback };
}

/**
 * The failure of a write that plans a job's legacy visit and records its
 * assessment (app_private.record_job_visit_assessment). The visit the write
 * left is not the one the server assessed, because the team, the visit or the
 * people's records changed meanwhile: save again on the new state.
 */
export function jobPlanWriteFailure(
  label: string,
  error: { message: string },
  refusals: readonly string[],
  fallback: string,
): ActionFailure {
  if (error.message === 'stale_planning_occurrence') return { success: false, error: 'stale_occurrence' };
  return workWriteFailure(label, error, refusals, fallback);
}
