'use client';

import { ActiveJobListFrame, JOB_LIST_FILTERS } from '@/components/auftraege/list/job-list-frame';
import { AuftraegeTableSkeleton } from '@/components/auftraege/list/unified-auftraege-table-skeleton';
import { WorkListFigures } from '@/components/auftraege/work-list-figures';
import { useOrganization } from '@/components/organization/organization-context';
import { ListFiltersSkeleton, ListFilterSheetSkeleton } from '@/components/shared/list-filter-buttons';
import { IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import type { AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

const FILTERS = Object.values(JOB_LIST_FILTERS).map((filter) => ({ ...filter, value: 'Alle' }));

/**
 * A client component: the route carries its name, not its whole markup a second time.
 * The page passes the person's saved columns. The first frame comes before that read, so it shows the defaults.
 */
export function AuftraegeContentSkeleton({
  visibleColumns,
}: {
  visibleColumns?: AuftraegeColumnId[] | undefined;
}) {
  const { activeOrg } = useOrganization();
  const office = activeOrg !== null && canDoOfficeWork(activeOrg.role);
  return (
    <>
      {activeOrg && !office && (
        <div data-pattern-region="figures" className="mb-4.5 sm:mb-6">
          <WorkListFigures figures={null} />
        </div>
      )}
      <ActiveJobListFrame
        title={<Skeleton className="h-6 w-64 max-w-full" />}
        refresh={<IconButtonSkeleton />}
        // A one-digit count gives each tab its width.
        counts={{ alle: 0, not_started: 0, in_progress: 0, interrupted: 0 }}
        tabs={{ loading: true }}
        search={{ loading: true }}
        phoneFilter={<ListFilterSheetSkeleton />}
        filters={<ListFiltersSkeleton filters={FILTERS} />}
        results={{
          kind: 'loading',
          skeleton: <AuftraegeTableSkeleton count={5} showActions={office} visibleColumns={visibleColumns} />,
        }}
      />
    </>
  );
}
