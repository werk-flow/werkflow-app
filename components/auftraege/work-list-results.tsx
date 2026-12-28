'use client';

import type { ComponentProps } from 'react';
import { AuftraegeContent } from '@/components/auftraege/list/auftraege-content';
import { WorkListFigures } from '@/components/auftraege/work-list-figures';
import { PageActionUnavailable } from '@/components/shared/page-action';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';
import type { JobListPagination } from '@/lib/jobs/list-page';

type WorkListRead = ComponentProps<typeof AuftraegeContent> & {
  pagination: JobListPagination;
  undated: number | 'load_failed' | null;
  planHref: string;
  interruptedHref: string;
};

export function WorkListResults({ read }: { read: WorkListRead | null }) {
  const { shown, stale } = useGroupRead(read);
  if (!shown)
    return (
      <>
        <PageActionUnavailable />
        <RegionLoadError title="Aufträge konnten nicht geladen werden" />
      </>
    );
  const { undated, planHref, interruptedHref, ...list } = shown;
  return (
    <>
      {stale.stale && <PageActionUnavailable />}
      <StaleRegion {...stale}>
        {list.isAdminOrManager &&
          (typeof undated === 'number' ? (
            <WorkListFigures
              figures={{ active: list.pagination.pages.active, undated, planHref, interruptedHref }}
            />
          ) : (
            <RegionLoadError title="Kennzahlen konnten nicht geladen werden" />
          ))}
        <AuftraegeContent {...list} />
      </StaleRegion>
    </>
  );
}
