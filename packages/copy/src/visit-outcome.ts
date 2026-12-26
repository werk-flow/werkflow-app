import type { JobVisitNotPossibleReason, JobVisitOutcomePayload } from '@werkflow/contracts/visit-outcome';

// The office reviews visits reported as partial or not possible.
export const VISIT_OUTCOME_LABELS: Record<Exclude<JobVisitOutcomePayload['outcome'], 'done'>, string> = {
  partial: 'Teilweise erledigt',
  not_possible: 'Nicht möglich',
};

const VISIT_NOT_POSSIBLE_LABELS: Record<JobVisitNotPossibleReason, string> = {
  customer_absent: 'Kunde nicht angetroffen',
  no_access: 'Kein Zutritt',
  customer_declined: 'Kunde lehnt ab',
  other: 'Anderer Grund',
};

/** Why a visit was not possible in one line: the reason, and what the worker added to it. */
export function visitNotPossibleLine(reason: JobVisitNotPossibleReason, note: string | null): string {
  const label = VISIT_NOT_POSSIBLE_LABELS[reason];
  return note ? `${label}: ${note}` : label;
}
