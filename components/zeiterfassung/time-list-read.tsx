'use client';

import type { ReactNode } from 'react';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';

/** A failed first read has no list. A later one leaves the last server-rendered list in place. */
export function TimeListRead({ failure, children }: { failure: string; children: ReactNode }) {
  const { shown, stale } = useGroupRead(children);
  return shown === null ? (
    <RegionLoadError title={failure} />
  ) : (
    <StaleRegion stale={stale.stale} onRetry={stale.onRetry}>
      {shown}
    </StaleRegion>
  );
}
