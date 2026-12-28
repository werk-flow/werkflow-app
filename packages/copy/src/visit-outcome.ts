import type { JobVisitNotPossibleReason, JobVisitOutcomePayload } from '@werkflow/contracts/visit-outcome';

// How a visit ended, in the words the field worker chooses on the phone and the office reads under
// „Besuch prüfen“ (decision record 0010, the visit outcome amendment).

export const VISIT_OUTCOME_LABELS: Record<JobVisitOutcomePayload['outcome'], string> = {
  done: 'Erledigt',
  partial: 'Teilweise erledigt',
  not_possible: 'Nicht möglich',
};

export const VISIT_NOT_POSSIBLE_LABELS: Record<JobVisitNotPossibleReason, string> = {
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

/** The phone’s button names exactly what the office will read. */
export const reportButton = (outcome: JobVisitOutcomePayload['outcome']): string =>
  `${VISIT_OUTCOME_LABELS[outcome]} melden`;
