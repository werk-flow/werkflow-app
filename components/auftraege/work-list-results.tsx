'use client';

import type { AuftraegeColumnId } from '@/lib/jobs/auftraege-table-columns';
import { SectionTitle } from '@/components/shared/section-title';
import type { ReactElement } from 'react';
import { PageActionUnavailable } from '@/components/shared/page-action';
import type { JobListQueries } from '@/lib/jobs/list-page';
import { useListNavigation } from '@/hooks/use-list-navigation';
import { useAuftraegeSections } from './list/use-auftraege-section-query';
import { countActiveFilters } from '@/lib/jobs/unified-list';
import { SecondaryJobListToolbar, useJobListFilterSlots } from './list/auftraege-list-sections';
import { StaleWorkList } from './shared/stale-work-list';
import { ActiveJobListFrame, failedJobListResults, JobListSections } from './list/job-list-frame';
import type { OrgMemberOption } from './shared/employee-multi-select';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';

type FailedRead = { members: OrgMemberOption[]; officeColumns: AuftraegeColumnId[] | null };

/** Even without rows, the URL owns the filters. Leave unknown counts out of the tabs. */
function FailedWorkList({ queries, members, officeColumns }: FailedRead & { queries: JobListQueries }) {
  const { activeQuery, activeStatus, changeActiveStatus, parkedQuery, archivedQuery, archiveOpen } =
    useAuftraegeSections({ queries }, useListNavigation());
  const slots = useJobListFilterSlots(activeQuery, members, true);
  return (
    <JobListSections onIntent={undefined}>
      <ActiveJobListFrame
        tabs={{ value: activeStatus, onChange: changeActiveStatus }}
        search={{ value: activeQuery.search, onChange: activeQuery.changeSearch }}
        phoneFilter={slots.phoneFilter}
        filters={slots.filters}
        chips={slots.chips}
        results={failedJobListResults(officeColumns)}
      />
      {(queries.parked.search || countActiveFilters(parkedQuery.filters) > 0) && (
        <section>
          <SectionTitle as="h2">Parkplatz</SectionTitle>
          <SecondaryJobListToolbar title="Parkplatz" query={parkedQuery} members={members} />
        </section>
      )}
      {archiveOpen && (
        <section>
          <SectionTitle as="h2">Archiv</SectionTitle>
          <SecondaryJobListToolbar title="Archiv" query={archivedQuery} members={members} />
        </section>
      )}
    </JobListSections>
  );
}

/** Keyed by membership on the route so a failed switch cannot retain another person's rows. */
export function WorkListResults({
  children,
  queries,
  failure,
}: { queries: JobListQueries } & (
  | { children: ReactElement; failure?: never }
  | { children: null; failure: FailedRead }
)) {
  const { shown, stale } = useGroupRead(children, JSON.stringify(queries));
  if (!shown && failure)
    return (
      <>
        <PageActionUnavailable />
        <FailedWorkList queries={queries} members={failure.members} officeColumns={failure.officeColumns} />
      </>
    );
  return (
    <>
      {stale.stale && <PageActionUnavailable />}
      <StaleRegion stale={stale.stale} onRetry={stale.onRetry}>
        <StaleWorkList value={stale.stale ? stale.onRetry : null}>{shown}</StaleWorkList>
      </StaleRegion>
    </>
  );
}
