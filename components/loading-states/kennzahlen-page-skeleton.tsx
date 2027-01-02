import { WeeklyNumbersTable } from '@/components/kennzahlen/weekly-numbers-table';
import { ListContentFrame, ListPageSkeleton } from '@/components/shared/list-page-frame';
import { Skeleton } from '@/components/ui/skeleton';
import { weeksScope, type WeeklyNumbers } from '@/lib/weekly-numbers/format';

/** Only the start page leads here, so the page shows the way back to it. */
export const KENNZAHLEN_HEADER = {
  title: 'Wochenzahlen',
  back: { label: 'Start', href: '/dashboard' },
};
/** What the page counts while its weeks are not known, after a failed read. */
export const KENNZAHLEN_SUBTITLE =
  'Die Zahlen der ganzen Firma aus den letzten 12 Wochen, nie für einzelne Personen.';

/** Twelve weeks with numbers of a usual length. They only size the placeholders and are never shown. */
const USUAL_WEEKS: readonly WeeklyNumbers[] = Array.from({ length: 12 }, (_, index) => ({
  weekStart: `2026-10-${10 + index}`,
  lastDay: '2026-10-25',
  overdue: {
    followUps: 1,
    requestCallbacks: 1,
    maintenance: 1,
    staleRequests: 1,
    waitingHandovers: 1,
    blockerReviews: 1,
  },
  handover: { released: 4, medianWorkdays: 1.5, withinTwoWorkdays: 3 },
  workReports: { finished: 8, withReport: 6 },
  timeCapture: { entries: 40, byEmployee: 30 },
}));

export function KennzahlenPageSkeleton() {
  return (
    <ListPageSkeleton
      title={KENNZAHLEN_HEADER.title}
      back={KENNZAHLEN_HEADER.back}
      // As long as the real line, so it takes as many lines at every width.
      summary={
        <Skeleton>
          <span className="invisible">{weeksScope(USUAL_WEEKS)}</span>
        </Skeleton>
      }
    >
      <ListContentFrame
        results={{ kind: 'loading', skeleton: <WeeklyNumbersTable weeks={USUAL_WEEKS} loading /> }}
      />
    </ListPageSkeleton>
  );
}
