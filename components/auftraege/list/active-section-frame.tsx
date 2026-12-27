import type { ReactNode } from 'react';

import { UNIFIED_STATUS_LABELS } from '@/lib/jobs/unified-list';
import type { AuftraegeActiveStatusFilter } from './auftraege-list-filters';

// What an embedded job list and its loading view both draw. A module without the filter controls:
// a loading view must not download them.

export const ACTIVE_FILTER_OPTIONS: readonly { value: AuftraegeActiveStatusFilter; label: string }[] = [
  { value: 'alle', label: 'Alle' },
  { value: 'not_started', label: UNIFIED_STATUS_LABELS.not_started },
  { value: 'in_progress', label: UNIFIED_STATUS_LABELS.in_progress },
  { value: 'interrupted', label: UNIFIED_STATUS_LABELS.interrupted },
];

/** The search with the filter button beside it. */
export function filterBarRow({ search, toggle }: { search: ReactNode; toggle: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1">{search}</div>
      {toggle}
    </div>
  );
}
