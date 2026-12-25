import type { NextJobVisit } from '@/lib/jobs/next-visits';
import type { Job, ProjectWithDetails } from '@/lib/jobs/types';
import { formatBerlin, formatBerlinTime, formatGermanDate } from '@/lib/utils';

/** When somebody comes next, else the planned date. Only `open` work may say that it has neither. */
export function workDate(record: Job | ProjectWithDetails, visit: NextJobVisit | undefined, open: boolean) {
  if (visit)
    return {
      dateLabel: 'Nächster Einsatz',
      date: formatBerlin(visit.date, 'weekdayDayMonth'),
      ...(visit.startAt &&
        visit.endAt && { time: `${formatBerlinTime(visit.startAt)}–${formatBerlinTime(visit.endAt)}` }),
    };
  const job = 'jobNumber' in record;
  const start = job ? record.plannedDate : record.plannedStartDate;
  const end = !job && record.plannedEndDate ? `– ${formatGermanDate(record.plannedEndDate)}` : null;
  const time = job ? record.plannedTime : end;
  if (!start) return { date: end ?? (open ? null : '—') };
  return { dateLabel: 'Geplant', date: formatGermanDate(start), ...(time && { time }) };
}
