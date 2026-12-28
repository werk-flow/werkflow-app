import type { ReactNode } from 'react';
import { WorkStatusTabs } from '@/components/auftraege/list/work-status-tabs';
import { RecordRow } from '@/components/shared/record-rows';
import { ButtonSkeleton, IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

export function WorkLists({ children }: { children: ReactNode }) {
  return <div className="min-w-0 space-y-4">{children}</div>;
}
export function WorkResults({ children }: { children: ReactNode }) {
  return <div className="min-w-0 space-y-2">{children}</div>;
}

/** The active list reserves the search, filter and sort, then one menu beside each link. */
export const WORK = (
  <WorkLists>
    <WorkStatusTabs loading />
    <WorkResults>
      <div className="flex items-center gap-2">
        <Skeleton className="h-11 min-w-0 flex-1 md:h-9" />
        <ButtonSkeleton variant="outline">
          <svg />
          <span className="hidden sm:inline">Filter</span>
        </ButtonSkeleton>
        <IconButtonSkeleton />
      </div>
      <div className="divide-y border-y">
        {[0, 1, 2].map((row) => (
          <RecordRow
            key={row}
            loading
            kind="dated"
            date=""
            time="08:00"
            title=""
            meta="Auftrag"
            status={<span className="h-[22px] w-20" />}
            actions={<IconButtonSkeleton />}
          />
        ))}
      </div>
    </WorkResults>
  </WorkLists>
);
