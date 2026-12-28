import type { EmployeeDispatchCard } from '@/lib/dispatch/types';

/** The schedule and the worker's response to this revision. */
export function jobDispatchDetails(card: EmployeeDispatchCard) {
  return {
    dispatchId: card.dispatchId,
    revisionNumber: card.revisionNumber,
    startAt: card.startAt,
    endAt: card.endAt,
    startDate: card.startDate,
    locationText: card.locationText,
    note: card.note,
    committedToCustomer: card.committedToCustomer,
    committedWindowText: card.committedWindowText,
    myState: card.myState,
    myOpenChallengeReason: card.myOpenChallengeReason,
  };
}

export type JobDispatchDetails = ReturnType<typeof jobDispatchDetails>;
