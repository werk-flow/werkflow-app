import { KalenderContentSkeleton } from '@/components/loading-states/kalender-content-skeleton';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Skeleton } from '@/components/ui/skeleton';

/** `embedded`: inside a page that owns the body, as the office's start page, without a body of its own. */
export function KalenderPageSkeleton({ embedded = false }: { embedded?: boolean }) {
  return (
    <PageShell>
      <PageHeader title="Kalender" actions={<Skeleton className="h-9 w-32" />} />
      {embedded ? (
        <div className="min-h-0 flex-1 overflow-hidden">
          <KalenderContentSkeleton />
        </div>
      ) : (
        <PageBody className="p-0 pb-0 sm:p-0 sm:pb-0 overflow-hidden">
          <KalenderContentSkeleton />
        </PageBody>
      )}
    </PageShell>
  );
}
