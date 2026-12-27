import { DetailColumns } from '@/components/shared/detail-columns';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { cardProps } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

// The same placeholders repeat in every answer to a tick. Share their server markup.
const metadata = (
  <>
    <Skeleton className="h-3 w-24" />
    <Skeleton className="h-5 w-full max-w-[200px]" />
  </>
);
const employee = (
  <>
    <Skeleton className="size-8 rounded-full" />
    <Skeleton className="h-4 w-32" />
    <Skeleton className="h-4 w-16 rounded-full" />
  </>
);

export default function JobDetailLoading() {
  return (
    <PageShell>
      <PageHeader
        breadcrumbs={[{ label: 'Aufträge', href: '/auftraege' }]}
        title={<Skeleton className="h-7 w-48 sm:h-8" />}
        badges={
          <>
            <Skeleton className="h-5 w-24 rounded-full" />
            <Skeleton className="h-5 w-14 rounded-full" />
          </>
        }
        actions={<Skeleton className="size-8" />}
      />

      {/* The page's own columns, so the skeleton switches where the page switches */}
      <PageBody>
        <DetailColumns layout="halves">
          {/* Left column */}
          <div className="space-y-6">
            {/* Metadata card */}
            <div {...cardProps('block p-4 sm:p-5')}>
              <Skeleton className="mb-3 h-4 w-20" />
              <div className="grid gap-3">
                {Array.from({ length: 10 }).map((_, i) => (
                  <div key={i} className="grid gap-0.5">
                    {metadata}
                  </div>
                ))}
              </div>
            </div>
            {/* Steps: one block, because every answer to a tick carries this markup */}
            <Skeleton className="h-48 w-full rounded-lg" />
            {/* Client card */}
            <div {...cardProps('block p-4')}>
              <div className="flex items-start gap-3">
                <Skeleton className="size-5" />
                <div className="space-y-1">
                  <Skeleton className="h-5 w-32" />
                  <Skeleton className="h-3 w-48" />
                </div>
              </div>
            </div>
            {/* Employees section */}
            <div {...cardProps('block p-4')}>
              <Skeleton className="mb-3 h-5 w-40" />
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 py-2">
                  {employee}
                </div>
              ))}
            </div>
          </div>

          {/* Right column */}
          <div className="space-y-6">
            {/* Project link */}
            <div {...cardProps('block p-4')}>
              <div className="flex items-start gap-3">
                <Skeleton className="size-5" />
                <div className="space-y-1">
                  <Skeleton className="h-5 w-40" />
                  <Skeleton className="h-3 w-24" />
                </div>
              </div>
            </div>
            {/* Placeholders */}
            <Skeleton className="h-24 w-full rounded-lg" />
            <Skeleton className="h-24 w-full rounded-lg" />
            <Skeleton className="h-24 w-full rounded-lg" />
          </div>
        </DetailColumns>
      </PageBody>
    </PageShell>
  );
}
