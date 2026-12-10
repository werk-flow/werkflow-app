import { addLocalDays } from '@werkflow/domain/berlin';
import { countVacationDaysByYear, type VacationCountingContext } from './balance';
import type { VacationRequest } from './types';

/**
 * The approved vacation days of a year that still lie after `today`
 * („verplant“): approved, but not yet taken. A request that starts after today
 * counts its whole approval-time snapshot for the year; one that runs over
 * today counts what its snapshot leaves after the days through today, which
 * are taken first. So taken plus planned stays the approved total the balance
 * consumes, a taken day is never planned, and a later schedule change never
 * shrinks an approved remainder.
 */
export function plannedVacationDays(
  year: number,
  requests: readonly VacationRequest[],
  context: VacationCountingContext,
  today: string,
): number {
  const yearKey = String(year);
  const tomorrow = addLocalDays(today, 1);
  let planned = 0;
  for (const request of requests) {
    if (request.status !== 'approved' || request.endDate < tomorrow) continue;
    const approvedDays = request.approvedDaysByYear?.[yearKey] ?? 0;
    if (request.startDate >= tomorrow) {
      planned += approvedDays;
      continue;
    }
    const takenDays = countVacationDaysByYear({ ...request, endDate: today }, context)[yearKey] ?? 0;
    planned += Math.max(0, approvedDays - takenDays);
  }
  return planned;
}
