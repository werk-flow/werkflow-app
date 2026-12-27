import type { ReactElement } from 'react';

import { ListDayParts, ListDayRowSkeleton } from '@/components/shared/list-day';
import { buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

export const CLOCK_LINK = {
  variant: 'outline',
  size: 'choice',
  className: 'w-full justify-between gap-3 rounded-lg bg-card px-3 py-2.5 font-normal',
} as const;

export const TASK_LINK = {
  variant: 'link',
  size: 'list-action',
  className: 'w-full justify-between gap-3 px-0 text-sm',
} as const;

/** Two Einsätze while the phone reads its day. */
export function EinsaetzeSkeleton(): ReactElement {
  return (
    <div data-testid="worker-start-einsaetze-loading">
      <ListDayRowSkeleton />
      <ListDayRowSkeleton />
    </div>
  );
}

function SectionSkeleton({ children }: { children: ReactElement }): ReactElement {
  return (
    <div className="space-y-3">
      <Skeleton className="h-5 w-36" />
      {children}
    </div>
  );
}

/** Only a confirmed assignment adds a current visit beneath the clock. */
export function WorkerStartSkeleton(): ReactElement {
  return (
    <div className="contents" aria-hidden="true">
      <ListDayParts
        now={
          <SectionSkeleton>
            <div className={cn(buttonVariants(CLOCK_LINK))}>
              <div className="w-full space-y-1">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-5 w-40" />
              </div>
            </div>
          </SectionSkeleton>
        }
        schedule={
          <SectionSkeleton>
            <EinsaetzeSkeleton />
          </SectionSkeleton>
        }
        personal={
          <SectionSkeleton>
            <div className={cn(buttonVariants(TASK_LINK))}>
              <Skeleton className="h-5 w-32" />
            </div>
          </SectionSkeleton>
        }
      />
    </div>
  );
}
