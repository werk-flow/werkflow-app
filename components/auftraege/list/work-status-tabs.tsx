'use client';

import type { ActiveStatusFilter } from '@/components/shared/use-embedded-auftraege-state';
import { PageTabs } from '@/components/ui/page-tabs';
import { UNIFIED_STATUS_LABELS } from '@/lib/work-lifecycle/status-labels';

const WORK_STATUS_TABS: readonly { value: ActiveStatusFilter; label: string }[] = [
  { value: 'alle', label: 'Alle' },
  { value: 'not_started', label: UNIFIED_STATUS_LABELS.not_started },
  { value: 'in_progress', label: UNIFIED_STATUS_LABELS.in_progress },
  { value: 'interrupted', label: UNIFIED_STATUS_LABELS.interrupted },
];

type WorkStatusTabsProps =
  | { loading: true }
  | {
      loading?: false;
      value: ActiveStatusFilter;
      onChange: (status: ActiveStatusFilter) => void;
      counts: Readonly<Record<ActiveStatusFilter, number>>;
    };

/** Filter the unfinished work of a customer or a person by its state. */
export function WorkStatusTabs(props: WorkStatusTabsProps) {
  // The unknown counts keep the room of one digit while the page loads.
  const loading = {
    loading: true,
    counts: { alle: 0, not_started: 0, in_progress: 0, interrupted: 0 },
  } as const;
  return <PageTabs label="Status" items={WORK_STATUS_TABS} {...(props.loading ? loading : props)} />;
}
