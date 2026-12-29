import type { ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { FIELD_RECORD } from './detail-columns';
import { PageBody, PageShell } from './page-shell';

// The field header moves the action and reveals the contact at 72rem,
// independently of the detail grid. Share the same visit in both positions.
const visit = (
  <>
    <Skeleton className="h-22 md:h-18" />
    <Skeleton data-pattern-region="quick" className={`${FIELD_RECORD.quick} h-11 md:h-9`}>
      <div className="mx-auto h-full w-2 bg-background" />
    </Skeleton>
  </>
);

const tracks = (
  <>
    <div className={`${FIELD_RECORD.visit} min-[72rem]:hidden`}>{visit}</div>
    <div
      data-pattern-region="facts"
      className={`${FIELD_RECORD.visit} ${FIELD_RECORD.facts} hidden min-h-82 min-[72rem]:block`}
    >
      {visit}
    </div>
    <div className={`flex min-w-0 flex-col ${FIELD_RECORD.work}`}>
      <div data-pattern-region="main" className={`${FIELD_RECORD.strip} border-b border-transparent`}>
        <Skeleton className="h-11 md:h-9.5" />
      </div>
      <Skeleton className={`${FIELD_RECORD.steps} h-64 md:h-60`} />
      <Skeleton data-pattern-region="side" className="hidden h-82 @7xl/detail:mt-7 @7xl/detail:block" />
    </div>
  </>
);

// The response to every checklist tick includes the loading boundary. Reserve
// the first screen only, using the same column tracks and dock as the visit.
export function fieldRecordLoading(renderColumns: (tracks: ReactNode) => ReactNode) {
  return (
    <PageShell pattern="record-page">
      <PageBody className="p-0 sm:p-0">
        <div className={FIELD_RECORD.body}>
          <div
            data-pattern-region="header"
            className="-mx-4 flex h-14 items-center px-4 md:mb-2 md:block md:h-5"
          >
            <Skeleton className="h-4 w-32 md:h-5" />
            <Skeleton
              data-pattern-region="next"
              className="float-right mt-2 hidden h-9 w-43 min-[72rem]:block"
            />
          </div>
          <Skeleton className="mt-3 mb-2.5 h-5.5 w-48 md:mt-0 md:mb-2" />
          <Skeleton className="h-7 w-64 md:h-8" />
          <Skeleton className="mt-1 h-7 w-32 sm:hidden" />
          <Skeleton className="mt-1 mb-3 h-5 w-48 md:mb-5.5" />
          {renderColumns(tracks)}
        </div>
      </PageBody>
      <div data-pattern-region="next" className="shrink-0 border-t px-4 py-2 min-[72rem]:hidden">
        <Skeleton className="h-13 md:h-9 md:w-43" />
      </div>
    </PageShell>
  );
}
