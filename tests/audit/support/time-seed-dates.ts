import { addLocalMonthsClamped } from '@werkflow/domain/berlin';

/**
 * The run-day offsets at which the time dialogs seed recorded time in their shared world. Two entries
 * wait for approval, and a month that holds one of them cannot close.
 */
export const TIME_SEED_OFFSETS = { approved: -6, firstPending: -4, secondPending: -3 } as const;

/**
 * The month that the reopening dialog closes. In the first days of a month the seeded entries lie in
 * the month before, so this is the month before that one.
 */
export function closableMonth(businessDate: string): string {
  return addLocalMonthsClamped(`${businessDate.slice(0, 7)}-01`, -2).slice(0, 7);
}
