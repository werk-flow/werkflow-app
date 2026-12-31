import { Calendar } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';

import {
  ListDayBody,
  ListDayParts,
  listDayLinkSkeleton,
  listDayRowsSkeleton,
  listDaySummarySkeleton,
} from '@/components/shared/list-day';
import { Section } from '@/components/shared/section';
import { useMountedWallClockTick } from '@/hooks/use-wall-clock-tick';
import { greeting } from '@/lib/ui/greeting';
import { formatBerlin } from '@/lib/utils';

/** Every clock action refreshes the page, and a prefetch in view would read the calendar again after it. */
export const CALENDAR_ACTION = {
  label: 'Kalender',
  icon: Calendar,
  href: '/kalender',
  prefetch: false,
} as const;

/** The jobs while the phone reads its day. */
export function EinsaetzeSkeleton(): ReactElement {
  return <div data-testid="worker-start-einsaetze-loading">{listDayRowsSkeleton()}</div>;
}

/** A morning, whose greeting is the longest of the day. */
const MORNING = new Date('2026-01-01T08:00:00Z');

/** The shell already knows the employee while the day is still loading. */
export function WorkerStartBody({ children, firstName }: { children: ReactNode; firstName: string | null }) {
  // Only the greeting follows the hour. The recorded time and saved day have their own refresh rules.
  const instant = useMountedWallClockTick(60 * 60 * 1000);
  const now = instant === null ? null : new Date(instant);
  // Heute is a title. Drop just the sentence ending added by the shared greeting.
  const words = greeting(now ?? MORNING, firstName).replace(/\.$/, '');
  return (
    <ListDayBody
      greeting={{
        words,
        date:
          now &&
          `${formatBerlin(now, 'longWeekdayDate').split(',')[0]}, ${formatBerlin(now, 'longDate').replace(/\s+\d{4}$/, '')}`,
      }}
    >
      {children}
    </ListDayBody>
  );
}

/** Only a confirmed assignment adds a current visit beneath the clock. */
export function WorkerStartSkeleton(): ReactElement {
  return (
    <ListDayParts
      loading
      now={<Section title="Zeiterfassung" state={{ kind: 'loading', skeleton: listDaySummarySkeleton() }} />}
      schedule={
        <Section
          title="Dein Tag"
          action={CALENDAR_ACTION}
          count={null}
          state={{ kind: 'loading', skeleton: <EinsaetzeSkeleton /> }}
        />
      }
      personal={
        <Section title="Für dich" count={null} state={{ kind: 'loading', skeleton: listDayLinkSkeleton() }} />
      }
    />
  );
}
