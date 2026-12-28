'use client';

import { RegionContent, type RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { useGroupRead } from '@/hooks/use-group-read';

/** A failed first read has no list. A later one leaves the last server-rendered list in place. */
export function TimeListRead({ state }: { state: Extract<RegionState, { kind: 'failed' | 'ready' }> }) {
  const { shown, stale } = useGroupRead(state.kind === 'ready' ? state : null);
  return shown === null ? (
    <RegionContent state={state} />
  ) : (
    <StaleRegion stale={stale.stale} onRetry={stale.onRetry}>
      {shown.content}
    </StaleRegion>
  );
}
