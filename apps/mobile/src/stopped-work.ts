import { OPEN_CLOCK, TIME_STOPPED } from '@/clock-messages';
import { needsPerson, OPEN_REPORT, REPORT_STOPPED } from '@/report-messages';
import type { StoredReport } from '@/reports/report-store';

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
  { timeStopped, reports }: { timeStopped: boolean; reports: readonly StoredReport[] },
  path: string,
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
  ];
  const first = stops.find(({ shownOn }) => !shownOn(path));
  return first ? { message: first.message, label: first.label, to: first.to } : null;
}
