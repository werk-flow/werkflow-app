import { useEffect, useRef, useState } from 'react';
import { usePageBodies } from '@/components/shared/page-body-keyboard-scroll';
import { WeeklyNumbersPage } from '@/components/kennzahlen/weekly-numbers-page';
import { KennzahlenPageSkeleton } from '@/components/loading-states/kennzahlen-page-skeleton';
import type { WeeklyNumbers } from '@/lib/weekly-numbers/format';
import { addLocalDays } from '@werkflow/domain/berlin';
import { mountFixture } from '../mount-fixture';
import { ROUTE_REFRESH_EVENT } from '../route-refresh-event';

/** The last twelve weeks up to a Thursday across the year end, each overdue kind `size` times. */
function twelveWeeks(size: number): WeeklyNumbers[] {
  return Array.from({ length: 12 }, (_, index) => {
    const weekStart = addLocalDays('2026-10-12', index * 7);
    // The third week released no handover and finished no job, so its median and shares are missing.
    const busy = index === 2 ? 0 : size;
    return {
      weekStart,
      lastDay: addLocalDays(weekStart, index === 11 ? 3 : 6),
      overdue: {
        followUps: size,
        requestCallbacks: size,
        maintenance: size,
        staleRequests: size,
        waitingHandovers: size,
        blockerReviews: size,
      },
      handover: { released: busy, medianWorkdays: busy ? 1.5 : null, withinTwoWorkdays: busy },
      workReports: { finished: busy * 2, withReport: busy },
      timeCapture: { entries: busy * 4, byEmployee: busy * 3 },
    };
  });
}

const STATES = {
  ready: () => <WeeklyNumbersPage weeks={twelveWeeks(3)} />,
  long: () => <WeeklyNumbersPage weeks={twelveWeeks(3456)} />,
  empty: () => <WeeklyNumbersPage weeks={twelveWeeks(0)} />,
  loading: () => <KennzahlenPageSkeleton />,
  failed: () => <WeeklyNumbersPage weeks={null} />,
};
export type WeeklyNumbersState = keyof typeof STATES;

declare global {
  interface Window {
    showWeeklyNumbers: (state: WeeklyNumbersState) => void;
  }
}

/** The page beside a rail of the app's width, so the table has the room it has in the app. */
function WeeklyNumbersFixture() {
  const [state, setState] = useState<WeeklyNumbersState>('ready');
  // The app shell does this for every page: a body that scrolls takes the keyboard.
  const mainRef = useRef<HTMLElement>(null);
  usePageBodies(mainRef);
  useEffect(() => {
    window.showWeeklyNumbers = setState;
    // The route's next read succeeds.
    const refreshed = () => setState('ready');
    window.addEventListener(ROUTE_REFRESH_EVENT, refreshed);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, refreshed);
  }, []);
  return (
    <div className="flex h-dvh">
      <div className="hidden shrink-0 md:block" style={{ width: 248 }} />
      <main ref={mainRef} className="min-w-0 flex-1" data-state={state}>
        {STATES[state]()}
      </main>
    </div>
  );
}

mountFixture(<WeeklyNumbersFixture />);
