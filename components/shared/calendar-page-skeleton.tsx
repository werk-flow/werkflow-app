import type { ReactNode } from 'react';
import { ScrollRegion } from '@/components/ui/scroll-region';
import { Skeleton } from '@/components/ui/skeleton';

/** The live calendar's own region, so a week wider than the column stays inside it. */
export function CalendarPaneSkeleton({ children }: { children: ReactNode }) {
  return (
    <ScrollRegion name="calendar" className="flex-1 overflow-hidden">
      {children}
    </ScrollRegion>
  );
}

/** The period's words, unseen, so the placeholder has their width. */
export function CalendarPeriodSkeleton({ children }: { children: ReactNode }) {
  return (
    <Skeleton className="w-fit">
      <span className="invisible">{children}</span>
    </Skeleton>
  );
}

/** A phone's week names the selected day above its period. */
export function CalendarWeekPeriodSkeleton() {
  return (
    <div className="space-y-1">
      <Skeleton className="h-4 w-16" />
      <Skeleton className="h-3 w-32" />
    </div>
  );
}
