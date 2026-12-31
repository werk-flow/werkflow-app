import { DetailColumns } from './detail-columns';
import { PageBody, PageShell } from './page-shell';
import { Skeleton } from '@/components/ui/skeleton';

const block = <Skeleton className="h-48 w-full" />;

/**
 * The office's job page while its code is under way: the tracks of the standard record, drawn
 * without `RecordPageFrame`, because every field worker carries this file. The classes are the ones
 * `RecordStacks` sets, and `lifecycle-job-record.spec.ts` holds both to the same columns.
 */
export function RecordLoadingFrame() {
  return (
    <PageShell pattern="record-page">
      <PageBody className="p-0 sm:p-0">
        <div className="record-body mx-auto px-4 sm:px-6 md:px-8 md:pt-7 2xl:px-10 2xl:pt-8">
          <div data-pattern-region="header" className="flex h-14 items-center justify-between md:h-9">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-9 w-40" />
          </div>
          {/* As high as the full view: a narrow page puts its tools and quick actions on lines of their own. */}
          <div className="mb-4.5 space-y-1">
            <Skeleton className="h-8 w-64 max-w-full" />
            <Skeleton className="h-6 md:hidden" />
            <Skeleton className="h-11 xl:hidden" />
            <Skeleton className="h-11 md:hidden" />
            <Skeleton className="h-5 w-48" />
          </div>
          <DetailColumns layout="standard">
            <div data-pattern-region="main" className="record-stack record-split relative">
              {block}
              {block}
            </div>
            <div className="record-sides record-stack contents self-stretch">
              <div data-pattern-region="side" className="record-fold record-stack contents">
                {block}
              </div>
              <div className="record-track record-stack contents">
                <div data-pattern-region="facts" className="record-facts record-stack self-start">
                  {block}
                </div>
              </div>
            </div>
          </DetailColumns>
        </div>
      </PageBody>
    </PageShell>
  );
}
