import type { ReactElement } from 'react';
import { StatusPill } from '@/components/ui/badge';
import { PERIOD_STATE_LABELS, type TimePeriodState } from '@/lib/time-accounts/presentation';
/** A period's state as its badge: yellow while it waits for the close, green once closed. */
export function TimePeriodStateBadge({ state }: { state: TimePeriodState }): ReactElement {
  return (
    <StatusPill domain="timePeriod" state={state}>
      {PERIOD_STATE_LABELS[state]}
    </StatusPill>
  );
}
