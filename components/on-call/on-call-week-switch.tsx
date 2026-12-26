import type { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { addLocalDays } from '@werkflow/domain/berlin';
import { formatGermanDateRange } from '@/lib/utils';

const WEEK_PATH = '/service/bereitschaft';
const weekHref = (monday: string): string => `${WEEK_PATH}?woche=${monday}`;

function WeekArrow({ href, label, children }: { href: string | null; label: string; children: ReactNode }) {
  return (
    <Button asChild={href !== null} disabled={href === null} variant="outline" size="icon" label={label}>
      {href === null ? children : <Link href={href}>{children}</Link>}
    </Button>
  );
}

/** The week on screen with the way to its neighbours. `monday` is null while the week loads. */
export function OnCallWeekSwitch({ monday, handover }: { monday: string | null; handover?: ReactNode }) {
  return (
    <nav aria-label="Woche wählen" className="flex flex-wrap items-center gap-2">
      <WeekArrow href={monday && weekHref(addLocalDays(monday, -7))} label="Vorige Woche">
        <ChevronLeft aria-hidden="true" />
      </WeekArrow>
      {monday ? (
        <p className="min-w-0 text-sm font-medium tabular-nums">
          {formatGermanDateRange(monday, addLocalDays(monday, 6))}
        </p>
      ) : (
        <Skeleton className="h-5 w-44" />
      )}
      <WeekArrow href={monday && weekHref(addLocalDays(monday, 7))} label="Nächste Woche">
        <ChevronRight aria-hidden="true" />
      </WeekArrow>
      {monday ? (
        <Button asChild variant="ghost">
          <Link href={WEEK_PATH}>Diese Woche</Link>
        </Button>
      ) : (
        <Button disabled variant="ghost">
          Diese Woche
        </Button>
      )}
      {handover && <div className="md:hidden">{handover}</div>}
    </nav>
  );
}
