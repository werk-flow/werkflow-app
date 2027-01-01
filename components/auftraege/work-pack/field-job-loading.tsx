import type { ReactNode } from 'react';
import { RoleLoading } from '@/components/organization/organization-context';
import { DETAIL_CONTAINER, detailGridClass } from '@/components/shared/detail-columns';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Skeleton } from '@/components/ui/skeleton';

export default function FieldJobLoading({
  office,
  field = <JobFieldPlaceholder />,
}: {
  office: ReactNode;
  field?: ReactNode;
}) {
  return <RoleLoading office={office} field={field} />;
}

// The response to every checklist tick includes the loading boundary. Reserve
// the first screen only, using the same column tracks and dock as the visit.
function JobFieldPlaceholder() {
  const quickAction = <Skeleton className="h-11 flex-1 md:h-9" />;
  return (
    <PageShell pattern="record-page">
      <PageBody className="p-0 sm:p-0">
        <div className="record-body mx-auto space-y-4 px-4 sm:px-6 md:px-8 md:pt-7 2xl:px-10 2xl:pt-8">
          <div data-pattern-region="header" className="flex h-14 items-center justify-between md:h-9">
            <Skeleton className="h-4 w-32" />
            <div data-pattern-region="next" className="hidden xl:block">
              <Skeleton className="h-9 w-40" />
            </div>
          </div>
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-7 w-64 max-w-full md:h-8" />
          <Skeleton className="h-4 w-48" />
          <div className={DETAIL_CONTAINER}>
            <div className={detailGridClass('field')}>
              <div className="col-start-[-2] row-start-1">
                <div data-pattern-region="facts" className="contents space-y-3 xl:block">
                  <Skeleton className="h-11 w-full" />
                  <div data-pattern-region="quick" className="flex gap-2">
                    {quickAction}
                    {quickAction}
                  </div>
                </div>
              </div>
              <div data-pattern-region="main" className="space-y-5">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-48 w-full" />
              </div>
            </div>
          </div>
        </div>
      </PageBody>
      <div data-pattern-region="next" className="shrink-0 border-t px-4 py-2 xl:hidden">
        <Skeleton className="h-13 w-full" />
      </div>
    </PageShell>
  );
}
