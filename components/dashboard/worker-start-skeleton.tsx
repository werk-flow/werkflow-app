import { Calendar } from 'lucide-react';
import { useSyncExternalStore, type ReactElement, type ReactNode } from 'react';

import {
  ListDayBody,
  ListDayParts,
  listDayLinkSkeleton,
  listDayRowsSkeleton,
  listDaySummarySkeleton,
} from '@/components/shared/list-day';
import { Section } from '@/components/shared/section';
import { startWallClockInterval } from '@/hooks/use-wall-clock-tick';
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

function subscribeToHour(onTick: () => void) {
  return startWallClockInterval(onTick, 60 * 60 * 1000);
}

// One string lets React skip hours when neither line changes. The date comes first so the name can contain any text.
function greetingText(now: Date | null, firstName: string | null) {
  const date = now
    ? `${formatBerlin(now, 'longWeekdayDate').split(',')[0]}, ${formatBerlin(now, 'longDate').replace(/\s+\d{4}$/, '')}`
    : '';
  // Heute is a title. Drop just the sentence ending added by the shared greeting.
  return `${date}\n${greeting(now ?? MORNING, firstName).replace(/\.$/, '')}`;
}

/** The shell already knows the employee while the day is still loading. */
export function WorkerStartBody({ children, firstName }: { children: ReactNode; firstName: string | null }) {
  const text = useSyncExternalStore(
    subscribeToHour,
    () => greetingText(new Date(), firstName),
    () => greetingText(null, firstName),
  );
  const separator = text.indexOf('\n');
  return (
    <ListDayBody greeting={{ words: text.slice(separator + 1), date: text.slice(0, separator) || null }}>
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
