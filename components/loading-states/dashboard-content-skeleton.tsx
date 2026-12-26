import { OnCallNowSkeleton } from '@/components/loading-states/on-call-now-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

/** Membership is unresolved. Reserve the name, member count and role shared by every caller. */
export function DashboardContentSkeleton() {
  return (
    <>
      <OnCallNowSkeleton />
      <div aria-hidden="true">
        <div className="flex items-center gap-2.5">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-5 w-20" />
        </div>
        <Skeleton className="h-5 w-28" />
      </div>
    </>
  );
}
