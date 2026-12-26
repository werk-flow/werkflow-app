'use client';

import { useAttentionCounts } from '@/components/realtime/attention-count-provider';
import type { RegionState } from '@/components/shared/section';
import { PageTabs } from '@/components/ui/page-tabs';
import type { TimeView } from '@/components/zeiterfassung/time-view';

/** The page's views below the area's tabs, also while the page loads. */
export function TimeViewTabs({
  approves,
  ...state
}: { approves: boolean } & (
  | { loading: true }
  | { value: TimeView; onChange: (view: TimeView) => void; panel: RegionState }
)) {
  // Exactly what „Anträge“ lists: time and vacation approvals (P1-06).
  const { approvalsCount } = useAttentionCounts();
  return (
    <PageTabs
      viewSwitch
      label="Zeitansichten"
      {...(!approves && { omit: 'approvals' })}
      items={[
        { value: 'overview', label: 'Übersicht' },
        {
          value: 'approvals',
          label: 'Anträge',
          ...(approvalsCount > 0 && {
            count: approvalsCount,
            countWords: `${approvalsCount} ausstehende Freigaben`,
          }),
        },
        { value: 'history', label: 'Verlauf' },
      ]}
      {...state}
    />
  );
}
