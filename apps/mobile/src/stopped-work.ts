import { OPEN_CLOCK, TIME_STOPPED } from '@/clock-messages';
import type { StoredBooking } from '@/material/booking-store';
import { refusedNotice } from '@/material-messages';
import { needsPerson, OPEN_REPORT, REPORT_STOPPED } from '@/report-messages';
import type { StoredReport } from '@/reports/report-store';
import { OPEN_VISIT } from '@/visit-messages';

/** Work that goes no further without its person, and the screen where they clear it. */
type Stop = {
  message: string;
  label: string;
  to: '/uhr' | `/einsatz/${string}`;
  /** Whether a screen shows it already. */
  shownOn: (path: string) => boolean;
};

/**
 * The first work that stopped and that the open screen does not show: one notice, never several. Time
 * comes first, because other work waits for it.
 */
export function stoppedWork(
  {
    timeStopped,
    reports,
    bookings,
  }: { timeStopped: boolean; reports: readonly StoredReport[]; bookings: readonly StoredBooking[] },
  path: string,
  replaces?: string,
): Omit<Stop, 'shownOn'> | null {
  const stops: Stop[] = [
    ...(timeStopped
      ? [{ message: TIME_STOPPED, label: OPEN_CLOCK, to: '/uhr', shownOn: () => false } as const]
      : []),
    ...reports.filter(needsPerson).map(({ jobId }) => ({
      message: REPORT_STOPPED,
      label: OPEN_REPORT,
      to: `/einsatz/arbeitsnachweis/${jobId}` as const,
      // It lists the reports of every job.
      shownOn: (open: string) => open.startsWith('/einsatz/arbeitsnachweis/'),
    })),
    ...bookings
      .filter(({ state }) => state === 'refused')
      .map(({ jobId, jobLabel, operationId }) => ({
        message: refusedNotice(jobLabel),
        label: OPEN_VISIT,
        to: `/einsatz/${jobId}` as const,
        // The form names the refusal it is made anew from.
        shownOn: (open: string) =>
          open === `/einsatz/${jobId}` || (open === '/einsatz/material' && operationId === replaces),
      })),
  ];
  const first = stops.find(({ shownOn }) => !shownOn(path));
  return first ? { message: first.message, label: first.label, to: first.to } : null;
}
