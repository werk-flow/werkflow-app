import type { StoredReport } from '@/reports/report-store';
import type { ReportsState } from '@/reports/reports';
import type { StoredOutcome } from '@/visit-outcome/outcome-store';
import type { DayState } from '@/store/day';

/**
 * The drafts no visit of today leads to, so nobody forgets them on the phone. None while the day may
 * still come: then nobody knows whose Einsatz shows its own.
 */
export const draftsElsewhere = <
  Report extends
    | Pick<StoredReport, 'jobId' | 'form' | 'state'>
    | ReportsState['waiting'][number]
    | Pick<StoredOutcome, 'jobId' | 'operationId'>,
>(
  reports: readonly Report[] | null,
  { day, noAnswer }: Pick<DayState, 'day' | 'noAnswer'>,
): Report[] =>
  !reports || (!day && !noAnswer)
    ? []
    : reports.filter(
        (item) =>
          (!('form' in item) || (item.form && ['draft', 'ready', 'sent'].includes(item.state))) &&
          !day?.assignments.some((visit) => visit.jobId === item.jobId),
      );
