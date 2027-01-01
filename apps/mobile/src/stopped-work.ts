import { OPEN_CLOCK, TIME_STOPPED } from '@/clock-messages';
import { DECISION_STOPPED } from '@/decision-messages';
import type { ReportsState } from '@/reports/reports';
import type { StoredBooking } from '@/material/booking-store';
import { refusedNotice } from '@/material-messages';
import { OUTCOME_STOPPED } from '@/outcome-messages';
import { needsPerson, OPEN_REPORT, REPORT_STOPPED } from '@/report-messages';
import type { StoredReport } from '@/reports/report-store';
import { OPEN_VISIT } from '@/visit-messages';
import type { StoredOutcome } from '@/visit-outcome/outcome-store';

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
 * comes first and the report of a visit last, because the report waits for everything else.
 */
export function stoppedWork(
  {
    timeStopped,
    reports,
    waiting,
    bookings,
    outcomes,
  }: {
    timeStopped: boolean;
    reports: readonly StoredReport[];
    waiting: readonly Pick<ReportsState['waiting'][number], 'jobId' | 'canResend'>[];
    bookings: readonly StoredBooking[];
    outcomes: readonly StoredOutcome[];
  },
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
    ...waiting
      .filter((row) => row.canResend)
      .map(({ jobId }) => ({
        message: DECISION_STOPPED,
        label: OPEN_REPORT,
        to: `/einsatz/arbeitsnachweis/${jobId}` as const,
        // Unlike drafts, pending decisions appear only under their own job.
        shownOn: (open: string) =>
          open === `/einsatz/arbeitsnachweis/${jobId}` || open === `/einsatz/${jobId}`,
      })),
    ...bookings
      .filter(({ state }) => state === 'refused')
      .map(({ jobId, jobLabel, operationId, lostAt }) => ({
        message: refusedNotice({ jobLabel, lostAt }),
        label: OPEN_VISIT,
        to: `/einsatz/${jobId}` as const,
        // The form names the refusal it is made anew from.
        shownOn: (open: string) =>
          open === `/einsatz/${jobId}` || (open === '/einsatz/material' && operationId === replaces),
      })),
    ...outcomes
      .filter(({ state }) => state === 'stopped')
      .map(({ jobId }) => ({
        message: OUTCOME_STOPPED,
        label: OPEN_VISIT,
        to: `/einsatz/${jobId}` as const,
        shownOn: (open: string) => open === `/einsatz/${jobId}` || open === `/einsatz/abschluss/${jobId}`,
      })),
  ];
  const first = stops.find(({ shownOn }) => !shownOn(path));
  return first ? { message: first.message, label: first.label, to: first.to } : null;
}
