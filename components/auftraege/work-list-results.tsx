'use client';

import type { ReactElement } from 'react';
import { PageActionUnavailable } from '@/components/shared/page-action';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';

/** Keyed by membership on the route so a failed switch cannot retain another person's rows. */
export function WorkListResults({ children }: { children: ReactElement | null }) {
  const { shown, stale } = useGroupRead(children);
  if (!shown)
    return (
      <>
        <PageActionUnavailable />
        <RegionLoadError title="Aufträge konnten nicht geladen werden" />
      </>
    );
  return (
    <>
      {stale.stale && <PageActionUnavailable />}
      <StaleRegion {...stale}>{shown}</StaleRegion>
    </>
  );
}
