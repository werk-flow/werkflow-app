import { Skeleton } from '@/components/ui/skeleton';
import { TabStripSkeleton } from '@/components/ui/tab-strip-skeleton';
import { PageHeaderActions } from '@/components/shared/page-action';
import { ZeiterfassungDashboardSkeleton } from './zeiterfassung-dashboard-skeleton';

/** Suspense fallback inside the overview: the state-tab strip and the dashboard. */
export function ZeiterfassungContentSkeleton() {
  return (
    <div className="space-y-6">
      <TabStripSkeleton count={3} viewSwitch />
      <ZeiterfassungDashboardSkeleton />
    </div>
  );
}

/** The overview route's content while loading: the toolbar button slot above the content. */
export function ZeiterfassungOverviewSkeleton() {
  return (
    <>
      <PageHeaderActions>
        <Skeleton className="h-9 w-40" />
      </PageHeaderActions>
      <ZeiterfassungContentSkeleton />
    </>
  );
}
