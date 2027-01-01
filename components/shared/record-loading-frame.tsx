import { DetailColumns } from './detail-columns';
import { PageBody, PageShell } from './page-shell';
import { Skeleton } from '@/components/ui/skeleton';

const JOB = {
  main: ['h-262.5 md:h-203.5 @4xl/detail:h-174.5 @6xl/detail:h-164.5'],
  side: ['h-187 md:h-168 @4xl/detail:h-96'],
};
// Some columns are several blocks, because their heights are then ones the stylesheet has anyway.
const BLOCKS = {
  job: { ...JOB, facts: ['h-187', 'h-48', 'h-20', 'h-11 md:hidden', 'h-10 md:hidden'] },
  'project-job': { ...JOB, facts: ['h-187', 'h-57', 'h-20 md:hidden'] },
  project: {
    main: ['h-57 md:hidden', 'h-24 @4xl/detail:hidden', 'h-80', 'h-48'],
    side: ['h-80', 'h-14', 'h-64 @4xl/detail:hidden', 'h-11 md:hidden'],
    facts: ['h-187', 'h-24', 'h-12', 'h-9 md:hidden'],
  },
};
const blocks = (heights: string[]) => heights.map((height) => <Skeleton key={height} className={height} />);

/**
 * The office's page of a job or a project while its code is under way: the tracks of the standard record,
 * drawn without `RecordPageFrame`, because every field worker carries this file. The classes are the ones
 * `StandardRecordHeader` and `RecordStacks` set, and the blocks of a column are together as high as the
 * sections they stand for, so the full view takes over in place. `lifecycle-job-record.spec.ts` holds both
 * to the same boxes.
 */
export function RecordLoadingFrame({ record = 'job' }: { record?: keyof typeof BLOCKS }) {
  const { main, side, facts } = BLOCKS[record];
  return (
    <PageShell pattern="record-page">
      <PageBody className="p-0 sm:p-0">
        <div className="record-body mx-auto px-4 sm:px-6 md:px-8 md:pt-7 2xl:px-10 2xl:pt-8">
          <header
            data-page-header=""
            data-pattern-region="header"
            className="top-0 z-10 -mx-4 flex h-14 items-center border-b bg-background px-4 sticky md:static md:block md:h-auto md:border-0"
          >
            <Skeleton className="mr-auto h-5 w-32 md:mb-2" />
            <Skeleton className="mr-(--shell-actions) size-9 md:float-right md:mr-0 md:w-90" />
          </header>
          <div className="record-summary mb-4.5 flow-root pt-3 max-xl:clear-both xl:pt-0">
            <Skeleton className="h-14 w-64 max-w-full md:h-8" />
            <Skeleton className="mt-2 h-11.5 w-64 md:mt-1.5 md:h-5.5" />
            <Skeleton className="mt-3.5 h-11 md:hidden" />
          </div>
          <DetailColumns layout="standard">
            <div data-pattern-region="main" className="record-stack record-split relative">
              {blocks(main)}
            </div>
            <div className="record-sides record-stack contents self-stretch">
              <div data-pattern-region="side" className="record-fold record-stack contents">
                <div className="record-stack">{blocks(side)}</div>
              </div>
              <div className="record-track record-stack contents">
                <div data-pattern-region="facts" className="record-facts record-stack self-start">
                  {blocks(facts)}
                </div>
              </div>
            </div>
            <div className="record-stack relative order-last">
              <Skeleton className="h-48" />
            </div>
          </DetailColumns>
        </div>
      </PageBody>
    </PageShell>
  );
}
