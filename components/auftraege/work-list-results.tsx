'use client';

import type { ReactElement } from 'react';
import { PageActionUnavailable } from '@/components/shared/page-action';
import type { JobListQueries } from '@/lib/jobs/list-page';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useAuftraegeSections } from './list/use-auftraege-section-query';
import { useJobListFilterSlots } from './list/auftraege-list-sections';
import { StaleWorkList } from './list/job-actions-menu-items';
import { ActiveJobListFrame } from './list/job-list-frame';
import type { OrgMemberOption } from './shared/employee-multi-select';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';

type FailedRead = { queries: JobListQueries; members: OrgMemberOption[] };

/** Even without rows, the URL owns the filters. Leave unknown counts out of the tabs. */
function FailedWorkList({ queries, members }: FailedRead) {
  const { activeQuery, activeStatus, changeActiveStatus } = useAuftraegeSections(
    { queries },
    useListNavigation(),
  );
  const slots = useJobListFilterSlots(activeQuery, members, true);
  return (
    <ActiveJobListFrame
      tabs={{ value: activeStatus, onChange: changeActiveStatus }}
      search={{ value: activeQuery.search, onChange: activeQuery.changeSearch }}
      phoneFilter={slots.phoneFilter}
      filters={slots.filters}
      chips={slots.chips}
      results={{ kind: 'failed', message: 'Aufträge konnten nicht geladen werden' }}
    />
  );
}

/** Keyed by membership on the route so a failed switch cannot retain another person's rows. */
export function WorkListResults({
  children,
  queries,
  failedMembers,
}: { queries: JobListQueries } & (
  | { children: ReactElement; failedMembers?: never }
  | { children: null; failedMembers: OrgMemberOption[] }
)) {
  const { shown, stale } = useGroupRead(children, JSON.stringify(queries));
  if (!shown && failedMembers)
    return (
      <>
        <PageActionUnavailable />
        <FailedWorkList queries={queries} members={failedMembers} />
      </>
    );
  return (
    <>
      {stale.stale && <PageActionUnavailable />}
      <StaleRegion stale={stale.stale} onRetry={stale.onRetry}>
        <StaleWorkList value={stale.stale}>{shown}</StaleWorkList>
      </StaleRegion>
    </>
  );
}
