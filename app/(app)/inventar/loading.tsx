import { InventarPageSkeleton } from '@/components/loading-states/inventar-page-skeleton';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Skeleton } from '@/components/ui/skeleton';
import { SkeletonList } from '@/components/ui/skeleton-table';

// The shell already marks the role. Loading must stay synchronous and read no identity.
export default function InventarLoading(): React.JSX.Element {
  return (
    <>
      <div className="contents [[data-field-worker]_&]:hidden">
        <InventarPageSkeleton />
      </div>
      <div className="hidden [[data-field-worker]_&]:contents">
        <PageShell>
          <PageHeader title="Inventar" subtitle="Bestände im Lager und in den Fahrzeugen" />
          <PageBody className="space-y-4">
            {[0, 1].map((id) => (
              <div key={id} className="rounded-lg border bg-card p-4 shadow-xs">
                <Skeleton className="mb-3 h-6 w-40" />
                <SkeletonList count={3} />
              </div>
            ))}
          </PageBody>
        </PageShell>
      </div>
    </>
  );
}
