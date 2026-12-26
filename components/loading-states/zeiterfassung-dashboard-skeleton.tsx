import { Skeleton } from '@/components/ui/skeleton';
import {
  DayColumns,
  OverviewColumns,
  OverviewPart,
} from '@/components/zeiterfassung/zeiterfassung-dashboard-layout';

function OwnDaySkeleton() {
  return (
    <DayColumns ring={<Skeleton className="size-72 shrink-0 rounded-full" />}>
      <Skeleton className="h-6 w-48" />
      <Skeleton className="mt-1 h-5 w-full" />
      <div className="mt-4 space-y-2">
        {[1, 2, 3].map((line) => (
          <div key={line} className="flex justify-between">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-5 w-16" />
          </div>
        ))}
      </div>
    </DayColumns>
  );
}

function AbsenceSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

export function ZeiterfassungDashboardSkeleton() {
  return (
    <OverviewColumns
      main={
        <>
          <OverviewPart place="start">
            <OwnDaySkeleton />
          </OverviewPart>
          <OverviewPart place="end">
            <Skeleton className="mb-2.5 h-5 w-48" />
            <Skeleton className="h-64 w-full" />
          </OverviewPart>
          <OverviewPart>
            <Skeleton className="mb-2.5 h-5 w-32" />
            <div className="space-y-2">
              {[1, 2, 3, 4].map((action) => (
                <Skeleton key={action} className="h-12 w-full" />
              ))}
            </div>
          </OverviewPart>
        </>
      }
      aside={
        <>
          <OverviewPart>
            <AbsenceSkeleton />
          </OverviewPart>
          <OverviewPart>
            <AbsenceSkeleton />
          </OverviewPart>
        </>
      }
    />
  );
}
