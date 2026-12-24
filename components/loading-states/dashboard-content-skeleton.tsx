import { OnCallNowSkeleton } from '@/components/loading-states/on-call-now-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

/** The start page's cards (components/dashboard/dashboard-cards.tsx) while the member count loads. */
export function DashboardContentSkeleton() {
  return (
    <>
      <OnCallNowSkeleton />
      <div>
        <Skeleton className="h-5 w-40" />
        <Skeleton className="mt-1 h-4 w-28" />
      </div>
    </>
  );
}
