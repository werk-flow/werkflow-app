'use client';

import { ActiveJobListFrame, JOB_LIST_FILTERS, ParkedJump } from '@/components/auftraege/list/job-list-frame';
import { AuftraegeTableSkeleton } from '@/components/auftraege/list/unified-auftraege-table-skeleton';
import { ListPreviewSkeleton } from '@/components/shared/list-result-frame';
import { WorkListFigures } from '@/components/auftraege/work-list-figures';
import { useOrganization } from '@/components/organization/organization-context';
import { ListFiltersSkeleton, ListFilterSheetSkeleton } from '@/components/shared/list-filter-buttons';
import { IconButtonSkeleton } from '@/components/ui/button-skeleton';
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
  const assigned = activeOrg && !office;
  return (
    <ActiveJobListFrame
      figures={assigned ? <WorkListFigures figures={null} /> : undefined}
      jump={assigned && <ParkedJump count={0} />}
      detail={assigned ? <ListPreviewSkeleton /> : undefined}
      refresh={<IconButtonSkeleton />}
      // A one-digit count gives each tab its width.
      counts={{ alle: 0, not_started: 0, in_progress: 0, interrupted: 0 }}
      tabs={{ loading: true }}
      search={{ loading: true }}
      phoneFilter={<ListFilterSheetSkeleton />}
      filters={<ListFiltersSkeleton filters={FILTERS} />}
      results={{
        kind: 'loading',
        skeleton: (
          <AuftraegeTableSkeleton
            standalone
            count={assigned ? 9 : 5}
            showActions={office}
            visibleColumns={visibleColumns}
          />
        ),
      }}
    />
  );
}
