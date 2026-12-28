import type { StoredReport } from '@/reports/report-store';
import type { DayState } from '@/store/day';

/**
 * The drafts no visit of today leads to, so nobody forgets them on the phone. None while the day may
 * still come: then nobody knows whose Einsatz shows its own.
 */
export const draftsElsewhere = <Report extends Pick<StoredReport, 'jobId' | 'form' | 'state'>>(
  reports: readonly Report[] | null,
  { day, noAnswer }: Pick<DayState, 'day' | 'noAnswer'>,
): Report[] =>
  !reports || (!day && !noAnswer)
    ? []
    : reports.filter(
        ({ jobId, form, state }) =>
          ['draft', 'ready', 'sent'].includes(state) &&
          form &&
          !day?.assignments.some((visit) => visit.jobId === jobId),
      );
